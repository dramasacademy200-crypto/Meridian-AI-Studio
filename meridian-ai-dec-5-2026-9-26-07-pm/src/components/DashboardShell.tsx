import React, { useCallback, useEffect, useState } from 'react';
import {
  AudioLines,
  Bot,
  FolderKanban,
  History,
  KeyRound,
  Languages,
  LayoutDashboard,
  Layers,
  Library,
  LogOut,
  Menu,
  Mic,
  Music,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Volume2,
  Wand2,
  Waves,
  X,
} from 'lucide-react';
import { apiFetch, setMemorySessionToken } from '../api/client';
import type {
  ApiConnection,
  BackgroundJob,
  ElevenLabsAccountStatus,
  GenerationItem,
  ProjectRecord,
  ProviderCatalogItem,
  ProviderId,
  TtsEmotionOption,
  TtsLanguageOption,
  User,
  UserSettings,
  VoiceItem,
  VoiceSections,
  WorkspaceId,
} from '../types';
import { ApiConnectionCenter } from './ApiConnectionCenter';
import { MeridianLogo } from './MeridianLogo';
import { OverviewWorkspace } from './OverviewWorkspace';
import { AdminWorkspace } from './workspaces/AdminWorkspace';
import { AudioStudioWorkspace } from './workspaces/AudioStudioWorkspace';
import { DubbingWorkspace } from './workspaces/DubbingWorkspace';
import { HistoryWorkspace } from './workspaces/HistoryWorkspace';
import { IntelligenceWorkspace } from './workspaces/IntelligenceWorkspace';
import { MusicWorkspace } from './workspaces/MusicWorkspace';
import { ProjectsWorkspace } from './workspaces/ProjectsWorkspace';
import { SettingsWorkspace } from './workspaces/SettingsWorkspace';
import { SfxWorkspace } from './workspaces/SfxWorkspace';
import { SttWorkspace } from './workspaces/SttWorkspace';
import { TtsWorkspace } from './workspaces/TtsWorkspace';
import { VoiceAgentsWorkspace } from './workspaces/VoiceAgentsWorkspace';
import { VoiceChangerWorkspace } from './workspaces/VoiceChangerWorkspace';
import { VoiceCloningWorkspace } from './workspaces/VoiceCloningWorkspace';
import { VoiceDesignWorkspace } from './workspaces/VoiceDesignWorkspace';
import { VoiceLibraryWorkspace } from './workspaces/VoiceLibraryWorkspace';

interface DashboardShellProps {
  user: User;
  settings: UserSettings | null;
  onRefreshUser: () => Promise<void>;
  onLoggedOut: () => void;
}

interface NavGroup {
  label: string;
  items: Array<{ id: WorkspaceId; title: string; icon: React.ReactNode }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Studio',
    items: [
      { id: 'overview', title: 'Overview', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
      { id: 'tts', title: 'Text to Speech', icon: <Volume2 className="w-4 h-4 shrink-0" /> },
      { id: 'voice-library', title: 'Voice Library', icon: <Library className="w-4 h-4 shrink-0" /> },
      { id: 'voice-cloning', title: 'Voice Cloning', icon: <Mic className="w-4 h-4 shrink-0" /> },
      { id: 'voice-design', title: 'Voice Design', icon: <Wand2 className="w-4 h-4 shrink-0" /> },
      { id: 'voice-changer', title: 'Voice Changer', icon: <RefreshCw className="w-4 h-4 shrink-0" /> },
    ],
  },
  {
    label: 'Production',
    items: [
      { id: 'stt', title: 'Speech to Text', icon: <AudioLines className="w-4 h-4 shrink-0" /> },
      { id: 'dubbing', title: 'AI Dubbing', icon: <Languages className="w-4 h-4 shrink-0" /> },
      { id: 'sfx', title: 'Sound Effects', icon: <Waves className="w-4 h-4 shrink-0" /> },
      { id: 'music', title: 'AI Music', icon: <Music className="w-4 h-4 shrink-0" /> },
      { id: 'voice-agents', title: 'Voice Agents', icon: <Bot className="w-4 h-4 shrink-0" /> },
      { id: 'audio-studio', title: 'Audio Studio', icon: <Layers className="w-4 h-4 shrink-0" /> },
      { id: 'intelligence', title: 'Meridian Intelligence', icon: <Sparkles className="w-4 h-4 shrink-0" /> },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { id: 'projects', title: 'My Projects', icon: <FolderKanban className="w-4 h-4 shrink-0" /> },
      { id: 'history', title: 'Generation History', icon: <History className="w-4 h-4 shrink-0" /> },
      { id: 'api-connections', title: 'API Connections', icon: <KeyRound className="w-4 h-4 shrink-0" /> },
      { id: 'settings', title: 'Settings', icon: <Settings className="w-4 h-4 shrink-0" /> },
      { id: 'admin', title: 'Admin', icon: <Shield className="w-4 h-4 shrink-0" /> },
    ],
  },
];

export const DashboardShell: React.FC<DashboardShellProps> = ({
  user,
  settings,
  onRefreshUser,
  onLoggedOut,
}) => {
  const [activeWs, setActiveWs] = useState<WorkspaceId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [catalog, setCatalog] = useState<ProviderCatalogItem[]>([]);
  const [ttsLanguages, setTtsLanguages] = useState<TtsLanguageOption[]>([]);
  const [ttsEmotions, setTtsEmotions] = useState<TtsEmotionOption[]>([]);
  const [connections, setConnections] = useState<ApiConnection[]>([]);
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState(false);
  const [myVoices, setMyVoices] = useState<VoiceItem[]>([]);
  const [libraryVoices, setLibraryVoices] = useState<VoiceItem[]>([]);
  const [voiceSections, setVoiceSections] = useState<VoiceSections>({
    cloned: [],
    designed: [],
    imported: [],
    default: [],
  });
  const [elevenLabsStatus, setElevenLabsStatus] = useState<ElevenLabsAccountStatus | null>(null);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [generations, setGenerations] = useState<GenerationItem[]>([]);
  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Handoff state into TTS workspace
  const [ttsSeedText, setTtsSeedText] = useState<string | undefined>(undefined);
  const [ttsSeedProvider, setTtsSeedProvider] = useState<ProviderId | undefined>(undefined);
  const [ttsSeedVoiceId, setTtsSeedVoiceId] = useState<string | undefined>(undefined);

  const refreshConnections = useCallback(async () => {
    const [catRes, connRes] = await Promise.all([
      apiFetch<{
        providers: ProviderCatalogItem[];
        languages?: TtsLanguageOption[];
        emotions?: TtsEmotionOption[];
      }>('/api/providers/catalog'),
      apiFetch<{ connections: ApiConnection[]; serverGeminiConfigured: boolean }>('/api/connections'),
    ]);
    setCatalog(catRes.providers || []);
    if (catRes.languages) setTtsLanguages(catRes.languages);
    if (catRes.emotions) setTtsEmotions(catRes.emotions);
    setConnections(connRes.connections || []);
    setServerGeminiConfigured(Boolean(connRes.serverGeminiConfigured));
  }, []);

  const refreshWorkspaceData = useCallback(async () => {
    try {
      setLoadError(null);
      const [voicesRes, projRes, genRes, jobRes] = await Promise.all([
        apiFetch<{
          myVoices: VoiceItem[];
          libraryVoices: VoiceItem[];
          sections?: VoiceSections;
          elevenLabsStatus?: ElevenLabsAccountStatus;
        }>('/api/voices'),
        apiFetch<{ projects: ProjectRecord[] }>('/api/projects'),
        apiFetch<{ generations: GenerationItem[] }>('/api/generations'),
        apiFetch<{ jobs: BackgroundJob[] }>('/api/jobs'),
      ]);
      setMyVoices(voicesRes.myVoices);
      setLibraryVoices(voicesRes.libraryVoices);
      if (voicesRes.sections) {
        setVoiceSections(voicesRes.sections);
      }
      if (voicesRes.elevenLabsStatus) {
        setElevenLabsStatus(voicesRes.elevenLabsStatus);
      }
      setProjects(projRes.projects);
      setGenerations(genRes.generations);
      setJobs(jobRes.jobs);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load workspace resources.');
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshConnections(), refreshWorkspaceData()]);
  }, [refreshConnections, refreshWorkspaceData]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Poll background jobs only while any job is queued or processing
  useEffect(() => {
    const hasActiveJob = jobs.some((j) => j.status === 'queued' || j.status === 'processing');
    if (!hasActiveJob) return;
    const timer = setInterval(() => {
      void refreshWorkspaceData();
    }, 3500);
    return () => clearInterval(timer);
  }, [jobs, refreshWorkspaceData]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session state regardless
    }
    setMemorySessionToken(null);
    onLoggedOut();
  };

  const navigateTo = (ws: WorkspaceId) => {
    setActiveWs(ws);
    setMobileMenuOpen(false);
  };

  const handleUseVoiceInTts = (provider: ProviderId, voiceId: string) => {
    setTtsSeedProvider(provider);
    setTtsSeedVoiceId(voiceId);
    navigateTo('tts');
  };

  const handleOpenProjectInTts = (project: ProjectRecord) => {
    setTtsSeedText(project.text_content);
    setTtsSeedProvider(project.provider);
    setTtsSeedVoiceId(project.voice_id);
    navigateTo('tts');
  };

  const handleSendIntelligenceToTts = (scriptText: string) => {
    setTtsSeedText(scriptText);
    navigateTo('tts');
  };

  const connectedCount =
    new Set(connections.filter((c) => c.status === 'connected').map((c) => c.provider)).size +
    (serverGeminiConfigured && !connections.some((c) => c.provider === 'gemini' && c.status === 'connected') ? 1 : 0);

  const activeNavTitle =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeWs)?.title || 'Overview';

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
        <MeridianLogo compact />
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-3.5" aria-label="Workspace navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-0.5">
            <p className="px-3 pb-0.5 text-[10px] font-medium text-zinc-500 uppercase tracking-wider">
              {group.label}
            </p>
            {group.items.map((item) => {
              const active = activeWs === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.title}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-white/[0.08] space-y-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-zinc-100 truncate">{user.name}</p>
          <p className="text-[11px] text-zinc-500 truncate">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-xs text-zinc-300 transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-white/[0.08] bg-[#0D0D11] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[82vw] bg-[#0D0D11] border-r border-white/[0.08] h-full z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090B]/95 backdrop-blur-md px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-white/10 text-zinc-300 hover:bg-white/5"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-zinc-100 truncate">{activeNavTitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => navigateTo('api-connections')}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/10 hover:border-indigo-500/40 bg-[#111115] text-xs text-zinc-300 transition-colors whitespace-nowrap shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
              <span className="font-mono tabular-nums">{connectedCount}</span>
              <span>Connected</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-5 sm:px-8 py-8 max-w-7xl w-full mx-auto">
          {loadError && (
            <div className="mb-6 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300 flex items-center justify-between gap-4">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void refreshAll()}
                className="underline hover:text-red-200 whitespace-nowrap shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {activeWs === 'overview' && (
            <OverviewWorkspace
              userName={user.name}
              catalog={catalog}
              connections={connections}
              serverGeminiConfigured={serverGeminiConfigured}
              projects={projects}
              generations={generations}
              jobs={jobs}
              onNavigate={navigateTo}
              onRefreshConnections={refreshConnections}
            />
          )}

          {activeWs === 'api-connections' && (
            <ApiConnectionCenter
              catalog={catalog}
              connections={connections}
              serverGeminiConfigured={serverGeminiConfigured}
              onRefresh={refreshAll}
            />
          )}

          {activeWs === 'tts' && (
            <TtsWorkspace
              catalog={catalog}
              languages={ttsLanguages}
              emotions={ttsEmotions}
              connections={connections}
              serverGeminiConfigured={serverGeminiConfigured}
              myVoices={myVoices}
              libraryVoices={libraryVoices}
              settings={settings}
              initialText={ttsSeedText}
              initialProvider={ttsSeedProvider}
              initialVoiceId={ttsSeedVoiceId}
              generations={generations}
              jobs={jobs}
              onRefreshData={refreshWorkspaceData}
            />
          )}

          {activeWs === 'voice-library' && (
            <VoiceLibraryWorkspace
              myVoices={myVoices}
              libraryVoices={libraryVoices}
              voiceSections={voiceSections}
              elevenLabsStatus={elevenLabsStatus}
              onRefresh={refreshWorkspaceData}
              onUseInTts={handleUseVoiceInTts}
            />
          )}

          {activeWs === 'voice-cloning' && (
            <VoiceCloningWorkspace
              connections={connections}
              myVoices={myVoices}
              elevenLabsStatus={elevenLabsStatus}
              onRefresh={refreshWorkspaceData}
              onUseInTts={handleUseVoiceInTts}
            />
          )}

          {activeWs === 'voice-design' && (
            <VoiceDesignWorkspace myVoices={myVoices} onRefresh={refreshWorkspaceData} />
          )}

          {activeWs === 'voice-changer' && (
            <VoiceChangerWorkspace
              connections={connections}
              myVoices={myVoices}
              libraryVoices={libraryVoices}
            />
          )}

          {activeWs === 'stt' && <SttWorkspace catalog={catalog} />}

          {activeWs === 'dubbing' && (
            <DubbingWorkspace libraryVoices={libraryVoices} myVoices={myVoices} />
          )}

          {activeWs === 'sfx' && (
            <SfxWorkspace
              connections={connections}
              generations={generations}
              onRefresh={refreshWorkspaceData}
            />
          )}

          {activeWs === 'music' && (
            <MusicWorkspace generations={generations} onRefresh={refreshWorkspaceData} />
          )}

          {activeWs === 'voice-agents' && <VoiceAgentsWorkspace />}

          {activeWs === 'audio-studio' && (
            <AudioStudioWorkspace
              generations={generations}
              projects={projects}
              onRefresh={refreshWorkspaceData}
            />
          )}

          {activeWs === 'intelligence' && (
            <IntelligenceWorkspace catalog={catalog} onSendToTts={handleSendIntelligenceToTts} />
          )}

          {activeWs === 'projects' && (
            <ProjectsWorkspace
              projects={projects}
              onRefresh={refreshWorkspaceData}
              onOpenInTts={handleOpenProjectInTts}
              onOpenInStudio={() => navigateTo('audio-studio')}
            />
          )}

          {activeWs === 'history' && (
            <HistoryWorkspace
              generations={generations}
              jobs={jobs}
              onRefresh={refreshWorkspaceData}
            />
          )}

          {activeWs === 'settings' && (
            <SettingsWorkspace
              user={user}
              settings={settings}
              onRefreshSettings={onRefreshUser}
              onAccountDeleted={onLoggedOut}
            />
          )}

          {activeWs === 'admin' && (
            <AdminWorkspace user={user} onRefreshUser={onRefreshUser} />
          )}
        </main>
      </div>
    </div>
  );
};
