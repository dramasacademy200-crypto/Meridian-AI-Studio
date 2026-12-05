import React, { useEffect, useState } from 'react';
import { Download, Languages, Loader2, RefreshCw, Upload } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { DubbingJob, ProviderId, TranscriptSegment, VoiceItem } from '../../types';
import { AudioPlayer } from '../AudioPlayer';

interface DubbingWorkspaceProps {
  libraryVoices: VoiceItem[];
  myVoices: VoiceItem[];
}

export const DubbingWorkspace: React.FC<DubbingWorkspaceProps> = ({ libraryVoices, myVoices }) => {
  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('Spanish');
  const [targetVoiceId, setTargetVoiceId] = useState('Kore');
  const [mediaFile, setMediaFile] = useState<File | null>(null);

  const [jobs, setJobs] = useState<DubbingJob[]>([]);
  const [activeJob, setActiveJob] = useState<DubbingJob | null>(null);
  const [editedSegments, setEditedSegments] = useState<TranscriptSegment[]>([]);
  const [speakerMap, setSpeakerMap] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(false);
  const [resynthBusy, setResynthBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDubbingJobs = async () => {
    try {
      const res = await apiFetch<{ jobs: DubbingJob[] }>('/api/dubbing');
      setJobs(res.jobs);
      if (activeJob) {
        const updated = res.jobs.find((j) => j.id === activeJob.id);
        if (updated) {
          setActiveJob(updated);
          if (updated.translatedSegments.length > 0 && editedSegments.length === 0) {
            setEditedSegments(updated.translatedSegments);
            setSpeakerMap(updated.speakerMap);
          }
        }
      } else if (res.jobs.length > 0) {
        setActiveJob(res.jobs[0]);
        setEditedSegments(res.jobs[0].translatedSegments);
        setSpeakerMap(res.jobs[0].speakerMap);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadDubbingJobs();
    const timer = setInterval(() => {
      void loadDubbingJobs();
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  const availableVoices = [...myVoices, ...libraryVoices].filter((v) => v.provider === provider);

  const handleStartDubbing = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!mediaFile) {
      setError('Upload a video or audio file to dub.');
      return;
    }

    setLoading(true);
    try {
      const form = new FormData();
      form.append('media', mediaFile);
      form.append('provider', provider);
      form.append('sourceLang', sourceLang);
      form.append('targetLang', targetLang);
      form.append('targetVoiceId', targetVoiceId);

      await apiFetch('/api/dubbing', { method: 'POST', body: form });
      setMediaFile(null);
      await loadDubbingJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to queue dubbing job.');
    } finally {
      setLoading(false);
    }
  };

  const handleResynthesize = async () => {
    if (!activeJob) return;
    setResynthBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/dubbing/${activeJob.id}/resynthesize`, {
        method: 'POST',
        body: JSON.stringify({
          translatedSegments: editedSegments,
          speakerMap,
        }),
      });
      await loadDubbingJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resynthesis failed.');
    } finally {
      setResynthBusy(false);
    }
  };

  const downloadSrt = (srt: string) => {
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dubbed_subtitles.srt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-zinc-50">AI Dubbing Studio</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Extract dialogue, translate scripts, review timing segments, assign target speaker voices, and export dubbed
          audio + SRT subtitles. (Timing-aligned audio dubbing; visual lip-syncing is not claimed.)
        </p>
      </div>

      <form onSubmit={handleStartDubbing} className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as ProviderId)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              <option value="gemini">Google Gemini</option>
              <option value="elevenlabs">ElevenLabs</option>
              <option value="openai">OpenAI</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Source Language</label>
            <select
              value={sourceLang}
              onChange={(e) => setSourceLang(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              <option value="auto">Auto-detect</option>
              <option value="English">English</option>
              <option value="Spanish">Spanish</option>
              <option value="French">French</option>
              <option value="German">German</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Target Language</label>
            <select
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              <option value="Spanish">Spanish</option>
              <option value="French">French</option>
              <option value="German">German</option>
              <option value="Japanese">Japanese</option>
              <option value="Arabic">Arabic</option>
              <option value="English">English</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Default Target Voice</label>
            <select
              value={targetVoiceId}
              onChange={(e) => setTargetVoiceId(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              {availableVoices.length === 0 ? (
                <option value="Kore">Kore</option>
              ) : (
                availableVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-medium text-zinc-200 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{mediaFile ? mediaFile.name : 'Upload Video or Audio'}</span>
            <input
              type="file"
              accept="audio/*,video/*"
              onChange={(e) => setMediaFile(e.target.files?.[0] || null)}
              className="hidden"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Languages className="w-4 h-4" />}
            <span>{loading ? 'Queuing Pipeline...' : 'Start AI Dubbing'}</span>
          </button>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}
      </form>

      {jobs.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3 h-fit">
            <h2 className="text-sm font-semibold text-zinc-100">Dubbing Jobs</h2>
            <div className="divide-y divide-white/[0.06]">
              {jobs.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => {
                    setActiveJob(j);
                    setEditedSegments(j.translatedSegments);
                    setSpeakerMap(j.speakerMap);
                  }}
                  className={`w-full text-left py-2.5 px-2 rounded transition-colors ${
                    activeJob?.id === j.id ? 'bg-indigo-600/15' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-zinc-100">
                      {j.sourceLang} → {j.targetLang}
                    </span>
                    <span className="font-mono text-zinc-400 tabular-nums">{j.progress}%</span>
                  </div>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Stage: {j.stage} · {j.status}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {activeJob && (
            <div className="lg:col-span-8 space-y-4">
              <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-100">
                    Pipeline Stage: {activeJob.stage} ({activeJob.status})
                  </span>
                  <span className="font-mono tabular-nums text-cyan-400">{activeJob.progress}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                  <div className="h-full bg-indigo-500 transition-all" style={{ width: `${activeJob.progress}%` }} />
                </div>
                {activeJob.errorMessage && <p className="text-xs text-red-400">{activeJob.errorMessage}</p>}
              </div>

              {activeJob.outputUrl && (
                <AudioPlayer
                  src={activeJob.outputUrl}
                  title={`Dubbed Audio (${activeJob.targetLang})`}
                  subtitle={`${activeJob.provider} · Timing-aligned dialogue`}
                />
              )}

              {editedSegments.length > 0 && (
                <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">Review & Edit Translated Dialogue</h3>
                    <div className="flex gap-2">
                      {activeJob.subtitleSrt && (
                        <button
                          type="button"
                          onClick={() => downloadSrt(activeJob.subtitleSrt)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-white/10 text-xs text-zinc-200 hover:bg-white/5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export SRT</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleResynthesize()}
                        disabled={resynthBusy}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
                      >
                        {resynthBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                        <span>Re-Synthesize Dub</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {editedSegments.map((seg, idx) => (
                      <div key={seg.id} className="rounded-lg border border-white/[0.07] bg-[#09090B] p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs text-zinc-400">
                          <span className="text-indigo-300 font-medium">{seg.speaker || 'Speaker 1'}</span>
                          <span className="font-mono tabular-nums">
                            {seg.start.toFixed(1)}s – {seg.end.toFixed(1)}s
                          </span>
                        </div>
                        <input
                          type="text"
                          value={seg.text}
                          onChange={(e) => {
                            const next = [...editedSegments];
                            next[idx] = { ...seg, text: e.target.value };
                            setEditedSegments(next);
                          }}
                          className="w-full rounded bg-[#111115] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
