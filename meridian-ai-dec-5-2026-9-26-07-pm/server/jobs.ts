import crypto from 'node:crypto';
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { Type } from '@google/genai';
import {
  chunkLongFormText,
  concatenateMp3Buffers,
  concatenateWavBuffers,
  formatSegmentsToSrt,
  inspectAudioBuffer,
  sanitizeDownloadFilename,
  type TranscriptSegment,
} from './audioUtils';
import {
  createGeminiClients,
  resolveProviderCredential,
  synthesizeSpeech,
  transcribeAudio,
  type ProviderId,
} from './providers';
import { getOwnedFile, saveUserFile } from './storage';

export function enqueueBackgroundJob(
  db: DatabaseSync,
  userId: string,
  type: string,
  payload: Record<string, unknown>
): string {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO background_jobs (id, user_id, type, status, progress, payload_json, attempts, max_attempts, created_at, updated_at)
    VALUES (?, ?, ?, 'queued', 0, ?, 0, 3, ?, ?)
  `).run(id, userId, type, JSON.stringify(payload), now, now);
  return id;
}

export function recoverInterruptedJobs(db: DatabaseSync): void {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE background_jobs
    SET status = 'queued', updated_at = ?
    WHERE status = 'processing' AND attempts < max_attempts
  `).run(now);
}

let isWorkerRunning = false;

export async function processNextQueuedJob(db: DatabaseSync): Promise<boolean> {
  if (isWorkerRunning) return false;
  const job = db
    .prepare(`SELECT * FROM background_jobs WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1`)
    .get() as
    | {
        id: string;
        user_id: string;
        type: string;
        status: string;
        progress: number;
        payload_json: string;
        attempts: number;
        max_attempts: number;
      }
    | undefined;

  if (!job) return false;

  isWorkerRunning = true;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE background_jobs SET status = 'processing', attempts = attempts + 1, updated_at = ? WHERE id = ?
  `).run(now, job.id);

  try {
    const payload = JSON.parse(job.payload_json) as Record<string, unknown>;
    if (job.type === 'long_form_tts') {
      await runLongFormTtsJob(db, job.id, job.user_id, payload);
    } else if (job.type === 'dubbing') {
      await runDubbingJob(db, job.id, job.user_id, payload);
    } else {
      throw new Error(`Unsupported job type: ${job.type}`);
    }
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Background job execution failed.';
    const failNow = new Date().toISOString();
    db.prepare(`
      UPDATE background_jobs
      SET status = 'failed', error_message = ?, updated_at = ?
      WHERE id = ? AND status != 'cancelled'
    `).run(msg, failNow, job.id);

    // Update associated generation or dubbing record if present
    try {
      const payload = JSON.parse(job.payload_json) as Record<string, unknown>;
      if (typeof payload.generationId === 'string') {
        db.prepare(`UPDATE generations SET status = 'failed', error_message = ? WHERE id = ?`).run(msg, payload.generationId);
      }
      if (typeof payload.dubbingJobId === 'string') {
        db.prepare(`UPDATE dubbing_jobs SET status = 'failed', stage = 'failed', error_message = ?, updated_at = ? WHERE id = ?`).run(
          msg,
          failNow,
          payload.dubbingJobId
        );
      }
    } catch {
      // ignore
    }
    return true;
  } finally {
    isWorkerRunning = false;
  }
}

function isJobCancelled(db: DatabaseSync, jobId: string): boolean {
  const row = db.prepare('SELECT status FROM background_jobs WHERE id = ?').get(jobId) as { status: string } | undefined;
  return !row || row.status === 'cancelled';
}

function updateJobProgress(db: DatabaseSync, jobId: string, progress: number): void {
  db.prepare('UPDATE background_jobs SET progress = ?, updated_at = ? WHERE id = ?').run(
    Math.min(100, Math.max(0, Math.round(progress))),
    new Date().toISOString(),
    jobId
  );
}

async function runLongFormTtsJob(
  db: DatabaseSync,
  jobId: string,
  userId: string,
  payload: Record<string, unknown>
): Promise<void> {
  const provider = String(payload.provider || 'gemini') as ProviderId;
  const model = String(payload.model || 'gemini-3.8-flash-lite-tts');
  const voiceId = String(payload.voiceId || 'Kore');
  const text = String(payload.text || '');
  const title = String(payload.title || 'Long-Form Speech');
  const projectId = typeof payload.projectId === 'string' ? payload.projectId : null;
  const generationId = String(payload.generationId || crypto.randomUUID());
  const format = String(payload.format || 'wav');
  const settings = (payload.settings as Record<string, unknown> | undefined) || {};

  const cred = resolveProviderCredential(db, userId, provider);
  if (!cred) {
    throw new Error(`No active API key connected for ${provider}.`);
  }

  const chunks = chunkLongFormText(text, 1000);
  if (chunks.length === 0) {
    throw new Error('Text script is empty.');
  }

  const buffers: Buffer[] = [];
  let mimeType = 'audio/wav';
  let extension = 'wav';
  let detectedLanguage: { code: string; label: string; reason: string } | undefined;
  let warnings: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    if (isJobCancelled(db, jobId)) return;
    const out = await synthesizeSpeech({
      cred,
      text: chunks[i],
      voiceId,
      model,
      format,
      settings: settings as {
        stability?: number;
        similarity?: number;
        style?: string | number;
        speakingStyle?: string;
        speed?: number;
        speakerBoost?: boolean;
        emotion?: string;
        emotionIntensity?: 'low' | 'medium' | 'high';
        expressiveness?: number;
        pitch?: 'low' | 'natural' | 'high';
        language?: string;
      },
    });
    buffers.push(out.buffer);
    mimeType = out.mimeType;
    extension = out.extension;
    if (i === 0) {
      detectedLanguage = out.detectedLanguage;
      warnings = out.warnings;
    }
    updateJobProgress(db, jobId, ((i + 1) / chunks.length) * 90);
  }

  let finalBuffer: Buffer;
  if (extension === 'wav') {
    finalBuffer = concatenateWavBuffers(buffers);
  } else if (extension === 'mp3') {
    finalBuffer = concatenateMp3Buffers(buffers);
  } else {
    finalBuffer = Buffer.concat(buffers);
  }

  const inspectedFinal = inspectAudioBuffer(finalBuffer, mimeType, extension);
  const saved = saveUserFile(db, userId, {
    buffer: inspectedFinal.buffer,
    filename: sanitizeDownloadFilename(title, inspectedFinal.extension),
    mimeType: inspectedFinal.mimeType,
    kind: 'tts_long_form',
    projectId,
    durationSec: inspectedFinal.durationSec,
  });

  db.prepare(`
    UPDATE generations
    SET status = 'completed', file_id = ?, duration_sec = ?, metadata_json = ?
    WHERE id = ?
  `).run(
    saved.id,
    saved.durationSec,
    JSON.stringify({ chunks: chunks.length, longForm: true, detectedLanguage, warnings }),
    generationId
  );

  db.prepare(`
    INSERT INTO usage_records (id, user_id, provider, operation, units, unit_type, created_at)
    VALUES (?, ?, ?, 'tts_long_form', ?, 'characters', ?)
  `).run(crypto.randomUUID(), userId, provider, text.length, new Date().toISOString());

  db.prepare(`
    UPDATE background_jobs
    SET status = 'completed', progress = 100, result_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    JSON.stringify({
      generationId,
      fileId: saved.id,
      downloadUrl: saved.downloadUrl,
      durationSec: saved.durationSec,
      filename: saved.filename,
      mimeType: saved.mimeType,
      voiceName: typeof payload.voiceName === 'string' ? payload.voiceName : voiceId,
    }),
    new Date().toISOString(),
    jobId
  );
}

async function runDubbingJob(
  db: DatabaseSync,
  jobId: string,
  userId: string,
  payload: Record<string, unknown>
): Promise<void> {
  const dubbingJobId = String(payload.dubbingJobId);
  const provider = String(payload.provider || 'gemini') as ProviderId;
  const sourceFileId = String(payload.sourceFileId);
  const sourceLang = String(payload.sourceLang || 'auto');
  const targetLang = String(payload.targetLang || 'es');
  const targetVoiceId = String(payload.targetVoiceId || 'Kore');

  const updateDub = (stage: string, progress: number, status = 'processing') => {
    db.prepare('UPDATE dubbing_jobs SET stage = ?, progress = ?, status = ?, updated_at = ? WHERE id = ?').run(
      stage,
      progress,
      status,
      new Date().toISOString(),
      dubbingJobId
    );
    updateJobProgress(db, jobId, progress);
  };

  const file = getOwnedFile(db, sourceFileId, userId);
  if (!file || !fs.existsSync(file.storagePath)) {
    throw new Error('Source media file not found.');
  }
  const sourceBuf = fs.readFileSync(file.storagePath);

  const cred = resolveProviderCredential(db, userId, provider);
  if (!cred) {
    throw new Error(`No connected API key found for ${provider}.`);
  }

  // If ElevenLabs native dubbing endpoint is desired & media is small, or use transparent multi-stage pipeline
  if (isJobCancelled(db, jobId)) return;
  updateDub('transcribing', 20);

  const sttCred =
    cred.provider === 'elevenlabs' || cred.provider === 'gemini' || cred.provider === 'openai'
      ? cred
      : resolveProviderCredential(db, userId, 'gemini');
  if (!sttCred) throw new Error('A transcription-capable provider (Gemini, ElevenLabs, or OpenAI) is required for dubbing.');

  const stt = await transcribeAudio({
    cred: sttCred,
    audioBuffer: sourceBuf,
    mimeType: file.mimeType,
    filename: file.filename,
    language: sourceLang,
  });

  if (isJobCancelled(db, jobId)) return;
  updateDub('translating', 48);

  // Translate segments using Gemini or OpenAI
  const chatCred = resolveProviderCredential(db, userId, 'gemini') || resolveProviderCredential(db, userId, 'openai');
  if (!chatCred) {
    throw new Error('Connect Google Gemini or OpenAI to translate dialogue segments.');
  }

  const translatedSegments: TranscriptSegment[] = await translateTranscriptSegments(chatCred, stt.segments, targetLang);

  const speakers = Array.from(new Set(translatedSegments.map((s) => s.speaker || 'Speaker 1')));
  const speakerMap: Record<string, string> = {};
  for (const spk of speakers) {
    speakerMap[spk] = targetVoiceId;
  }

  db.prepare(`
    UPDATE dubbing_jobs
    SET original_transcript = ?, translated_segments_json = ?, speaker_map_json = ?, source_lang = ?, updated_at = ?
    WHERE id = ?
  `).run(
    stt.fullText,
    JSON.stringify(translatedSegments),
    JSON.stringify(speakerMap),
    stt.detectedLanguage,
    new Date().toISOString(),
    dubbingJobId
  );

  if (isJobCancelled(db, jobId)) return;
  updateDub('synthesizing', 72);

  const ttsModel =
    cred.provider === 'gemini'
      ? 'gemini-3.8-flash-lite-tts'
      : cred.provider === 'elevenlabs'
        ? 'eleven_multilingual_v2'
        : 'gpt-4o-mini-tts';

  const audioParts: Buffer[] = [];
  let ext = 'wav';
  let outMime = 'audio/wav';

  for (let i = 0; i < translatedSegments.length; i++) {
    if (isJobCancelled(db, jobId)) return;
    const seg = translatedSegments[i];
    if (!seg.text.trim()) continue;
    const out = await synthesizeSpeech({
      cred,
      text: seg.text,
      voiceId: speakerMap[seg.speaker || 'Speaker 1'] || targetVoiceId,
      model: ttsModel,
      format: 'wav',
      settings: { language: targetLang },
    });
    audioParts.push(out.buffer);
    ext = out.extension;
    outMime = out.mimeType;
    updateDub('synthesizing', 72 + Math.round(((i + 1) / translatedSegments.length) * 20));
  }

  if (audioParts.length === 0) {
    throw new Error('No dialogue segments could be synthesized.');
  }

  const combined = ext === 'wav' ? concatenateWavBuffers(audioParts) : Buffer.concat(audioParts);
  const srt = formatSegmentsToSrt(translatedSegments);
  const savedOut = saveUserFile(db, userId, {
    buffer: combined,
    filename: `dubbed_${targetLang}_${file.filename.replace(/\.[^.]+$/, '')}.${ext}`,
    mimeType: outMime,
    kind: 'dubbing_output',
  });

  db.prepare(`
    UPDATE dubbing_jobs
    SET stage = 'completed', progress = 100, status = 'completed', output_file_id = ?, subtitle_srt = ?, updated_at = ?
    WHERE id = ?
  `).run(savedOut.id, srt, new Date().toISOString(), dubbingJobId);

  db.prepare(`
    UPDATE background_jobs
    SET status = 'completed', progress = 100, result_json = ?, updated_at = ?
    WHERE id = ?
  `).run(JSON.stringify({ dubbingJobId, outputFileId: savedOut.id, downloadUrl: savedOut.downloadUrl }), new Date().toISOString(), jobId);
}

async function translateTranscriptSegments(
  cred: { provider: ProviderId; apiKey: string },
  segments: TranscriptSegment[],
  targetLang: string
): Promise<TranscriptSegment[]> {
  if (cred.provider === 'gemini') {
    const { ai } = createGeminiClients(cred.apiKey);
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Translate these timed dialogue segments naturally into ${targetLang} for voiceover dubbing. Preserve speaker labels, start/end timestamps, and natural spoken cadence.\n\n${JSON.stringify(segments)}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.INTEGER },
              start: { type: Type.NUMBER },
              end: { type: Type.NUMBER },
              speaker: { type: Type.STRING },
              text: { type: Type.STRING },
            },
          },
        },
      },
    });
    const parsed = JSON.parse((response.text || '[]').trim()) as TranscriptSegment[];
    return parsed.length > 0 ? parsed : segments;
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cred.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `Translate each segment's text field into ${targetLang} for spoken dubbing. Return JSON: {"segments": [...]}.`,
        },
        { role: 'user', content: JSON.stringify({ segments }) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Translation failed (${res.status}).`);
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{"segments":[]}') as { segments?: TranscriptSegment[] };
  return parsed.segments && parsed.segments.length > 0 ? parsed.segments : segments;
}
