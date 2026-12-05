import React, { useMemo, useState } from 'react';
import { Download, Loader2, Play, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { BackgroundJob, GenerationItem } from '../../types';
import { downloadAudioFile, formatAudioClock } from '../../utils/audioDownload';
import { AudioPlayer } from '../AudioPlayer';

interface HistoryWorkspaceProps {
  generations: GenerationItem[];
  jobs: BackgroundJob[];
  onRefresh: () => Promise<void>;
}

export const HistoryWorkspace: React.FC<HistoryWorkspaceProps> = ({ generations, jobs, onRefresh }) => {
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [activeAudio, setActiveAudio] = useState<GenerationItem | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return generations.filter((g) => {
      if (typeFilter !== 'all' && g.type !== typeFilter) return false;
      if (statusFilter !== 'all' && g.status !== statusFilter) return false;
      return true;
    });
  }, [generations, typeFilter, statusFilter]);

  const handleDownloadRow = async (g: GenerationItem) => {
    if (!g.downloadUrl) return;
    setDownloadError(null);
    setDownloadingId(g.id);
    try {
      await downloadAudioFile({
        url: g.downloadUrl,
        filename: g.filename,
        title: g.title,
        voiceName: g.voiceName || g.voiceId,
        provider: g.provider,
        mimeType: g.mimeType,
      });
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">Generation History</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Replay completed audio, inspect failed runs accurately, retry background jobs, and manage exports.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by generation type"
            className="rounded-lg bg-[#111115] border border-white/10 px-3 py-2 text-xs text-zinc-100"
          >
            <option value="all">All Types</option>
            <option value="tts">Text to Speech</option>
            <option value="voice_changer">Voice Changer</option>
            <option value="sfx">Sound Effects</option>
            <option value="music">AI Music</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded-lg bg-[#111115] border border-white/10 px-3 py-2 text-xs text-zinc-100"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="processing">Processing</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </div>

      {downloadError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {downloadError}
        </div>
      )}

      {activeAudio?.downloadUrl && activeAudio.fileAvailable !== false && (
        <AudioPlayer
          src={activeAudio.downloadUrl}
          title={activeAudio.title}
          providerName={activeAudio.provider}
          voiceName={activeAudio.voiceName || activeAudio.voiceId}
          subtitle={activeAudio.model}
          filename={activeAudio.filename}
          mimeType={activeAudio.mimeType}
          initialDurationSec={activeAudio.durationSec}
        />
      )}

      {jobs.length > 0 && (
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Background Jobs</h2>
          <div className="divide-y divide-white/[0.06]">
            {jobs.slice(0, 8).map((j) => (
              <div key={j.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-medium text-zinc-200">{j.type.replace(/_/g, ' ')}</p>
                  <p className="text-zinc-500 font-mono tabular-nums">
                    {j.status} · {j.progress}% {j.errorMessage ? `· ${j.errorMessage}` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  {(j.status === 'failed' || j.status === 'cancelled') && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/jobs/${j.id}/retry`, { method: 'POST' });
                        await onRefresh();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/10 text-zinc-200 hover:bg-white/5"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  )}
                  {(j.status === 'queued' || j.status === 'processing') && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/jobs/${j.id}/cancel`, { method: 'POST' });
                        await onRefresh();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/20 text-red-300 hover:bg-red-500/10"
                    >
                      <XCircle className="w-3 h-3" />
                      <span>Cancel</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-white/[0.08] bg-[#111115] overflow-hidden">
        {filtered.length === 0 ? (
          <p className="p-10 text-center text-xs text-zinc-500">No generation history entries match your filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] text-zinc-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Title</th>
                  <th className="py-3 px-4 font-medium">Type</th>
                  <th className="py-3 px-4 font-medium">Provider / Model</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Duration</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-zinc-200">
                {filtered.map((g) => {
                  const canAccessFile = g.status === 'completed' && Boolean(g.downloadUrl) && g.fileAvailable !== false;
                  return (
                    <tr key={g.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 max-w-[240px]">
                        <p className="font-medium truncate">{g.title}</p>
                        <p className="text-[11px] text-zinc-500 font-mono">
                          {new Date(g.createdAt).toLocaleString()}
                        </p>
                        {g.status === 'failed' && g.errorMessage && (
                          <p className="text-[11px] text-red-400 mt-0.5">{g.errorMessage}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-zinc-400">{g.type}</td>
                      <td className="py-3 px-4 font-mono text-zinc-400">
                        {g.provider} · {g.model}
                        {g.voiceName ? ` · ${g.voiceName}` : ''}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            g.status === 'completed'
                              ? canAccessFile
                                ? 'text-emerald-400'
                                : 'text-amber-400'
                              : g.status === 'failed'
                                ? 'text-red-400'
                                : 'text-amber-300'
                          }
                        >
                          {g.status === 'completed' && !canAccessFile ? 'expired' : g.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-zinc-400">
                        {typeof g.durationSec === 'number' && g.durationSec > 0 ? formatAudioClock(g.durationSec) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {canAccessFile && (
                            <>
                              <button
                                type="button"
                                onClick={() => setActiveAudio(g)}
                                aria-label={`Play ${g.title}`}
                                className="p-1.5 rounded border border-white/10 hover:bg-white/5 text-zinc-200"
                              >
                                <Play className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadRow(g)}
                                disabled={downloadingId === g.id}
                                aria-label={`Download ${g.title}`}
                                className="p-1.5 rounded border border-white/10 hover:bg-white/5 disabled:opacity-50 text-zinc-200"
                              >
                                {downloadingId === g.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/generations/${g.id}`, { method: 'DELETE' });
                              if (activeAudio?.id === g.id) setActiveAudio(null);
                              await onRefresh();
                            }}
                            aria-label={`Delete ${g.title}`}
                            className="p-1.5 rounded border border-red-500/20 hover:bg-red-500/10 text-red-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
