import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import multer from 'multer';
import {
  clearSessionCookie,
  createSession,
  rateLimit,
  requireAdmin,
  requireAuth,
  resolveUserFromRequest,
  setSessionCookie,
  type AuthedRequest,
} from './auth';
import {
  applyPronunciationDictionary,
  chunkLongFormText,
  concatenateMp3Buffers,
  concatenateWavBuffers,
  formatSegmentsToSrt,
  formatSegmentsToVtt,
  inspectAudioBuffer,
  parseMultiSpeakerScript,
  sanitizeDownloadFilename,
  type TranscriptSegment,
} from './audioUtils';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  hashToken,
  maskApiKey,
  sanitizeStoragePath,
  validateCustomEndpointUrl,
  verifyDownloadToken,
  verifyPassword,
} from './crypto';
import { getStorageRoot, isServerlessRuntime, logAudit } from './db';
import { enqueueBackgroundJob } from './jobs';
import {
  createGeminiClients,
  fetchElevenLabsVoicesAndPermissions,
  GEMINI_PRESET_VOICES,
  generateChatResponse,
  OPENAI_PRESET_VOICES,
  PROVIDER_CATALOG,
  resolveProviderCredential,
  synthesizeSpeech,
  testProviderConnection,
  transcribeAudio,
  wrapPcmAsWav,
  type ProviderId,
  type VoiceSectionCategory,
} from './providers';
import { TTS_EMOTIONS, TTS_LANGUAGES } from './ttsCatalog';
import {
  deleteOwnedFile,
  getOwnedFile,
  getSignedFileUrl,
  hasStoredFileContent,
  readStoredFileBytes,
  saveUserFile,
} from './storage';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype.startsWith('audio/') ||
      file.mimetype.startsWith('video/') ||
      file.mimetype.startsWith('text/') ||
      file.mimetype === 'application/json' ||
      file.mimetype === 'application/octet-stream';
    if (!ok) {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
      return;
    }
    cb(null, true);
  },
});

export function registerRoutes(app: Express, db: DatabaseSync): void {
  const auth = requireAuth(db);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'meridian-ai', timestamp: new Date().toISOString() });
  });

  // ==========================================
  // AUTHENTICATION
  // ==========================================

  app.post('/api/auth/register', rateLimit(20, 60_000), async (req: Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const name = String(req.body?.name || '').trim();
      const password = String(req.body?.password || '');

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!name || name.length < 2) {
        res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }

      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const userId = crypto.randomUUID();
      const now = new Date().toISOString();
      const passwordHash = await hashPassword(password);

      db.prepare(`
        INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'user', ?, ?)
      `).run(userId, email, name, passwordHash, now, now);

      db.prepare(`
        INSERT INTO user_settings (user_id, theme, language, default_provider, default_model, default_voice_id, audio_format, sample_rate, pronunciation_dict_json, updated_at)
        VALUES (?, 'dark', 'en', 'gemini', 'gemini-3.8-flash-lite-tts', 'Kore', 'wav', 24000, '[]', ?)
      `).run(userId, now);

      const session = createSession(db, userId, req);
      setSessionCookie(req, res, session.rawToken);
      logAudit(db, userId, 'auth.register', 'user', userId, { email }, req.ip || null);

      res.status(201).json({
        user: { id: userId, email, name, role: 'user' },
        sessionToken: session.rawToken,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
    }
  });

  app.post('/api/auth/login', rateLimit(30, 60_000), async (req: Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const user = db
        .prepare('SELECT id, email, name, password_hash, role FROM users WHERE email = ?')
        .get(email) as { id: string; email: string; name: string; password_hash: string; role: 'user' | 'admin' } | undefined;

      if (!user || !(await verifyPassword(password, user.password_hash))) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const session = createSession(db, user.id, req);
      setSessionCookie(req, res, session.rawToken);
      logAudit(db, user.id, 'auth.login', 'session', session.sessionId, {}, req.ip || null);

      res.json({
        user: { id: user.id, email: user.email, name: user.name, role: user.role },
        sessionToken: session.rawToken,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sign-in failed.' });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const resolved = resolveUserFromRequest(db, req);
    if (resolved) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(resolved.sessionId);
      logAudit(db, resolved.user.id, 'auth.logout', 'session', resolved.sessionId, {}, req.ip || null);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const resolved = resolveUserFromRequest(db, req);
    if (!resolved) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    const settings = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(resolved.user.id);
    res.json({ user: resolved.user, settings });
  });

  app.get('/api/auth/session', (req: Request, res: Response) => {
    const resolved = resolveUserFromRequest(db, req);
    if (!resolved) {
      res.json({ authenticated: false, user: null, settings: null });
      return;
    }
    const settings = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(resolved.user.id);
    res.json({ authenticated: true, user: resolved.user, settings });
  });

  app.post('/api/auth/reset-request', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Email is required.' });
      return;
    }
    const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
    if (!user) {
      // Do not leak user existence
      res.json({ ok: true, message: 'If an account matches that email, a password reset code has been issued.' });
      return;
    }
    const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 15).toISOString();
    db.prepare(`
      INSERT INTO password_resets (id, user_id, token_hash, expires_at, used, created_at)
      VALUES (?, ?, ?, ?, 0, ?)
    `).run(crypto.randomUUID(), user.id, hashToken(rawCode), expiresAt, new Date().toISOString());

    res.json({
      ok: true,
      message: 'Password reset token generated. Enter the verification code below to set a new password.',
      // Shown only in single-instance studio mode when no SMTP server is configured
      previewResetCode: process.env.SMTP_HOST ? undefined : rawCode,
    });
  });

  app.post('/api/auth/reset-confirm', rateLimit(15, 60_000), async (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim().toUpperCase();
    const newPassword = String(req.body?.newPassword || '');
    if (!email || !code || newPassword.length < 8) {
      res.status(400).json({ error: 'Valid email, reset code, and new password (8+ characters) are required.' });
      return;
    }
    const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
    if (!user) {
      res.status(400).json({ error: 'Invalid reset code or email.' });
      return;
    }
    const reset = db
      .prepare('SELECT id, expires_at, used FROM password_resets WHERE user_id = ? AND token_hash = ? ORDER BY created_at DESC LIMIT 1')
      .get(user.id, hashToken(code)) as { id: string; expires_at: string; used: number } | undefined;
    if (!reset || reset.used || new Date(reset.expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Reset code is invalid or expired.' });
      return;
    }
    const nextHash = await hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(nextHash, new Date().toISOString(), user.id);
    db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(reset.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
  });

  // ==========================================
  // PROVIDERS & API CONNECTION CENTER (BYOK)
  // ==========================================

  app.get('/api/providers/catalog', auth, (_req: AuthedRequest, res: Response) => {
    res.json({
      providers: Object.values(PROVIDER_CATALOG),
      serverGeminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      languages: TTS_LANGUAGES,
      emotions: TTS_EMOTIONS,
      presetVoices: {
        gemini: GEMINI_PRESET_VOICES,
        openai: OPENAI_PRESET_VOICES,
      },
    });
  });

  app.get('/api/connections', auth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(`
        SELECT id, provider, label, key_hint, base_url, is_default, status, last_tested_at, last_error, quota_json, created_at, updated_at
        FROM api_connections
        WHERE user_id = ?
        ORDER BY is_default DESC, created_at DESC
      `)
      .all(req.user!.id) as Array<{
      id: string;
      provider: ProviderId;
      label: string;
      key_hint: string;
      base_url: string | null;
      is_default: number;
      status: string;
      last_tested_at: string | null;
      last_error: string | null;
      quota_json: string | null;
      created_at: string;
      updated_at: string;
    }>;

    res.json({
      connections: rows.map((r) => ({
        id: r.id,
        provider: r.provider,
        label: r.label,
        keyHint: r.key_hint,
        baseUrl: r.base_url,
        isDefault: Boolean(r.is_default),
        status: r.status,
        lastTestedAt: r.last_tested_at,
        lastError: r.last_error,
        quota: r.quota_json ? JSON.parse(r.quota_json) : null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      serverGeminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.post('/api/connections', auth, rateLimit(20, 60_000), async (req: AuthedRequest, res: Response) => {
    try {
      const provider = String(req.body?.provider || '') as ProviderId;
      const apiKey = String(req.body?.apiKey || '').trim();
      const label = String(req.body?.label || '').trim() || PROVIDER_CATALOG[provider]?.name || 'API Key';
      const baseUrlRaw = req.body?.baseUrl ? String(req.body.baseUrl).trim() : undefined;
      const setDefault = Boolean(req.body?.isDefault);

      if (!PROVIDER_CATALOG[provider]) {
        res.status(400).json({ error: 'Unsupported provider selected.' });
        return;
      }
      if (!apiKey || apiKey.length < 8) {
        res.status(400).json({ error: 'Please enter a valid API key.' });
        return;
      }

      let normalizedBaseUrl: string | null = null;
      if (provider === 'custom') {
        if (!baseUrlRaw) {
          res.status(400).json({ error: 'Custom compatible API requires an HTTPS base URL.' });
          return;
        }
        const check = validateCustomEndpointUrl(baseUrlRaw);
        if (!check.valid || !check.normalized) {
          res.status(400).json({ error: check.error || 'Invalid custom base URL.' });
          return;
        }
        normalizedBaseUrl = check.normalized;
      }

      const testResult = await testProviderConnection(provider, apiKey, normalizedBaseUrl || undefined);
      if (!testResult.ok) {
        res.status(400).json({ error: testResult.message });
        return;
      }

      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const encryptedKey = encryptSecret(apiKey);
      const keyHint = maskApiKey(apiKey);

      if (setDefault) {
        db.prepare('UPDATE api_connections SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
      }

      db.prepare(`
        INSERT INTO api_connections (id, user_id, provider, label, encrypted_key, key_hint, base_url, is_default, status, last_tested_at, last_error, quota_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'connected', ?, NULL, ?, ?, ?)
      `).run(
        id,
        req.user!.id,
        provider,
        label,
        encryptedKey,
        keyHint,
        normalizedBaseUrl,
        setDefault ? 1 : 0,
        now,
        JSON.stringify(testResult.quota || { available: false, summary: 'Usage information is not available from this provider.' }),
        now,
        now
      );

      logAudit(db, req.user!.id, 'connection.created', 'api_connection', id, { provider, label }, req.ip || null);

      res.status(201).json({
        connection: {
          id,
          provider,
          label,
          keyHint,
          baseUrl: normalizedBaseUrl,
          isDefault: setDefault,
          status: 'connected',
          lastTestedAt: now,
          lastError: null,
          quota: testResult.quota || null,
          createdAt: now,
          updatedAt: now,
        },
        message: testResult.message,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save API connection.' });
    }
  });

  app.post('/api/connections/:id/test', auth, rateLimit(20, 60_000), async (req: AuthedRequest, res: Response) => {
    try {
      const row = db
        .prepare('SELECT id, provider, encrypted_key, base_url FROM api_connections WHERE id = ? AND user_id = ?')
        .get(req.params.id, req.user!.id) as { id: string; provider: ProviderId; encrypted_key: string; base_url: string | null } | undefined;

      if (!row) {
        res.status(404).json({ error: 'API connection not found.' });
        return;
      }

      const rawKey = decryptSecret(row.encrypted_key);
      const testResult = await testProviderConnection(row.provider, rawKey, row.base_url || undefined);
      const now = new Date().toISOString();

      db.prepare(`
        UPDATE api_connections
        SET status = ?, last_tested_at = ?, last_error = ?, quota_json = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
      `).run(
        testResult.ok ? 'connected' : 'error',
        now,
        testResult.ok ? null : testResult.message,
        testResult.quota ? JSON.stringify(testResult.quota) : null,
        now,
        row.id,
        req.user!.id
      );

      res.json({
        ok: testResult.ok,
        message: testResult.message,
        quota: testResult.quota || null,
        testedAt: now,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Connection test failed.' });
    }
  });

  app.patch('/api/connections/:id', auth, (req: AuthedRequest, res: Response) => {
    const existing = db
      .prepare('SELECT id FROM api_connections WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'API connection not found.' });
      return;
    }

    const now = new Date().toISOString();
    if (req.body?.isDefault === true) {
      db.prepare('UPDATE api_connections SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
      db.prepare('UPDATE api_connections SET is_default = 1, updated_at = ? WHERE id = ? AND user_id = ?').run(now, req.params.id, req.user!.id);
    }
    if (req.body?.status === 'connected' || req.body?.status === 'disconnected') {
      db.prepare('UPDATE api_connections SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        req.body.status,
        now,
        req.params.id,
        req.user!.id
      );
    }
    if (typeof req.body?.label === 'string' && req.body.label.trim()) {
      db.prepare('UPDATE api_connections SET label = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        req.body.label.trim(),
        now,
        req.params.id,
        req.user!.id
      );
    }
    res.json({ ok: true });
  });

  app.delete('/api/connections/:id', auth, (req: AuthedRequest, res: Response) => {
    const result = db.prepare('DELETE FROM api_connections WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'API connection not found.' });
      return;
    }
    logAudit(db, req.user!.id, 'connection.deleted', 'api_connection', req.params.id, {}, req.ip || null);
    res.json({ ok: true });
  });

  // ==========================================
  // TEXT TO SPEECH STUDIO
  // ==========================================

  app.post('/api/tts/generate', auth, rateLimit(30, 60_000), async (req: AuthedRequest, res: Response) => {
    try {
      const provider = String(req.body?.provider || 'gemini') as ProviderId;
      const model = String(req.body?.model || 'gemini-3.8-flash-lite-tts');
      const voiceId = String(req.body?.voiceId || 'Kore');
      const rawText = String(req.body?.text || '').trim();
      const title = String(req.body?.title || '').trim() || rawText.slice(0, 44) || 'Speech Synthesis';
      const format = String(req.body?.format || 'wav');
      const projectId = req.body?.projectId ? String(req.body.projectId) : null;
      const multiSpeakerMode = Boolean(req.body?.multiSpeakerMode);
      const speakerAssignments = (req.body?.speakerAssignments as Record<string, { voiceId: string; style?: string }> | undefined) || {};
      const settings = (req.body?.settings as Record<string, unknown> | undefined) || {};
      const useDictionary = req.body?.applyDictionary !== false;
      const longForm = Boolean(req.body?.longForm) || rawText.length > 1400;

      if (!rawText) {
        res.status(400).json({ error: 'Please enter text to synthesize.' });
        return;
      }

      const cred = resolveProviderCredential(db, req.user!.id, provider);
      if (!cred) {
        res.status(400).json({
          error: `No active ${PROVIDER_CATALOG[provider]?.name || provider} API key is connected. Add one in the API Connection Center.`,
        });
        return;
      }

      // Verify voice ID belongs to user if referencing a saved custom voice ID
      let resolvedVoiceId = voiceId;
      let resolvedVoiceName =
        GEMINI_PRESET_VOICES.find((v) => v.id === voiceId)?.name ||
        OPENAI_PRESET_VOICES.find((v) => v.id === voiceId)?.name ||
        voiceId;
      const savedVoice = db
        .prepare('SELECT name, provider, provider_voice_id, status FROM voices WHERE (id = ? OR provider_voice_id = ?) AND user_id = ? LIMIT 1')
        .get(voiceId, voiceId, req.user!.id) as { name: string; provider: string; provider_voice_id: string; status: string } | undefined;
      if (savedVoice) {
        if (savedVoice.provider !== provider) {
          res.status(400).json({
            error: `Selected voice belongs to ${savedVoice.provider}. Switch provider to ${savedVoice.provider} or choose a ${provider} voice.`,
          });
          return;
        }
        resolvedVoiceId = savedVoice.provider_voice_id;
        resolvedVoiceName = savedVoice.name || savedVoice.provider_voice_id;
      }

      // Apply user pronunciation dictionary
      let processedText = rawText;
      if (useDictionary) {
        const userSettings = db
          .prepare('SELECT pronunciation_dict_json FROM user_settings WHERE user_id = ?')
          .get(req.user!.id) as { pronunciation_dict_json: string } | undefined;
        if (userSettings?.pronunciation_dict_json) {
          const dict = JSON.parse(userSettings.pronunciation_dict_json) as Array<{ term: string; replacement: string }>;
          processedText = applyPronunciationDictionary(processedText, dict);
        }
      }

      if (longForm && !multiSpeakerMode && !isServerlessRuntime()) {
        const generationId = crypto.randomUUID();
        const now = new Date().toISOString();
        db.prepare(`
          INSERT INTO generations (id, user_id, project_id, type, title, provider, model, voice_id, prompt_text, settings_json, metadata_json, status, created_at)
          VALUES (?, ?, ?, 'tts', ?, ?, ?, ?, ?, ?, ?, 'processing', ?)
        `).run(
          generationId,
          req.user!.id,
          projectId,
          title,
          provider,
          model,
          resolvedVoiceId,
          processedText,
          JSON.stringify(settings),
          JSON.stringify({ voiceName: resolvedVoiceName }),
          now
        );

        const jobId = enqueueBackgroundJob(db, req.user!.id, 'long_form_tts', {
          generationId,
          provider,
          model,
          voiceId: resolvedVoiceId,
          voiceName: resolvedVoiceName,
          text: processedText,
          title,
          projectId,
          format,
          settings,
        });

        res.status(202).json({
          async: true,
          jobId,
          generationId,
          message: 'Long-form synthesis queued as a persistent background job.',
        });
        return;
      }

      let multiSpeakerPayload: Array<{ speaker: string; voiceId: string; style?: string; text: string }> | undefined;
      if (multiSpeakerMode) {
        const turns = parseMultiSpeakerScript(processedText);
        if (turns.length === 0) {
          res.status(400).json({ error: 'Multi-speaker script has no valid dialogue lines (use "Speaker: Dialogue").' });
          return;
        }
        multiSpeakerPayload = turns.map((t) => ({
          speaker: t.speaker,
          text: t.text,
          voiceId: speakerAssignments[t.speaker]?.voiceId || resolvedVoiceId,
          style: speakerAssignments[t.speaker]?.style,
        }));
      }

      const generationId = crypto.randomUUID();
      const now = new Date().toISOString();

      try {
        let out: Awaited<ReturnType<typeof synthesizeSpeech>>;
        if (longForm && !multiSpeakerMode) {
          const chunks = chunkLongFormText(processedText, 1000);
          const chunkBuffers: Buffer[] = [];
          let chunkMime = 'audio/wav';
          let chunkExt = 'wav';
          let detectedLanguage = { code: 'en', label: 'English', reason: 'default' };
          let warnings: string[] = [];

          for (let i = 0; i < chunks.length; i++) {
            const chunkOut = await synthesizeSpeech({
              cred,
              text: chunks[i],
              voiceId: resolvedVoiceId,
              model,
              format,
              settings,
            });
            chunkBuffers.push(chunkOut.buffer);
            chunkMime = chunkOut.mimeType;
            chunkExt = chunkOut.extension;
            if (i === 0) {
              detectedLanguage = chunkOut.detectedLanguage;
              warnings = chunkOut.warnings;
            }
          }

          const merged =
            chunkExt === 'wav'
              ? concatenateWavBuffers(chunkBuffers)
              : chunkExt === 'mp3'
                ? concatenateMp3Buffers(chunkBuffers)
                : Buffer.concat(chunkBuffers);
          const inspectedMerged = inspectAudioBuffer(merged, chunkMime, chunkExt);
          out = {
            ...inspectedMerged,
            detectedLanguage,
            warnings,
          };
        } else {
          out = await synthesizeSpeech({
            cred,
            text: processedText,
            voiceId: resolvedVoiceId,
            model,
            format,
            settings,
            multiSpeaker: multiSpeakerPayload,
          });
        }

        const downloadFilename = sanitizeDownloadFilename(`${title}_${resolvedVoiceName}`, out.extension);
        const savedFile = saveUserFile(db, req.user!.id, {
          buffer: out.buffer,
          filename: downloadFilename,
          mimeType: out.mimeType,
          kind: longForm ? 'tts_long_form' : 'tts',
          projectId,
          durationSec: out.durationSec,
        });

        const finalDurationSec = savedFile.durationSec ?? out.durationSec;
        db.prepare(`
          INSERT INTO generations (id, user_id, project_id, type, title, provider, model, voice_id, prompt_text, settings_json, status, file_id, duration_sec, metadata_json, created_at)
          VALUES (?, ?, ?, 'tts', ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?)
        `).run(
          generationId,
          req.user!.id,
          projectId,
          title,
          provider,
          model,
          resolvedVoiceId,
          processedText,
          JSON.stringify({ ...settings, multiSpeakerMode }),
          savedFile.id,
          finalDurationSec,
          JSON.stringify({
            detectedLanguage: out.detectedLanguage,
            warnings: out.warnings,
            voiceName: resolvedVoiceName,
            extension: out.extension,
            longForm,
          }),
          now
        );

        db.prepare(`
          INSERT INTO usage_records (id, user_id, provider, operation, units, unit_type, created_at)
          VALUES (?, ?, ?, 'tts', ?, 'characters', ?)
        `).run(crypto.randomUUID(), req.user!.id, provider, processedText.length, now);

        res.json({
          async: false,
          detectedLanguage: out.detectedLanguage,
          warnings: out.warnings,
          generation: {
            id: generationId,
            title,
            provider,
            model,
            voiceId: resolvedVoiceId,
            voiceName: resolvedVoiceName,
            status: 'completed',
            fileId: savedFile.id,
            fileAvailable: true,
            filename: savedFile.filename,
            downloadUrl: savedFile.downloadUrl,
            mimeType: savedFile.mimeType,
            sizeBytes: savedFile.sizeBytes,
            durationSec: finalDurationSec,
            createdAt: now,
          },
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Speech synthesis failed.';
        db.prepare(`
          INSERT INTO generations (id, user_id, project_id, type, title, provider, model, voice_id, prompt_text, settings_json, status, error_message, created_at)
          VALUES (?, ?, ?, 'tts', ?, ?, ?, ?, ?, ?, 'failed', ?, ?)
        `).run(generationId, req.user!.id, projectId, title, provider, model, resolvedVoiceId, processedText, JSON.stringify(settings), errMsg, now);
        res.status(502).json({ error: errMsg });
      }
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'TTS request failed.' });
    }
  });

  // ==========================================
  // VOICES, CLONING, DESIGN, REMIX & LIBRARY
  // ==========================================

  app.get('/api/voices', auth, async (req: AuthedRequest, res: Response) => {
    try {
      const savedRows = db
        .prepare('SELECT * FROM voices WHERE user_id = ? ORDER BY is_favorite DESC, created_at DESC')
        .all(req.user!.id) as Array<Record<string, unknown>>;

      const localVoices = savedRows.map((v) => {
        const rawCat = String(v.category || '').toLowerCase();
        const rawClone = String(v.clone_type || '').toLowerCase();
        const voiceSection: VoiceSectionCategory =
          rawCat === 'designed' || rawClone === 'designed' || rawClone === 'persona_preset'
            ? 'designed'
            : rawCat === 'imported'
              ? 'imported'
              : 'cloned';

        return {
          id: String(v.id),
          provider: String(v.provider) as ProviderId,
          providerVoiceId: String(v.provider_voice_id),
          name: String(v.name),
          description: String(v.description || ''),
          category: String(v.category || 'cloned'),
          voiceSection: voiceSection as VoiceSectionCategory,
          language: String(v.language || 'en'),
          accent: String(v.accent || 'Neutral'),
          gender: String(v.gender || 'neutral'),
          ageGroup: String(v.age_group || 'adult'),
          style: String(v.style || 'cloned'),
          cloneType: v.clone_type ? String(v.clone_type) : undefined,
          consentVerified: Boolean(v.consent_verified),
          isFavorite: Boolean(v.is_favorite),
          isLocalRecord: true,
          status: String(v.status || 'ready'),
          previewUrl: v.preview_file_id ? getSignedFileUrl(String(v.preview_file_id), req.user!.id) : null,
          createdAt: String(v.created_at),
        };
      });

      const localByProviderVoiceId = new Map<string, (typeof localVoices)[number]>();
      for (const lv of localVoices) {
        localByProviderVoiceId.set(`${lv.provider}:${lv.providerVoiceId}`, lv);
      }

      // Fetch ALL existing ElevenLabs account voices via paginated /v2/voices, independent of cloning plan limits
      const elevenCred = resolveProviderCredential(db, req.user!.id, 'elevenlabs');
      let elevenLabsStatus = {
        connected: false,
        canListVoices: false,
        canUseInTts: false,
        canCloneInstant: false,
        canCloneProfessional: false,
        tier: null as string | null,
        error: null as string | null,
        errorCode: null as 'unauthorized' | 'missing_voices_read' | 'forbidden' | 'network_error' | null,
      };

      const remoteMyVoices: typeof localVoices = [];
      const remoteDefaultElevenVoices: Array<Record<string, unknown>> = [];

      if (elevenCred) {
        const report = await fetchElevenLabsVoicesAndPermissions(elevenCred.apiKey);
        elevenLabsStatus = {
          connected: true,
          canListVoices: report.canListVoices,
          canUseInTts: report.canUseInTts,
          canCloneInstant: report.canCloneInstant,
          canCloneProfessional: report.canCloneProfessional,
          tier: report.tier,
          error: report.error,
          errorCode: report.errorCode,
        };

        for (const ev of report.voices) {
          const key = `elevenlabs:${ev.providerVoiceId}`;
          const existingLocal = localByProviderVoiceId.get(key);
          if (existingLocal) {
            // Preserve local record & metadata; backfill previewUrl or cloneType if missing
            if (!existingLocal.previewUrl && ev.previewUrl) {
              existingLocal.previewUrl = ev.previewUrl;
            }
            if (!existingLocal.cloneType && ev.cloneType) {
              existingLocal.cloneType = ev.cloneType;
            }
            continue;
          }

          if (ev.voiceSection === 'default') {
            remoteDefaultElevenVoices.push({
              ...ev,
              isLocalRecord: false,
            });
          } else {
            remoteMyVoices.push({
              ...ev,
              cloneType: ev.cloneType || undefined,
              consentVerified: true,
              isFavorite: false,
              isLocalRecord: false,
              status: 'ready',
              createdAt: '',
            });
          }
        }
      }

      const myVoices = [...localVoices, ...remoteMyVoices];

      const defaultVoices = [
        ...GEMINI_PRESET_VOICES.map((v) => ({
          id: v.id,
          provider: 'gemini' as ProviderId,
          providerVoiceId: v.id,
          name: v.name,
          description: v.style,
          category: 'prebuilt',
          voiceSection: 'default' as VoiceSectionCategory,
          language: v.language,
          accent: v.accent,
          gender: v.gender,
          ageGroup: v.age,
          style: v.style,
          isLocalRecord: false,
          previewUrl: null,
        })),
        ...OPENAI_PRESET_VOICES.map((v) => ({
          id: v.id,
          provider: 'openai' as ProviderId,
          providerVoiceId: v.id,
          name: v.name,
          description: v.style,
          category: 'prebuilt',
          voiceSection: 'default' as VoiceSectionCategory,
          language: v.language,
          accent: v.accent,
          gender: v.gender,
          ageGroup: v.age,
          style: v.style,
          isLocalRecord: false,
          previewUrl: null,
        })),
        ...remoteDefaultElevenVoices,
      ];

      const sections = {
        cloned: myVoices.filter((v) => v.voiceSection === 'cloned'),
        designed: myVoices.filter((v) => v.voiceSection === 'designed'),
        imported: myVoices.filter((v) => v.voiceSection === 'imported'),
        default: defaultVoices,
      };

      res.json({
        myVoices,
        libraryVoices: defaultVoices,
        sections,
        elevenLabsStatus,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load voices.' });
    }
  });

  app.post('/api/voices/clone', auth, upload.array('files', 5), async (req: AuthedRequest, res: Response) => {
    try {
      const name = String(req.body?.name || '').trim();
      const description = String(req.body?.description || '').trim();
      const language = String(req.body?.language || 'en');
      const accent = String(req.body?.accent || 'Neutral');
      const cloneType = String(req.body?.cloneType || 'instant');
      const consentVerified = req.body?.consentVerified === 'true' || req.body?.consentVerified === true;
      const files = (req.files as Express.Multer.File[]) || [];

      if (!name) {
        res.status(400).json({ error: 'Voice name is required.' });
        return;
      }
      if (!consentVerified) {
        res.status(400).json({ error: 'Explicit voice ownership or authorization consent confirmation is required.' });
        return;
      }
      if (files.length === 0) {
        res.status(400).json({ error: 'Upload or record at least one clean audio sample (WAV/MP3/WebM).' });
        return;
      }

      const elevenCred = resolveProviderCredential(db, req.user!.id, 'elevenlabs');
      if (!elevenCred) {
        res.status(400).json({
          error: 'Audio-sample Voice Cloning requires a connected ElevenLabs API key. Connect ElevenLabs in API Connections.',
        });
        return;
      }

      const form = new FormData();
      form.append('name', name);
      if (description) form.append('description', description);
      form.append('labels', JSON.stringify({ language, accent, clone_type: cloneType }));
      for (const f of files) {
        form.append('files', new Blob([new Uint8Array(f.buffer)], { type: f.mimetype }), f.originalname || 'sample.wav');
      }

      const elevenRes = await fetch('https://api.elevenlabs.io/v1/voices/add', {
        method: 'POST',
        headers: { 'xi-api-key': elevenCred.apiKey },
        body: form,
      });

      if (!elevenRes.ok) {
        const errBody = await elevenRes.text().catch(() => '');
        const lower = errBody.toLowerCase();
        if (elevenRes.status === 401) {
          res.status(401).json({
            error: 'ElevenLabs authentication failed (401). Verify your API key in API Connections.',
            errorCode: 'unauthorized',
          });
          return;
        }
        if (
          lower.includes('paid_plan_required') ||
          lower.includes('can_use_instant_voice_cloning') ||
          lower.includes('subscription') ||
          elevenRes.status === 402
        ) {
          res.status(elevenRes.status === 402 ? 402 : 403).json({
            error:
              'Creating new voice clones requires a paid ElevenLabs plan (paid_plan_required). Your previously cloned voices remain preserved and usable in TTS.',
            errorCode: 'paid_plan_required',
          });
          return;
        }
        if (elevenRes.status === 403) {
          res.status(403).json({
            error: `ElevenLabs denied new voice creation (403): ${errBody.slice(0, 200) || 'Verify voices_write permission on your key.'}`,
            errorCode: 'forbidden',
          });
          return;
        }
        res.status(elevenRes.status).json({ error: `ElevenLabs cloning failed: ${errBody.slice(0, 220)}`, errorCode: 'provider_error' });
        return;
      }

      const data = (await elevenRes.json()) as { voice_id: string };
      const previewSaved = saveUserFile(db, req.user!.id, {
        buffer: files[0].buffer,
        filename: files[0].originalname || 'clone_sample.wav',
        mimeType: files[0].mimetype,
        kind: 'voice_sample',
      });

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO voices (id, user_id, provider, provider_voice_id, name, description, category, language, accent, gender, age_group, style, clone_type, preview_file_id, consent_verified, is_favorite, status, metadata_json, created_at, updated_at)
        VALUES (?, ?, 'elevenlabs', ?, ?, ?, 'cloned', ?, ?, 'neutral', 'adult', 'cloned', ?, ?, 1, 0, 'ready', '{}', ?, ?)
      `).run(id, req.user!.id, data.voice_id, name, description, language, accent, cloneType, previewSaved.id, now, now);

      logAudit(db, req.user!.id, 'voice.cloned', 'voice', id, { provider: 'elevenlabs', providerVoiceId: data.voice_id }, req.ip || null);

      res.status(201).json({
        voice: {
          id,
          provider: 'elevenlabs',
          providerVoiceId: data.voice_id,
          name,
          description,
          category: 'cloned',
          language,
          accent,
          cloneType,
          consentVerified: true,
          status: 'ready',
          previewUrl: previewSaved.downloadUrl,
          createdAt: now,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Voice cloning failed.' });
    }
  });

  app.post('/api/voices/design', auth, rateLimit(20, 60_000), async (req: AuthedRequest, res: Response) => {
    try {
      const provider = String(req.body?.provider || 'gemini') as ProviderId;
      const prompt = String(req.body?.prompt || '').trim();
      const previewText = String(req.body?.previewText || 'Welcome to Meridian Studio. Every cadence and breath shapes the story.').trim();
      const name = String(req.body?.name || '').trim() || 'Designed Persona';
      const saveVoice = Boolean(req.body?.saveVoice);
      const baseVoiceId = String(req.body?.baseVoiceId || 'Kore');
      const language = String(req.body?.language || 'en-US');
      const accent = String(req.body?.accent || 'Neutral');
      const gender = String(req.body?.gender || 'neutral');
      const ageGroup = String(req.body?.ageGroup || 'adult');
      const style = String(req.body?.style || 'conversational');

      if (!prompt || prompt.length < 10) {
        res.status(400).json({ error: 'Provide a descriptive voice persona prompt (at least 10 characters).' });
        return;
      }

      const cred = resolveProviderCredential(db, req.user!.id, provider);
      if (!cred) {
        res.status(400).json({ error: `Connect a ${provider} API key first.` });
        return;
      }

      if (provider === 'elevenlabs') {
        const r = await fetch('https://api.elevenlabs.io/v1/text-to-voice/create-previews', {
          method: 'POST',
          headers: {
            'xi-api-key': cred.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            voice_description: prompt,
            text: previewText.length >= 100 ? previewText : `${previewText} Meridian AI crafts crystal clear voices with nuanced pacing and presence.`,
          }),
        });
        if (!r.ok) {
          const errText = await r.text().catch(() => '');
          res.status(r.status).json({ error: `ElevenLabs Voice Design failed: ${errText.slice(0, 220)}` });
          return;
        }
        const payload = (await r.json()) as {
          previews?: Array<{ generated_voice_id: string; audio_base_64: string; media_type?: string }>;
        };
        const first = payload.previews?.[0];
        if (!first) {
          res.status(502).json({ error: 'No voice preview returned by ElevenLabs.' });
          return;
        }
        const buf = Buffer.from(first.audio_base_64, 'base64');
        const savedPreview = saveUserFile(db, req.user!.id, {
          buffer: buf,
          filename: `designed_${Date.now()}.mp3`,
          mimeType: first.media_type || 'audio/mpeg',
          kind: 'voice_design',
        });

        let savedVoiceRecord = null;
        if (saveVoice) {
          const createRes = await fetch('https://api.elevenlabs.io/v1/text-to-voice/create-voice-from-preview', {
            method: 'POST',
            headers: {
              'xi-api-key': cred.apiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              voice_name: name,
              voice_description: prompt,
              generated_voice_id: first.generated_voice_id,
            }),
          });
          if (createRes.ok) {
            const created = (await createRes.json()) as { voice_id: string };
            const vid = crypto.randomUUID();
            const now = new Date().toISOString();
            db.prepare(`
              INSERT INTO voices (id, user_id, provider, provider_voice_id, name, description, category, language, accent, gender, age_group, style, clone_type, preview_file_id, consent_verified, is_favorite, status, metadata_json, created_at, updated_at)
              VALUES (?, ?, 'elevenlabs', ?, ?, ?, 'designed', ?, ?, ?, ?, ?, 'designed', ?, 1, 0, 'ready', ?, ?, ?)
            `).run(vid, req.user!.id, created.voice_id, name, prompt, language, accent, gender, ageGroup, style, savedPreview.id, JSON.stringify({ prompt }), now, now);
            savedVoiceRecord = { id: vid, providerVoiceId: created.voice_id, name };
          }
        }

        res.json({
          previewUrl: savedPreview.downloadUrl,
          generatedVoiceId: first.generated_voice_id,
          savedVoice: savedVoiceRecord,
        });
        return;
      }

      if (provider !== 'gemini') {
        res.status(400).json({ error: `${PROVIDER_CATALOG[provider]?.name || provider} does not support text-prompted Voice Design.` });
        return;
      }

      // Gemini Voice Design with gemini-3.8-flash-tts
      const out = await synthesizeSpeech({
        cred,
        text: previewText,
        voiceId: baseVoiceId,
        model: 'gemini-3.8-flash-tts',
        settings: { style: prompt, language },
      });

      const savedPreview = saveUserFile(db, req.user!.id, {
        buffer: out.buffer,
        filename: `gemini_design_${Date.now()}.wav`,
        mimeType: out.mimeType,
        kind: 'voice_design',
        durationSec: out.durationSec,
      });

      let savedVoiceRecord = null;
      if (saveVoice) {
        const vid = crypto.randomUUID();
        const now = new Date().toISOString();
        db.prepare(`
          INSERT INTO voices (id, user_id, provider, provider_voice_id, name, description, category, language, accent, gender, age_group, style, clone_type, preview_file_id, consent_verified, is_favorite, status, metadata_json, created_at, updated_at)
          VALUES (?, ?, 'gemini', ?, ?, ?, 'designed', ?, ?, ?, ?, ?, 'persona_preset', ?, 1, 0, 'ready', ?, ?, ?)
        `).run(vid, req.user!.id, baseVoiceId, name, prompt, language, accent, gender, ageGroup, style, savedPreview.id, JSON.stringify({ prompt, baseVoiceId }), now, now);
        savedVoiceRecord = { id: vid, providerVoiceId: baseVoiceId, name };
      }

      res.json({
        previewUrl: savedPreview.downloadUrl,
        savedVoice: savedVoiceRecord,
        note: 'Gemini Voice Design applies persona direction over the selected base voice without altering external voice IDs.',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Voice Design failed.' });
    }
  });

  app.post('/api/voices/remix', auth, async (req: AuthedRequest, res: Response) => {
    try {
      const sourceVoiceName = String(req.body?.sourceVoiceName || '').trim();
      const variationPrompt = String(req.body?.variationPrompt || '').trim();
      const newVoiceName = String(req.body?.newVoiceName || '').trim() || `${sourceVoiceName || 'Voice'} Remix`;
      const previewText = String(req.body?.previewText || 'Testing the remixed vocal timbre inside Meridian Audio Studio with balanced pacing and clear enunciation.').trim();

      const elevenCred = resolveProviderCredential(db, req.user!.id, 'elevenlabs');
      if (!elevenCred) {
        res.status(400).json({
          error: 'Voice Remix requires ElevenLabs to generate a separate voice variation without modifying the original voice ID.',
        });
        return;
      }

      const r = await fetch('https://api.elevenlabs.io/v1/text-to-voice/create-previews', {
        method: 'POST',
        headers: {
          'xi-api-key': elevenCred.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          voice_description: `Variation inspired by ${sourceVoiceName || 'existing voice'}: ${variationPrompt}`,
          text: previewText.length >= 100 ? previewText : `${previewText} Notice the refined warmth, diction, and subtle modulation across sentences.`,
        }),
      });
      if (!r.ok) {
        const err = await r.text().catch(() => '');
        res.status(r.status).json({ error: `Voice Remix failed: ${err.slice(0, 200)}` });
        return;
      }
      const payload = (await r.json()) as {
        previews?: Array<{ generated_voice_id: string; audio_base_64: string; media_type?: string }>;
      };
      const first = payload.previews?.[0];
      if (!first) {
        res.status(502).json({ error: 'No remix preview returned.' });
        return;
      }

      const saved = saveUserFile(db, req.user!.id, {
        buffer: Buffer.from(first.audio_base_64, 'base64'),
        filename: `remix_${Date.now()}.mp3`,
        mimeType: first.media_type || 'audio/mpeg',
        kind: 'voice_remix',
      });

      res.json({
        previewUrl: saved.downloadUrl,
        newVoiceName,
        generatedVoiceId: first.generated_voice_id,
        notice: 'Created as an independent remix variation; your original saved voice ID remains unchanged.',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Voice Remix failed.' });
    }
  });

  app.patch('/api/voices/:id', auth, (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT id FROM voices WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'Voice not found.' });
      return;
    }
    const now = new Date().toISOString();
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      db.prepare('UPDATE voices SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        req.body.name.trim(),
        now,
        req.params.id,
        req.user!.id
      );
    }
    if (typeof req.body?.description === 'string') {
      db.prepare('UPDATE voices SET description = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        req.body.description.trim(),
        now,
        req.params.id,
        req.user!.id
      );
    }
    if (typeof req.body?.isFavorite === 'boolean') {
      db.prepare('UPDATE voices SET is_favorite = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        req.body.isFavorite ? 1 : 0,
        now,
        req.params.id,
        req.user!.id
      );
    }
    res.json({ ok: true });
  });

  app.delete('/api/voices/:id', auth, (req: AuthedRequest, res: Response) => {
    const result = db.prepare('DELETE FROM voices WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Voice not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ==========================================
  // VOICE CHANGER (SPEECH-TO-SPEECH)
  // ==========================================

  app.post('/api/voice-changer', auth, upload.single('audio'), async (req: AuthedRequest, res: Response) => {
    try {
      const targetVoiceId = String(req.body?.targetVoiceId || '').trim();
      const modelId = String(req.body?.modelId || 'eleven_english_sts_v2');
      const stability = Number(req.body?.stability ?? 0.5);
      const similarity = Number(req.body?.similarity ?? 0.75);
      const removeNoise = req.body?.removeBackgroundNoise === 'true';

      if (!req.file) {
        res.status(400).json({ error: 'Source audio recording or file is required.' });
        return;
      }
      if (!targetVoiceId) {
        res.status(400).json({ error: 'Select a target voice.' });
        return;
      }

      const elevenCred = resolveProviderCredential(db, req.user!.id, 'elevenlabs');
      if (!elevenCred) {
        res.status(400).json({
          error: 'Speech-to-Speech Voice Conversion requires a connected ElevenLabs API key.',
        });
        return;
      }

      let resolvedVoiceId = targetVoiceId;
      const savedVoice = db
        .prepare('SELECT provider_voice_id FROM voices WHERE id = ? AND user_id = ? AND provider = ?')
        .get(targetVoiceId, req.user!.id, 'elevenlabs') as { provider_voice_id: string } | undefined;
      if (savedVoice) resolvedVoiceId = savedVoice.provider_voice_id;

      const sourceSaved = saveUserFile(db, req.user!.id, {
        buffer: req.file.buffer,
        filename: req.file.originalname || 'source_audio.wav',
        mimeType: req.file.mimetype,
        kind: 'voice_changer_source',
      });

      const form = new FormData();
      form.append('audio', new Blob([new Uint8Array(req.file.buffer)], { type: req.file.mimetype }), req.file.originalname || 'source.wav');
      form.append('model_id', modelId);
      form.append('voice_settings', JSON.stringify({ stability, similarity_boost: similarity }));
      if (removeNoise) form.append('remove_background_noise', 'true');

      const elevenRes = await fetch(`https://api.elevenlabs.io/v1/speech-to-speech/${encodeURIComponent(resolvedVoiceId)}`, {
        method: 'POST',
        headers: { 'xi-api-key': elevenCred.apiKey },
        body: form,
      });

      if (!elevenRes.ok) {
        const errText = await elevenRes.text().catch(() => '');
        res.status(elevenRes.status).json({ error: `Voice conversion failed: ${errText.slice(0, 220)}` });
        return;
      }

      const outBuf = Buffer.from(await elevenRes.arrayBuffer());
      const outSaved = saveUserFile(db, req.user!.id, {
        buffer: outBuf,
        filename: `converted_${Date.now()}.mp3`,
        mimeType: 'audio/mpeg',
        kind: 'voice_changer_output',
      });

      const genId = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO generations (id, user_id, type, title, provider, model, voice_id, prompt_text, settings_json, status, file_id, created_at)
        VALUES (?, ?, 'voice_changer', ?, 'elevenlabs', ?, ?, '', ?, 'completed', ?, ?)
      `).run(genId, req.user!.id, `Voice Conversion (${req.file.originalname})`, modelId, resolvedVoiceId, JSON.stringify({ stability, similarity, removeNoise }), outSaved.id, now);

      res.json({
        sourceUrl: sourceSaved.downloadUrl,
        outputUrl: outSaved.downloadUrl,
        generationId: genId,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Voice conversion failed.' });
    }
  });

  // ==========================================
  // SPEECH TO TEXT (TRANSCRIPTION)
  // ==========================================

  app.post('/api/stt/transcribe', auth, upload.single('media'), async (req: AuthedRequest, res: Response) => {
    try {
      const provider = String(req.body?.provider || 'gemini') as ProviderId;
      const model = String(req.body?.model || '');
      const language = String(req.body?.language || 'auto');

      if (!req.file) {
        res.status(400).json({ error: 'Audio or video file is required for transcription.' });
        return;
      }

      const cred = resolveProviderCredential(db, req.user!.id, provider);
      if (!cred) {
        res.status(400).json({ error: `Connect a ${provider} API key first.` });
        return;
      }

      const sourceSaved = saveUserFile(db, req.user!.id, {
        buffer: req.file.buffer,
        filename: req.file.originalname || 'recording.wav',
        mimeType: req.file.mimetype,
        kind: 'stt_source',
      });

      const result = await transcribeAudio({
        cred,
        audioBuffer: req.file.buffer,
        mimeType: req.file.mimetype,
        filename: req.file.originalname || 'recording.wav',
        model: model || undefined,
        language,
      });

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO transcriptions (id, user_id, source_file_id, provider, model, language, detected_language, full_text, segments_json, words_json, speakers_json, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, 'completed', ?)
      `).run(
        id,
        req.user!.id,
        sourceSaved.id,
        provider,
        model || (provider === 'gemini' ? 'gemini-3.5-transcribe' : provider === 'elevenlabs' ? 'scribe_v1' : 'whisper-1'),
        language,
        result.detectedLanguage,
        result.fullText,
        JSON.stringify(result.segments),
        JSON.stringify(result.speakers),
        now
      );

      res.json({
        transcription: {
          id,
          sourceUrl: sourceSaved.downloadUrl,
          provider,
          language,
          detectedLanguage: result.detectedLanguage,
          fullText: result.fullText,
          segments: result.segments,
          speakers: result.speakers,
          srt: formatSegmentsToSrt(result.segments),
          vtt: formatSegmentsToVtt(result.segments),
          createdAt: now,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Transcription failed.' });
    }
  });

  app.get('/api/transcriptions', auth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM transcriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      transcriptions: rows.map((r) => {
        const segments = JSON.parse(String(r.segments_json || '[]')) as TranscriptSegment[];
        return {
          id: r.id,
          sourceUrl: r.source_file_id ? getSignedFileUrl(String(r.source_file_id), req.user!.id) : null,
          provider: r.provider,
          model: r.model,
          language: r.language,
          detectedLanguage: r.detected_language,
          fullText: r.full_text,
          segments,
          speakers: JSON.parse(String(r.speakers_json || '[]')),
          srt: formatSegmentsToSrt(segments),
          vtt: formatSegmentsToVtt(segments),
          status: r.status,
          createdAt: r.created_at,
        };
      }),
    });
  });

  app.patch('/api/transcriptions/:id', auth, (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT id FROM transcriptions WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'Transcription not found.' });
      return;
    }
    if (typeof req.body?.fullText === 'string') {
      db.prepare('UPDATE transcriptions SET full_text = ? WHERE id = ? AND user_id = ?').run(req.body.fullText, req.params.id, req.user!.id);
    }
    if (Array.isArray(req.body?.segments)) {
      db.prepare('UPDATE transcriptions SET segments_json = ? WHERE id = ? AND user_id = ?').run(
        JSON.stringify(req.body.segments),
        req.params.id,
        req.user!.id
      );
    }
    res.json({ ok: true });
  });

  app.delete('/api/transcriptions/:id', auth, (req: AuthedRequest, res: Response) => {
    const r = db.prepare('DELETE FROM transcriptions WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    if (r.changes === 0) {
      res.status(404).json({ error: 'Transcription not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ==========================================
  // AI DUBBING STUDIO
  // ==========================================

  app.post('/api/dubbing', auth, upload.single('media'), (req: AuthedRequest, res: Response) => {
    try {
      const provider = String(req.body?.provider || 'gemini') as ProviderId;
      const sourceLang = String(req.body?.sourceLang || 'auto');
      const targetLang = String(req.body?.targetLang || 'es');
      const targetVoiceId = String(req.body?.targetVoiceId || 'Kore');

      if (!req.file) {
        res.status(400).json({ error: 'Upload a video or audio file to dub.' });
        return;
      }

      const cred = resolveProviderCredential(db, req.user!.id, provider);
      if (!cred) {
        res.status(400).json({ error: `Connect a ${provider} API key first.` });
        return;
      }

      const sourceSaved = saveUserFile(db, req.user!.id, {
        buffer: req.file.buffer,
        filename: req.file.originalname || 'source_media.mp4',
        mimeType: req.file.mimetype,
        kind: 'dubbing_source',
      });

      const dubbingJobId = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO dubbing_jobs (id, user_id, source_file_id, provider, source_lang, target_lang, stage, progress, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'queued', 0, 'queued', ?, ?)
      `).run(dubbingJobId, req.user!.id, sourceSaved.id, provider, sourceLang, targetLang, now, now);

      const jobId = enqueueBackgroundJob(db, req.user!.id, 'dubbing', {
        dubbingJobId,
        provider,
        sourceFileId: sourceSaved.id,
        sourceLang,
        targetLang,
        targetVoiceId,
      });

      res.status(202).json({
        dubbingJobId,
        backgroundJobId: jobId,
        message: 'Dubbing workflow queued. Stages run persistently in the background.',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start dubbing job.' });
    }
  });

  app.get('/api/dubbing', auth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM dubbing_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      jobs: rows.map((r) => ({
        id: r.id,
        provider: r.provider,
        sourceLang: r.source_lang,
        targetLang: r.target_lang,
        stage: r.stage,
        progress: r.progress,
        status: r.status,
        originalTranscript: r.original_transcript,
        translatedSegments: JSON.parse(String(r.translated_segments_json || '[]')),
        speakerMap: JSON.parse(String(r.speaker_map_json || '{}')),
        sourceUrl: r.source_file_id ? getSignedFileUrl(String(r.source_file_id), req.user!.id) : null,
        outputUrl: r.output_file_id ? getSignedFileUrl(String(r.output_file_id), req.user!.id) : null,
        subtitleSrt: r.subtitle_srt,
        errorMessage: r.error_message,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    });
  });

  app.post('/api/dubbing/:id/resynthesize', auth, async (req: AuthedRequest, res: Response) => {
    try {
      const row = db
        .prepare('SELECT * FROM dubbing_jobs WHERE id = ? AND user_id = ?')
        .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
      if (!row) {
        res.status(404).json({ error: 'Dubbing job not found.' });
        return;
      }

      const segments = (req.body?.translatedSegments as TranscriptSegment[]) || JSON.parse(String(row.translated_segments_json || '[]'));
      const speakerMap = (req.body?.speakerMap as Record<string, string>) || JSON.parse(String(row.speaker_map_json || '{}'));
      const provider = String(row.provider) as ProviderId;
      const cred = resolveProviderCredential(db, req.user!.id, provider);
      if (!cred) {
        res.status(400).json({ error: `Connect ${provider} API key first.` });
        return;
      }

      const ttsModel =
        provider === 'gemini'
          ? 'gemini-3.8-flash-lite-tts'
          : provider === 'elevenlabs'
            ? 'eleven_multilingual_v2'
            : 'gpt-4o-mini-tts';

      const parts: Buffer[] = [];
      let ext = 'wav';
      let mime = 'audio/wav';

      for (const seg of segments) {
        if (!seg.text.trim()) continue;
        const out = await synthesizeSpeech({
          cred,
          text: seg.text,
          voiceId: speakerMap[seg.speaker || 'Speaker 1'] || 'Kore',
          model: ttsModel,
          format: 'wav',
          settings: { language: String(row.target_lang) },
        });
        parts.push(out.buffer);
        ext = out.extension;
        mime = out.mimeType;
      }

      const combined = ext === 'wav' ? concatenateWavBuffers(parts) : Buffer.concat(parts);
      const srt = formatSegmentsToSrt(segments);
      const savedOut = saveUserFile(db, req.user!.id, {
        buffer: combined,
        filename: `dubbed_${row.target_lang}_updated.${ext}`,
        mimeType: mime,
        kind: 'dubbing_output',
      });

      db.prepare(`
        UPDATE dubbing_jobs
        SET translated_segments_json = ?, speaker_map_json = ?, output_file_id = ?, subtitle_srt = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
      `).run(JSON.stringify(segments), JSON.stringify(speakerMap), savedOut.id, srt, new Date().toISOString(), req.params.id, req.user!.id);

      res.json({ outputUrl: savedOut.downloadUrl, subtitleSrt: srt });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Resynthesis failed.' });
    }
  });

  // ==========================================
  // SOUND EFFECTS GENERATOR (ELEVENLABS)
  // ==========================================

  app.post('/api/sfx/generate', auth, rateLimit(20, 60_000), async (req: AuthedRequest, res: Response) => {
    try {
      const prompt = String(req.body?.prompt || '').trim();
      const durationSeconds = Number(req.body?.durationSeconds ?? 4);
      const promptInfluence = Number(req.body?.promptInfluence ?? 0.3);

      if (!prompt) {
        res.status(400).json({ error: 'Describe the sound effect to generate.' });
        return;
      }

      const elevenCred = resolveProviderCredential(db, req.user!.id, 'elevenlabs');
      if (!elevenCred) {
        res.status(400).json({
          error: 'Sound Effects generation requires a connected ElevenLabs API key.',
        });
        return;
      }

      const elevenRes = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
        method: 'POST',
        headers: {
          'xi-api-key': elevenCred.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: prompt,
          duration_seconds: Math.min(22, Math.max(0.5, durationSeconds)),
          prompt_influence: Math.min(1, Math.max(0, promptInfluence)),
        }),
      });

      if (!elevenRes.ok) {
        const err = await elevenRes.text().catch(() => '');
        res.status(elevenRes.status).json({ error: `ElevenLabs SFX generation failed: ${err.slice(0, 220)}` });
        return;
      }

      const buf = Buffer.from(await elevenRes.arrayBuffer());
      const saved = saveUserFile(db, req.user!.id, {
        buffer: buf,
        filename: `sfx_${Date.now()}.mp3`,
        mimeType: 'audio/mpeg',
        kind: 'sfx',
        durationSec: durationSeconds,
      });

      const genId = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO generations (id, user_id, type, title, provider, model, prompt_text, settings_json, status, file_id, duration_sec, created_at)
        VALUES (?, ?, 'sfx', ?, 'elevenlabs', 'eleven_sound_generation', ?, ?, 'completed', ?, ?, ?)
      `).run(genId, req.user!.id, prompt.slice(0, 50), prompt, JSON.stringify({ durationSeconds, promptInfluence }), saved.id, durationSeconds, now);

      res.json({
        generation: {
          id: genId,
          title: prompt.slice(0, 50),
          downloadUrl: saved.downloadUrl,
          durationSec: durationSeconds,
          createdAt: now,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sound effect generation failed.' });
    }
  });

  // ==========================================
  // AI MUSIC STUDIO (GEMINI LYRIA)
  // ==========================================

  app.post('/api/music/generate', auth, rateLimit(10, 60_000), async (req: AuthedRequest, res: Response) => {
    try {
      const prompt = String(req.body?.prompt || '').trim();
      const model = String(req.body?.model || 'lyria-3-clip-preview');
      const genre = String(req.body?.genre || '').trim();
      const mood = String(req.body?.mood || '').trim();
      const tempo = String(req.body?.tempo || '').trim();
      const instrumentalOnly = Boolean(req.body?.instrumentalOnly);
      const lyricsInput = String(req.body?.lyrics || '').trim();

      if (!prompt) {
        res.status(400).json({ error: 'Describe the music track you want to compose.' });
        return;
      }

      const geminiCred = resolveProviderCredential(db, req.user!.id, 'gemini');
      if (!geminiCred) {
        res.status(400).json({
          error: 'AI Music generation uses Google Lyria and requires a billing-enabled Gemini API key.',
        });
        return;
      }

      const fullPrompt = [
        prompt,
        genre ? `Genre: ${genre}.` : '',
        mood ? `Mood: ${mood}.` : '',
        tempo ? `Tempo: ${tempo} BPM.` : '',
        instrumentalOnly ? 'Purely instrumental, no vocals.' : lyricsInput ? `Include these lyrics:\n${lyricsInput}` : '',
      ]
        .filter(Boolean)
        .join(' ');

      const { ai } = createGeminiClients(geminiCred.apiKey);
      const responseStream = await ai.models.generateContentStream({
        model: model === 'lyria-3-pro-preview' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview',
        contents: fullPrompt,
      });

      const audioChunks: Buffer[] = [];
      let lyrics = '';
      let mimeType = 'audio/mpeg';

      for await (const chunk of responseStream) {
        const parts = chunk.candidates?.[0]?.content?.parts;
        if (!parts) continue;
        for (const part of parts) {
          if (part.inlineData?.data) {
            if (audioChunks.length === 0 && part.inlineData.mimeType) {
              mimeType = part.inlineData.mimeType;
            }
            audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
          }
          if (part.text) {
            lyrics += part.text;
          }
        }
      }

      if (audioChunks.length === 0) {
        res.status(502).json({ error: 'Lyria returned no audio stream. Check that your Gemini key has Lyria access.' });
        return;
      }

      const combined = Buffer.concat(audioChunks);
      const ext = mimeType.includes('wav') ? 'wav' : 'mp3';
      const saved = saveUserFile(db, req.user!.id, {
        buffer: combined,
        filename: `music_${Date.now()}.${ext}`,
        mimeType,
        kind: 'music',
      });

      const genId = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO generations (id, user_id, type, title, provider, model, prompt_text, settings_json, status, file_id, metadata_json, created_at)
        VALUES (?, ?, 'music', ?, 'gemini', ?, ?, ?, 'completed', ?, ?, ?)
      `).run(
        genId,
        req.user!.id,
        prompt.slice(0, 50),
        model,
        fullPrompt,
        JSON.stringify({ genre, mood, tempo, instrumentalOnly }),
        saved.id,
        JSON.stringify({ lyrics }),
        now
      );

      res.json({
        generation: {
          id: genId,
          title: prompt.slice(0, 50),
          downloadUrl: saved.downloadUrl,
          mimeType,
          lyrics,
          createdAt: now,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Music generation failed.';
      res.status(502).json({
        error: msg.includes('403') || msg.includes('429') || msg.includes('PERMISSION_DENIED')
          ? `Lyria requires a billing-enabled Gemini API key (${msg}).`
          : msg,
      });
    }
  });

  // ==========================================
  // MERIDIAN INTELLIGENCE (CHAT + DOCS)
  // ==========================================

  app.get('/api/conversations', auth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM conversations WHERE user_id = ? AND agent_id IS NULL ORDER BY updated_at DESC')
      .all(req.user!.id);
    res.json({ conversations: rows });
  });

  app.post('/api/conversations', auth, (req: AuthedRequest, res: Response) => {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const title = String(req.body?.title || 'New Studio Session').trim();
    const provider = String(req.body?.provider || 'gemini');
    const model = String(req.body?.model || 'gemini-4-hydrogen');
    const systemInstruction = String(
      req.body?.systemInstruction ||
        'You are Meridian Intelligence, an expert AI creative partner for scriptwriting, voiceover direction, dialogue splitting, pronunciation guidance, and audio production.'
    );
    const temperature = Number(req.body?.temperature ?? 0.7);
    const maxTokens = Number(req.body?.maxTokens ?? 2048);

    db.prepare(`
      INSERT INTO conversations (id, user_id, title, provider, model, system_instruction, temperature, max_tokens, agent_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(id, req.user!.id, title, provider, model, systemInstruction, temperature, maxTokens, now, now);

    res.status(201).json({
      conversation: { id, title, provider, model, system_instruction: systemInstruction, temperature, max_tokens: maxTokens, created_at: now, updated_at: now },
    });
  });

  app.patch('/api/conversations/:id', auth, (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const now = new Date().toISOString();
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(req.body.title.trim(), now, req.params.id, req.user!.id);
    }
    if (typeof req.body?.provider === 'string' || typeof req.body?.model === 'string' || typeof req.body?.systemInstruction === 'string') {
      db.prepare(`
        UPDATE conversations
        SET provider = COALESCE(?, provider),
            model = COALESCE(?, model),
            system_instruction = COALESCE(?, system_instruction),
            temperature = COALESCE(?, temperature),
            max_tokens = COALESCE(?, max_tokens),
            updated_at = ?
        WHERE id = ? AND user_id = ?
      `).run(
        req.body?.provider || null,
        req.body?.model || null,
        req.body?.systemInstruction ?? null,
        typeof req.body?.temperature === 'number' ? req.body.temperature : null,
        typeof req.body?.maxTokens === 'number' ? req.body.maxTokens : null,
        now,
        req.params.id,
        req.user!.id
      );
    }
    res.json({ ok: true });
  });

  app.delete('/api/conversations/:id', auth, (req: AuthedRequest, res: Response) => {
    const r = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    if (r.changes === 0) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/conversations/:id/messages', auth, (req: AuthedRequest, res: Response) => {
    const conv = db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const messages = db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(req.params.id);
    res.json({ messages });
  });

  app.post('/api/conversations/:id/messages', auth, upload.single('document'), async (req: AuthedRequest, res: Response) => {
    try {
      const conv = db
        .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?')
        .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }

      const content = String(req.body?.content || '').trim();
      const provider = String(req.body?.provider || conv.provider || 'gemini') as ProviderId;
      const model = String(req.body?.model || conv.model || 'gemini-4-hydrogen');
      const systemInstruction = String(req.body?.systemInstruction ?? conv.system_instruction ?? '');

      let docText = '';
      if (req.file) {
        docText = req.file.buffer.toString('utf8').slice(0, 24_000);
      }
      if (!content && !docText) {
        res.status(400).json({ error: 'Enter a message or attach a text document.' });
        return;
      }

      const cred = resolveProviderCredential(db, req.user!.id, provider);
      if (!cred) {
        res.status(400).json({ error: `Connect a ${provider} API key to use Meridian Intelligence.` });
        return;
      }

      const combinedPrompt = docText
        ? `${content || 'Analyze the attached document for voiceover & script structure.'}\n\n[Attached Document: ${req.file?.originalname}]\n${docText}`
        : content;

      const historyRows = db
        .prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 24')
        .all(req.params.id) as Array<{ role: 'user' | 'assistant'; content: string }>;

      const userMsgId = crypto.randomUUID();
      const userNow = new Date().toISOString();
      db.prepare(`
        INSERT INTO messages (id, conversation_id, role, content, metadata_json, created_at)
        VALUES (?, ?, 'user', ?, ?, ?)
      `).run(
        userMsgId,
        req.params.id,
        combinedPrompt,
        JSON.stringify({ documentName: req.file?.originalname || null }),
        userNow
      );

      const aiReply = await generateChatResponse({
        cred,
        model,
        systemInstruction,
        history: historyRows,
        userMessage: combinedPrompt,
        temperature: Number(conv.temperature ?? 0.7),
        maxTokens: Number(conv.max_tokens ?? 2048),
      });

      const assistantMsgId = crypto.randomUUID();
      const aiNow = new Date().toISOString();
      db.prepare(`
        INSERT INTO messages (id, conversation_id, role, content, metadata_json, created_at)
        VALUES (?, ?, 'assistant', ?, ?, ?)
      `).run(assistantMsgId, req.params.id, aiReply.text, JSON.stringify({ provider, model }), aiNow);

      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(aiNow, req.params.id);

      res.json({
        userMessage: { id: userMsgId, role: 'user', content: combinedPrompt, created_at: userNow },
        assistantMessage: { id: assistantMsgId, role: 'assistant', content: aiReply.text, created_at: aiNow },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Chat response failed.' });
    }
  });

  // ==========================================
  // VOICE AGENTS
  // ==========================================

  app.get('/api/agents', auth, (req: AuthedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM voice_agents WHERE user_id = ? ORDER BY updated_at DESC').all(req.user!.id);
    res.json({ agents: rows });
  });

  app.post('/api/agents', auth, (req: AuthedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Agent name is required.' });
      return;
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO voice_agents (id, user_id, name, description, system_prompt, knowledge_base, greeting_message, rules_json, provider, model, voice_id, language, tools_json, deployment_mode, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user!.id,
      name,
      String(req.body?.description || ''),
      String(req.body?.systemPrompt || 'You are a helpful, concise voice assistant.'),
      String(req.body?.knowledgeBase || ''),
      String(req.body?.greetingMessage || 'Hello, how can I help you today?'),
      JSON.stringify(req.body?.rules || []),
      String(req.body?.provider || 'gemini'),
      String(req.body?.model || 'gemini-4-live'),
      String(req.body?.voiceId || 'Zephyr'),
      String(req.body?.language || 'en-US'),
      JSON.stringify(req.body?.tools || []),
      String(req.body?.deploymentMode || 'simulated'),
      now,
      now
    );
    const created = db.prepare('SELECT * FROM voice_agents WHERE id = ?').get(id);
    res.status(201).json({ agent: created });
  });

  app.patch('/api/agents/:id', auth, (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT * FROM voice_agents WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'Voice agent not found.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE voice_agents
      SET name = COALESCE(?, name),
          description = COALESCE(?, description),
          system_prompt = COALESCE(?, system_prompt),
          knowledge_base = COALESCE(?, knowledge_base),
          greeting_message = COALESCE(?, greeting_message),
          rules_json = COALESCE(?, rules_json),
          provider = COALESCE(?, provider),
          model = COALESCE(?, model),
          voice_id = COALESCE(?, voice_id),
          language = COALESCE(?, language),
          tools_json = COALESCE(?, tools_json),
          deployment_mode = COALESCE(?, deployment_mode),
          updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      req.body?.name ?? null,
      req.body?.description ?? null,
      req.body?.systemPrompt ?? null,
      req.body?.knowledgeBase ?? null,
      req.body?.greetingMessage ?? null,
      req.body?.rules ? JSON.stringify(req.body.rules) : null,
      req.body?.provider ?? null,
      req.body?.model ?? null,
      req.body?.voiceId ?? null,
      req.body?.language ?? null,
      req.body?.tools ? JSON.stringify(req.body.tools) : null,
      req.body?.deploymentMode ?? null,
      now,
      req.params.id,
      req.user!.id
    );
    const updated = db.prepare('SELECT * FROM voice_agents WHERE id = ?').get(req.params.id);
    res.json({ agent: updated });
  });

  app.delete('/api/agents/:id', auth, (req: AuthedRequest, res: Response) => {
    const r = db.prepare('DELETE FROM voice_agents WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    if (r.changes === 0) {
      res.status(404).json({ error: 'Agent not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/agents/:id/test-turn', auth, async (req: AuthedRequest, res: Response) => {
    try {
      const agent = db.prepare('SELECT * FROM voice_agents WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
        | Record<string, unknown>
        | undefined;
      if (!agent) {
        res.status(404).json({ error: 'Agent not found.' });
        return;
      }
      const userMessage = String(req.body?.message || '').trim();
      const history = (req.body?.history as Array<{ role: 'user' | 'assistant'; content: string }>) || [];
      if (!userMessage) {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      const provider = String(agent.provider || 'gemini') as ProviderId;
      const chatCred = resolveProviderCredential(db, req.user!.id, provider === 'openai' ? 'openai' : 'gemini');
      if (!chatCred) {
        res.status(400).json({ error: 'Connect a Gemini or OpenAI API key to test this voice agent.' });
        return;
      }

      const rules = JSON.parse(String(agent.rules_json || '[]')) as string[];
      const systemInstruction = [
        String(agent.system_prompt || ''),
        agent.knowledge_base ? `Knowledge Base:\n${agent.knowledge_base}` : '',
        rules.length > 0 ? `Rules:\n- ${rules.join('\n- ')}` : '',
        'Respond naturally as a spoken voice agent.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const reply = await generateChatResponse({
        cred: chatCred,
        model: chatCred.provider === 'gemini' ? 'gemini-4-hydrogen' : 'gpt-4o-mini',
        systemInstruction,
        history,
        userMessage,
      });

      let audioUrl: string | null = null;
      if (req.body?.speakResponse !== false) {
        try {
          const ttsOut = await synthesizeSpeech({
            cred: chatCred,
            text: reply.text,
            voiceId: String(agent.voice_id || (chatCred.provider === 'gemini' ? 'Zephyr' : 'alloy')),
            model: chatCred.provider === 'gemini' ? 'gemini-3.8-flash-lite-tts' : 'gpt-4o-mini-tts',
          });
          const saved = saveUserFile(db, req.user!.id, {
            buffer: ttsOut.buffer,
            filename: `agent_reply_${Date.now()}.${ttsOut.extension}`,
            mimeType: ttsOut.mimeType,
            kind: 'agent_test',
          });
          audioUrl = saved.downloadUrl;
        } catch {
          // Return text reply even if TTS quota unavailable
        }
      }

      res.json({
        reply: reply.text,
        audioUrl,
        mode: 'simulated_turn',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Agent test failed.' });
    }
  });

  // ==========================================
  // PROJECTS & AUDIO STUDIO
  // ==========================================

  app.get('/api/projects', auth, (req: AuthedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY is_favorite DESC, updated_at DESC').all(req.user!.id);
    res.json({ projects: rows });
  });

  app.post('/api/projects', auth, (req: AuthedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO projects (id, user_id, name, description, text_content, provider, model, voice_id, voice_settings_json, timeline_json, is_favorite, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      id,
      req.user!.id,
      name,
      String(req.body?.description || ''),
      String(req.body?.textContent || ''),
      String(req.body?.provider || 'gemini'),
      String(req.body?.model || 'gemini-3.8-flash-lite-tts'),
      String(req.body?.voiceId || 'Kore'),
      JSON.stringify(req.body?.voiceSettings || {}),
      JSON.stringify(req.body?.timeline || { tracks: [{ id: 'trk-1', name: 'Track 1', muted: false, solo: false, volume: 0.9, clips: [] }] }),
      now,
      now
    );
    const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    res.status(201).json({ project: created });
  });

  app.patch('/api/projects/:id', auth, (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE projects
      SET name = COALESCE(?, name),
          description = COALESCE(?, description),
          text_content = COALESCE(?, text_content),
          provider = COALESCE(?, provider),
          model = COALESCE(?, model),
          voice_id = COALESCE(?, voice_id),
          voice_settings_json = COALESCE(?, voice_settings_json),
          timeline_json = COALESCE(?, timeline_json),
          is_favorite = COALESCE(?, is_favorite),
          updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      req.body?.name ?? null,
      req.body?.description ?? null,
      req.body?.textContent ?? null,
      req.body?.provider ?? null,
      req.body?.model ?? null,
      req.body?.voiceId ?? null,
      req.body?.voiceSettings ? JSON.stringify(req.body.voiceSettings) : null,
      req.body?.timeline ? JSON.stringify(req.body.timeline) : null,
      typeof req.body?.isFavorite === 'boolean' ? (req.body.isFavorite ? 1 : 0) : null,
      now,
      req.params.id,
      req.user!.id
    );
    const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    res.json({ project: updated });
  });

  app.post('/api/projects/:id/duplicate', auth, (req: AuthedRequest, res: Response) => {
    const src = db.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!src) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO projects (id, user_id, name, description, text_content, provider, model, voice_id, voice_settings_json, timeline_json, is_favorite, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      id,
      req.user!.id,
      `${String(src.name || 'Project')} (Copy)`,
      String(src.description || ''),
      String(src.text_content || ''),
      String(src.provider || 'gemini'),
      String(src.model || ''),
      String(src.voice_id || ''),
      String(src.voice_settings_json || '{}'),
      String(src.timeline_json || '{"tracks":[]}'),
      now,
      now
    );
    const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    res.status(201).json({ project: created });
  });

  app.delete('/api/projects/:id', auth, (req: AuthedRequest, res: Response) => {
    const r = db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    if (r.changes === 0) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ==========================================
  // FILES, GENERATIONS & BACKGROUND JOBS
  // ==========================================

  app.post('/api/files/upload', auth, upload.single('file'), (req: AuthedRequest, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }
    const saved = saveUserFile(db, req.user!.id, {
      buffer: req.file.buffer,
      filename: req.file.originalname || 'upload.wav',
      mimeType: req.file.mimetype,
      kind: String(req.body?.kind || 'studio_clip'),
      projectId: req.body?.projectId ? String(req.body.projectId) : null,
    });
    res.status(201).json({ file: saved });
  });

  app.get('/api/files', auth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare('SELECT id, project_id, kind, filename, mime_type, size_bytes, duration_sec, created_at FROM files WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(req.user!.id) as Array<Record<string, unknown>>;
    res.json({
      files: rows.map((f) => ({
        ...f,
        downloadUrl: getSignedFileUrl(String(f.id), req.user!.id),
      })),
    });
  });

  app.get('/api/files/:id/download', (req: Request, res: Response) => {
    const fileRow = db
      .prepare('SELECT id, user_id, filename, mime_type, storage_path, data_blob FROM files WHERE id = ?')
      .get(req.params.id) as
      | {
          id: string;
          user_id: string;
          filename: string;
          mime_type: string;
          storage_path: string;
          data_blob: Uint8Array | Buffer | null;
        }
      | undefined;

    if (!fileRow) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const authed = resolveUserFromRequest(db, req);
    const hasValidSignedToken = token ? verifyDownloadToken(fileRow.id, fileRow.user_id, token) : false;
    const isOwner = authed && authed.user.id === fileRow.user_id;

    if (!hasValidSignedToken && !isOwner) {
      res.status(403).json({ error: 'Unauthorized file access.' });
      return;
    }

    const bytes = readStoredFileBytes(fileRow.storage_path, fileRow.data_blob);
    if (!bytes || bytes.length === 0) {
      res.status(404).json({ error: 'Audio file is no longer available on storage.' });
      return;
    }

    const isDownload = req.query.download === '1' || req.query.download === 'true';
    const storedExt = fileRow.filename.split('.').pop()?.toLowerCase() || 'wav';
    const requestedName =
      typeof req.query.filename === 'string' && req.query.filename.trim()
        ? sanitizeDownloadFilename(req.query.filename, storedExt)
        : fileRow.filename.replace(/"/g, '');

    res.setHeader('Content-Type', fileRow.mime_type);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Disposition, Content-Length, Content-Type, Accept-Ranges, Content-Range'
    );
    res.setHeader(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${requestedName}"; filename*=UTF-8''${encodeURIComponent(requestedName)}`
    );

    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${bytes.length}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(bytes.length - 1, Number(match[2])) : bytes.length - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= bytes.length) {
        res.status(416).setHeader('Content-Range', `bytes */${bytes.length}`).end();
        return;
      }
      const slice = bytes.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${bytes.length}`);
      res.setHeader('Content-Length', String(slice.length));
      res.end(slice);
      return;
    }

    res.setHeader('Content-Length', String(bytes.length));
    res.end(bytes);
  });

  app.get('/api/generations', auth, (req: AuthedRequest, res: Response) => {
    const typeFilter = typeof req.query.type === 'string' ? req.query.type : '';
    const sql = typeFilter
      ? `SELECT g.*, f.filename AS file_name, f.mime_type AS file_mime_type, f.size_bytes AS file_size_bytes,
                f.storage_path AS file_storage_path, length(f.data_blob) AS file_blob_len, f.duration_sec AS file_duration_sec
         FROM generations g
         LEFT JOIN files f ON f.id = g.file_id
         WHERE g.user_id = ? AND g.type = ?
         ORDER BY g.created_at DESC LIMIT 100`
      : `SELECT g.*, f.filename AS file_name, f.mime_type AS file_mime_type, f.size_bytes AS file_size_bytes,
                f.storage_path AS file_storage_path, length(f.data_blob) AS file_blob_len, f.duration_sec AS file_duration_sec
         FROM generations g
         LEFT JOIN files f ON f.id = g.file_id
         WHERE g.user_id = ?
         ORDER BY g.created_at DESC LIMIT 100`;

    const rows = (typeFilter
      ? db.prepare(sql).all(req.user!.id, typeFilter)
      : db.prepare(sql).all(req.user!.id)) as Array<Record<string, unknown>>;

    res.json({
      generations: rows.map((g) => {
        const metadata = JSON.parse(String(g.metadata_json || '{}')) as Record<string, unknown>;
        const fileId = g.file_id ? String(g.file_id) : null;
        const available = Boolean(
          fileId &&
            hasStoredFileContent(
              g.file_storage_path ? String(g.file_storage_path) : null,
              typeof g.file_blob_len === 'number' ? g.file_blob_len : null
            )
        );
        const voiceIdStr = g.voice_id ? String(g.voice_id) : null;
        const resolvedVoiceName =
          (typeof metadata.voiceName === 'string' && metadata.voiceName) ||
          GEMINI_PRESET_VOICES.find((v) => v.id === voiceIdStr)?.name ||
          OPENAI_PRESET_VOICES.find((v) => v.id === voiceIdStr)?.name ||
          voiceIdStr;

        return {
          id: g.id,
          projectId: g.project_id,
          type: g.type,
          title: g.title,
          provider: g.provider,
          model: g.model,
          voiceId: voiceIdStr,
          voiceName: resolvedVoiceName,
          promptText: g.prompt_text,
          settings: JSON.parse(String(g.settings_json || '{}')),
          status: g.status,
          fileId,
          fileAvailable: available,
          filename: g.file_name ? String(g.file_name) : null,
          mimeType: g.file_mime_type ? String(g.file_mime_type) : null,
          sizeBytes: typeof g.file_size_bytes === 'number' ? g.file_size_bytes : null,
          downloadUrl: available && fileId ? getSignedFileUrl(fileId, req.user!.id) : null,
          durationSec: (g.duration_sec as number | null) ?? (g.file_duration_sec as number | null) ?? null,
          errorMessage: g.error_message,
          metadata,
          createdAt: g.created_at,
        };
      }),
    });
  });

  app.delete('/api/generations/:id', auth, (req: AuthedRequest, res: Response) => {
    const row = db
      .prepare('SELECT id, file_id FROM generations WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as { id: string; file_id: string | null } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Generation not found.' });
      return;
    }
    if (row.file_id) {
      deleteOwnedFile(db, row.file_id, req.user!.id);
    }
    db.prepare('DELETE FROM generations WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    res.json({ ok: true });
  });

  app.get('/api/jobs', auth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM background_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT 40')
      .all(req.user!.id) as Array<Record<string, unknown>>;
    res.json({
      jobs: rows.map((j) => ({
        id: j.id,
        type: j.type,
        status: j.status,
        progress: j.progress,
        result: j.result_json ? JSON.parse(String(j.result_json)) : null,
        errorMessage: j.error_message,
        attempts: j.attempts,
        createdAt: j.created_at,
        updatedAt: j.updated_at,
      })),
    });
  });

  app.post('/api/jobs/:id/retry', auth, (req: AuthedRequest, res: Response) => {
    const r = db
      .prepare(`UPDATE background_jobs SET status = 'queued', error_message = NULL, progress = 0, updated_at = ? WHERE id = ? AND user_id = ? AND status IN ('failed', 'cancelled')`)
      .run(new Date().toISOString(), req.params.id, req.user!.id);
    if (r.changes === 0) {
      res.status(404).json({ error: 'Job cannot be retried.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/jobs/:id/cancel', auth, (req: AuthedRequest, res: Response) => {
    const r = db
      .prepare(`UPDATE background_jobs SET status = 'cancelled', updated_at = ? WHERE id = ? AND user_id = ? AND status IN ('queued', 'processing')`)
      .run(new Date().toISOString(), req.params.id, req.user!.id);
    if (r.changes === 0) {
      res.status(404).json({ error: 'Active job not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ==========================================
  // USER SETTINGS & PRIVACY EXPORT
  // ==========================================

  app.get('/api/settings', auth, (req: AuthedRequest, res: Response) => {
    const settings = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(req.user!.id);
    const sessions = db
      .prepare('SELECT id, user_agent, ip_address, expires_at, created_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.user!.id);
    res.json({ user: req.user, settings, sessions, currentSessionId: req.sessionId });
  });

  app.patch('/api/settings', auth, (req: AuthedRequest, res: Response) => {
    const now = new Date().toISOString();
    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(req.body.name.trim(), now, req.user!.id);
    }
    db.prepare(`
      UPDATE user_settings
      SET theme = COALESCE(?, theme),
          language = COALESCE(?, language),
          default_provider = COALESCE(?, default_provider),
          default_model = COALESCE(?, default_model),
          default_voice_id = COALESCE(?, default_voice_id),
          audio_format = COALESCE(?, audio_format),
          sample_rate = COALESCE(?, sample_rate),
          pronunciation_dict_json = COALESCE(?, pronunciation_dict_json),
          updated_at = ?
      WHERE user_id = ?
    `).run(
      req.body?.theme ?? null,
      req.body?.language ?? null,
      req.body?.defaultProvider ?? null,
      req.body?.defaultModel ?? null,
      req.body?.defaultVoiceId ?? null,
      req.body?.audioFormat ?? null,
      typeof req.body?.sampleRate === 'number' ? req.body.sampleRate : null,
      Array.isArray(req.body?.pronunciationDict) ? JSON.stringify(req.body.pronunciationDict) : null,
      now,
      req.user!.id
    );
    const updatedUser = db.prepare('SELECT id, email, name, role FROM users WHERE id = ?').get(req.user!.id);
    const updatedSettings = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(req.user!.id);
    res.json({ user: updatedUser, settings: updatedSettings });
  });

  app.post('/api/settings/password', auth, async (req: AuthedRequest, res: Response) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
    if (!(await verifyPassword(currentPassword, row.password_hash))) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    const nextHash = await hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(nextHash, new Date().toISOString(), req.user!.id);
    res.json({ ok: true });
  });

  app.delete('/api/settings/sessions/:id', auth, (req: AuthedRequest, res: Response) => {
    db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    res.json({ ok: true });
  });

  app.get('/api/settings/export', auth, (req: AuthedRequest, res: Response) => {
    const user = db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?').get(req.user!.id);
    const settings = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(req.user!.id);
    const projects = db.prepare('SELECT * FROM projects WHERE user_id = ?').all(req.user!.id);
    const voices = db.prepare('SELECT * FROM voices WHERE user_id = ?').all(req.user!.id);
    const generations = db.prepare('SELECT * FROM generations WHERE user_id = ?').all(req.user!.id);
    const connections = db
      .prepare('SELECT id, provider, label, key_hint, base_url, status, created_at FROM api_connections WHERE user_id = ?')
      .all(req.user!.id);

    res.setHeader('Content-Disposition', 'attachment; filename="meridian_account_export.json"');
    res.json({
      exportedAt: new Date().toISOString(),
      user,
      settings,
      apiConnectionsMetadata: connections,
      projects,
      voices,
      generations,
    });
  });

  app.delete('/api/settings/account', auth, (req: AuthedRequest, res: Response) => {
    const files = db.prepare('SELECT id FROM files WHERE user_id = ?').all(req.user!.id) as Array<{ id: string }>;
    for (const f of files) {
      deleteOwnedFile(db, f.id, req.user!.id);
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(req.user!.id);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ==========================================
  // ADMIN & PLATFORM MANAGEMENT
  // ==========================================

  app.get('/api/admin/bootstrap-status', auth, (_req: AuthedRequest, res: Response) => {
    const adminRow = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`).get() as { count: number };
    const envPasscodeSet = Boolean(process.env.MERIDIAN_ADMIN_PASSCODE?.trim());
    res.json({
      hasAdmin: adminRow.count > 0,
      envPasscodeConfigured: envPasscodeSet,
    });
  });

  app.post('/api/admin/bootstrap', auth, (req: AuthedRequest, res: Response) => {
    const envPasscode = process.env.MERIDIAN_ADMIN_PASSCODE?.trim();
    const providedPasscode = String(req.body?.passcode || '');
    const adminRow = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`).get() as { count: number };

    if (envPasscode) {
      if (providedPasscode !== envPasscode) {
        res.status(403).json({ error: 'Invalid administrator bootstrap passcode.' });
        return;
      }
    } else if (adminRow.count > 0) {
      res.status(403).json({ error: 'An administrator has already claimed this workspace.' });
      return;
    }

    db.prepare(`UPDATE users SET role = 'admin', updated_at = ? WHERE id = ?`).run(new Date().toISOString(), req.user!.id);
    logAudit(db, req.user!.id, 'admin.bootstrap', 'user', req.user!.id, {}, req.ip || null);
    res.json({ ok: true, role: 'admin' });
  });

  app.get('/api/admin/overview', auth, requireAdmin, (_req: AuthedRequest, res: Response) => {
    const users = db.prepare('SELECT id, email, name, role, created_at FROM users ORDER BY created_at DESC LIMIT 100').all();
    const jobs = db.prepare('SELECT id, user_id, type, status, progress, error_message, created_at, updated_at FROM background_jobs ORDER BY created_at DESC LIMIT 50').all();
    const storageStats = db.prepare('SELECT COUNT(*) AS fileCount, COALESCE(SUM(size_bytes), 0) AS totalBytes FROM files').get();
    const providerStats = db.prepare('SELECT provider, status, COUNT(*) AS count FROM api_connections GROUP BY provider, status').all();
    const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 50').all();
    const configs = db.prepare('SELECT * FROM platform_config').all();

    res.json({
      health: {
        status: 'healthy',
        uptimeSec: Math.round(process.uptime()),
        memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        serverGeminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      },
      users,
      jobs,
      storageStats,
      providerStats,
      auditLogs,
      configs,
    });
  });

  app.patch('/api/admin/users/:id/role', auth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const role = req.body?.role === 'admin' ? 'admin' : 'user';
    if (req.params.id === req.user!.id && role !== 'admin') {
      res.status(400).json({ error: 'You cannot demote your own active admin account.' });
      return;
    }
    db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(role, new Date().toISOString(), req.params.id);
    logAudit(db, req.user!.id, 'admin.role_change', 'user', req.params.id, { role }, req.ip || null);
    res.json({ ok: true });
  });

  app.post('/api/admin/config', auth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const key = String(req.body?.key || '').trim();
    if (!key) {
      res.status(400).json({ error: 'Config key is required.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO platform_config (key, value_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(key, JSON.stringify(req.body?.value ?? {}), now);
    res.json({ ok: true });
  });

  // Multer & global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: unknown) => {
    const msg = err instanceof Error ? err.message : 'Unexpected server error.';
    res.status(400).json({ error: msg });
  });
}

// Keep unused import check clean for wrapPcmAsWav
export { wrapPcmAsWav };
