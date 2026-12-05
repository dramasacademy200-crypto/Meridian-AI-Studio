import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { hashToken } from './crypto';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionId?: string;
}

const COOKIE_NAME = 'meridian_session';

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function setSessionCookie(req: Request, res: Response, rawToken: string, maxAgeSeconds = 60 * 60 * 24 * 7): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createSession(db: DatabaseSync, userId: string, req: Request): { sessionId: string; rawToken: string; expiresAt: string } {
  const sessionId = crypto.randomUUID();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    sessionId,
    userId,
    tokenHash,
    String(req.headers['user-agent'] || '').slice(0, 240),
    req.ip || '',
    expiresAt,
    now.toISOString()
  );

  return { sessionId, rawToken, expiresAt };
}

export function resolveUserFromRequest(db: DatabaseSync, req: Request): { user: AuthUser; sessionId: string; authMethod: 'bearer' | 'cookie' } | null {
  let rawToken = '';
  let authMethod: 'bearer' | 'cookie' = 'bearer';

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
    authMethod = 'bearer';
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[COOKIE_NAME]) {
      rawToken = cookies[COOKIE_NAME];
      authMethod = 'cookie';
    }
  }

  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const row = db.prepare(`
    SELECT s.id AS session_id, s.expires_at, u.id, u.email, u.name, u.role
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as { session_id: string; expires_at: string; id: string; email: string; name: string; role: 'user' | 'admin' } | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return null;
  }

  return {
    user: { id: row.id, email: row.email, name: row.name, role: row.role },
    sessionId: row.session_id,
    authMethod,
  };
}

export function verifyCsrfForCookieMutation(req: Request, authMethod: 'bearer' | 'cookie'): boolean {
  if (authMethod === 'bearer') return true;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return true;
  if (req.headers['x-requested-with'] === 'MeridianSPA') return true;
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(db: DatabaseSync) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const resolved = resolveUserFromRequest(db, req);
    if (!resolved) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!verifyCsrfForCookieMutation(req, resolved.authMethod)) {
      res.status(403).json({ error: 'Cross-site request verification failed.' });
      return;
    }
    req.user = resolved.user;
    req.sessionId = resolved.sessionId;
    next();
  };
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip || 'local'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly and try again.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}
