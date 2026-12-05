import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { inspectAudioBuffer } from './audioUtils';
import { sanitizeStoragePath, signDownloadToken } from './crypto';
import { getStorageRoot } from './db';

const MAX_INLINE_BLOB_BYTES = 20 * 1024 * 1024;

export interface StoredFileRecord {
  id: string;
  userId: string;
  projectId: string | null;
  kind: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  durationSec: number | null;
  createdAt: string;
  downloadUrl: string;
}

export function getSignedFileUrl(fileId: string, userId: string): string {
  const token = signDownloadToken(fileId, userId, 3600);
  return `/api/files/${encodeURIComponent(fileId)}/download?token=${encodeURIComponent(token)}`;
}

export function saveUserFile(
  db: DatabaseSync,
  userId: string,
  params: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
    kind: string;
    projectId?: string | null;
    durationSec?: number | null;
  }
): StoredFileRecord {
  const root = getStorageRoot();
  const userDir = sanitizeStoragePath(root, path.join(root, userId));
  if (!fs.existsSync(userDir)) {
    fs.mkdirSync(userDir, { recursive: true });
  }

  let resolvedDuration = params.durationSec ?? null;
  if (resolvedDuration === null && params.mimeType.toLowerCase().startsWith('audio/') && params.buffer.length > 0) {
    try {
      const inspected = inspectAudioBuffer(params.buffer, params.mimeType);
      resolvedDuration = inspected.durationSec;
    } catch {
      resolvedDuration = null;
    }
  }

  const fileId = crypto.randomUUID();
  const safeBase = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'audio.wav';
  const targetPath = sanitizeStoragePath(root, path.join(userDir, `${fileId}_${safeBase}`));
  fs.writeFileSync(targetPath, params.buffer);

  const inlineBlob = params.buffer.length <= MAX_INLINE_BLOB_BYTES ? params.buffer : null;
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO files (id, user_id, project_id, kind, filename, mime_type, size_bytes, storage_path, duration_sec, data_blob, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fileId,
    userId,
    params.projectId || null,
    params.kind,
    safeBase,
    params.mimeType,
    params.buffer.length,
    targetPath,
    resolvedDuration,
    inlineBlob,
    createdAt
  );

  return {
    id: fileId,
    userId,
    projectId: params.projectId || null,
    kind: params.kind,
    filename: safeBase,
    mimeType: params.mimeType,
    sizeBytes: params.buffer.length,
    storagePath: targetPath,
    durationSec: resolvedDuration,
    createdAt,
    downloadUrl: getSignedFileUrl(fileId, userId),
  };
}

export function hasStoredFileContent(storagePath: string | null | undefined, blobSize: number | null | undefined): boolean {
  if (typeof blobSize === 'number' && blobSize > 0) {
    return true;
  }
  if (!storagePath) return false;
  try {
    const safePath = sanitizeStoragePath(getStorageRoot(), storagePath);
    if (!fs.existsSync(safePath)) return false;
    return fs.statSync(safePath).size > 0;
  } catch {
    return false;
  }
}

export function readStoredFileBytes(storagePath: string, dataBlob: Uint8Array | Buffer | null | undefined): Buffer | null {
  try {
    const safePath = sanitizeStoragePath(getStorageRoot(), storagePath);
    if (fs.existsSync(safePath)) {
      const buf = fs.readFileSync(safePath);
      if (buf.length > 0) return buf;
    }
  } catch {
    // Fall back to DB blob if disk path is unavailable (e.g. across serverless invocations)
  }
  if (dataBlob && dataBlob.length > 0) {
    return Buffer.from(dataBlob);
  }
  return null;
}

export function getOwnedFile(db: DatabaseSync, fileId: string, userId: string): StoredFileRecord | null {
  const row = db
    .prepare('SELECT id, user_id, project_id, kind, filename, mime_type, size_bytes, storage_path, duration_sec, created_at FROM files WHERE id = ? AND user_id = ?')
    .get(fileId, userId) as
    | {
        id: string;
        user_id: string;
        project_id: string | null;
        kind: string;
        filename: string;
        mime_type: string;
        size_bytes: number;
        storage_path: string;
        duration_sec: number | null;
        created_at: string;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    projectId: row.project_id,
    kind: row.kind,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    storagePath: row.storage_path,
    durationSec: row.duration_sec,
    createdAt: row.created_at,
    downloadUrl: getSignedFileUrl(row.id, row.user_id),
  };
}

export function deleteOwnedFile(db: DatabaseSync, fileId: string, userId: string): boolean {
  const file = getOwnedFile(db, fileId, userId);
  if (!file) return false;
  try {
    const root = getStorageRoot();
    const safePath = sanitizeStoragePath(root, file.storagePath);
    if (fs.existsSync(safePath)) {
      fs.unlinkSync(safePath);
    }
  } catch {
    // Ignore missing physical file
  }
  db.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').run(fileId, userId);
  return true;
}
