import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download, FileAudio, Loader2, Mic, Search, Square, Upload } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { ProviderCatalogItem, ProviderId, TranscriptionItem } from '../../types';
import { MicrophoneWavRecorder } from '../../utils/audioMixer';
import { AudioPlayer } from '../AudioPlayer';

interface SttWorkspaceProps {
  catalog: ProviderCatalogItem[];
}

export const SttWorkspace: React.FC<SttWorkspaceProps> = ({ catalog }) => {
  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [model, setModel] = useState('gemini-3.5-transcribe');
  const [language, setLanguage] = useState('auto');
  const [mediaFile, setMediaFile] = useState<Blob | null>(null);
  const [mediaName, setMediaName] = useState('');
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MicrophoneWavRecorder | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<TranscriptionItem[]>([]);
  const [activeItem, setActiveItem] = useState<TranscriptionItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [seekSec, setSeekSec] = useState<number | null>(null);
  const [currentPlaySec, setCurrentPlaySec] = useState(0);
  const [copied, setCopied] = useState(false);

  const loadTranscriptions = async () => {
    try {
      const res = await apiFetch<{ transcriptions: TranscriptionItem[] }>('/api/transcriptions');
      setHistory(res.transcriptions);
      if (!activeItem && res.transcriptions.length > 0) {
        setActiveItem(res.transcriptions[0]);
      }
    } catch {
      // ignore initial error
    }
  };

  useEffect(() => {
    void loadTranscriptions();
  }, []);

  const sttProviders = useMemo(() => catalog.filter((p) => p.features.stt), [catalog]);
  const currentProvMeta = sttProviders.find((p) => p.id === provider);
  const sttModels = currentProvMeta?.models.stt || [];

  useEffect(() => {
    if (sttModels.length > 0 && !sttModels.some((m) => m.id === model)) {
      setModel(sttModels[0].id);
    }
  }, [provider, sttModels, model]);

  const handleToggleRecord = async () => {
    setError(null);
    if (!recording) {
      try {
        const rec = new MicrophoneWavRecorder();
        await rec.start();
        recorderRef.current = rec;
        setRecording(true);
      } catch {
        setError('Microphone permission required to record.');
      }
    } else if (recorderRef.current) {
      const res = await recorderRef.current.stop();
      setRecording(false);
      setMediaFile(res.blob);
      setMediaName('mic_transcript.wav');
    }
  };

  const handleTranscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!mediaFile) {
      setError('Upload an audio/video file or record audio first.');
      return;
    }

    setLoading(true);
    try {
      const form = new FormData();
      form.append('media', mediaFile, mediaName || 'audio.wav');
      form.append('provider', provider);
      form.append('model', model);
      form.append('language', language);

      const res = await apiFetch<{ transcription: TranscriptionItem }>('/api/stt/transcribe', {
        method: 'POST',
        body: form,
      });
      setActiveItem(res.transcription);
      await loadTranscriptions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transcription failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateText = async (nextText: string) => {
    if (!activeItem) return;
    setActiveItem({ ...activeItem, fullText: nextText });
    await apiFetch(`/api/transcriptions/${activeItem.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ fullText: nextText }),
    });
  };

  const downloadTextFile = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredSegments = useMemo(() => {
    if (!activeItem) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeItem.segments;
    return activeItem.segments.filter((s) => s.text.toLowerCase().includes(q) || (s.speaker || '').toLowerCase().includes(q));
  }, [activeItem, searchQuery]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-zinc-50">Speech to Text</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Transcribe audio or video with speaker labels, interactive sentence timestamps, and TXT/SRT/VTT exports.
        </p>
      </div>

      <form onSubmit={handleTranscribe} className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as ProviderId)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              {sttProviders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Model</label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              {sttModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Source Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              <option value="auto">Auto-detect</option>
              <option value="en">English</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="de">German</option>
              <option value="ar">Arabic</option>
              <option value="ja">Japanese</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-medium text-zinc-200 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Audio / Video</span>
            <input
              type="file"
              accept="audio/*,video/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setMediaFile(f);
                  setMediaName(f.name);
                }
              }}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => void handleToggleRecord()}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium ${
              recording ? 'bg-red-600 text-white' : 'border border-white/15 hover:bg-white/5 text-zinc-200'
            }`}
          >
            {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            <span>{recording ? 'Stop Recording' : 'Record Audio'}</span>
          </button>

          {mediaName && <span className="text-xs font-mono text-zinc-400">{mediaName}</span>}

          <button
            type="submit"
            disabled={loading}
            className="ml-auto inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileAudio className="w-4 h-4" />}
            <span>{loading ? 'Transcribing...' : 'Transcribe Media'}</span>
          </button>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}
      </form>

      {activeItem && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            {activeItem.sourceUrl && (
              <AudioPlayer
                src={activeItem.sourceUrl}
                title="Synchronized Media Player"
                subtitle={`Detected language: ${activeItem.detectedLanguage || activeItem.language}`}
                externalSeekSec={seekSec}
                onTimeUpdate={setCurrentPlaySec}
              />
            )}

            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search transcript segments..."
                    className="w-full rounded-lg bg-[#09090B] border border-white/10 pl-8 pr-3 py-1.5 text-xs text-zinc-100"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(activeItem.fullText);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile(activeItem.fullText, 'transcript.txt')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
                  >
                    <Download className="w-3 h-3" />
                    <span>TXT</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile(activeItem.srt, 'subtitles.srt')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
                  >
                    <Download className="w-3 h-3" />
                    <span>SRT</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile(activeItem.vtt, 'subtitles.vtt')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
                  >
                    <Download className="w-3 h-3" />
                    <span>VTT</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {filteredSegments.map((seg) => {
                  const isActive = currentPlaySec >= seg.start && currentPlaySec <= seg.end;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => setSeekSec(seg.start)}
                      className={`w-full text-left rounded-lg p-3 border transition-colors ${
                        isActive
                          ? 'border-cyan-400/50 bg-cyan-500/10'
                          : 'border-white/[0.06] bg-[#09090B] hover:border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs text-zinc-400 mb-1">
                        <span className="font-medium text-indigo-300">{seg.speaker || 'Speaker 1'}</span>
                        <span className="font-mono tabular-nums">
                          {seg.start.toFixed(1)}s – {seg.end.toFixed(1)}s
                        </span>
                      </div>
                      <p className="text-xs text-zinc-200 leading-relaxed">{seg.text}</p>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5 pt-3 border-t border-white/[0.06]">
                <label className="block text-xs font-medium text-zinc-300">Editable Full Transcript</label>
                <textarea
                  rows={5}
                  value={activeItem.fullText}
                  onChange={(e) => void handleUpdateText(e.target.value)}
                  className="w-full rounded-lg bg-[#09090B] border border-white/10 p-3 text-xs text-zinc-100 leading-relaxed"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3 h-fit">
            <h2 className="text-sm font-semibold text-zinc-100">Transcription History</h2>
            {history.length === 0 ? (
              <p className="text-xs text-zinc-500">No transcriptions saved yet.</p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {history.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveItem(t)}
                    className={`w-full text-left py-2.5 px-2 rounded transition-colors ${
                      activeItem.id === t.id ? 'bg-indigo-600/15' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <p className="text-xs font-medium text-zinc-100 line-clamp-1">{t.fullText || 'Untitled'}</p>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {t.provider} · {t.detectedLanguage || t.language}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
