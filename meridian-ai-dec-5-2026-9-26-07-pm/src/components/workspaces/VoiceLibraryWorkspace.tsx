import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  GitCompare,
  Heart,
  Info,
  Play,
  RefreshCw,
  Search,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import type {
  ElevenLabsAccountStatus,
  ProviderId,
  VoiceItem,
  VoiceSectionCategory,
  VoiceSections,
} from '../../types';
import { AudioPlayer } from '../AudioPlayer';

interface VoiceLibraryWorkspaceProps {
  myVoices: VoiceItem[];
  libraryVoices: VoiceItem[];
  voiceSections?: VoiceSections;
  elevenLabsStatus?: ElevenLabsAccountStatus | null;
  onRefresh: () => Promise<void>;
  onUseInTts: (provider: ProviderId, voiceId: string) => void;
}

const SECTION_META: Array<{
  key: VoiceSectionCategory;
  title: string;
  emptyText: string;
}> = [
  {
    key: 'cloned',
    title: 'My Cloned Voices',
    emptyText: 'No instant or professional cloned voices found yet.',
  },
  {
    key: 'designed',
    title: 'My Designed Voices',
    emptyText: 'No custom designed voices created yet.',
  },
  {
    key: 'imported',
    title: 'Imported Voices',
    emptyText: 'No community or imported voices in your connected account.',
  },
  {
    key: 'default',
    title: 'Default Voices',
    emptyText: 'No default voices match your current filters.',
  },
];

export const VoiceLibraryWorkspace: React.FC<VoiceLibraryWorkspaceProps> = ({
  myVoices,
  libraryVoices,
  voiceSections,
  elevenLabsStatus,
  onRefresh,
  onUseInTts,
}) => {
  const [tab, setTab] = useState<'all' | 'my' | 'favorites'>('all');
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState<'all' | ProviderId>('all');
  const [genderFilter, setGenderFilter] = useState('all');
  const [accentFilter, setAccentFilter] = useState('all');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState('');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [synthPreviewBusy, setSynthPreviewBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedSections = useMemo<VoiceSections>(() => {
    if (voiceSections) {
      return voiceSections;
    }
    return {
      cloned: myVoices.filter((v) => v.voiceSection !== 'designed' && v.voiceSection !== 'imported'),
      designed: myVoices.filter((v) => v.voiceSection === 'designed'),
      imported: myVoices.filter((v) => v.voiceSection === 'imported'),
      default: libraryVoices,
    };
  }, [voiceSections, myVoices, libraryVoices]);

  const combined = useMemo(() => {
    if (tab === 'my') return myVoices;
    if (tab === 'favorites') return myVoices.filter((v) => v.isFavorite);
    return [
      ...normalizedSections.cloned,
      ...normalizedSections.designed,
      ...normalizedSections.imported,
      ...normalizedSections.default,
    ];
  }, [tab, myVoices, normalizedSections]);

  const accents = useMemo(
    () => Array.from(new Set(combined.map((v) => v.accent).filter(Boolean))),
    [combined]
  );

  const matchesFilters = (v: VoiceItem) => {
    const q = search.trim().toLowerCase();
    if (providerFilter !== 'all' && v.provider !== providerFilter) return false;
    if (genderFilter !== 'all' && (v.gender || '').toLowerCase() !== genderFilter) return false;
    if (accentFilter !== 'all' && v.accent !== accentFilter) return false;
    if (!q) return true;
    return (
      v.name.toLowerCase().includes(q) ||
      v.description.toLowerCase().includes(q) ||
      v.style.toLowerCase().includes(q) ||
      v.accent.toLowerCase().includes(q) ||
      v.providerVoiceId.toLowerCase().includes(q)
    );
  };

  const filteredSections = useMemo(() => {
    return {
      cloned: normalizedSections.cloned.filter(matchesFilters),
      designed: normalizedSections.designed.filter(matchesFilters),
      imported: normalizedSections.imported.filter(matchesFilters),
      default: normalizedSections.default.filter(matchesFilters),
    };
  }, [normalizedSections, search, providerFilter, genderFilter, accentFilter]);

  const filteredFlat = useMemo(() => combined.filter(matchesFilters), [combined, search, providerFilter, genderFilter, accentFilter]);

  const comparedVoices = useMemo(
    () => compareIds.map((id) => combined.find((v) => `${v.provider}:${v.id}` === id)).filter(Boolean) as VoiceItem[],
    [compareIds, combined]
  );

  const handleRefreshClick = async () => {
    setRefreshing(true);
    setError(null);
    try {
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh voices.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleAuditionVoice = async (v: VoiceItem) => {
    setError(null);
    if (v.previewUrl) {
      setPreviewUrl(v.previewUrl);
      setPreviewTitle(`${v.name} (${v.provider})`);
      return;
    }
    setSynthPreviewBusy(v.id);
    try {
      const model =
        v.provider === 'gemini'
          ? 'gemini-3.8-flash-lite-tts'
          : v.provider === 'openai'
            ? 'gpt-4o-mini-tts'
            : 'eleven_flash_v2_5';
      const res = await apiFetch<{ generation?: { downloadUrl: string } }>('/api/tts/generate', {
        method: 'POST',
        body: JSON.stringify({
          provider: v.provider,
          model,
          voiceId: v.id,
          title: `Preview: ${v.name}`,
          text: `Hello, I am ${v.name}. This is a studio voice preview inside Meridian AI.`,
          format: 'wav',
        }),
      });
      if (res.generation?.downloadUrl) {
        setPreviewUrl(res.generation.downloadUrl);
        setPreviewTitle(`${v.name} (${v.provider})`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not preview voice.');
    } finally {
      setSynthPreviewBusy(null);
    }
  };

  const toggleCompare = (v: VoiceItem) => {
    const key = `${v.provider}:${v.id}`;
    setCompareIds((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev.slice(-1), key]));
  };

  const renderVoiceCard = (v: VoiceItem) => {
    const cmpKey = `${v.provider}:${v.id}`;
    const isComparing = compareIds.includes(cmpKey);
    const shortVoiceId =
      v.providerVoiceId.length > 18 ? `${v.providerVoiceId.slice(0, 14)}…` : v.providerVoiceId;

    return (
      <div
        key={cmpKey}
        className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 flex flex-col justify-between space-y-4"
      >
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-zinc-100 truncate">{v.name}</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {v.provider} · {v.cloneType || v.category} · {v.accent}
              </p>
              <p className="text-[11px] font-mono text-zinc-500 mt-0.5 truncate" title={v.providerVoiceId}>
                ID: {shortVoiceId}
              </p>
            </div>
            {v.isLocalRecord && (
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/voices/${v.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isFavorite: !v.isFavorite }),
                  });
                  await onRefresh();
                }}
                aria-label={`Favorite ${v.name}`}
                className={`p-1 shrink-0 ${v.isFavorite ? 'text-rose-400' : 'text-zinc-500 hover:text-zinc-200'}`}
              >
                <Heart className="w-4 h-4" fill={v.isFavorite ? 'currentColor' : 'none'} />
              </button>
            )}
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">{v.description}</p>
          <p className="text-xs text-zinc-500">
            {v.gender} · {v.ageGroup} · {v.language}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.06]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleAuditionVoice(v)}
              disabled={synthPreviewBusy === v.id}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
            >
              <Play className="w-3 h-3" />
              <span>{synthPreviewBusy === v.id ? 'Loading...' : 'Preview'}</span>
            </button>
            <button
              type="button"
              onClick={() => toggleCompare(v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs ${
                isComparing
                  ? 'border-cyan-400/50 bg-cyan-500/10 text-cyan-300'
                  : 'border-white/10 hover:bg-white/5 text-zinc-300'
              }`}
            >
              <GitCompare className="w-3 h-3" />
              <span>Compare</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onUseInTts(v.provider, v.id)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white whitespace-nowrap"
          >
            <span>Use in TTS</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">Voice Library</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Browse your cloned, designed, imported, and default voices across all connected providers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefreshClick()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-xs font-medium text-zinc-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111115] border border-white/[0.08]">
            {(['all', 'my', 'favorites'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  tab === t ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t === 'all' ? 'All Sections' : t === 'my' ? 'My Voices' : 'Favorites'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ElevenLabs Permission / Account Status Banners */}
      {elevenLabsStatus?.connected && elevenLabsStatus.error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-red-300">
              {elevenLabsStatus.errorCode === 'unauthorized'
                ? 'ElevenLabs Authentication Failed (401)'
                : elevenLabsStatus.errorCode === 'missing_voices_read'
                  ? 'ElevenLabs Permission Missing: voices_read (403)'
                  : 'ElevenLabs Voice Listing Notice'}
            </p>
            <p>{elevenLabsStatus.error} Locally saved voices remain preserved below.</p>
          </div>
        </div>
      )}

      {elevenLabsStatus?.connected && !elevenLabsStatus.error && !elevenLabsStatus.canCloneInstant && (
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-4 py-3 text-xs text-cyan-200 flex items-start gap-2.5">
          <Info className="w-4 h-4 shrink-0 text-cyan-400 mt-0.5" />
          <p>
            Your ElevenLabs plan ({elevenLabsStatus.tier || 'free'}) restricts creating new voice clones, but all
            previously cloned voices remain visible below and ready for Text to Speech.
          </p>
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search voice name, ID, or style..."
            className="w-full rounded-lg bg-[#111115] border border-white/10 pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500"
          />
        </div>

        <select
          value={providerFilter}
          onChange={(e) => setProviderFilter(e.target.value as 'all' | ProviderId)}
          aria-label="Filter by provider"
          className="rounded-lg bg-[#111115] border border-white/10 px-3 py-2 text-xs text-zinc-100"
        >
          <option value="all">All Providers</option>
          <option value="gemini">Google Gemini</option>
          <option value="elevenlabs">ElevenLabs</option>
          <option value="openai">OpenAI</option>
        </select>

        <select
          value={genderFilter}
          onChange={(e) => setGenderFilter(e.target.value)}
          aria-label="Filter by gender presentation"
          className="rounded-lg bg-[#111115] border border-white/10 px-3 py-2 text-xs text-zinc-100"
        >
          <option value="all">All Presentations</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
          <option value="neutral">Neutral</option>
        </select>

        <select
          value={accentFilter}
          onChange={(e) => setAccentFilter(e.target.value)}
          aria-label="Filter by accent"
          className="rounded-lg bg-[#111115] border border-white/10 px-3 py-2 text-xs text-zinc-100"
        >
          <option value="all">All Accents</option>
          {accents.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Side-by-Side Comparison */}
      {comparedVoices.length > 0 && (
        <div className="rounded-xl border border-indigo-500/30 bg-[#111115] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-300">
              <GitCompare className="w-4 h-4" />
              <span>Voice Comparison ({comparedVoices.length}/2 selected)</span>
            </div>
            <button type="button" onClick={() => setCompareIds([])} className="text-xs text-zinc-400 hover:text-zinc-200">
              Clear
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {comparedVoices.map((v) => (
              <div key={`cmp-${v.provider}-${v.id}`} className="rounded-lg border border-white/[0.08] bg-[#09090B] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-zinc-100">{v.name}</p>
                  <span className="text-xs text-cyan-400">{v.provider}</span>
                </div>
                <p className="text-xs text-zinc-400">{v.description}</p>
                <p className="text-xs text-zinc-500">
                  {v.gender} · {v.ageGroup} · {v.accent} · {v.language}
                </p>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleAuditionVoice(v)}
                    className="px-3 py-1.5 rounded-md border border-white/10 text-xs text-zinc-200 hover:bg-white/5"
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => onUseInTts(v.provider, v.id)}
                    className="px-3 py-1.5 rounded-md bg-indigo-600 text-xs text-white hover:bg-indigo-500"
                  >
                    Use in TTS
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {previewUrl && <AudioPlayer src={previewUrl} title={previewTitle} />}

      {tab === 'all' ? (
        <div className="space-y-8">
          {SECTION_META.map((sec) => {
            const list = filteredSections[sec.key];
            return (
              <section key={sec.key} className="space-y-3" aria-label={sec.title}>
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                  <h2 className="font-display text-base font-semibold text-zinc-100">
                    {sec.title} <span className="text-xs font-mono text-zinc-500 ml-1">({list.length})</span>
                  </h2>
                </div>

                {list.length === 0 ? (
                  <p className="rounded-xl border border-white/[0.06] bg-[#111115]/60 px-4 py-6 text-xs text-zinc-500">
                    {sec.emptyText}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {list.map((v) => renderVoiceCard(v))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : filteredFlat.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-12 text-center text-xs text-zinc-500">
          No voices match the current search and filter criteria.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredFlat.map((v) => renderVoiceCard(v))}
        </div>
      )}
    </div>
  );
};
