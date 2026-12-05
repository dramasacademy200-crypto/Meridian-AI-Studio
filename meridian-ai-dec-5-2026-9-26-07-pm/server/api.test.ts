import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-api-test-'));
process.env.MERIDIAN_DB_PATH = path.join(tempRoot, 'meridian.db');
process.env.MERIDIAN_STORAGE_DIR = path.join(tempRoot, 'storage');
process.env.MERIDIAN_ENCRYPTION_KEY = 'b'.repeat(64);
process.env.MERIDIAN_SESSION_SECRET = 'meridian-api-test-secret';

import { getDb } from './db';
import { wrapPcmAsWav } from './providers';
import { registerRoutes } from './routes';

function createTestServer() {
  const db = getDb(':memory:');
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  registerRoutes(app, db);
  const server = app.listen(0);
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl, db };
}

test('API enforces auth isolation, BYOK key vault secrecy, consent cloning, and mocked provider flows', async (t) => {
  const { server, baseUrl } = createTestServer();
  const originalFetch = globalThis.fetch;

  // Mock external upstream provider API calls while letting local test HTTP pass through
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith(baseUrl)) {
      return originalFetch(input, init);
    }

    if (url === 'https://api.elevenlabs.io/v1/user/subscription') {
      const headers = new Headers(init?.headers || {});
      if (headers.get('xi-api-key') === 'el_valid_key_123456') {
        return new Response(
          JSON.stringify({ character_count: 1200, character_limit: 10000, tier: 'creator' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ detail: { message: 'Invalid ElevenLabs key' } }), { status: 401 });
    }

    if (url === 'https://api.elevenlabs.io/v1/voices/add') {
      return new Response(JSON.stringify({ voice_id: 'el-cloned-999' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url === 'https://api.openai.com/v1/models') {
      const headers = new Headers(init?.headers || {});
      if (headers.get('Authorization') === 'Bearer sk-openai-valid-123456') {
        return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini-tts' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: { message: 'Incorrect API key' } }), { status: 401 });
    }

    if (url === 'https://api.openai.com/v1/audio/speech') {
      const fakeWav = wrapPcmAsWav(Buffer.alloc(4800, 3), 24000);
      return new Response(new Uint8Array(fakeWav), { status: 200, headers: { 'Content-Type': 'audio/wav' } });
    }

    return new Response(JSON.stringify({ error: 'Unexpected external fetch in test' }), { status: 500 });
  }) as typeof fetch;

  t.after(() => {
    globalThis.fetch = originalFetch;
    server.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  // 1. Unauthenticated requests must be rejected
  const unauthRes = await originalFetch(`${baseUrl}/api/projects`);
  assert.equal(unauthRes.status, 401);

  // 2. Register User A and User B
  const regARes = await originalFetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'MeridianSPA' },
    body: JSON.stringify({ name: 'Alice', email: 'alice@studio.dev', password: 'Password123!' }),
  });
  assert.equal(regARes.status, 201);
  const regA = (await regARes.json()) as { sessionToken: string; user: { id: string } };
  const authA = {
    Authorization: `Bearer ${regA.sessionToken}`,
    'Content-Type': 'application/json',
    'X-Requested-With': 'MeridianSPA',
  };

  const regBRes = await originalFetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'MeridianSPA' },
    body: JSON.stringify({ name: 'Bob', email: 'bob@studio.dev', password: 'Password123!' }),
  });
  const regB = (await regBRes.json()) as { sessionToken: string };
  const authB = {
    Authorization: `Bearer ${regB.sessionToken}`,
    'Content-Type': 'application/json',
    'X-Requested-With': 'MeridianSPA',
  };

  // 3. Reject SSRF private IP custom base URL
  const ssrfRes = await originalFetch(`${baseUrl}/api/connections`, {
    method: 'POST',
    headers: authA,
    body: JSON.stringify({
      provider: 'custom',
      apiKey: 'cust_key_123456',
      baseUrl: 'https://169.254.169.254/latest',
    }),
  });
  assert.equal(ssrfRes.status, 400);

  // 4. Reject invalid ElevenLabs key cleanly without saving
  const badKeyRes = await originalFetch(`${baseUrl}/api/connections`, {
    method: 'POST',
    headers: authA,
    body: JSON.stringify({
      provider: 'elevenlabs',
      apiKey: 'el_bad_key_000',
    }),
  });
  assert.equal(badKeyRes.status, 400);

  // 5. Save valid OpenAI & ElevenLabs keys and confirm raw secrets never leave the server
  const okOpenAiRes = await originalFetch(`${baseUrl}/api/connections`, {
    method: 'POST',
    headers: authA,
    body: JSON.stringify({
      provider: 'openai',
      apiKey: 'sk-openai-valid-123456',
      label: 'Alice OpenAI',
      isDefault: true,
    }),
  });
  assert.equal(okOpenAiRes.status, 201);
  const okOpenAiText = await okOpenAiRes.text();
  assert.ok(!okOpenAiText.includes('sk-openai-valid-123456'));

  const okElRes = await originalFetch(`${baseUrl}/api/connections`, {
    method: 'POST',
    headers: authA,
    body: JSON.stringify({
      provider: 'elevenlabs',
      apiKey: 'el_valid_key_123456',
      label: 'Alice ElevenLabs',
    }),
  });
  assert.equal(okElRes.status, 201);

  const listConnRes = await originalFetch(`${baseUrl}/api/connections`, { headers: authA });
  const listConnJson = (await listConnRes.json()) as { connections: Array<{ keyHint: string; quota: { summary: string } }> };
  assert.equal(listConnJson.connections.length, 2);
  const listConnStr = JSON.stringify(listConnJson);
  assert.ok(!listConnStr.includes('sk-openai-valid-123456'));
  assert.ok(!listConnStr.includes('el_valid_key_123456'));

  // 6. Cross-user project isolation
  const createProjRes = await originalFetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authA,
    body: JSON.stringify({ name: 'Alice Private Podcast', textContent: 'Secret draft' }),
  });
  assert.equal(createProjRes.status, 201);
  const projJson = (await createProjRes.json()) as { project: { id: string } };

  const bobDeleteRes = await originalFetch(`${baseUrl}/api/projects/${projJson.project.id}`, {
    method: 'DELETE',
    headers: authB,
  });
  assert.equal(bobDeleteRes.status, 404);

  // 7. Synthesize speech via mocked OpenAI adapter & download via signed URL
  const ttsRes = await originalFetch(`${baseUrl}/api/tts/generate`, {
    method: 'POST',
    headers: authA,
    body: JSON.stringify({
      provider: 'openai',
      model: 'gpt-4o-mini-tts',
      voiceId: 'alloy',
      text: 'Testing Meridian audio synthesis.',
      outputFormat: 'wav',
    }),
  });
  assert.equal(ttsRes.status, 200);
  const ttsJson = (await ttsRes.json()) as { generation: { downloadUrl: string } };
  assert.ok(ttsJson.generation.downloadUrl.includes('/api/files/'));

  const dlRes = await originalFetch(`${baseUrl}${ttsJson.generation.downloadUrl}`);
  assert.equal(dlRes.status, 200);
  const dlBytes = Buffer.from(await dlRes.arrayBuffer());
  assert.equal(dlBytes.toString('ascii', 0, 4), 'RIFF');

  // 8. Voice cloning rejects missing consent and succeeds with verified consent
  const formMissingConsent = new FormData();
  formMissingConsent.append('name', 'Test Clone');
  formMissingConsent.append('consentVerified', 'false');
  formMissingConsent.append('files', new Blob([Buffer.alloc(1024, 1)], { type: 'audio/wav' }), 'sample.wav');
  const noConsentRes = await originalFetch(`${baseUrl}/api/voices/clone`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${regA.sessionToken}`, 'X-Requested-With': 'MeridianSPA' },
    body: formMissingConsent,
  });
  assert.equal(noConsentRes.status, 400);

  const formOkConsent = new FormData();
  formOkConsent.append('name', 'Alice Studio Voice');
  formOkConsent.append('consentVerified', 'true');
  formOkConsent.append('files', new Blob([Buffer.alloc(1024, 1)], { type: 'audio/wav' }), 'sample.wav');
  const okCloneRes = await originalFetch(`${baseUrl}/api/voices/clone`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${regA.sessionToken}`, 'X-Requested-With': 'MeridianSPA' },
    body: formOkConsent,
  });
  assert.equal(okCloneRes.status, 201);
  const cloneJson = (await okCloneRes.json()) as { voice: { providerVoiceId: string } };
  assert.equal(cloneJson.voice.providerVoiceId, 'el-cloned-999');
});

test('ElevenLabs /v2/voices pagination preserves previously cloned voices even on free tier and handles 401/403/paid_plan_required', async (t) => {
  const { server, baseUrl } = createTestServer();
  const originalFetch = globalThis.fetch;

  let mode: 'free_with_clones' | 'unauthorized' | 'missing_voices_read' = 'free_with_clones';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith(baseUrl)) {
      return originalFetch(input, init);
    }

    if (url === 'https://api.elevenlabs.io/v1/user/subscription') {
      if (mode === 'unauthorized') {
        return new Response(JSON.stringify({ detail: { message: 'Unauthorized' } }), { status: 401 });
      }
      return new Response(
        JSON.stringify({
          tier: 'free',
          character_count: 2500,
          character_limit: 10000,
          can_use_instant_voice_cloning: false,
          can_use_professional_voice_cloning: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://api.elevenlabs.io/v2/voices')) {
      if (mode === 'unauthorized') {
        return new Response(JSON.stringify({ detail: { message: 'Invalid key' } }), { status: 401 });
      }
      if (mode === 'missing_voices_read') {
        return new Response(
          JSON.stringify({ detail: { status: 'missing_permissions', message: 'The API key is missing voices_read permission.' } }),
          { status: 403 }
        );
      }

      const parsed = new URL(url);
      if (!parsed.searchParams.get('next_page_token')) {
        return new Response(
          JSON.stringify({
            voices: [
              {
                voice_id: 'el_ivc_legacy_01',
                name: 'Legacy Urdu Narrator',
                category: 'cloned',
                description: 'Previously created instant clone',
                preview_url: 'https://cdn.example/ivc.mp3',
                labels: { language: 'ur', accent: 'Pakistani', gender: 'male' },
              },
              {
                voice_id: 'el_pvc_legacy_02',
                name: 'Studio Pro Clone',
                category: 'professional',
                description: 'Previously created PVC',
                preview_url: 'https://cdn.example/pvc.mp3',
                labels: { language: 'en', accent: 'British', gender: 'female' },
              },
            ],
            has_more: true,
            next_page_token: 'cursor-page-2',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          voices: [
            {
              voice_id: 'el_designed_03',
              name: 'Designed Poetic Voice',
              category: 'generated',
              description: 'Text-to-voice saved voice',
            },
            {
              voice_id: 'el_community_04',
              name: 'Imported Community Host',
              category: 'community',
              description: 'Community library import',
            },
            {
              voice_id: 'el_premade_05',
              name: 'Rachel',
              category: 'premade',
              description: 'Default premade voice',
            },
          ],
          has_more: false,
          next_page_token: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://api.elevenlabs.io/v1/voices/add') {
      return new Response(
        JSON.stringify({
          detail: {
            status: 'paid_plan_required',
            message: 'Voice cloning requires a paid subscription.',
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://api.openai.com/v1/models') {
      return new Response(JSON.stringify({ data: [{ id: 'tts-1' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url === 'https://api.openai.com/v1/audio/speech') {
      const fakeWav = wrapPcmAsWav(Buffer.alloc(4800, 4), 24000);
      return new Response(new Uint8Array(fakeWav), { status: 200, headers: { 'Content-Type': 'audio/wav' } });
    }

    return new Response(JSON.stringify({ error: `Unexpected URL: ${url}` }), { status: 500 });
  }) as typeof fetch;

  t.after(() => {
    globalThis.fetch = originalFetch;
    server.close();
  });

  // Register user
  const regRes = await originalFetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'MeridianSPA' },
    body: JSON.stringify({ name: 'Zara', email: 'zara@studio.dev', password: 'Password123!' }),
  });
  assert.equal(regRes.status, 201);
  const reg = (await regRes.json()) as { sessionToken: string };
  const authHeaders = {
    Authorization: `Bearer ${reg.sessionToken}`,
    'Content-Type': 'application/json',
    'X-Requested-With': 'MeridianSPA',
  };

  // Connect free-tier ElevenLabs key (valid subscription + legacy clones)
  const connRes = await originalFetch(`${baseUrl}/api/connections`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      provider: 'elevenlabs',
      apiKey: 'el_free_with_legacy_clones_1234',
      label: 'Zara ElevenLabs',
    }),
  });
  assert.equal(connRes.status, 201);

  // 1. Paginated /v2/voices fetches ALL cloned, professional, designed, imported, and default voices even on free tier
  const voicesRes = await originalFetch(`${baseUrl}/api/voices`, { headers: authHeaders });
  assert.equal(voicesRes.status, 200);
  const voicesData = (await voicesRes.json()) as {
    myVoices: Array<{ providerVoiceId: string; name: string }>;
    sections: {
      cloned: Array<{ providerVoiceId: string; name: string }>;
      designed: Array<{ providerVoiceId: string }>;
      imported: Array<{ providerVoiceId: string }>;
      default: Array<{ providerVoiceId: string }>;
    };
    elevenLabsStatus: {
      canListVoices: boolean;
      canUseInTts: boolean;
      canCloneInstant: boolean;
      tier: string | null;
      error: string | null;
    };
  };

  assert.equal(voicesData.elevenLabsStatus.canListVoices, true);
  assert.equal(voicesData.elevenLabsStatus.canUseInTts, true);
  assert.equal(voicesData.elevenLabsStatus.canCloneInstant, false);
  assert.equal(voicesData.elevenLabsStatus.tier, 'free');

  assert.deepEqual(
    voicesData.sections.cloned.map((v) => v.providerVoiceId).sort(),
    ['el_ivc_legacy_01', 'el_pvc_legacy_02']
  );
  assert.ok(voicesData.sections.designed.some((v) => v.providerVoiceId === 'el_designed_03'));
  assert.ok(voicesData.sections.imported.some((v) => v.providerVoiceId === 'el_community_04'));
  assert.ok(voicesData.sections.default.some((v) => v.providerVoiceId === 'el_premade_05'));
  assert.ok(voicesData.myVoices.some((v) => v.providerVoiceId === 'el_ivc_legacy_01'));

  // 2. Submitting a NEW clone returns paid_plan_required without deleting existing clones
  const cloneForm = new FormData();
  cloneForm.append('name', 'New Restricted Clone');
  cloneForm.append('consentVerified', 'true');
  cloneForm.append('files', new Blob([Buffer.alloc(1024, 2)], { type: 'audio/wav' }), 'sample.wav');
  const blockedCloneRes = await originalFetch(`${baseUrl}/api/voices/clone`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${reg.sessionToken}`, 'X-Requested-With': 'MeridianSPA' },
    body: cloneForm,
  });
  assert.equal(blockedCloneRes.status, 403);
  const blockedPayload = (await blockedCloneRes.json()) as { errorCode: string };
  assert.equal(blockedPayload.errorCode, 'paid_plan_required');

  // Existing clones still returned
  const voicesAfterRes = await originalFetch(`${baseUrl}/api/voices`, { headers: authHeaders });
  const voicesAfterData = (await voicesAfterRes.json()) as typeof voicesData;
  assert.equal(voicesAfterData.sections.cloned.length, 2);

  // 3. 403 missing_voices_read error handling
  mode = 'missing_voices_read';
  const missingReadRes = await originalFetch(`${baseUrl}/api/voices`, { headers: authHeaders });
  assert.equal(missingReadRes.status, 200);
  const missingReadData = (await missingReadRes.json()) as {
    elevenLabsStatus: { errorCode: string; error: string };
  };
  assert.equal(missingReadData.elevenLabsStatus.errorCode, 'missing_voices_read');
  assert.ok(missingReadData.elevenLabsStatus.error.includes('voices_read'));

  // 4. Multilingual auto-detect & honest capability warnings on OpenAI tts-1
  await originalFetch(`${baseUrl}/api/connections`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ provider: 'openai', apiKey: 'sk-openai-test-123456' }),
  });

  const urduWarnTts = await originalFetch(`${baseUrl}/api/tts/generate`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      provider: 'openai',
      model: 'tts-1',
      voiceId: 'alloy',
      text: 'السلام علیکم دوستو، آج ہم نئی کہانی سنیں گے۔',
      settings: { language: 'auto', emotion: 'sad', emotionIntensity: 'high', pitch: 'low' },
    }),
  });
  assert.equal(urduWarnTts.status, 200);
  const urduWarnJson = (await urduWarnTts.json()) as {
    detectedLanguage: { code: string };
    warnings: string[];
  };
  assert.equal(urduWarnJson.detectedLanguage.code, 'ur');
  assert.ok(urduWarnJson.warnings.length >= 2);
});

