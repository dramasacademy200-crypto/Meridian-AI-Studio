import React from 'react';
import {
  ArrowRight,
  AudioLines,
  Bot,
  FolderKanban,
  Languages,
  Mic,
  Music,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  ApiConnection,
  BackgroundJob,
  GenerationItem,
  ProjectRecord,
  ProviderCatalogItem,
  WorkspaceId,
} from '../types';
import { downloadAudioFile } from '../utils/audioDownload';
import { ApiConnectionCenter } from './ApiConnectionCenter';

interface OverviewWorkspaceProps {
  userName: string;
  catalog: ProviderCatalogItem[];
  connections: ApiConnection[];
  serverGeminiConfigured: boolean;
  projects: ProjectRecord[];
  generations: GenerationItem[];
  jobs: BackgroundJob[];
  onNavigate: (ws: WorkspaceId) => void;
  onRefreshConnections: () => Promise<void>;
}

export const OverviewWorkspace: React.FC<OverviewWorkspaceProps> = ({
  userName,
  catalog,
  connections,
  serverGeminiConfigured,
  projects,
  generations,
  jobs,
  onNavigate,
  onRefreshConnections,
}) => {
  const activeProvidersCount =
    new Set(connections.filter((c) => c.status === 'connected').map((c) => c.provider)).size +
    (serverGeminiConfigured && !connections.some((c) => c.provider === 'gemini' && c.status === 'connected') ? 1 : 0);

  const quickTools: Array<{ id: WorkspaceId; title: string; detail: string; icon: React.ReactNode }> = [
    { id: 'tts', title: 'Text to Speech', detail: 'Long-form & multi-speaker narration', icon: <Volume2 className="w-4 h-4 text-indigo-400" /> },
    { id: 'voice-cloning', title: 'Voice Cloning', detail: 'Authorized sample cloning', icon: <Mic className="w-4 h-4 text-cyan-400" /> },
    { id: 'stt', title: 'Speech to Text', detail: 'Timestamped transcription & SRT', icon: <AudioLines className="w-4 h-4 text-indigo-400" /> },
    { id: 'dubbing', title: 'AI Dubbing', detail: 'Multi-stage localized dubbing', icon: <Languages className="w-4 h-4 text-cyan-400" /> },
    { id: 'music', title: 'AI Music', detail: 'Lyria composition & instrumentals', icon: <Music className="w-4 h-4 text-indigo-400" /> },
    { id: 'voice-agents', title: 'Voice Agents', detail: 'Gemini 4 Live conversational agents', icon: <Bot className="w-4 h-4 text-cyan-400" /> },
    { id: 'audio-studio', title: 'Audio Studio', detail: 'Multi-track timeline & WAV master', icon: <FolderKanban className="w-4 h-4 text-indigo-400" /> },
    { id: 'intelligence', title: 'Meridian Intelligence', detail: 'Script & voiceover partner', icon: <Sparkles className="w-4 h-4 text-cyan-400" /> },
  ];

  return (
    <div className="space-y-10">
      {/* Studio Overview Header & Metrics */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-zinc-50">
            Welcome back, {userName.split(' ')[0]}
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Manage your connected AI providers below and launch any audio production workspace.
          </p>
        </div>

        <div className="flex items-center gap-6 text-xs text-zinc-400">
          <div>
            <span className="font-mono text-lg font-semibold text-zinc-100 tabular-nums">{activeProvidersCount}</span>
            <span className="ml-1.5">Active Providers</span>
          </div>
          <span className="text-zinc-700">/</span>
          <div>
            <span className="font-mono text-lg font-semibold text-zinc-100 tabular-nums">{projects.length}</span>
            <span className="ml-1.5">Projects</span>
          </div>
          <span className="text-zinc-700">/</span>
          <div>
            <span className="font-mono text-lg font-semibold text-zinc-100 tabular-nums">{generations.length}</span>
            <span className="ml-1.5">Generations</span>
          </div>
        </div>
      </div>

      {/* API Connection Center placed prominently at the top of the dashboard per spec */}
      <ApiConnectionCenter
        catalog={catalog}
        connections={connections}
        serverGeminiConfigured={serverGeminiConfigured}
        onRefresh={onRefreshConnections}
      />

      {/* Quick Workspace Launcher */}
      <section className="space-y-4 pt-4 border-t border-white/[0.08]">
        <h2 className="font-display text-xl font-semibold text-zinc-100">Creative Workspaces</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {quickTools.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => onNavigate(tool.id)}
              className="text-left rounded-xl border border-white/[0.08] hover:border-indigo-500/40 bg-[#111115] p-4 transition-colors group space-y-3"
            >
              <div className="flex items-center justify-between">
                {tool.icon}
                <ArrowRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-zinc-300 transition-colors" />
              </div>
              <div>
                <p className="text-sm font-semibold text-zinc-100">{tool.title}</p>
                <p className="text-xs text-zinc-400 mt-0.5">{tool.detail}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Recent Generations & Active Jobs */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-white/[0.08]">
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-zinc-100">Recent Generations</h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs text-indigo-400 hover:text-indigo-300"
            >
              View all
            </button>
          </div>
          {generations.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6">
              No audio generated yet. Open Text to Speech, AI Music, or Sound Effects to create your first asset.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {generations.slice(0, 5).map((g) => (
                <div key={g.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-100 truncate">{g.title}</p>
                    <p className="text-xs text-zinc-500">
                      {g.type.toUpperCase()} · {g.provider} · {g.status}
                    </p>
                  </div>
                  {g.downloadUrl && g.fileAvailable !== false ? (
                    <button
                      type="button"
                      onClick={() => {
                        void downloadAudioFile({
                          url: g.downloadUrl!,
                          filename: g.filename,
                          title: g.title,
                          voiceName: g.voiceName || g.voiceId,
                          provider: g.provider,
                          mimeType: g.mimeType,
                        }).catch(() => {});
                      }}
                      className="text-xs text-cyan-400 hover:text-cyan-300 whitespace-nowrap shrink-0"
                    >
                      Download
                    </button>
                  ) : (
                    <span className="text-[11px] text-zinc-600 whitespace-nowrap shrink-0">Unavailable</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-zinc-100">Background Task Queue</h3>
            <span className="font-mono text-xs text-zinc-500 tabular-nums">{jobs.length} tracked</span>
          </div>
          {jobs.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6">
              Long-form TTS and dubbing pipelines appear here with live progress and retry controls.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {jobs.slice(0, 5).map((j) => (
                <div key={j.id} className="py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-200">{j.type.replace(/_/g, ' ')}</span>
                    <span className="font-mono text-zinc-400 tabular-nums">
                      {j.status} · {j.progress}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        j.status === 'failed' ? 'bg-red-500' : j.status === 'completed' ? 'bg-emerald-500' : 'bg-indigo-500'
                      }`}
                      style={{ width: `${j.progress}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
