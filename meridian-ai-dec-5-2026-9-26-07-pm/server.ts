import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { LiveServerMessage, Modality, type Session } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer } from 'ws';
import { getInitializedApp } from './server/app';
import { resolveUserFromRequest } from './server/auth';
import { processNextQueuedJob, recoverInterruptedJobs } from './server/jobs';
import { createGeminiClients, resolveProviderCredential } from './server/providers';

async function bootstrap() {
  const { app, db } = await getInitializedApp();
  recoverInterruptedJobs(db);

  const server = http.createServer(app);

  // Real-time Gemini Live API bridge for Voice Agents
  const wss = new WebSocketServer({ server, path: '/ws/live-agent' });
  wss.on('connection', async (clientWs, req) => {
    let liveSession: Session | null = null;

    try {
      const authed = resolveUserFromRequest(db, req as unknown as express.Request);
      if (!authed) {
        clientWs.send(JSON.stringify({ error: 'Authentication required for live voice session.' }));
        clientWs.close();
        return;
      }

      const url = new URL(req.url || '/', 'http://localhost');
      const agentId = url.searchParams.get('agentId');
      const agent = agentId
        ? (db.prepare('SELECT * FROM voice_agents WHERE id = ? AND user_id = ?').get(agentId, authed.user.id) as
            | Record<string, unknown>
            | undefined)
        : undefined;

      const geminiCred = resolveProviderCredential(db, authed.user.id, 'gemini');
      if (!geminiCred) {
        clientWs.send(JSON.stringify({ error: 'Connect a Google Gemini API key to use real-time voice streaming.' }));
        clientWs.close();
        return;
      }

      const { v1betaAi } = createGeminiClients(geminiCred.apiKey);
      const systemInstruction = agent
        ? `${String(agent.system_prompt || '')}\n\n${agent.knowledge_base ? `Knowledge Base:\n${agent.knowledge_base}` : ''}`
        : 'You are a helpful Meridian AI real-time voice agent.';
      const voiceName = agent ? String(agent.voice_id || 'Zephyr') : 'Zephyr';

      const session = await v1betaAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
          systemInstruction,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
          },
          onerror: (err) => {
            clientWs.send(JSON.stringify({ error: err instanceof Error ? err.message : 'Live session error.' }));
          },
        },
      });

      liveSession = session;
      clientWs.send(JSON.stringify({ connected: true, voiceName }));

      clientWs.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { audio?: string; text?: string };
          if (msg.audio && liveSession) {
            liveSession.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (msg.text && liveSession) {
            liveSession.sendRealtimeInput({ text: msg.text });
          }
        } catch {
          // Ignore malformed frame
        }
      });
    } catch (err) {
      clientWs.send(JSON.stringify({ error: err instanceof Error ? err.message : 'Failed to initialize Gemini Live session.' }));
      clientWs.close();
    }

    clientWs.on('close', () => {
      try {
        liveSession?.close();
      } catch {
        // Ignore cleanup errors
      }
    });
  });

  // Start background job worker loop
  setInterval(() => {
    void processNextQueuedJob(db);
  }, 1500);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Meridian AI server listening on http://0.0.0.0:${port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Meridian AI server:', err);
  process.exit(1);
});
