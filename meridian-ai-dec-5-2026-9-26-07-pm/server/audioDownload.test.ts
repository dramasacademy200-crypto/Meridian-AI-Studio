import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-audio-dl-test-'));
process.env.VERCEL = '1';
process.env.MERIDIAN_DB_PATH = path.join(tempRoot, 'meridian.db');
process.env.MERIDIAN_STORAGE_DIR = path.join(tempRoot, 'storage');
process.env.MERIDIAN_ENCRYPTION_KEY = 'd'.repeat(64);
process.env.MERIDIAN_SESSION_SECRET = 'meridian-audio-download-secret';

import handler from '../api/index';
import { getDb } from './db';
import { wrapPcmAsWav } from './providers';

function makeMp3Frames(frameCount: number): Buffer {
  const hdr = Buffer.from([0xff, 0xfb, 0x90, 0x00]); // 128kbps 44.1kHz stereo -> 417 bytes/frame
  const frames: Buffer[] = [];
  for (let i = 0; i < frameCount; i++) {
    const f = Buffer.alloc(417, 0x33);
    hdr.copy(f, 0);
    frames.push(f);
  }
  return Buffer.concat(frames);
}

test('Audio download, real MP3/WAV/Opus duration, Range requests, serverless long-form, and DB blob recovery work end-to-end', async (t) => {
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const originalFetch = globalThis.fetch;
  const sampleMp3 = makeMp3Frames(77); // ~2.01s
  const sampleWav = wrapPcmAsWav(Buffer.alloc(48000, 9), 24000); // 1.00s

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith(baseUrl)) {
      return originalFetch(input, init);
    }

    if (url === 'https://api.elevenlabs.io/v1/user/subscription') {
      return new Response(JSON.stringify({ tier: 'starter', character_count: 50, character_limit: 30000 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.startsWith('https://api.elevenlabs.io/v1/text-to-speech/')) {
      if (url.includes('output_format=pcm_24000')) {
        // Simulate a free-tier restriction returning 403 output_format error
        return new Response(JSON.stringify({ detail: { status: 'output_format_not_allowed', message: 'Upgrade required for pcm_24000' } }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(new Uint8Array(sampleMp3), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      });
    }

    if (url === 'https://api.openai.com/v1/models') {
      return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini-tts' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === 'https://api.openai.com/v1/audio/speech') {
      const body = JSON.parse(String(init?.body || '{}')) as { response_format?: string };
      if (body.response_format === 'wav') {
        return new Response(new Uint8Array(sampleWav), { status: 200, headers: { 'Content-Type': 'audio/wav' } });
      }
      return new Response(new Uint8Array(sampleMp3), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
    }

    // Custom endpoint returning a temporary signed URL that server must eagerly download
    if (url === 'https://tts.custom.example/v1/models') {
      return new Response(JSON.stringify({ data: [{ id: 'tts-1' }] }), { status: 200 });
    }
    if (url === 'https://tts.custom.example/v1/audio/speech') {
      return new Response(JSON.stringify({ audio_url: 'https://cdn.custom.example/temp-audio-99.wav' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === 'https://cdn.custom.example/temp-audio-99.wav') {
      return new Response(new Uint8Array(sampleWav), { status: 200, headers: { 'Content-Type': 'audio/wav' } });
    }

    return new Response('Unhandled URL', { status: 500 });
  }) as typeof fetch;

  t.after(() => {
    globalThis.fetch = originalFetch;
    server.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  // Register user through Vercel handler
  const regRes = await originalFetch(`${baseUrl}/api/index?__vpath=auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'MeridianSPA' },
    body: JSON.stringify({ name: 'Audio Tester', email: 'audiotest@meridian.audio', password: 'StrongPassword!99' }),
  });
  assert.equal(regRes.status, 201);
  const { sessionToken } = (await regRes.json()) as { sessionToken: string };
  const headers = {
    Authorization: `Bearer ${sessionToken}`,
    'Content-Type': 'application/json',
    'X-Requested-With': 'MeridianSPA',
  };

  // Connect ElevenLabs, OpenAI, and Custom endpoints
  for (const conn of [
    { provider: 'elevenlabs', label: 'EL', apiKey: 'el_key_123456789' },
    { provider: 'openai', label: 'OAI', apiKey: 'sk-openai-123456789' },
    { provider: 'custom', label: 'Custom', apiKey: 'cust-key-123456789', baseUrl: 'https://tts.custom.example/v1' },
  ]) {
    const r = await originalFetch(`${baseUrl}/api/index?__vpath=connections`, {
      method: 'POST',
      headers,
      body: JSON.stringify(conn),
    });
    assert.equal(r.status, 201);
  }

  // 1. ElevenLabs WAV request falling back honestly to MP3 (non-empty, .mp3 extension, real ~2.01s duration)
  const elTts = await originalFetch(`${baseUrl}/api/index?__vpath=tts/generate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      provider: 'elevenlabs',
      model: 'eleven_multilingual_v2',
      voiceId: 'Rachel',
      title: 'ElevenLabs Take',
      text: 'Testing realistic audio download and real duration.',
      format: 'wav',
    }),
  });
  assert.equal(elTts.status, 200);
  const elData = (await elTts.json()) as {
    warnings: string[];
    generation: { id: string; fileId: string; downloadUrl: string; filename: string; mimeType: string; durationSec: number };
  };
  assert.equal(elData.generation.mimeType, 'audio/mpeg');
  assert.ok(elData.generation.filename.endsWith('.mp3'));
  assert.ok(elData.generation.durationSec > 1.9 && elData.generation.durationSec < 2.1);
  assert.ok(elData.warnings.some((w) => w.includes('MP3')));

  // Verify ?download=1 returns attachment headers and exact complete MP3 bytes
  const dlPath = elData.generation.downloadUrl.replace('/api/', '');
  const elDl = await originalFetch(`${baseUrl}/api/index?__vpath=${dlPath.split('?')[0]}&${dlPath.split('?')[1]}&download=1`);
  assert.equal(elDl.status, 200);
  assert.equal(elDl.headers.get('content-type'), 'audio/mpeg');
  assert.equal(elDl.headers.get('accept-ranges'), 'bytes');
  assert.ok(elDl.headers.get('content-disposition')?.startsWith('attachment;'));
  assert.ok(elDl.headers.get('content-disposition')?.includes('.mp3'));
  const elBytes = Buffer.from(await elDl.arrayBuffer());
  assert.deepEqual(elBytes, sampleMp3);

  // 2. OpenAI long-form synthesis (>1400 chars) on VERCEL=1 completes synchronously with combined duration & full bytes
  const longText = 'Meridian Studio delivers crisp multilingual voiceover across long-form chapters. '.repeat(25);
  const oaiLong = await originalFetch(`${baseUrl}/api/index?__vpath=tts/generate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      provider: 'openai',
      model: 'gpt-4o-mini-tts',
      voiceId: 'coral',
      title: 'Long Chapter',
      text: longText,
      format: 'wav',
      longForm: true,
    }),
  });
  assert.equal(oaiLong.status, 200);
  const oaiLongJson = (await oaiLong.json()) as {
    async: boolean;
    generation: { fileId: string; downloadUrl: string; filename: string; durationSec: number };
  };
  assert.equal(oaiLongJson.async, false);
  assert.ok(oaiLongJson.generation.filename.endsWith('.wav'));
  assert.ok(oaiLongJson.generation.durationSec >= 2);

  // Verify HTTP Range 206 partial content on the long WAV
  const oaiDlPath = oaiLongJson.generation.downloadUrl.replace('/api/', '');
  const rangeRes = await originalFetch(`${baseUrl}/api/index?__vpath=${oaiDlPath.split('?')[0]}&${oaiDlPath.split('?')[1]}`, {
    headers: { Range: 'bytes=0-43' },
  });
  assert.equal(rangeRes.status, 206);
  assert.ok(rangeRes.headers.get('content-range')?.startsWith('bytes 0-43/'));
  const rangeBytes = Buffer.from(await rangeRes.arrayBuffer());
  assert.equal(rangeBytes.length, 44);
  assert.equal(rangeBytes.toString('ascii', 0, 4), 'RIFF');

  // 3. Custom endpoint returning temporary audio_url is retrieved eagerly & saved locally
  const custTts = await originalFetch(`${baseUrl}/api/index?__vpath=tts/generate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      provider: 'custom',
      model: 'tts-1',
      voiceId: 'alloy',
      title: 'Custom URL Take',
      text: 'Fetch temporary URL safely.',
      format: 'wav',
    }),
  });
  assert.equal(custTts.status, 200);
  const custJson = (await custTts.json()) as { generation: { fileId: string; downloadUrl: string; durationSec: number } };
  assert.equal(custJson.generation.durationSec, 1);

  // 4. Delete disk file -> DB data_blob fallback still serves download cleanly
  const db = getDb();
  const fileRow = db.prepare('SELECT storage_path FROM files WHERE id = ?').get(custJson.generation.fileId) as { storage_path: string };
  fs.unlinkSync(fileRow.storage_path);
  const custDlPath = custJson.generation.downloadUrl.replace('/api/', '');
  const blobRes = await originalFetch(`${baseUrl}/api/index?__vpath=${custDlPath.split('?')[0]}&${custDlPath.split('?')[1]}`);
  assert.equal(blobRes.status, 200);
  assert.deepEqual(Buffer.from(await blobRes.arrayBuffer()), sampleWav);

  // 5. If BOTH disk file and data_blob are missing, /api/generations reports fileAvailable: false & downloadUrl: null
  db.prepare('UPDATE files SET data_blob = NULL WHERE id = ?').run(custJson.generation.fileId);
  const gensRes = await originalFetch(`${baseUrl}/api/index?__vpath=generations`, { headers });
  assert.equal(gensRes.status, 200);
  const gensJson = (await gensRes.json()) as {
    generations: Array<{ fileId: string; fileAvailable: boolean; downloadUrl: string | null }>;
  };
  const expiredEntry = gensJson.generations.find((g) => g.fileId === custJson.generation.fileId);
  assert.ok(expiredEntry);
  assert.equal(expiredEntry.fileAvailable, false);
  assert.equal(expiredEntry.downloadUrl, null);
});
