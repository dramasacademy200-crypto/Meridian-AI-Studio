import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Loader2,
  Play,
  Plus,
  Redo2,
  Save,
  Scissors,
  Square,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { GenerationItem, ProjectRecord } from '../../types';
import { probeAudioDuration, renderTimelineToWav } from '../../utils/audioMixer';
import {
  addClipToTrack,
  addTrack,
  commitTimelineChange,
  computeTimelineTotalDuration,
  createInitialStudioHistory,
  deleteClip,
  duplicateClip,
  redoTimeline,
  splitClipAtTime,
  undoTimeline,
  updateClip,
  type StudioClip,
  type StudioHistoryState,
} from '../../utils/studioEngine';

interface AudioStudioWorkspaceProps {
  generations: GenerationItem[];
  projects: ProjectRecord[];
  onRefresh: () => Promise<void>;
}

export const AudioStudioWorkspace: React.FC<AudioStudioWorkspaceProps> = ({
  generations,
  projects,
  onRefresh,
}) => {
  const [selectedProjectId, setSelectedProjectId] = useState<string>(projects[0]?.id || '');
  const [history, setHistory] = useState<StudioHistoryState>(() => {
    try {
      const parsed = projects[0]?.timeline_json ? JSON.parse(projects[0].timeline_json) : undefined;
      return createInitialStudioHistory(parsed);
    } catch {
      return createInitialStudioHistory();
    }
  });

  const [playheadSec, setPlayheadSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedClipRef, setSelectedClipRef] = useState<{ trackId: string; clipId: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activePlaybackNodesRef = useRef<{ ctx: AudioContext; timer: number } | null>(null);

  const timeline = history.present;
  const totalSec = useMemo(() => computeTimelineTotalDuration(timeline), [timeline]);
  const pixelsPerSec = 42;

  const selectedClip: StudioClip | null = useMemo(() => {
    if (!selectedClipRef) return null;
    const t = timeline.tracks.find((tr) => tr.id === selectedClipRef.trackId);
    return t?.clips.find((c) => c.id === selectedClipRef.clipId) || null;
  }, [timeline, selectedClipRef]);

  const handleLoadProject = (projId: string) => {
    setSelectedProjectId(projId);
    const proj = projects.find((p) => p.id === projId);
    if (proj?.timeline_json) {
      try {
        setHistory(createInitialStudioHistory(JSON.parse(proj.timeline_json)));
        setSelectedClipRef(null);
      } catch {
        setHistory(createInitialStudioHistory());
      }
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('kind', 'studio_clip');
      if (selectedProjectId) form.append('projectId', selectedProjectId);
      const res = await apiFetch<{ file: { filename: string; downloadUrl: string } }>('/api/files/upload', {
        method: 'POST',
        body: form,
      });
      const dur = await probeAudioDuration(res.file.downloadUrl);
      const targetTrackId = timeline.tracks[0]?.id;
      if (!targetTrackId) return;
      const clip: StudioClip = {
        id: `clip-${Date.now()}`,
        name: res.file.filename,
        url: res.file.downloadUrl,
        startSec: playheadSec,
        durationSec: dur,
        trimStartSec: 0,
        trimEndSec: 0,
        volume: 1,
        fadeInSec: 0.05,
        fadeOutSec: 0.05,
      };
      setHistory((h) => commitTimelineChange(h, addClipToTrack(h.present, targetTrackId, clip)));
      setSelectedClipRef({ trackId: targetTrackId, clipId: clip.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import audio file.');
    }
  };

  const handleAddGenerationClip = async (gen: GenerationItem) => {
    if (!gen.downloadUrl || timeline.tracks.length === 0) return;
    const dur = gen.durationSec || (await probeAudioDuration(gen.downloadUrl));
    const trackId = timeline.tracks[0].id;
    const clip: StudioClip = {
      id: `clip-${Date.now()}`,
      name: gen.title,
      url: gen.downloadUrl,
      startSec: playheadSec,
      durationSec: dur,
      trimStartSec: 0,
      trimEndSec: 0,
      volume: 1,
      fadeInSec: 0.05,
      fadeOutSec: 0.05,
    };
    setHistory((h) => commitTimelineChange(h, addClipToTrack(h.present, trackId, clip)));
    setSelectedClipRef({ trackId, clipId: clip.id });
  };

  const stopPlayback = () => {
    if (activePlaybackNodesRef.current) {
      window.clearInterval(activePlaybackNodesRef.current.timer);
      void activePlaybackNodesRef.current.ctx.close();
      activePlaybackNodesRef.current = null;
    }
    setIsPlaying(false);
  };

  const startPlayback = async () => {
    stopPlayback();
    setIsPlaying(true);
    const ctx = new AudioContext();
    const startOffset = playheadSec;
    const wallStart = ctx.currentTime;
    const anySolo = timeline.tracks.some((t) => t.solo);
    const activeTracks = timeline.tracks.filter((t) => (anySolo ? t.solo : !t.muted));

    for (const track of activeTracks) {
      for (const clip of track.clips) {
        const effectiveDur = Math.max(0.1, clip.durationSec - clip.trimStartSec - clip.trimEndSec);
        const clipEnd = clip.startSec + effectiveDur;
        if (clipEnd <= startOffset) continue;

        try {
          const resp = await fetch(clip.url, { credentials: 'include' });
          const buf = await resp.arrayBuffer();
          const audioBuf = await ctx.decodeAudioData(buf);
          const source = ctx.createBufferSource();
          source.buffer = audioBuf;

          const gain = ctx.createGain();
          gain.gain.value = track.volume * clip.volume;
          source.connect(gain);
          gain.connect(ctx.destination);

          const delay = Math.max(0, clip.startSec - startOffset);
          const offsetInside = Math.max(0, startOffset - clip.startSec);
          const playDur = Math.max(0.05, effectiveDur - offsetInside);
          source.start(wallStart + delay, clip.trimStartSec + offsetInside, playDur);
        } catch {
          // Skip undecodable URL
        }
      }
    }

    const timer = window.setInterval(() => {
      const elapsed = ctx.currentTime - wallStart;
      const nextPos = startOffset + elapsed;
      if (nextPos >= totalSec) {
        stopPlayback();
        setPlayheadSec(0);
      } else {
        setPlayheadSec(Number(nextPos.toFixed(2)));
      }
    }, 80);

    activePlaybackNodesRef.current = { ctx, timer };
  };

  const handleExportMaster = async () => {
    setExporting(true);
    setError(null);
    try {
      const wavBlob = await renderTimelineToWav(timeline);
      const url = URL.createObjectURL(wavBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'meridian_studio_master.wav';
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Rendered and downloaded mixed 44.1 kHz WAV master.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WAV export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleSaveTimeline = async () => {
    setSaving(true);
    setError(null);
    try {
      if (selectedProjectId) {
        await apiFetch(`/api/projects/${selectedProjectId}`, {
          method: 'PATCH',
          body: JSON.stringify({ timeline }),
        });
      } else {
        const res = await apiFetch<{ project: ProjectRecord }>('/api/projects', {
          method: 'POST',
          body: JSON.stringify({
            name: 'Audio Studio Mix',
            description: 'Multi-track audio studio project',
            timeline,
          }),
        });
        setSelectedProjectId(res.project.id);
      }
      setNotice('Timeline saved to project.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save timeline.');
    } finally {
      setSaving(false);
    }
  };

  const audioGenerations = generations.filter((g) => g.status === 'completed' && g.downloadUrl);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">Audio Studio</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Multi-track timeline with clip splitting, trimming, fade envelopes, mute/solo mixing, and 44.1 kHz WAV
            master export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedProjectId}
            onChange={(e) => handleLoadProject(e.target.value)}
            aria-label="Select project timeline"
            className="rounded-lg bg-[#111115] border border-white/10 px-3 py-2 text-xs text-zinc-100"
          >
            <option value="">New Unsaved Timeline</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleSaveTimeline()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-medium text-zinc-200"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Timeline'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportMaster()}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-xs font-semibold text-white"
          >
            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>{exporting ? 'Rendering...' : 'Export WAV Master'}</span>
          </button>
        </div>
      </div>

      {/* Transport & Edit Toolbar */}
      <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (isPlaying ? stopPlayback() : void startPlayback())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
          >
            {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Stop' : 'Play Mix'}</span>
          </button>

          <span className="font-mono text-xs text-cyan-300 tabular-nums px-2">
            Playhead: {playheadSec.toFixed(2)}s / {totalSec.toFixed(2)}s
          </span>

          <button
            type="button"
            onClick={() => setHistory((h) => undoTimeline(h))}
            disabled={history.past.length === 0}
            aria-label="Undo timeline edit"
            className="p-2 rounded-lg border border-white/10 hover:bg-white/5 disabled:opacity-40 text-zinc-200"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setHistory((h) => redoTimeline(h))}
            disabled={history.future.length === 0}
            aria-label="Redo timeline edit"
            className="p-2 rounded-lg border border-white/10 hover:bg-white/5 disabled:opacity-40 text-zinc-200"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-xs text-zinc-200 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Import Audio</span>
            <input type="file" accept="audio/*" onChange={(e) => void handleImportFile(e)} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => setHistory((h) => commitTimelineChange(h, addTrack(h.present)))}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Track</span>
          </button>
        </div>
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}
      {notice && <p className="text-xs text-emerald-400">{notice}</p>}

      {/* Timeline Grid */}
      <div className="rounded-xl border border-white/[0.08] bg-[#111115] overflow-hidden">
        {/* Time Ruler */}
        <div className="flex border-b border-white/[0.08] bg-[#09090B]">
          <div className="w-52 shrink-0 px-4 py-2 text-xs font-medium text-zinc-500 border-r border-white/[0.08]">
            Tracks ({timeline.tracks.length})
          </div>
          <div className="flex-1 overflow-x-auto relative">
            <div
              style={{ width: Math.max(700, totalSec * pixelsPerSec) }}
              className="h-8 relative cursor-pointer"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const sec = Math.max(0, (e.clientX - rect.left) / pixelsPerSec);
                setPlayheadSec(Number(sec.toFixed(2)));
              }}
            >
              {Array.from({ length: Math.ceil(totalSec) + 1 }, (_, s) => (
                <div
                  key={s}
                  style={{ left: s * pixelsPerSec }}
                  className="absolute top-0 bottom-0 border-l border-white/10 pl-1 text-[10px] font-mono text-zinc-500 tabular-nums"
                >
                  {s}s
                </div>
              ))}
              <div
                style={{ left: playheadSec * pixelsPerSec }}
                className="absolute top-0 bottom-0 w-0.5 bg-cyan-400 z-10 pointer-events-none"
              />
            </div>
          </div>
        </div>

        {/* Track Rows */}
        <div className="divide-y divide-white/[0.06]">
          {timeline.tracks.map((track) => (
            <div key={track.id} className="flex min-h-[84px]">
              <div className="w-52 shrink-0 p-3 border-r border-white/[0.08] space-y-2 bg-[#111115]">
                <input
                  type="text"
                  value={track.name}
                  onChange={(e) =>
                    setHistory((h) =>
                      commitTimelineChange(h, {
                        tracks: h.present.tracks.map((t) => (t.id === track.id ? { ...t, name: e.target.value } : t)),
                      })
                    )
                  }
                  aria-label={`Track name ${track.name}`}
                  className="w-full bg-transparent text-xs font-medium text-zinc-100 focus:outline-none border-b border-transparent focus:border-indigo-500"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setHistory((h) =>
                        commitTimelineChange(h, {
                          tracks: h.present.tracks.map((t) => (t.id === track.id ? { ...t, muted: !t.muted } : t)),
                        })
                      )
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-mono ${
                      track.muted ? 'bg-red-500/20 text-red-300' : 'bg-white/5 text-zinc-400'
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setHistory((h) =>
                        commitTimelineChange(h, {
                          tracks: h.present.tracks.map((t) => (t.id === track.id ? { ...t, solo: !t.solo } : t)),
                        })
                      )
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-mono ${
                      track.solo ? 'bg-amber-500/20 text-amber-300' : 'bg-white/5 text-zinc-400'
                    }`}
                  >
                    S
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1.2}
                    step={0.05}
                    value={track.volume}
                    onChange={(e) =>
                      setHistory((h) =>
                        commitTimelineChange(h, {
                          tracks: h.present.tracks.map((t) =>
                            t.id === track.id ? { ...t, volume: Number(e.target.value) } : t
                          ),
                        })
                      )
                    }
                    aria-label={`${track.name} volume`}
                    className="w-20 accent-indigo-500"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-x-auto relative bg-[#09090B]/60">
                <div style={{ width: Math.max(700, totalSec * pixelsPerSec) }} className="h-full relative py-2">
                  <div
                    style={{ left: playheadSec * pixelsPerSec }}
                    className="absolute top-0 bottom-0 w-0.5 bg-cyan-400/50 z-10 pointer-events-none"
                  />
                  {track.clips.map((clip) => {
                    const effectiveLen = Math.max(0.2, clip.durationSec - clip.trimStartSec - clip.trimEndSec);
                    const isSelected = selectedClipRef?.clipId === clip.id && selectedClipRef?.trackId === track.id;
                    return (
                      <button
                        key={clip.id}
                        type="button"
                        onClick={() => setSelectedClipRef({ trackId: track.id, clipId: clip.id })}
                        style={{
                          left: clip.startSec * pixelsPerSec,
                          width: Math.max(36, effectiveLen * pixelsPerSec),
                        }}
                        className={`absolute top-2 bottom-2 rounded-lg px-2.5 py-1 text-left border overflow-hidden transition-colors ${
                          isSelected
                            ? 'bg-indigo-600/35 border-cyan-400 text-zinc-50'
                            : 'bg-indigo-600/20 border-indigo-400/40 text-zinc-200 hover:bg-indigo-600/30'
                        }`}
                      >
                        <p className="text-[11px] font-medium truncate">{clip.name}</p>
                        <p className="text-[10px] font-mono text-zinc-400 tabular-nums">
                          {effectiveLen.toFixed(1)}s
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Selected Clip Inspector + Media Bin */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-zinc-100">Clip Inspector</h2>
          {!selectedClip || !selectedClipRef ? (
            <p className="text-xs text-zinc-500 py-4">
              Select a clip on the timeline to move, split at playhead, trim, adjust fades, duplicate, or delete.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-cyan-300">{selectedClip.name}</p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setHistory((h) =>
                        commitTimelineChange(
                          h,
                          splitClipAtTime(h.present, selectedClipRef.trackId, selectedClip.id, playheadSec)
                        )
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
                  >
                    <Scissors className="w-3 h-3" />
                    <span>Split at Playhead</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setHistory((h) =>
                        commitTimelineChange(h, duplicateClip(h.present, selectedClipRef.trackId, selectedClip.id))
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Duplicate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHistory((h) =>
                        commitTimelineChange(h, deleteClip(h.present, selectedClipRef.trackId, selectedClip.id))
                      );
                      setSelectedClipRef(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-500/25 hover:bg-red-500/10 text-xs text-red-300"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-zinc-400">Start (s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={selectedClip.startSec}
                    onChange={(e) =>
                      setHistory((h) =>
                        commitTimelineChange(
                          h,
                          updateClip(h.present, selectedClipRef.trackId, selectedClip.id, {
                            startSec: Number(e.target.value),
                          })
                        )
                      )
                    }
                    className="w-full rounded bg-[#09090B] border border-white/10 px-2.5 py-1.5 font-mono text-zinc-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Trim Start (s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={selectedClip.trimStartSec}
                    onChange={(e) =>
                      setHistory((h) =>
                        commitTimelineChange(
                          h,
                          updateClip(h.present, selectedClipRef.trackId, selectedClip.id, {
                            trimStartSec: Number(e.target.value),
                          })
                        )
                      )
                    }
                    className="w-full rounded bg-[#09090B] border border-white/10 px-2.5 py-1.5 font-mono text-zinc-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Trim End (s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={selectedClip.trimEndSec}
                    onChange={(e) =>
                      setHistory((h) =>
                        commitTimelineChange(
                          h,
                          updateClip(h.present, selectedClipRef.trackId, selectedClip.id, {
                            trimEndSec: Number(e.target.value),
                          })
                        )
                      )
                    }
                    className="w-full rounded bg-[#09090B] border border-white/10 px-2.5 py-1.5 font-mono text-zinc-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Fade In (s)</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    value={selectedClip.fadeInSec}
                    onChange={(e) =>
                      setHistory((h) =>
                        commitTimelineChange(
                          h,
                          updateClip(h.present, selectedClipRef.trackId, selectedClip.id, {
                            fadeInSec: Number(e.target.value),
                          })
                        )
                      )
                    }
                    className="w-full rounded bg-[#09090B] border border-white/10 px-2.5 py-1.5 font-mono text-zinc-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Fade Out (s)</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    value={selectedClip.fadeOutSec}
                    onChange={(e) =>
                      setHistory((h) =>
                        commitTimelineChange(
                          h,
                          updateClip(h.present, selectedClipRef.trackId, selectedClip.id, {
                            fadeOutSec: Number(e.target.value),
                          })
                        )
                      )
                    }
                    className="w-full rounded bg-[#09090B] border border-white/10 px-2.5 py-1.5 font-mono text-zinc-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Clip Gain</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={1.5}
                    value={selectedClip.volume}
                    onChange={(e) =>
                      setHistory((h) =>
                        commitTimelineChange(
                          h,
                          updateClip(h.present, selectedClipRef.trackId, selectedClip.id, {
                            volume: Number(e.target.value),
                          })
                        )
                      )
                    }
                    className="w-full rounded bg-[#09090B] border border-white/10 px-2.5 py-1.5 font-mono text-zinc-100"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Generated Audio Bin</h2>
          {audioGenerations.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4">
              Generate speech, sound effects, or music—or import an audio file above—to add clips to your tracks.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06] max-h-56 overflow-y-auto">
              {audioGenerations.map((g) => (
                <div key={g.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-200 truncate">{g.title}</p>
                    <p className="text-xs text-zinc-500">
                      {g.type} · {g.provider}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleAddGenerationClip(g)}
                    className="px-2.5 py-1 rounded-md border border-white/10 hover:bg-white/5 text-xs text-cyan-300 shrink-0"
                  >
                    Add to Track 1
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
