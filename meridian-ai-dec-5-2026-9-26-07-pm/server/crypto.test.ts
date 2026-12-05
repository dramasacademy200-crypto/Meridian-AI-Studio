import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.MERIDIAN_DB_PATH = path.join(os.tmpdir(), 'meridian-crypto-test', 'test.db');
process.env.MERIDIAN_ENCRYPTION_KEY = 'a'.repeat(64);
process.env.MERIDIAN_SESSION_SECRET = 'meridian-test-signing-secret';

import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  maskApiKey,
  sanitizeStoragePath,
  signDownloadToken,
  validateCustomEndpointUrl,
  verifyDownloadToken,
  verifyPassword,
} from './crypto';

test('encryptSecret and decryptSecret roundtrip arbitrary credentials', () => {
  const original = 'sk_live_elevenlabs_secret_987654321';
  const encrypted = encryptSecret(original);
  assert.notEqual(encrypted, original);
  assert.ok(encrypted.startsWith('v1:'));
  assert.equal(decryptSecret(encrypted), original);
});

test('maskApiKey preserves only prefix and suffix', () => {
  assert.equal(maskApiKey('sk_1234567890abcdef'), 'sk_1••••cdef');
  assert.equal(maskApiKey('short'), '••••rt');
});

test('hashPassword and verifyPassword validate scrypt hashes safely', async () => {
  const hash = await hashPassword('CorrectHorseBattery99!');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(await verifyPassword('CorrectHorseBattery99!', hash), true);
  assert.equal(await verifyPassword('WrongPassword!', hash), false);
});

test('signDownloadToken and verifyDownloadToken enforce fileId, userId, and expiry', () => {
  const token = signDownloadToken('file-123', 'user-abc', 120);
  assert.equal(verifyDownloadToken('file-123', 'user-abc', token), true);
  assert.equal(verifyDownloadToken('file-999', 'user-abc', token), false);
  assert.equal(verifyDownloadToken('file-123', 'user-other', token), false);

  const expired = signDownloadToken('file-123', 'user-abc', -10);
  assert.equal(verifyDownloadToken('file-123', 'user-abc', expired), false);
});

test('validateCustomEndpointUrl rejects insecure HTTP, credentials, and private/metadata hosts', () => {
  assert.equal(validateCustomEndpointUrl('https://api.example.com/v1/').valid, true);
  assert.equal(validateCustomEndpointUrl('https://api.example.com/v1/').normalized, 'https://api.example.com/v1');

  assert.equal(validateCustomEndpointUrl('http://api.example.com/v1').valid, false);
  assert.equal(validateCustomEndpointUrl('https://user:pass@api.example.com/v1').valid, false);
  assert.equal(validateCustomEndpointUrl('https://localhost/v1').valid, false);
  assert.equal(validateCustomEndpointUrl('https://127.0.0.1/v1').valid, false);
  assert.equal(validateCustomEndpointUrl('https://169.254.169.254/latest').valid, false);
  assert.equal(validateCustomEndpointUrl('https://192.168.1.10/v1').valid, false);
  assert.equal(validateCustomEndpointUrl('https://metadata.google.internal/v1').valid, false);
});

test('sanitizeStoragePath prevents directory traversal outside storage root', () => {
  const root = path.resolve('/tmp/meridian-storage-root');
  const valid = sanitizeStoragePath(root, path.join(root, 'user-1', 'audio.wav'));
  assert.ok(valid.startsWith(root));
  assert.throws(() => sanitizeStoragePath(root, path.join(root, '..', 'etc', 'passwd')));
});
