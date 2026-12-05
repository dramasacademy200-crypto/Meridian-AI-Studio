import { GoogleGenAI, Type } from '@google/genai';
import type { DatabaseSync } from 'node:sqlite';
import { decryptSecret, validateCustomEndpointUrl } from './crypto';
import {
  concatenateWavBuffers,
  estimateWavDurationSeconds,
  inspectAudioBuffer,
  wrapRawPcmAsWav,
  type TranscriptSegment,
} from './audioUtils';
import {
  buildDeliveryPrompt,
  detectSpeechLanguage,
  evaluateTtsCapabilities,
  mapToElevenLabsIsoLanguage,
  resolveEmotionOption,
  type EmotionIntensity,
  type PitchLevel,
} from './ttsCatalog';

export type ProviderId = 'elevenlabs' | 'gemini' | 'openai' | 'custom';

export type FeatureKey =
  | 'tts'
  | 'multi_speaker_tts'
  | 'voice_cloning'
  | 'voice_design'
  | 'voice_remix'
  | 'voice_changer'
  | 'stt'
  | 'dubbing'
  | 'sound_effects'
  | 'music'
  | 'chat'
  | 'voice_agents';

export interface ProviderCapabilities {
  id: ProviderId;
  name: string;
  tagline: string;
  authMethod: string;
  supportsCustomBaseUrl: boolean;
  quotaSupported: boolean;
  features: Record<FeatureKey, boolean>;
  models: {
    tts: Array<{ id: string; label: string; controls: string[]; multiSpeaker?: boolean }>;
    stt: Array<{ id: string; label: string }>;
    chat: Array<{ id: string; label: string }>;
    music: Array<{ id: string; label: string; paidRequired?: boolean }>;
    sound_effects: Array<{ id: string; label: string }>;
    voice_changer: Array<{ id: string; label: string }>;
  };
  outputFormats: string[];
  notes: Record<string, string>;
}

export const PROVIDER_CATALOG: Record<ProviderId, ProviderCapabilities> = {
  elevenlabs: {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    tagline: 'Ultra-realistic speech synthesis, instant/pro voice cloning, voice design, SFX, and dubbing.',
    authMethod: 'xi-api-key header',
    supportsCustomBaseUrl: false,
    quotaSupported: true,
    features: {
      tts: true,
      multi_speaker_tts: true,
      voice_cloning: true,
      voice_design: true,
      voice_remix: true,
      voice_changer: true,
      stt: true,
      dubbing: true,
      sound_effects: true,
      music: false,
      chat: false,
      voice_agents: false,
    },
    models: {
      tts: [
        {
          id: 'eleven_v3',
          label: 'Eleven v3 (Expressive · Urdu, Hindi & 70+ Languages)',
          controls: ['stability', 'similarity', 'expressiveness', 'emotion', 'intensity', 'language'],
          multiSpeaker: true,
        },
        {
          id: 'eleven_multilingual_v2',
          label: 'Eleven Multilingual v2',
          controls: ['stability', 'similarity', 'expressiveness', 'intensity', 'speed', 'speakerBoost', 'language'],
          multiSpeaker: true,
        },
        {
          id: 'eleven_flash_v2_5',
          label: 'Eleven Flash v2.5 (Low Latency)',
          controls: ['stability', 'similarity', 'speed', 'language'],
          multiSpeaker: true,
        },
        {
          id: 'eleven_turbo_v2_5',
          label: 'Eleven Turbo v2.5',
          controls: ['stability', 'similarity', 'speed', 'language'],
          multiSpeaker: true,
        },
      ],
      stt: [{ id: 'scribe_v1', label: 'Scribe v1 (Word Timestamps & Diarization)' }],
      chat: [],
      music: [],
      sound_effects: [{ id: 'eleven_sound_generation', label: 'ElevenLabs Sound Effects v1' }],
      voice_changer: [{ id: 'eleven_english_sts_v2', label: 'Speech-to-Speech v2' }],
    },
    outputFormats: ['mp3', 'wav'],
    notes: {
      voice_cloning: 'Instant Voice Cloning works on Starter+ plans. Professional Voice Cloning requires Creator+ plans.',
      music: 'ElevenLabs does not provide a text-to-music API here; use Gemini Lyria for music generation.',
    },
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    tagline: 'Native Gemini 3.8 TTS, Gemini 4 reasoning & chat, Scribe 3.5 transcription, Live voice agents, and Lyria music.',
    authMethod: 'API key via @google/genai SDK',
    supportsCustomBaseUrl: false,
    quotaSupported: false,
    features: {
      tts: true,
      multi_speaker_tts: true,
      voice_cloning: false,
      voice_design: true,
      voice_remix: false,
      voice_changer: false,
      stt: true,
      dubbing: true,
      sound_effects: false,
      music: true,
      chat: true,
      voice_agents: true,
    },
    models: {
      tts: [
        {
          id: 'gemini-3.8-flash-lite-tts',
          label: 'Gemini 3.8 Flash Lite TTS',
          controls: ['emotion', 'intensity', 'style', 'expressiveness', 'speed', 'pitch', 'language'],
          multiSpeaker: false,
        },
        {
          id: 'gemini-3.8-flash-tts',
          label: 'Gemini 3.8 Flash TTS (Voice Design, Emotion & Dual-Speaker)',
          controls: ['emotion', 'intensity', 'style', 'expressiveness', 'speed', 'pitch', 'language'],
          multiSpeaker: true,
        },
      ],
      stt: [{ id: 'gemini-3.5-transcribe', label: 'Gemini 3.5 Transcribe' }],
      chat: [
        { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Fast & Capable)' },
        { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Advanced Reasoning, Paid Key)' },
        { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Deep Architecture, Paid Key)' },
      ],
      music: [
        { id: 'lyria-3-clip-preview', label: 'Lyria 3 Clip (30s, Paid Key)', paidRequired: true },
        { id: 'lyria-3-pro-preview', label: 'Lyria 3 Pro (Full Track, Paid Key)', paidRequired: true },
      ],
      sound_effects: [],
      voice_changer: [],
    },
    outputFormats: ['wav'],
    notes: {
      voice_cloning: 'Gemini API does not expose audio-sample voice cloning. Connect ElevenLabs for voice cloning, or use Gemini Voice Design to craft personas from text.',
      sound_effects: 'Gemini API does not expose dedicated SFX generation. Connect ElevenLabs for Sound Effects.',
      music: 'Lyria music models require a billing-enabled Gemini API key.',
    },
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    tagline: 'OpenAI GPT-4o Mini TTS, Whisper transcription, GPT-4o chat intelligence, and translation dubbing.',
    authMethod: 'Bearer token',
    supportsCustomBaseUrl: false,
    quotaSupported: false,
    features: {
      tts: true,
      multi_speaker_tts: true,
      voice_cloning: false,
      voice_design: false,
      voice_remix: false,
      voice_changer: false,
      stt: true,
      dubbing: true,
      sound_effects: false,
      music: false,
      chat: true,
      voice_agents: true,
    },
    models: {
      tts: [
        {
          id: 'gpt-4o-mini-tts',
          label: 'GPT-4o Mini TTS',
          controls: ['emotion', 'intensity', 'style', 'expressiveness', 'speed', 'pitch', 'language'],
          multiSpeaker: true,
        },
        { id: 'tts-1', label: 'TTS-1 Standard', controls: ['speed', 'language'], multiSpeaker: true },
        { id: 'tts-1-hd', label: 'TTS-1 HD', controls: ['speed', 'language'], multiSpeaker: true },
      ],
      stt: [
        { id: 'whisper-1', label: 'Whisper v1' },
        { id: 'gpt-4o-transcribe', label: 'GPT-4o Transcribe' },
      ],
      chat: [
        { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
        { id: 'gpt-4o', label: 'GPT-4o' },
      ],
      music: [],
      sound_effects: [],
      voice_changer: [],
    },
    outputFormats: ['mp3', 'wav', 'opus', 'aac', 'flac'],
    notes: {
      voice_cloning: 'OpenAI Audio API does not expose self-serve voice cloning.',
      sound_effects: 'OpenAI does not expose a sound effects API.',
    },
  },
  custom: {
    id: 'custom',
    name: 'Custom OpenAI-Compatible API',
    tagline: 'Connect any HTTPS OpenAI-compatible inference server for speech, transcription, or chat.',
    authMethod: 'Bearer token + HTTPS base URL',
    supportsCustomBaseUrl: true,
    quotaSupported: false,
    features: {
      tts: true,
      multi_speaker_tts: false,
      voice_cloning: false,
      voice_design: false,
      voice_remix: false,
      voice_changer: false,
      stt: true,
      dubbing: false,
      sound_effects: false,
      music: false,
      chat: true,
      voice_agents: false,
    },
    models: {
      tts: [{ id: 'tts-1', label: 'Compatible TTS Endpoint (/v1/audio/speech)', controls: ['speed'] }],
      stt: [{ id: 'whisper-1', label: 'Compatible STT Endpoint (/v1/audio/transcriptions)' }],
      chat: [{ id: 'gpt-4o-mini', label: 'Compatible Chat Endpoint (/v1/chat/completions)' }],
      music: [],
      sound_effects: [],
      voice_changer: [],
    },
    outputFormats: ['mp3', 'wav'],
    notes: {
      security: 'Only public HTTPS endpoints are permitted; local and private network addresses are blocked.',
    },
  },
};

export const GEMINI_PRESET_VOICES = [
  { id: 'Kore', name: 'Kore', gender: 'female', accent: 'American', age: 'adult', style: 'Warm, articulate, balanced narrator', language: 'en-US' },
  { id: 'Puck', name: 'Puck', gender: 'male', accent: 'American', age: 'young_adult', style: 'Bright, energetic, conversational host', language: 'en-US' },
  { id: 'Charon', name: 'Charon', gender: 'male', accent: 'Transatlantic', age: 'mature', style: 'Deep, grounded, documentary gravitas', language: 'en-US' },
  { id: 'Fenrir', name: 'Fenrir', gender: 'male', accent: 'Neutral', age: 'adult', style: 'Crisp, assertive, cinematic trailer tone', language: 'en-US' },
  { id: 'Zephyr', name: 'Zephyr', gender: 'female', accent: 'Neutral', age: 'young_adult', style: 'Clear, empathetic, studio concierge', language: 'en-US' },
  { id: 'Aoede', name: 'Aoede', gender: 'female', accent: 'British', age: 'adult', style: 'Composed, literary, audiobook cadence', language: 'en-GB' },
  { id: 'Leda', name: 'Leda', gender: 'female', accent: 'American', age: 'young_adult', style: 'Expressive, upbeat, product storytelling', language: 'en-US' },
  { id: 'Orus', name: 'Orus', gender: 'male', accent: 'American', age: 'mature', style: 'Steady, authoritative, executive briefing', language: 'en-US' },
];

export const OPENAI_PRESET_VOICES = [
  { id: 'alloy', name: 'Alloy', gender: 'neutral', accent: 'American', age: 'adult', style: 'Balanced, versatile, clear', language: 'en-US' },
  { id: 'ash', name: 'Ash', gender: 'male', accent: 'American', age: 'adult', style: 'Warm, conversational, poised', language: 'en-US' },
  { id: 'ballad', name: 'Ballad', gender: 'male', accent: 'British', age: 'adult', style: 'Melodic, expressive, calm', language: 'en-GB' },
  { id: 'coral', name: 'Coral', gender: 'female', accent: 'American', age: 'young_adult', style: 'Bright, friendly, engaging', language: 'en-US' },
  { id: 'echo', name: 'Echo', gender: 'male', accent: 'American', age: 'adult', style: 'Resonant, clear, steady', language: 'en-US' },
  { id: 'fable', name: 'Fable', gender: 'neutral', accent: 'British', age: 'adult', style: 'Storytelling, theatrical, rich', language: 'en-GB' },
  { id: 'nova', name: 'Nova', gender: 'female', accent: 'American', age: 'young_adult', style: 'Crisp, energetic, modern', language: 'en-US' },
  { id: 'onyx', name: 'Onyx', gender: 'male', accent: 'American', age: 'mature', style: 'Deep, authoritative, composed', language: 'en-US' },
  { id: 'sage', name: 'Sage', gender: 'female', accent: 'Neutral', age: 'mature', style: 'Thoughtful, calm, instructional', language: 'en-US' },
  { id: 'shimmer', name: 'Shimmer', gender: 'female', accent: 'American', age: 'adult', style: 'Soft, reassuring, warm', language: 'en-US' },
];

export interface ResolvedCredential {
  provider: ProviderId;
  apiKey: string;
  baseUrl?: string;
  source: 'byok' | 'server_env';
  connectionId?: string;
}

export function resolveProviderCredential(
  db: DatabaseSync,
  userId: string,
  provider: ProviderId,
  connectionId?: string
): ResolvedCredential | null {
  let row: { id: string; encrypted_key: string; base_url: string | null } | undefined;
  if (connectionId) {
    row = db
      .prepare('SELECT id, encrypted_key, base_url FROM api_connections WHERE id = ? AND user_id = ? AND provider = ? AND status = ?')
      .get(connectionId, userId, provider, 'connected') as typeof row;
  } else {
    row = db
      .prepare(
        'SELECT id, encrypted_key, base_url FROM api_connections WHERE user_id = ? AND provider = ? AND status = ? ORDER BY is_default DESC, updated_at DESC LIMIT 1'
      )
      .get(userId, provider, 'connected') as typeof row;
  }

  if (row) {
    return {
      provider,
      apiKey: decryptSecret(row.encrypted_key),
      baseUrl: row.base_url || undefined,
      source: 'byok',
      connectionId: row.id,
    };
  }

  if (provider === 'gemini' && process.env.GEMINI_API_KEY?.trim()) {
    return {
      provider: 'gemini',
      apiKey: process.env.GEMINI_API_KEY.trim(),
      source: 'server_env',
    };
  }

  return null;
}

export function createGeminiClients(apiKey: string) {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const v1betaAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return { ai, v1betaAi };
}

export async function testProviderConnection(
  provider: ProviderId,
  apiKey: string,
  baseUrl?: string
): Promise<{
  ok: boolean;
  message: string;
  quota?: {
    available: boolean;
    summary: string;
    characterCount?: number;
    characterLimit?: number;
    tier?: string;
  };
}> {
  if (!apiKey || apiKey.trim().length < 8) {
    return { ok: false, message: 'API key appears empty or too short.' };
  }

  if (provider === 'elevenlabs') {
    const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
      headers: { 'xi-api-key': apiKey.trim() },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, message: `ElevenLabs authentication failed (${res.status}): ${text.slice(0, 140) || res.statusText}` };
    }
    const sub = (await res.json()) as {
      tier?: string;
      character_count?: number;
      character_limit?: number;
      can_clone_voices_instantly?: boolean;
    };
    return {
      ok: true,
      message: `Connected to ElevenLabs (${sub.tier || 'active'} plan).`,
      quota: {
        available: typeof sub.character_limit === 'number',
        characterCount: sub.character_count,
        characterLimit: sub.character_limit,
        tier: sub.tier,
        summary:
          typeof sub.character_limit === 'number'
            ? `${(sub.character_count ?? 0).toLocaleString()} / ${sub.character_limit.toLocaleString()} characters used (${sub.tier || 'standard'})`
            : 'Usage information is not available from this provider.',
      },
    };
  }

  if (provider === 'gemini') {
    try {
      const { ai } = createGeminiClients(apiKey.trim());
      await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: 'Reply with OK.',
      });
      return {
        ok: true,
        message: 'Connected to Google Gemini API.',
        quota: {
          available: false,
          summary: 'Usage information is not available from this provider.',
        },
      };
    } catch (err) {
      return {
        ok: false,
        message: `Gemini authentication failed: ${err instanceof Error ? err.message : 'Invalid key'}`,
      };
    }
  }

  if (provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${apiKey.trim()}` },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, message: `OpenAI authentication failed (${res.status}): ${text.slice(0, 140) || res.statusText}` };
    }
    return {
      ok: true,
      message: 'Connected to OpenAI API.',
      quota: {
        available: false,
        summary: 'Usage information is not available from this provider.',
      },
    };
  }

  // Custom OpenAI-compatible
  if (!baseUrl) {
    return { ok: false, message: 'Custom provider requires a valid HTTPS base URL.' };
  }
  const urlCheck = validateCustomEndpointUrl(baseUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return { ok: false, message: urlCheck.error || 'Invalid base URL.' };
  }
  const res = await fetch(`${urlCheck.normalized}/models`, {
    headers: { Authorization: `Bearer ${apiKey.trim()}` },
  });
  if (!res.ok) {
    return { ok: false, message: `Custom endpoint check failed (${res.status} ${res.statusText}).` };
  }
  return {
    ok: true,
    message: `Connected to custom endpoint (${new URL(urlCheck.normalized).host}).`,
    quota: {
      available: false,
      summary: 'Usage information is not available from this provider.',
    },
  };
}

function extractGeminiInlineAudio(
  response: { candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }> }
): { buffer: Buffer; mimeType: string } | null {
  for (const cand of response.candidates || []) {
    for (const part of cand.content?.parts || []) {
      if (part.inlineData?.data) {
        return {
          buffer: Buffer.from(part.inlineData.data, 'base64'),
          mimeType: part.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000',
        };
      }
    }
  }
  return null;
}

async function resolveAudioResponsePayload(
  res: Response,
  hintFormat: string
): Promise<{ buffer: Buffer; mimeType: string; extension: string; durationSec: number | null }> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  if (contentType.includes('application/json')) {
    const payload = (await res.json()) as {
      audio_url?: string;
      url?: string;
      download_url?: string;
      audio_base64?: string;
      audio_base_64?: string;
      mime_type?: string;
    };
    const b64 = payload.audio_base64 || payload.audio_base_64;
    if (b64) {
      return inspectAudioBuffer(Buffer.from(b64, 'base64'), payload.mime_type, hintFormat);
    }
    const remoteUrl = payload.audio_url || payload.download_url || payload.url;
    if (remoteUrl) {
      const check = validateCustomEndpointUrl(remoteUrl);
      if (!check.valid || !check.normalized) {
        throw new Error(`Rejected unsafe audio URL returned by provider: ${check.error || 'invalid URL'}`);
      }
      const mediaRes = await fetch(check.normalized);
      if (!mediaRes.ok) {
        throw new Error(`Failed to retrieve audio from provider URL (${mediaRes.status}).`);
      }
      const mediaBuf = Buffer.from(await mediaRes.arrayBuffer());
      const mediaType = mediaRes.headers.get('content-type') || payload.mime_type;
      return inspectAudioBuffer(mediaBuf, mediaType || undefined, hintFormat);
    }
    throw new Error('Provider returned JSON without audio data or audio URL.');
  }

  const rawBuf = Buffer.from(await res.arrayBuffer());
  return inspectAudioBuffer(rawBuf, contentType || undefined, hintFormat);
}

export async function synthesizeSpeech(params: {
  cred: ResolvedCredential;
  text: string;
  voiceId: string;
  model: string;
  format?: string;
  settings?: {
    stability?: number;
    similarity?: number;
    style?: string | number;
    speakingStyle?: string;
    speed?: number;
    speakerBoost?: boolean;
    emotion?: string;
    emotionIntensity?: EmotionIntensity;
    expressiveness?: number;
    pitch?: PitchLevel;
    language?: string;
  };
  multiSpeaker?: Array<{ speaker: string; voiceId: string; style?: string; text: string }>;
}): Promise<{
  buffer: Buffer;
  mimeType: string;
  extension: string;
  durationSec: number | null;
  detectedLanguage: { code: string; label: string; reason: string };
  warnings: string[];
}> {
  const { cred, text, voiceId, model, settings, multiSpeaker } = params;
  const requestedLang = settings?.language || 'auto';
  const detected = detectSpeechLanguage(text);
  const resolvedLanguage = requestedLang === 'auto' ? detected.code : requestedLang;
  const effectiveEmotion = settings?.emotion || 'neutral';
  const effectiveIntensity: EmotionIntensity = settings?.emotionIntensity || 'medium';
  const speakingStyle = settings?.speakingStyle || (typeof settings?.style === 'string' ? settings.style : '');
  const expressiveness =
    typeof settings?.expressiveness === 'number'
      ? settings.expressiveness
      : typeof settings?.style === 'number'
        ? settings.style
        : undefined;
  const pitch: PitchLevel = settings?.pitch || 'natural';

  const capabilityEval = evaluateTtsCapabilities({
    provider: cred.provider,
    model,
    language: requestedLang,
    resolvedLanguage,
    emotion: effectiveEmotion,
    pitch,
  });

  const deliveryPrompt = buildDeliveryPrompt({
    languageCode: resolvedLanguage,
    emotion: effectiveEmotion,
    intensity: effectiveIntensity,
    speakingStyle,
    speed: settings?.speed,
    expressiveness,
    pitch,
  });

  if (cred.provider === 'gemini') {
    const { v1betaAi } = createGeminiClients(cred.apiKey);

    if (multiSpeaker && multiSpeaker.length >= 2) {
      // Gemini 3.8 Flash TTS supports exactly 2 speakers in multiSpeakerVoiceConfig
      const uniqueSpeakers = Array.from(new Set(multiSpeaker.map((m) => m.speaker))).slice(0, 2);
      const speakerVoiceMap = new Map<string, string>();
      for (const turn of multiSpeaker) {
        if (!speakerVoiceMap.has(turn.speaker)) {
          speakerVoiceMap.set(turn.speaker, turn.voiceId || 'Kore');
        }
      }

      if (uniqueSpeakers.length === 2) {
        const parts = multiSpeaker.map((turn) => ({
          text: `${turn.speaker}: ${turn.text}`,
          speechMetadata: {
            speaker: turn.speaker,
            style: turn.style ? `${deliveryPrompt} Speaker cue: ${turn.style}` : deliveryPrompt,
          },
        }));

        const response = await v1betaAi.models.generateContent({
          model: 'gemini-3.8-flash-tts',
          contents: [{ role: 'user', parts }],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              multiSpeakerVoiceConfig: {
                speakerVoiceConfigs: uniqueSpeakers.map((spk) => ({
                  speaker: spk,
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: speakerVoiceMap.get(spk) || 'Kore' },
                  },
                })),
              },
            },
          },
        });

        const inline = extractGeminiInlineAudio(response as never);
        if (!inline) throw new Error('Gemini TTS returned no audio data.');
        const inspected = inspectAudioBuffer(inline.buffer, inline.mimeType, 'wav');
        return {
          ...inspected,
          detectedLanguage: detected,
          warnings: capabilityEval.warnings,
        };
      }

      // 3+ speakers: synthesize turns individually and stitch WAVs
      const wavParts: Buffer[] = [];
      for (const turn of multiSpeaker) {
        const response = await v1betaAi.models.generateContent({
          model: model === 'gemini-3.8-flash-tts' ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: turn.text,
                  speechMetadata: {
                    style: turn.style ? `${deliveryPrompt} Speaker cue: ${turn.style}` : deliveryPrompt,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: turn.voiceId || 'Kore' } },
            },
          },
        });
        const inline = extractGeminiInlineAudio(response as never);
        if (inline) {
          const normalizedTurn = inspectAudioBuffer(inline.buffer, inline.mimeType, 'wav');
          wavParts.push(normalizedTurn.buffer);
        }
      }
      if (wavParts.length === 0) throw new Error('Gemini multi-speaker synthesis returned no audio.');
      const merged = concatenateWavBuffers(wavParts);
      return {
        buffer: merged,
        mimeType: 'audio/wav',
        extension: 'wav',
        durationSec: estimateWavDurationSeconds(merged),
        detectedLanguage: detected,
        warnings: capabilityEval.warnings,
      };
    }

    const response = await v1betaAi.models.generateContent({
      model: model || 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [{ text, speechMetadata: { style: deliveryPrompt } }],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voiceId || 'Kore' },
          },
        },
      },
    });

    const inline = extractGeminiInlineAudio(response as never);
    if (!inline) throw new Error('Gemini TTS returned no audio data.');
    const inspected = inspectAudioBuffer(inline.buffer, inline.mimeType, 'wav');
    return {
      ...inspected,
      detectedLanguage: detected,
      warnings: capabilityEval.warnings,
    };
  }

  if (cred.provider === 'elevenlabs') {
    const requestedWav = params.format === 'wav' || params.format === 'pcm';
    let outFmt = requestedWav ? 'pcm_24000' : 'mp3_44100_128';
    const chosenModel = model || 'eleven_multilingual_v2';
    const isV3 = chosenModel === 'eleven_v3';
    const emotionObj = resolveEmotionOption(effectiveEmotion);

    // Apply v3 inline audio expression tag only on eleven_v3 where officially supported
    let elevenText = text;
    if (isV3 && emotionObj.elevenV3Tag) {
      elevenText = `${emotionObj.elevenV3Tag} ${text}`;
    }

    const isoLang = mapToElevenLabsIsoLanguage(resolvedLanguage);
    const sendLangCode =
      isoLang && (isV3 || ((chosenModel === 'eleven_turbo_v2_5' || chosenModel === 'eleven_flash_v2_5' || chosenModel === 'eleven_multilingual_v2') && isoLang !== 'ur'))
        ? isoLang
        : undefined;

    const rawStability = settings?.stability ?? 0.5;
    const v3Stability = rawStability < 0.33 ? 0.0 : rawStability < 0.75 ? 0.5 : 1.0;

    const intensityBoost = effectiveIntensity === 'high' ? 0.7 : effectiveIntensity === 'low' ? 0.15 : 0.4;
    const styleExaggeration =
      typeof expressiveness === 'number'
        ? Math.max(0, Math.min(1, expressiveness))
        : emotionObj.id !== 'neutral'
          ? intensityBoost
          : 0;

    const voiceSettings: Record<string, unknown> = isV3
      ? {
          stability: v3Stability,
          similarity_boost: settings?.similarity ?? 0.75,
        }
      : {
          stability: rawStability,
          similarity_boost: settings?.similarity ?? 0.75,
          style: chosenModel === 'eleven_multilingual_v2' ? styleExaggeration : 0,
          use_speaker_boost: settings?.speakerBoost ?? true,
          speed: settings?.speed ?? 1.0,
        };

    const callEleven = (fmt: string) =>
      fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${fmt}`, {
        method: 'POST',
        headers: {
          'xi-api-key': cred.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: elevenText,
          model_id: chosenModel,
          ...(sendLangCode ? { language_code: sendLangCode } : {}),
          voice_settings: voiceSettings,
        }),
      });

    let res = await callEleven(outFmt);
    const extraWarnings = [...capabilityEval.warnings];

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      if (
        res.status === 403 &&
        outFmt === 'pcm_24000' &&
        /output_format|paid_plan_required|tier|subscription/i.test(errBody)
      ) {
        // Fallback transparently to standard MP3 on plans where 24kHz PCM is restricted
        outFmt = 'mp3_44100_128';
        res = await callEleven(outFmt);
        if (res.ok) {
          extraWarnings.push(
            'ElevenLabs returned MP3 (mp3_44100_128) because PCM/WAV output requires a higher plan tier; saved with .mp3 format.'
          );
        } else {
          const fallbackErr = await res.text().catch(() => '');
          throw new Error(`ElevenLabs TTS failed (${res.status}): ${fallbackErr.slice(0, 220)}`);
        }
      } else {
        if (res.status === 401) {
          throw new Error('ElevenLabs authentication failed (401). Please check your API key.');
        }
        if (res.status === 403) {
          throw new Error(`ElevenLabs permission denied (403): ${errBody.slice(0, 180) || 'Verify text_to_speech permission on your key.'}`);
        }
        throw new Error(`ElevenLabs TTS failed (${res.status}): ${errBody.slice(0, 220)}`);
      }
    }

    const hintFormat = outFmt.startsWith('pcm') ? 'pcm' : 'mp3';
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    let inspected: { buffer: Buffer; mimeType: string; extension: string; durationSec: number | null };

    if (outFmt === 'pcm_24000' && !contentType.includes('mpeg') && !contentType.includes('json')) {
      const rawBuf = Buffer.from(await res.arrayBuffer());
      if (rawBuf.length === 0) {
        throw new Error('ElevenLabs returned an empty audio stream.');
      }
      // Check if provider unexpectedly returned RIFF or MP3 bytes despite pcm_24000 query
      if (
        (rawBuf.length >= 44 && rawBuf.toString('ascii', 0, 4) === 'RIFF') ||
        (rawBuf.length >= 3 && rawBuf.toString('ascii', 0, 3) === 'ID3')
      ) {
        inspected = inspectAudioBuffer(rawBuf, contentType || undefined, 'wav');
      } else {
        const wav = wrapPcmAsWav(rawBuf, 24000, 1, 16);
        inspected = {
          buffer: wav,
          mimeType: 'audio/wav',
          extension: 'wav',
          durationSec: estimateWavDurationSeconds(wav),
        };
      }
    } else {
      inspected = await resolveAudioResponsePayload(res, hintFormat);
    }

    return {
      ...inspected,
      detectedLanguage: detected,
      warnings: extraWarnings,
    };
  }

  // OpenAI or Custom Compatible
  const baseUrl = cred.provider === 'custom' && cred.baseUrl ? cred.baseUrl : 'https://api.openai.com/v1';
  const supportedFormats = cred.provider === 'openai' ? ['mp3', 'wav', 'opus', 'aac', 'flac'] : ['mp3', 'wav'];
  const requestedFormat = (params.format || 'mp3').toLowerCase();
  const targetFormat = supportedFormats.includes(requestedFormat) ? requestedFormat : 'mp3';
  const chosenModel = model || 'gpt-4o-mini-tts';

  const res = await fetch(`${baseUrl}/audio/speech`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cred.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: chosenModel,
      input: text,
      voice: voiceId || 'alloy',
      response_format: targetFormat,
      speed: settings?.speed ?? 1.0,
      ...(cred.provider === 'openai' && chosenModel === 'gpt-4o-mini-tts'
        ? { instructions: deliveryPrompt }
        : {}),
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`${cred.provider === 'custom' ? 'Custom' : 'OpenAI'} TTS failed (${res.status}): ${errBody.slice(0, 200)}`);
  }

  const inspected = await resolveAudioResponsePayload(res, targetFormat);
  return {
    ...inspected,
    detectedLanguage: detected,
    warnings: capabilityEval.warnings,
  };
}

export function wrapPcmAsWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  return wrapRawPcmAsWav(pcm, sampleRate, channels, bitsPerSample);
}

export async function transcribeAudio(params: {
  cred: ResolvedCredential;
  audioBuffer: Buffer;
  mimeType: string;
  filename: string;
  model?: string;
  language?: string;
}): Promise<{
  fullText: string;
  detectedLanguage: string;
  segments: TranscriptSegment[];
  speakers: string[];
}> {
  const { cred, audioBuffer, mimeType, filename, model, language } = params;

  if (cred.provider === 'gemini') {
    const { ai } = createGeminiClients(cred.apiKey);
    const response = await ai.models.generateContent({
      model: model || 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'audio/wav',
              data: audioBuffer.toString('base64'),
            },
          },
          {
            text: `Transcribe this audio accurately${language && language !== 'auto' ? ` in language ${language}` : ''}. Identify speakers if multiple speakers are present and return timestamped segments in seconds.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedLanguage: { type: Type.STRING },
            fullText: { type: Type.STRING },
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  start: { type: Type.NUMBER },
                  end: { type: Type.NUMBER },
                  speaker: { type: Type.STRING },
                  text: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim()) as {
      detectedLanguage?: string;
      fullText?: string;
      segments?: Array<{ start?: number; end?: number; speaker?: string; text?: string }>;
    };

    const segments: TranscriptSegment[] = (parsed.segments || []).map((s, idx) => ({
      id: idx + 1,
      start: Number(s.start ?? idx * 4),
      end: Number(s.end ?? idx * 4 + 4),
      speaker: s.speaker || 'Speaker 1',
      text: s.text || '',
    }));

    const fullText = parsed.fullText || segments.map((s) => s.text).join(' ').trim();
    const speakers = Array.from(new Set(segments.map((s) => s.speaker || 'Speaker 1')));
    return {
      fullText,
      detectedLanguage: parsed.detectedLanguage || language || 'en',
      segments: segments.length > 0 ? segments : [{ id: 1, start: 0, end: 5, speaker: 'Speaker 1', text: fullText }],
      speakers,
    };
  }

  if (cred.provider === 'elevenlabs') {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audioBuffer)], { type: mimeType }), filename);
    form.append('model_id', model || 'scribe_v1');
    if (language && language !== 'auto') form.append('language_code', language);
    form.append('diarize', 'true');

    const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
      method: 'POST',
      headers: { 'xi-api-key': cred.apiKey },
      body: form,
    });
    if (!res.ok) {
      const err = await res.text().catch(() => '');
      throw new Error(`ElevenLabs transcription failed (${res.status}): ${err.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      text?: string;
      language_code?: string;
      words?: Array<{ text: string; start: number; end: number; speaker_id?: string }>;
    };

    const segments: TranscriptSegment[] = [];
    if (data.words && data.words.length > 0) {
      let curWords: string[] = [];
      let segStart = data.words[0].start;
      let curSpeaker = data.words[0].speaker_id || 'Speaker 1';
      for (const w of data.words) {
        const spk = w.speaker_id || 'Speaker 1';
        if ((spk !== curSpeaker || curWords.length >= 16) && curWords.length > 0) {
          segments.push({
            id: segments.length + 1,
            start: segStart,
            end: w.start,
            speaker: curSpeaker,
            text: curWords.join(' ').replace(/\s+([.,!?])/g, '$1'),
          });
          curWords = [];
          segStart = w.start;
          curSpeaker = spk;
        }
        curWords.push(w.text);
      }
      if (curWords.length > 0) {
        const last = data.words[data.words.length - 1];
        segments.push({
          id: segments.length + 1,
          start: segStart,
          end: last.end,
          speaker: curSpeaker,
          text: curWords.join(' ').replace(/\s+([.,!?])/g, '$1'),
        });
      }
    }

    const speakers = Array.from(new Set(segments.map((s) => s.speaker || 'Speaker 1')));
    return {
      fullText: data.text || '',
      detectedLanguage: data.language_code || language || 'en',
      segments: segments.length > 0 ? segments : [{ id: 1, start: 0, end: 5, speaker: 'Speaker 1', text: data.text || '' }],
      speakers: speakers.length > 0 ? speakers : ['Speaker 1'],
    };
  }

  // OpenAI or Custom Compatible
  const baseUrl = cred.provider === 'custom' && cred.baseUrl ? cred.baseUrl : 'https://api.openai.com/v1';
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audioBuffer)], { type: mimeType }), filename);
  form.append('model', model || 'whisper-1');
  form.append('response_format', 'verbose_json');
  if (language && language !== 'auto') form.append('language', language);

  const res = await fetch(`${baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cred.apiKey}` },
    body: form,
  });
  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`Transcription failed (${res.status}): ${err.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    text?: string;
    language?: string;
    segments?: Array<{ start: number; end: number; text: string }>;
  };

  const segments: TranscriptSegment[] = (data.segments || []).map((s, idx) => ({
    id: idx + 1,
    start: s.start,
    end: s.end,
    speaker: 'Speaker 1',
    text: s.text.trim(),
  }));

  return {
    fullText: data.text || '',
    detectedLanguage: data.language || language || 'en',
    segments: segments.length > 0 ? segments : [{ id: 1, start: 0, end: 5, speaker: 'Speaker 1', text: data.text || '' }],
    speakers: ['Speaker 1'],
  };
}

export async function generateChatResponse(params: {
  cred: ResolvedCredential;
  model: string;
  systemInstruction: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userMessage: string;
  temperature?: number;
  maxTokens?: number;
}): Promise<{ text: string }> {
  const { cred, model, systemInstruction, history, userMessage, temperature, maxTokens } = params;

  if (cred.provider === 'gemini') {
    const { ai } = createGeminiClients(cred.apiKey);
    const chosenModel = model || 'gemini-4-hydrogen';
    const contents = [
      ...history.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: userMessage }] },
    ];

    const response = await ai.models.generateContent({
      model: chosenModel,
      contents,
      config: {
        systemInstruction: systemInstruction || 'You are Meridian Intelligence, an expert AI audio, voiceover, and creative studio assistant.',
        ...(chosenModel.startsWith('gemini-4') ? {} : { temperature: temperature ?? 0.7, maxOutputTokens: maxTokens ?? 2048 }),
      },
    });
    return { text: response.text || 'No response generated.' };
  }

  // OpenAI or Custom Compatible
  const baseUrl = cred.provider === 'custom' && cred.baseUrl ? cred.baseUrl : 'https://api.openai.com/v1';
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cred.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: model || 'gpt-4o-mini',
      temperature: temperature ?? 0.7,
      max_tokens: maxTokens ?? 2048,
      messages: [
        {
          role: 'system',
          content: systemInstruction || 'You are Meridian Intelligence, an expert AI audio, voiceover, and creative studio assistant.',
        },
        ...history,
        { role: 'user', content: userMessage },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`Chat API error (${res.status}): ${err.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return { text: data.choices?.[0]?.message?.content || 'No response returned.' };
}

export type VoiceSectionCategory = 'cloned' | 'designed' | 'imported' | 'default';

export interface ElevenLabsRemoteVoice {
  id: string;
  provider: 'elevenlabs';
  providerVoiceId: string;
  name: string;
  description: string;
  category: string;
  voiceSection: VoiceSectionCategory;
  language: string;
  accent: string;
  gender: string;
  ageGroup: string;
  style: string;
  previewUrl: string | null;
  cloneType?: string;
}

export interface ElevenLabsAccountVoiceReport {
  connected: boolean;
  canListVoices: boolean;
  canUseInTts: boolean;
  canCloneInstant: boolean;
  canCloneProfessional: boolean;
  tier: string | null;
  error: string | null;
  errorCode: 'unauthorized' | 'missing_voices_read' | 'forbidden' | 'network_error' | null;
  voices: ElevenLabsRemoteVoice[];
}

export function classifyElevenLabsCategory(rawCategory?: string): VoiceSectionCategory {
  const cat = (rawCategory || '').toLowerCase();
  if (cat === 'cloned' || cat === 'professional' || cat === 'instant') return 'cloned';
  if (cat === 'generated' || cat === 'designed') return 'designed';
  if (cat === 'premade' || cat === 'prebuilt') return 'default';
  return 'imported';
}

export async function fetchElevenLabsVoicesAndPermissions(apiKey: string): Promise<ElevenLabsAccountVoiceReport> {
  const report: ElevenLabsAccountVoiceReport = {
    connected: true,
    canListVoices: false,
    canUseInTts: true,
    canCloneInstant: true,
    canCloneProfessional: false,
    tier: null,
    error: null,
    errorCode: null,
    voices: [],
  };

  // 1. Check subscription metadata independently so cloning limits never hide voice listing
  try {
    const subRes = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
      headers: { 'xi-api-key': apiKey },
    });
    if (subRes.ok) {
      const sub = (await subRes.json()) as {
        tier?: string;
        can_clone_voices_instantly?: boolean;
        can_use_instant_voice_cloning?: boolean;
        can_use_professional_voice_cloning?: boolean;
      };
      report.tier = sub.tier || null;
      if (typeof sub.can_use_instant_voice_cloning === 'boolean') {
        report.canCloneInstant = sub.can_use_instant_voice_cloning;
      } else if (typeof sub.can_clone_voices_instantly === 'boolean') {
        report.canCloneInstant = sub.can_clone_voices_instantly;
      } else if (sub.tier === 'free') {
        report.canCloneInstant = false;
      }
      if (typeof sub.can_use_professional_voice_cloning === 'boolean') {
        report.canCloneProfessional = sub.can_use_professional_voice_cloning;
      }
    }
  } catch {
    // Non-fatal: subscription check is advisory; still proceed to list voices via /v2/voices
  }

  // 2. Fetch voices using official GET /v2/voices with pagination
  try {
    const allVoices: ElevenLabsRemoteVoice[] = [];
    let nextPageToken: string | undefined;
    let pageCount = 0;

    do {
      const url = new URL('https://api.elevenlabs.io/v2/voices');
      url.searchParams.set('page_size', '100');
      url.searchParams.set('include_total_count', 'true');
      if (nextPageToken) {
        url.searchParams.set('next_page_token', nextPageToken);
      }

      const res = await fetch(url.toString(), {
        headers: { 'xi-api-key': apiKey },
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        if (res.status === 401) {
          report.errorCode = 'unauthorized';
          report.error = 'ElevenLabs API authentication failed (401). Verify or reconnect your API key in API Connections.';
        } else if (res.status === 403) {
          const isVoicesReadMissing = errBody.toLowerCase().includes('voices_read') || errBody.toLowerCase().includes('permission');
          report.errorCode = isVoicesReadMissing ? 'missing_voices_read' : 'forbidden';
          report.error = isVoicesReadMissing
            ? 'Your ElevenLabs API key is missing the `voices_read` permission (403). Enable Voices Read in ElevenLabs Developers → API Keys.'
            : `ElevenLabs denied voice listing access (403): ${errBody.slice(0, 160)}`;
        } else {
          report.errorCode = 'network_error';
          report.error = `Could not fetch ElevenLabs voices (${res.status}): ${errBody.slice(0, 160)}`;
        }
        return report;
      }

      const payload = (await res.json()) as {
        voices?: Array<{
          voice_id: string;
          name: string;
          category?: string;
          description?: string;
          preview_url?: string;
          labels?: Record<string, string>;
          fine_tuning?: { is_allowed_to_fine_tune?: boolean };
        }>;
        has_more?: boolean;
        next_page_token?: string | null;
      };

      for (const ev of payload.voices || []) {
        const section = classifyElevenLabsCategory(ev.category);
        allVoices.push({
          id: ev.voice_id,
          provider: 'elevenlabs',
          providerVoiceId: ev.voice_id,
          name: ev.name,
          description: ev.description || ev.labels?.description || `${ev.category || 'premade'} ElevenLabs voice`,
          category: ev.category || 'premade',
          voiceSection: section,
          language: ev.labels?.language || 'en',
          accent: ev.labels?.accent || 'Neutral',
          gender: ev.labels?.gender || 'neutral',
          ageGroup: ev.labels?.age || 'adult',
          style: ev.labels?.use_case || ev.category || 'general',
          previewUrl: ev.preview_url || null,
          cloneType: ev.category === 'professional' ? 'professional' : ev.category === 'cloned' ? 'instant' : undefined,
        });
      }

      nextPageToken = payload.has_more && payload.next_page_token ? payload.next_page_token : undefined;
      pageCount++;
    } while (nextPageToken && pageCount < 5);

    report.canListVoices = true;
    report.voices = allVoices;
    return report;
  } catch (err) {
    report.errorCode = 'network_error';
    report.error = err instanceof Error ? `ElevenLabs voice fetch failed: ${err.message}` : 'ElevenLabs voice fetch failed.';
    return report;
  }
}
