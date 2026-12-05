import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashPassword } from './crypto';

let dbInstance: DatabaseSync | null = null;

export function isServerlessRuntime(): boolean {
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

export function getDefaultStorageDir(): string {
  return isServerlessRuntime()
    ? path.join(os.tmpdir(), 'meridian-storage')
    : path.join(process.cwd(), 'storage');
}

export function getDefaultDbPath(): string {
  return isServerlessRuntime()
    ? path.join(os.tmpdir(), 'meridian-data', 'meridian.db')
    : path.join(process.cwd(), 'data', 'meridian.db');
}

export function getStorageRoot(): string {
  const root = path.resolve(process.env.MERIDIAN_STORAGE_DIR || getDefaultStorageDir());
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true });
  }
  return root;
}

export function getDb(customPath?: string): DatabaseSync {
  if (dbInstance && !customPath) return dbInstance;

  const dbPath = customPath || path.resolve(process.env.MERIDIAN_DB_PATH || getDefaultDbPath());
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    try {
      db.exec('PRAGMA journal_mode = WAL;');
    } catch {
      // Fallback to SQLite default journal mode when WAL is unsupported
    }
  }
  db.exec('PRAGMA foreign_keys = ON;');

  initializeSchema(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      user_agent TEXT,
      ip_address TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      theme TEXT NOT NULL DEFAULT 'dark',
      language TEXT NOT NULL DEFAULT 'en',
      default_provider TEXT NOT NULL DEFAULT 'gemini',
      default_model TEXT NOT NULL DEFAULT 'gemini-3.8-flash-lite-tts',
      default_voice_id TEXT NOT NULL DEFAULT 'Kore',
      audio_format TEXT NOT NULL DEFAULT 'wav',
      sample_rate INTEGER NOT NULL DEFAULT 24000,
      pronunciation_dict_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_connections (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      label TEXT NOT NULL,
      encrypted_key TEXT NOT NULL,
      key_hint TEXT NOT NULL,
      base_url TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'connected',
      last_tested_at TEXT,
      last_error TEXT,
      quota_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      text_content TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT 'gemini',
      model TEXT NOT NULL DEFAULT 'gemini-3.8-flash-lite-tts',
      voice_id TEXT NOT NULL DEFAULT 'Kore',
      voice_settings_json TEXT NOT NULL DEFAULT '{}',
      timeline_json TEXT NOT NULL DEFAULT '{"tracks":[]}',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      kind TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      storage_path TEXT NOT NULL,
      duration_sec REAL,
      data_blob BLOB,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS voices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      provider_voice_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'cloned',
      language TEXT NOT NULL DEFAULT 'en',
      accent TEXT NOT NULL DEFAULT 'Neutral',
      gender TEXT NOT NULL DEFAULT 'neutral',
      age_group TEXT NOT NULL DEFAULT 'adult',
      style TEXT NOT NULL DEFAULT 'conversational',
      clone_type TEXT NOT NULL DEFAULT 'instant',
      preview_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      consent_verified INTEGER NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ready',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS generations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      voice_id TEXT,
      prompt_text TEXT NOT NULL DEFAULT '',
      settings_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'completed',
      file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      duration_sec REAL,
      error_message TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transcriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'auto',
      detected_language TEXT,
      full_text TEXT NOT NULL DEFAULT '',
      segments_json TEXT NOT NULL DEFAULT '[]',
      words_json TEXT NOT NULL DEFAULT '[]',
      speakers_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'completed',
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dubbing_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      provider TEXT NOT NULL,
      source_lang TEXT NOT NULL DEFAULT 'auto',
      target_lang TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      original_transcript TEXT NOT NULL DEFAULT '',
      translated_segments_json TEXT NOT NULL DEFAULT '[]',
      speaker_map_json TEXT NOT NULL DEFAULT '{}',
      output_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      subtitle_srt TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued',
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS voice_agents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      system_prompt TEXT NOT NULL DEFAULT '',
      knowledge_base TEXT NOT NULL DEFAULT '',
      greeting_message TEXT NOT NULL DEFAULT '',
      rules_json TEXT NOT NULL DEFAULT '[]',
      provider TEXT NOT NULL DEFAULT 'gemini',
      model TEXT NOT NULL DEFAULT 'gemini-4-live',
      voice_id TEXT NOT NULL DEFAULT 'Zephyr',
      language TEXT NOT NULL DEFAULT 'en-US',
      tools_json TEXT NOT NULL DEFAULT '[]',
      deployment_mode TEXT NOT NULL DEFAULT 'simulated',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'gemini',
      model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      system_instruction TEXT NOT NULL DEFAULT '',
      temperature REAL NOT NULL DEFAULT 0.7,
      max_tokens INTEGER NOT NULL DEFAULT 2048,
      agent_id TEXT REFERENCES voice_agents(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS favorites (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL,
      item_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, item_type, item_id)
    );

    CREATE TABLE IF NOT EXISTS usage_records (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      operation TEXT NOT NULL,
      units INTEGER NOT NULL DEFAULT 0,
      unit_type TEXT NOT NULL DEFAULT 'characters',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS background_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL DEFAULT '{}',
      result_json TEXT,
      error_message TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_config (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_api_conn_user ON api_connections(user_id, provider);
    CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_files_user ON files(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_voices_user ON voices(user_id, provider);
    CREATE INDEX IF NOT EXISTS idx_generations_user ON generations(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_transcriptions_user ON transcriptions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_dubbing_user ON dubbing_jobs(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_jobs_user_status ON background_jobs(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
  `);

  const fileCols = db.prepare('PRAGMA table_info(files)').all() as Array<{ name: string }>;
  if (!fileCols.some((c) => c.name === 'data_blob')) {
    db.exec('ALTER TABLE files ADD COLUMN data_blob BLOB;');
  }
}

export async function ensureSeedWorkspace(db: DatabaseSync): Promise<void> {
  const now = new Date().toISOString();
  const existingDemo = db.prepare('SELECT id FROM users WHERE email = ?').get('studio@meridian.audio') as { id: string } | undefined;
  if (!existingDemo) {
    const demoId = crypto.randomUUID();
    const demoHash = await hashPassword('MeridianDemo!2026');
    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'user', ?, ?)
    `).run(demoId, 'studio@meridian.audio', 'Elena Vance (Demo)', demoHash, now, now);

    db.prepare(`
      INSERT INTO user_settings (user_id, theme, language, default_provider, default_model, default_voice_id, audio_format, sample_rate, pronunciation_dict_json, updated_at)
      VALUES (?, 'dark', 'en', 'gemini', 'gemini-3.8-flash-lite-tts', 'Kore', 'wav', 24000, '[]', ?)
    `).run(demoId, now);

    const projectId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO projects (id, user_id, name, description, text_content, provider, model, voice_id, voice_settings_json, timeline_json, is_favorite, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      projectId,
      demoId,
      'Documentary Narration — Episode 01',
      'Opening narration script and multi-track studio layout for Meridian documentary.',
      'Across the northern ridge, atmospheric sensors register the first acoustic shift before dawn. Every frequency carries the signature of distance, altitude, and movement.',
      'gemini',
      'gemini-3.8-flash-lite-tts',
      'Kore',
      JSON.stringify({ stability: 0.65, similarity: 0.78, speed: 1.0, style: 'Calm, authoritative documentary narrator' }),
      JSON.stringify({
        tracks: [
          { id: 'trk-1', name: 'Narration Lead', muted: false, solo: false, volume: 0.9, clips: [] },
          { id: 'trk-2', name: 'Ambient Bed', muted: false, solo: false, volume: 0.45, clips: [] },
        ],
      }),
      now,
      now
    );

    const agentId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO voice_agents (id, user_id, name, description, system_prompt, knowledge_base, greeting_message, rules_json, provider, model, voice_id, language, tools_json, deployment_mode, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'gemini', 'gemini-4-live', 'Zephyr', 'en-US', ?, 'simulated', ?, ?)
    `).run(
      agentId,
      demoId,
      'Meridian Studio Concierge',
      'Interactive production assistant for scheduling recording sessions and routing voice specs.',
      'You are the Meridian Studio Concierge. Help producers select voice profiles, check studio specs, and organize audio deliverables concisely.',
      'Studio Room A: Neumann U87, 48kHz/24-bit mastering chain. Turnaround SLA: 24 hours for localized dubbing.',
      'Welcome to Meridian Studio. How can I assist with your voice production today?',
      JSON.stringify(['Keep responses concise and natural for spoken delivery', 'Confirm target language before estimating dubbing duration']),
      JSON.stringify([
        { name: 'lookupStudioSpec', description: 'Return acoustic room and export format specs' },
      ]),
      now,
      now
    );

    const convId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO conversations (id, user_id, title, provider, model, system_instruction, temperature, max_tokens, agent_id, created_at, updated_at)
      VALUES (?, ?, ?, 'gemini', 'gemini-4-hydrogen', ?, 0.7, 2048, NULL, ?, ?)
    `).run(
      convId,
      demoId,
      'Episode 01 Script Polish',
      'You are Meridian Intelligence, an expert voiceover scriptwriter, pronunciation coach, and audio director.',
      now,
      now
    );

    db.prepare(`
      INSERT INTO messages (id, conversation_id, role, content, metadata_json, created_at)
      VALUES (?, ?, 'assistant', ?, '{}', ?)
    `).run(
      crypto.randomUUID(),
      convId,
      'Ready to collaborate on your voiceover script, dialogue formatting, or pronunciation dictionary. Share a draft or ask me to structure a multi-speaker scene.',
      now
    );
  }
}

export function logAudit(
  db: DatabaseSync,
  userId: string | null,
  action: string,
  resourceType: string,
  resourceId: string | null = null,
  details: Record<string, unknown> = {},
  ipAddress: string | null = null
): void {
  const safeDetails = { ...details };
  for (const key of Object.keys(safeDetails)) {
    if (/key|token|secret|password|authorization/i.test(key)) {
      delete safeDetails[key];
    }
  }
  db.prepare(`
    INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, details_json, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    userId,
    action,
    resourceType,
    resourceId,
    JSON.stringify(safeDetails),
    ipAddress,
    new Date().toISOString()
  );
}
