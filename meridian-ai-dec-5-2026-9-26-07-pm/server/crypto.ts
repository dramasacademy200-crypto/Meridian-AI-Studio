import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let cachedEncKey: Buffer | null = null;
let cachedSignKey: Buffer | null = null;

function isServerlessRuntime(): boolean {
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

function getDataDir(): string {
  const defaultDb = isServerlessRuntime()
    ? path.join(os.tmpdir(), 'meridian-data', 'meridian.db')
    : path.resolve(process.cwd(), 'data', 'meridian.db');
  const dbPath = process.env.MERIDIAN_DB_PATH || defaultDb;
  return path.dirname(path.resolve(dbPath));
}

function getOrCreateInstanceSecret(filename: string): string {
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    const dir = getDataDir();
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const secretPath = path.join(dir, filename);
    if (fs.existsSync(secretPath)) {
      return fs.readFileSync(secretPath, 'utf8').trim();
    }
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    return generated;
  } catch {
    return generated;
  }
}

export function getEncryptionKey(): Buffer {
  if (cachedEncKey) return cachedEncKey;
  const envKey = process.env.MERIDIAN_ENCRYPTION_KEY?.trim();
  if (envKey) {
    if (/^[0-9a-fA-F]{64}$/.test(envKey)) {
      cachedEncKey = Buffer.from(envKey, 'hex');
    } else {
      cachedEncKey = crypto.scryptSync(envKey, 'meridian-enc-salt-v1', 32);
    }
    return cachedEncKey;
  }
  const instanceHex = getOrCreateInstanceSecret('.meridian-enc-key');
  cachedEncKey = Buffer.from(instanceHex, 'hex');
  return cachedEncKey;
}

export function getSigningKey(): Buffer {
  if (cachedSignKey) return cachedSignKey;
  const envSecret = process.env.MERIDIAN_SESSION_SECRET?.trim();
  if (envSecret) {
    cachedSignKey = crypto.createHash('sha256').update(envSecret).digest();
    return cachedSignKey;
  }
  const instanceHex = getOrCreateInstanceSecret('.meridian-sign-key');
  cachedSignKey = Buffer.from(instanceHex, 'hex');
  return cachedSignKey;
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted payload format');
  }
  const key = getEncryptionKey();
  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 8) {
    return '••••' + trimmed.slice(-2);
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (storedBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(storedBuf, derived);
}

export function hashToken(token: string): string {
  return crypto.createHmac('sha256', getSigningKey()).update(token).digest('hex');
}

export function signDownloadToken(fileId: string, userId: string, ttlSeconds = 900): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${fileId}.${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  return `${exp}.${sig}`;
}

export function verifyDownloadToken(fileId: string, userId: string, token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const payload = `${fileId}.${userId}.${exp}`;
  const expected = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^::1$/i,
  /^fe80:/i,
  /^fc00:/i,
  /^fd/i,
  /^::ffff:(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/i,
];

export function validateCustomEndpointUrl(rawUrl: string): { valid: boolean; normalized?: string; error?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: 'Invalid endpoint URL format.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Custom API endpoints must use HTTPS.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'URLs must not embed credentials.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { valid: false, error: 'Local and internal network hosts are prohibited.' };
  }

  if (PRIVATE_IP_PATTERNS.some((re) => re.test(host))) {
    return { valid: false, error: 'Private, loopback, and link-local IP addresses are prohibited.' };
  }

  const normalized = parsed.toString().replace(/\/+$/, '');
  return { valid: true, normalized };
}

export function sanitizeStoragePath(storageRoot: string, targetPath: string): string {
  const root = path.resolve(storageRoot);
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(root + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return resolved;
}
