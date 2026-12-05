import React, { useEffect, useRef, useState } from 'react';
import { Bot, Loader2, Mic, PhoneOff, Plus, Radio, Send, Trash2 } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { ProviderId, VoiceAgent } from '../../types';
import { AudioPlayer } from '../AudioPlayer';

export const VoiceAgentsWorkspace: React.FC = () => {
  const [agents, setAgents] = useState<VoiceAgent[]>([]);
  const [selected, setSelected] = useState<VoiceAgent | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('You are a concise, natural conversational voice assistant.');
  const [knowledgeBase, setKnowledgeBase] = useState('');
  const [greetingMessage, setGreetingMessage] = useState('Hello, how can I assist you today?');
  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [voiceId, setVoiceId] = useState('Zephyr');
  const [language, setLanguage] = useState('en-US');
  const [deploymentMode, setDeploymentMode] = useState('simulated');

  // Simulated text/speech test
  const [testInput, setTestInput] = useState('');
  const [testHistory, setTestHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string; audioUrl?: string | null }>>([]);
  const [testAudioUrl, setTestAudioUrl] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  // Live Gemini 4 WebSocket state
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveLogs, setLiveLogs] = useState<string[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nextStartTimeRef = useRef(0);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAgents = async () => {
    try {
      const res = await apiFetch<{ agents: VoiceAgent[] }>('/api/agents');
      setAgents(res.agents);
      if (!selected && res.agents.length > 0) {
        selectAgent(res.agents[0]);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadAgents();
    return () => {
      stopLiveSession();
    };
  }, []);

  const selectAgent = (a: VoiceAgent) => {
    setSelected(a);
    setName(a.name);
    setDescription(a.description);
    setSystemPrompt(a.system_prompt);
    setKnowledgeBase(a.knowledge_base);
    setGreetingMessage(a.greeting_message);
    setProvider(a.provider);
    setVoiceId(a.voice_id);
    setLanguage(a.language);
    setDeploymentMode(a.deployment_mode);
    setTestHistory([{ role: 'assistant', content: a.greeting_message }]);
  };

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Agent name is required.');
      return;
    }
    setSaving(true);
    try {
      if (selected) {
        const res = await apiFetch<{ agent: VoiceAgent }>(`/api/agents/${selected.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            description,
            systemPrompt,
            knowledgeBase,
            greetingMessage,
            provider,
            voiceId,
            language,
            deploymentMode,
          }),
        });
        selectAgent(res.agent);
      } else {
        const res = await apiFetch<{ agent: VoiceAgent }>('/api/agents', {
          method: 'POST',
          body: JSON.stringify({
            name,
            description,
            systemPrompt,
            knowledgeBase,
            greetingMessage,
            provider,
            voiceId,
            language,
            deploymentMode,
          }),
        });
        selectAgent(res.agent);
      }
      await loadAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save agent.');
    } finally {
      setSaving(false);
    }
  };

  const handleSimulatedTurn = async () => {
    if (!selected || !testInput.trim()) return;
    setError(null);
    setTesting(true);
    const msg = testInput.trim();
    setTestInput('');
    const nextHist = [...testHistory, { role: 'user' as const, content: msg }];
    setTestHistory(nextHist);

    try {
      const res = await apiFetch<{ reply: string; audioUrl: string | null }>(`/api/agents/${selected.id}/test-turn`, {
        method: 'POST',
        body: JSON.stringify({
          message: msg,
          history: nextHist.map((m) => ({ role: m.role, content: m.content })),
          speakResponse: true,
        }),
      });
      setTestHistory((prev) => [...prev, { role: 'assistant', content: res.reply, audioUrl: res.audioUrl }]);
      if (res.audioUrl) setTestAudioUrl(res.audioUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Agent turn failed.');
    } finally {
      setTesting(false);
    }
  };

  const stopLiveSession = () => {
    wsRef.current?.close();
    wsRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void inputCtxRef.current?.close();
    inputCtxRef.current = null;
    void outputCtxRef.current?.close();
    outputCtxRef.current = null;
    setLiveConnected(false);
  };

  const startLiveSession = async () => {
    if (!selected) return;
    setError(null);
    setLiveLogs([]);
    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/live-agent?agentId=${encodeURIComponent(selected.id)}`);
      wsRef.current = ws;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      source.connect(processor);
      processor.connect(inputCtx.destination);

      processor.onaudioprocess = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const float32 = e.inputBuffer.getChannelData(0);
        const int16 = new Int16Array(float32.length);
        for (let i = 0; i < float32.length; i++) {
          const s = Math.max(-1, Math.min(1, float32[i]));
          int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        const bytes = new Uint8Array(int16.buffer);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        ws.send(JSON.stringify({ audio: btoa(bin) }));
      };

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as {
          connected?: boolean;
          inputTranscript?: string;
          outputTranscript?: string;
          audio?: string;
          interrupted?: boolean;
          error?: string;
        };
        if (msg.connected) setLiveConnected(true);
        if (msg.error) {
          setError(msg.error);
          stopLiveSession();
        }
        if (msg.inputTranscript) setLiveLogs((prev) => [...prev, `User: ${msg.inputTranscript}`]);
        if (msg.outputTranscript) setLiveLogs((prev) => [...prev, `Agent: ${msg.outputTranscript}`]);
        if (msg.interrupted) {
          nextStartTimeRef.current = outputCtx.currentTime;
        }
        if (msg.audio) {
          const bin = atob(msg.audio);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const int16 = new Int16Array(bytes.buffer);
          const float32 = new Float32Array(int16.length);
          for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;

          const audioBuf = outputCtx.createBuffer(1, float32.length, 24000);
          audioBuf.copyToChannel(float32, 0);
          const src = outputCtx.createBufferSource();
          src.buffer = audioBuf;
          src.connect(outputCtx.destination);
          const startAt = Math.max(outputCtx.currentTime, nextStartTimeRef.current);
          src.start(startAt);
          nextStartTimeRef.current = startAt + audioBuf.duration;
        }
      };

      ws.onclose = () => {
        setLiveConnected(false);
      };
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start live audio stream.');
      stopLiveSession();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">AI Voice Agents</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Build conversational voice agents with custom instructions, knowledge bases, simulated text/TTS testing, and
            live Gemini 4 streaming sessions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setSelected(null);
            setName('');
            setDescription('');
            setKnowledgeBase('');
            setTestHistory([]);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Agent</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Agent Selector + Configuration */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4 space-y-2">
            <h2 className="text-xs font-semibold text-zinc-300">Saved Agents ({agents.length})</h2>
            {agents.length === 0 ? (
              <p className="text-xs text-zinc-500">Create your first voice agent below.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {agents.map((a) => (
                  <div
                    key={a.id}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs ${
                      selected?.id === a.id
                        ? 'border-indigo-500/50 bg-indigo-600/20 text-white'
                        : 'border-white/10 bg-[#09090B] text-zinc-300'
                    }`}
                  >
                    <button type="button" onClick={() => selectAgent(a)}>
                      {a.name}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/agents/${a.id}`, { method: 'DELETE' });
                        if (selected?.id === a.id) setSelected(null);
                        await loadAgents();
                      }}
                      aria-label={`Delete agent ${a.name}`}
                      className="text-zinc-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleSaveAgent} className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-zinc-100">
              {selected ? `Configure: ${selected.name}` : 'Create New Voice Agent'}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Agent Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Studio Receptionist"
                  className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Voice</label>
                <select
                  value={voiceId}
                  onChange={(e) => setVoiceId(e.target.value)}
                  className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="Zephyr">Zephyr</option>
                  <option value="Kore">Kore</option>
                  <option value="Puck">Puck</option>
                  <option value="Charon">Charon</option>
                  <option value="Aoede">Aoede</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Provider</label>
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as ProviderId)}
                  className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="gemini">Google Gemini (gemini-4-live)</option>
                  <option value="openai">OpenAI (Simulated Turn)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Deployment Mode</label>
                <select
                  value={deploymentMode}
                  onChange={(e) => setDeploymentMode(e.target.value)}
                  className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="simulated">Simulated Sandbox Testing</option>
                  <option value="live_preview">Live WebSocket Streaming (Internal)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Greeting Message</label>
              <input
                type="text"
                value={greetingMessage}
                onChange={(e) => setGreetingMessage(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Personality & Rules</label>
              <textarea
                rows={3}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 p-3 text-xs text-zinc-100"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Knowledge Base</label>
              <textarea
                rows={3}
                value={knowledgeBase}
                onChange={(e) => setKnowledgeBase(e.target.value)}
                placeholder="Paste reference facts, hours, pricing, or studio policies..."
                className="w-full rounded-lg bg-[#09090B] border border-white/10 p-3 text-xs text-zinc-100"
              />
            </div>

            {error && <p className="text-xs text-red-400">{error}</p>}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
            >
              <Bot className="w-4 h-4" />
              <span>{saving ? 'Saving...' : selected ? 'Update Agent' : 'Create Agent'}</span>
            </button>
          </form>
        </div>

        {/* Agent Testing Workspace */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">Agent Test Workbench</h2>
                <p className="text-xs text-zinc-500">
                  Mode: {liveConnected ? 'Live Streaming Audio (Gemini 4 Live)' : 'Simulated Turn Testing (Not Deployed)'}
                </p>
              </div>

              {selected && provider === 'gemini' && (
                <button
                  type="button"
                  onClick={() => (liveConnected ? stopLiveSession() : void startLiveSession())}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${
                    liveConnected
                      ? 'bg-red-600 hover:bg-red-500 text-white'
                      : 'border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/10'
                  }`}
                >
                  {liveConnected ? <PhoneOff className="w-3.5 h-3.5" /> : <Radio className="w-3.5 h-3.5" />}
                  <span>{liveConnected ? 'End Live Call' : 'Start Live Voice Stream'}</span>
                </button>
              )}
            </div>

            {liveConnected && (
              <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-3 space-y-1.5">
                <p className="text-xs font-medium text-cyan-200 inline-flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5" />
                  <span>Microphone streaming at 16 kHz PCM · Agent playback at 24 kHz</span>
                </p>
                {liveLogs.length > 0 && (
                  <div className="max-h-28 overflow-y-auto text-xs text-zinc-200 space-y-1">
                    {liveLogs.map((l, idx) => (
                      <p key={idx}>{l}</p>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="rounded-lg border border-white/[0.06] bg-[#09090B] p-4 space-y-3 max-h-72 overflow-y-auto">
              {testHistory.length === 0 ? (
                <p className="text-xs text-zinc-500">Select or create an agent to run simulated conversation turns.</p>
              ) : (
                testHistory.map((m, i) => (
                  <div key={i} className={`text-xs ${m.role === 'user' ? 'text-indigo-300' : 'text-zinc-200'}`}>
                    <span className="font-semibold">{m.role === 'user' ? 'Tester: ' : `${selected?.name || 'Agent'}: `}</span>
                    <span>{m.content}</span>
                  </div>
                ))
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSimulatedTurn();
                }}
                placeholder="Type a simulated caller message..."
                className="flex-1 rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              />
              <button
                type="button"
                onClick={() => void handleSimulatedTurn()}
                disabled={testing || !selected}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Test Turn</span>
              </button>
            </div>
          </div>

          {testAudioUrl && <AudioPlayer src={testAudioUrl} title="Agent Spoken Reply" />}
        </div>
      </div>
    </div>
  );
};
