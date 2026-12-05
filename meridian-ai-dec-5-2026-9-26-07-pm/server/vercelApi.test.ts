import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-vercel-test-'));
process.env.VERCEL = '1';
process.env.MERIDIAN_DB_PATH = path.join(tempRoot, 'meridian.db');
process.env.MERIDIAN_STORAGE_DIR = path.join(tempRoot, 'storage');
process.env.MERIDIAN_ENCRYPTION_KEY = 'c'.repeat(64);
process.env.MERIDIAN_SESSION_SECRET = 'meridian-vercel-test-secret';

import handler, { config as vercelConfig, normalizeVercelApiUrl } from '../api/index';
import { getDb, getDefaultDbPath, getDefaultStorageDir, isServerlessRuntime } from './db';

test('normalizeVercelApiUrl reconstructs rewritten Vercel API routes and preserves query params', () => {
  assert.equal(normalizeVercelApiUrl('/api/index?__vpath=auth/register'), '/api/auth/register');
  assert.equal(
    normalizeVercelApiUrl('/api/index?__vpath=files/f-1/download&token=abc123&download=1'),
    '/api/files/f-1/download?token=abc123&download=1'
  );
  assert.equal(normalizeVercelApiUrl('/api/auth/register?__vpath=auth/register'), '/api/auth/register');
  assert.equal(normalizeVercelApiUrl('/api/index?__vpath='), '/api');
  assert.equal(normalizeVercelApiUrl('/api/index'), '/api');
  assert.equal(normalizeVercelApiUrl('/api/health'), '/api/health');
});

test('serverless runtime resolves writable tmp paths and exports bodyParser: false', () => {
  assert.equal(vercelConfig.api.bodyParser, false);
  assert.equal(isServerlessRuntime(), true);
  assert.ok(getDefaultDbPath().startsWith(os.tmpdir()));
  assert.ok(getDefaultStorageDir().startsWith(os.tmpdir()));
});

test('Vercel /api/index handler handles /api/auth/register, validation, password hashing, and session auth', async (t) => {
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  t.after(() => {
    server.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  // Health check through Vercel rewrite
  const healthRes = await fetch(`${baseUrl}/api/index?__vpath=health`);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { status: string };
  assert.equal(healthJson.status, 'ok');

  // Invalid inputs return 400
  const invalidEmailRes = await fetch(`${baseUrl}/api/index?__vpath=auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Ada Lovelace', email: 'not-an-email', password: 'Password123!' }),
  });
  assert.equal(invalidEmailRes.status, 400);

  const shortPassRes = await fetch(`${baseUrl}/api/index?__vpath=auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Ada Lovelace', email: 'ada@meridian.audio', password: 'short' }),
  });
  assert.equal(shortPassRes.status, 400);

  // Valid registration through Vercel rewrite succeeds with 201
  const regRes = await fetch(`${baseUrl}/api/index?__vpath=auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'MeridianSPA' },
    body: JSON.stringify({
      name: 'Ada Lovelace',
      email: 'ada@meridian.audio',
      password: 'StrongPassword!2026',
    }),
  });
  assert.equal(regRes.status, 201);
  const regJson = (await regRes.json()) as {
    user: { id: string; email: string; name: string; role: string };
    sessionToken: string;
  };
  assert.equal(regJson.user.email, 'ada@meridian.audio');
  assert.equal(regJson.user.name, 'Ada Lovelace');
  assert.ok(regJson.sessionToken.length > 20);
  assert.ok(regRes.headers.get('set-cookie')?.includes('meridian_session='));

  // Password stored in DB must be scrypt-hashed, never plaintext
  const db = getDb();
  const dbUser = db
    .prepare('SELECT password_hash FROM users WHERE email = ?')
    .get('ada@meridian.audio') as { password_hash: string } | undefined;
  assert.ok(dbUser);
  assert.ok(dbUser.password_hash.startsWith('scrypt:'));
  assert.notEqual(dbUser.password_hash, 'StrongPassword!2026');

  // Duplicate email returns 409
  const dupRes = await fetch(`${baseUrl}/api/index?__vpath=auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Ada Two',
      email: 'ada@meridian.audio',
      password: 'StrongPassword!2026',
    }),
  });
  assert.equal(dupRes.status, 409);

  // Session check with Bearer token works via rewritten path
  const sessionRes = await fetch(`${baseUrl}/api/index?__vpath=auth/session`, {
    headers: { Authorization: `Bearer ${regJson.sessionToken}` },
  });
  assert.equal(sessionRes.status, 200);
  const sessionJson = (await sessionRes.json()) as { authenticated: boolean; user: { email: string } };
  assert.equal(sessionJson.authenticated, true);
  assert.equal(sessionJson.user.email, 'ada@meridian.audio');

  // Unknown API route returns JSON 404 (not HTML)
  const missingRes = await fetch(`${baseUrl}/api/index?__vpath=does-not-exist`);
  assert.equal(missingRes.status, 404);
  const missingJson = (await missingRes.json()) as { error: string };
  assert.ok(missingJson.error);
});
