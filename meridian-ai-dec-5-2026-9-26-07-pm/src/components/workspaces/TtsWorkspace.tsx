import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Languages,
  Loader2,
  Plus,
  Redo2,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  Users,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import type {
  ApiConnection,
  BackgroundJob,
  GenerationItem,
  ProviderCatalogItem,
  ProviderId,
  TtsEmotionOption,
  TtsLanguageOption,
  UserSettings,
  VoiceItem,
} from '../../types';
import {
  DEFAULT_TTS_EMOTIONS,
  DEFAULT_TTS_LANGUAGES,
  detectClientSpeechLanguage,
  evaluateClientTtsCapabilities,
  type EmotionIntensity,
  type PitchLevel,
} from '../../utils/ttsCatalog';
import { formatAudioClock } from '../../utils/audioDownload';
import { AudioPlayer } from '../AudioPlayer';

interface TtsWorkspaceProps {
  catalog: ProviderCatalogItem[];
  languages?: TtsLanguageOption[];
  emotions?: TtsEmotionOption[];
  connections: ApiConnection[];
  serverGeminiConfigured: boolean;
  myVoices: VoiceItem[];
  libraryVoices: VoiceItem[];
  settings: UserSettings | null;
  initialText?: string;
  initialProvider?: ProviderId;
  initialVoiceId?: string;
  generations: GenerationItem[];
  jobs: BackgroundJob[];
  onRefreshData: () => Promise<void>;
}

export const TtsWorkspace: React.FC<TtsWorkspaceProps> = ({
  catalog,
  languages,
  emotions,
  connections,
  serverGeminiConfigured,
  myVoices,
  libraryVoices,
  settings,
  initialText,
  initialProvider,
  initialVoiceId,
  generations,
  jobs,
  onRefreshData,
}) => {
  const languageOptions = languages && languages.length > 0 ? languages : DEFAULT_TTS_LANGUAGES;
  const emotionOptions = emotions && emotions.length > 0 ? emotions : DEFAULT_TTS_EMOTIONS;

  const [provider, setProvider] = useState<ProviderId>(initialProvider || settings?.default_provider || 'gemini');
  const [model, setModel] = useState<string>(settings?.default_model || 'gemini-3.8-flash-lite-tts');
  const [voiceId, setVoiceId] = useState<string>(initialVoiceId || settings?.default_voice_id || 'Kore');
  const [title, setTitle] = useState('Studio Narration Take');
  const [text, setText] = useState(
    initialText ||
      'Across the northern ridge, atmospheric sensors register the first acoustic shift before dawn. Every frequency carries the signature of distance, altitude, and movement.'
  );
  const [textHistory, setTextHistory] = useState<string[]>([text]);
  const [historyIndex, setHistoryIndex] = useState(0);

  const [format, setFormat] = useState<'wav' | 'mp3' | 'opus' | 'aac' | 'flac'>('wav');
  const [multiSpeakerMode, setMultiSpeakerMode] = useState(false);
  const [speakerAssignments, setSpeakerAssignments] = useState<Record<string, { voiceId: string; style: string }>>({});
  const [longForm, setLongForm] = useState(false);
  const [applyDictionary, setApplyDictionary] = useState(true);

  // Language, Emotion & Voice Delivery Settings
  const [language, setLanguage] = useState('auto');
  const [emotion, setEmotion] = useState('neutral');
  const [emotionIntensity, setEmotionIntensity] = useState<EmotionIntensity>('medium');
  const [speakingStyle, setSpeakingStyle] = useState('Natural studio narration');
  const [speed, setSpeed] = useState(1.0);
  const [stability, setStability] = useState(0.5);
  const [similarity, setSimilarity] = useState(0.75);
  const [expressiveness, setExpressiveness] = useState(0.35);
  const [pitch, setPitch] = useState<PitchLevel>('natural');
  const [speakerBoost, setSpeakerBoost] = useState(true);

  // Pronunciation dictionary modal/panel
  const [showDict, setShowDict] = useState(false);
  const [dictEntries, setDictEntries] = useState<Array<{ term: string; replacement: string }>>(() => {
    try {
      return settings?.pronunciation_dict_json ? JSON.parse(settings.pronunciation_dict_json) : [];
    } catch {
      return [];
    }
  });
  const [newTerm, setNewTerm] = useState('');
  const [newRepl, setNewRepl] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [serverWarnings, setServerWarnings] = useState<string[]>([]);
  const [detectedBadge, setDetectedBadge] = useState<string | null>(null);
  const [activeTake, setActiveTake] = useState<{
    url: string;
    title: string;
    providerName: string;
    model: string;
    voiceName: string;
    emotionLabel: string;
    durationSec: number | null;
    mimeType?: string | null;
    filename?: string | null;
  } | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [savingProject, setSavingProject] = useState(false);

  useEffect(() => {
    if (initialText) setText(initialText);
  }, [initialText]);

  useEffect(() => {
    if (initialProvider) setProvider(initialProvider);
  }, [initialProvider]);

  useEffect(() => {
    if (initialVoiceId) setVoiceId(initialVoiceId);
  }, [initialVoiceId]);

  const activeProviderMeta = useMemo(() => catalog.find((p) => p.id === provider), [catalog, provider]);
  const ttsModels = activeProviderMeta?.models.tts || [];
  const activeModelMeta = ttsModels.find((m) => m.id === model) || ttsModels[0];
  const activeModelId = activeModelMeta?.id || model;
  const supportedControls = activeModelMeta?.controls || [];

  const availableVoices = useMemo(() => {
    const seen = new Set<string>();
    const merged: VoiceItem[] = [];
    for (const v of [...myVoices, ...libraryVoices]) {
      if (v.provider !== provider) continue;
      const key = `${v.provider}:${v.providerVoiceId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(v);
    }
    return merged;
  }, [myVoices, libraryVoices, provider]);

  useEffect(() => {
    if (ttsModels.length > 0 && !ttsModels.some((m) => m.id === model)) {
      setModel(ttsModels[0].id);
    }
  }, [provider, ttsModels, model]);

  useEffect(() => {
    const supported = (activeProviderMeta?.outputFormats || ['wav']) as Array<'wav' | 'mp3' | 'opus' | 'aac' | 'flac'>;
    if (supported.length > 0 && !supported.includes(format)) {
      setFormat(supported[0]);
    }
  }, [provider, activeProviderMeta, format]);

  useEffect(() => {
    if (
      availableVoices.length > 0 &&
      !availableVoices.some((v) => v.id === voiceId || v.providerVoiceId === voiceId)
    ) {
      setVoiceId(availableVoices[0].id);
    }
  }, [provider, availableVoices, voiceId]);

  const liveDetected = useMemo(() => detectClientSpeechLanguage(text), [text]);
  const resolvedLanguage = language === 'auto' ? liveDetected.code : language;

  const capabilities = useMemo(
    () =>
      evaluateClientTtsCapabilities({
        provider,
        model: activeModelId,
        resolvedLanguage,
        emotion,
        pitch,
      }),
    [provider, activeModelId, resolvedLanguage, emotion, pitch]
  );

  const isProviderConnected = useMemo(() => {
    if (provider === 'gemini' && serverGeminiConfigured) return true;
    return connections.some((c) => c.provider === provider && c.status === 'connected');
  }, [provider, connections, serverGeminiConfigured]);

  const detectedSpeakers = useMemo(() => {
    if (!multiSpeakerMode) return [];
    const lines = text.split('\n');
    const found = new Set<string>();
    for (const line of lines) {
      const m = line.trim().match(/^([A-Za-z0-9 _.-]{1,40}):\s*(.+)$/);
      if (m) found.add(m[1].trim());
    }
    return Array.from(found);
  }, [text, multiSpeakerMode]);

  const trackedJob = useMemo(
    () => (activeJobId ? jobs.find((j) => j.id === activeJobId) : null),
    [activeJobId, jobs]
  );

  const selectedVoiceObj = availableVoices.find((v) => v.id === voiceId || v.providerVoiceId === voiceId);
  const selectedVoiceName = selectedVoiceObj?.name || voiceId;

  useEffect(() => {
    if (trackedJob?.status === 'completed' && trackedJob.result?.downloadUrl) {
      setActiveTake({
        url: String(trackedJob.result.downloadUrl),
        title,
        providerName: activeProviderMeta?.name || provider,
        model: activeModelId,
        voiceName: typeof trackedJob.result.voiceName === 'string' ? trackedJob.result.voiceName : selectedVoiceName,
        emotionLabel: (emotionOptions.find((e) => e.id === emotion) || emotionOptions[0]).label,
        durationSec: typeof trackedJob.result.durationSec === 'number' ? trackedJob.result.durationSec : null,
        mimeType: typeof trackedJob.result.mimeType === 'string' ? trackedJob.result.mimeType : null,
        filename: typeof trackedJob.result.filename === 'string' ? trackedJob.result.filename : null,
      });
      setNotice('Long-form speech synthesis finished.');
    }
  }, [trackedJob, title, activeProviderMeta, provider, activeModelId, selectedVoiceName, emotion, emotionOptions]);

  const updateTextWithHistory = (nextVal: string) => {
    setText(nextVal);
    const sliced = textHistory.slice(0, historyIndex + 1);
    setTextHistory([...sliced.slice(-24), nextVal]);
    setHistoryIndex(Math.min(24, sliced.length));
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      const prevIdx = historyIndex - 1;
      setHistoryIndex(prevIdx);
      setText(textHistory[prevIdx]);
    }
  };

  const handleRedo = () => {
    if (historyIndex < textHistory.length - 1) {
      const nextIdx = historyIndex + 1;
      setHistoryIndex(nextIdx);
      setText(textHistory[nextIdx]);
    }
  };

  const handleSaveDictionary = async (nextDict: Array<{ term: string; replacement: string }>) => {
    setDictEntries(nextDict);
    await apiFetch('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ pronunciationDict: nextDict }),
    });
  };

  const handleGenerate = async (overrideText?: string) => {
    const targetText = (overrideText ?? text).trim();
    setError(null);
    setNotice(null);
    setServerWarnings([]);
    setDetectedBadge(null);

    if (!targetText) {
      setError('Enter a script before generating speech.');
      return;
    }
    if (!isProviderConnected) {
      setError(`Connect a ${activeProviderMeta?.name || provider} API key in API Connections before generating.`);
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{
        async: boolean;
        jobId?: string;
        message?: string;
        detectedLanguage?: { code: string; label: string; reason: string };
        warnings?: string[];
        generation?: {
          title?: string;
          provider?: string;
          model?: string;
          voiceName?: string;
          downloadUrl: string;
          mimeType?: string;
          filename?: string;
          durationSec?: number | null;
        };
      }>('/api/tts/generate', {
        method: 'POST',
        body: JSON.stringify({
          provider,
          model: activeModelId,
          voiceId,
          title,
          text: targetText,
          format,
          longForm,
          multiSpeakerMode,
          speakerAssignments,
          applyDictionary,
          settings: {
            language,
            emotion,
            emotionIntensity,
            speakingStyle,
            style: provider === 'elevenlabs' ? expressiveness : speakingStyle,
            stability,
            similarity,
            expressiveness,
            pitch,
            speed,
            speakerBoost,
          },
        }),
      });

      if (res.detectedLanguage) {
        setDetectedBadge(`${res.detectedLanguage.label} (${res.detectedLanguage.reason})`);
      }
      if (res.warnings && res.warnings.length > 0) {
        setServerWarnings(res.warnings);
      }

      if (res.async && res.jobId) {
        setActiveJobId(res.jobId);
        setNotice(res.message || 'Queued long-form synthesis.');
      } else if (res.generation?.downloadUrl) {
        setActiveTake({
          url: res.generation.downloadUrl,
          title: res.generation.title || title,
          providerName: activeProviderMeta?.name || provider,
          model: res.generation.model || activeModelId,
          voiceName: res.generation.voiceName || selectedVoiceName,
          emotionLabel: selectedEmotionMeta.label,
          durationSec: res.generation.durationSec ?? null,
          mimeType: res.generation.mimeType || null,
          filename: res.generation.filename || null,
        });
        setNotice('Speech generated and saved to your library.');
      }
      await onRefreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speech generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProject = async () => {
    setSavingProject(true);
    setError(null);
    try {
      await apiFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: title || 'TTS Script Project',
          description: `Saved from Text to Speech Studio (${provider})`,
          textContent: text,
          provider,
          model: activeModelId,
          voiceId,
          voiceSettings: {
            stability,
            similarity,
            speed,
            style: speakingStyle,
            speakingStyle,
            expressiveness,
            pitch,
            emotion,
            emotionIntensity,
            language,
          },
        }),
      });
      setNotice('Saved script and voice configuration to My Projects.');
      await onRefreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save project.');
    } finally {
      setSavingProject(false);
    }
  };

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const charCount = text.length;
  const ttsHistory = generations.filter((g) => g.type === 'tts').slice(0, 6);
  const selectedEmotionMeta = emotionOptions.find((e) => e.id === emotion) || emotionOptions[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">Text to Speech Studio</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Synthesize multilingual narration in Urdu, Hindi, Roman Urdu/Hindi, and English with emotion and delivery
            controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDict((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-xs font-medium text-zinc-200 transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Dictionary ({dictEntries.length})</span>
          </button>
          <button
            type="button"
            onClick={handleSaveProject}
            disabled={savingProject}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-xs font-medium text-zinc-200 transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingProject ? 'Saving...' : 'Save Project'}</span>
          </button>
        </div>
      </div>

      {!isProviderConnected && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          {activeProviderMeta?.name || provider} is not connected yet. Add an API key in API Connections or switch to a
          connected provider.
        </div>
      )}

      {showDict && (
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Pronunciation Dictionary</h2>
              <p className="text-xs text-zinc-400">
                Automatically replace brand names, acronyms, or phonetic spellings before synthesis.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={applyDictionary}
                onChange={(e) => setApplyDictionary(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>Apply during synthesis</span>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
              placeholder="Term (e.g. Meridian)"
              className="rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            />
            <input
              type="text"
              value={newRepl}
              onChange={(e) => setNewRepl(e.target.value)}
              placeholder="Pronunciation (e.g. Meh-rid-ee-an)"
              className="rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            />
            <button
              type="button"
              onClick={() => {
                if (!newTerm.trim() || !newRepl.trim()) return;
                void handleSaveDictionary([...dictEntries, { term: newTerm.trim(), replacement: newRepl.trim() }]);
                setNewTerm('');
                setNewRepl('');
              }}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Entry</span>
            </button>
          </div>
          {dictEntries.length > 0 && (
            <div className="divide-y divide-white/[0.06]">
              {dictEntries.map((d, idx) => (
                <div key={`${d.term}-${idx}`} className="py-2 flex items-center justify-between text-xs">
                  <span className="text-zinc-200">
                    <span className="font-mono text-cyan-300">{d.term}</span> → {d.replacement}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSaveDictionary(dictEntries.filter((_, i) => i !== idx))}
                    aria-label={`Remove dictionary term ${d.term}`}
                    className="text-zinc-500 hover:text-red-400 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Script Editor + Language & Emotion Bar */}
        <div className="lg:col-span-8 space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Take title"
                className="bg-transparent border-b border-white/10 focus:border-indigo-500 pb-1 text-sm font-semibold text-zinc-100 focus:outline-none min-w-[220px]"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={historyIndex === 0}
                  aria-label="Undo text edit"
                  className="p-1.5 rounded-md border border-white/10 text-zinc-300 disabled:opacity-40 hover:bg-white/5"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={historyIndex >= textHistory.length - 1}
                  aria-label="Redo text edit"
                  className="p-1.5 rounded-md border border-white/10 text-zinc-300 disabled:opacity-40 hover:bg-white/5"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !multiSpeakerMode;
                    setMultiSpeakerMode(next);
                    if (next && !text.includes(':')) {
                      updateTextWithHistory(
                        'Alex: Welcome back to Meridian Studio. Today we examine multi-speaker synthesis.\nSam: Every speaker line maps cleanly to its assigned voice identity.'
                      );
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                    multiSpeakerMode
                      ? 'border-cyan-400/50 bg-cyan-500/10 text-cyan-300'
                      : 'border-white/10 text-zinc-300 hover:bg-white/5'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Multi-Speaker</span>
                </button>
              </div>
            </div>

            {/* Language & Emotion Selector Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-white/[0.06] bg-[#09090B] p-3.5">
              <div className="space-y-1.5">
                <label htmlFor="tts-language" className="flex items-center justify-between text-xs font-medium text-zinc-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Languages className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Language</span>
                  </span>
                  {language === 'auto' && text.trim() && (
                    <span className="text-[11px] font-normal text-cyan-300 truncate max-w-[160px]">
                      Detected: {liveDetected.label}
                    </span>
                  )}
                </label>
                <select
                  id="tts-language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded-lg bg-[#111115] border border-white/10 px-3 py-2 text-xs text-zinc-100"
                >
                  {languageOptions.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="tts-emotion" className="flex items-center justify-between text-xs font-medium text-zinc-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Emotion</span>
                  </span>
                  {!capabilities.supportsEmotion && (
                    <span className="text-[11px] font-normal text-amber-400">Model unsupported</span>
                  )}
                </label>
                <select
                  id="tts-emotion"
                  value={emotion}
                  onChange={(e) => setEmotion(e.target.value)}
                  className="w-full rounded-lg bg-[#111115] border border-white/10 px-3 py-2 text-xs text-zinc-100"
                >
                  {emotionOptions.map((emo) => (
                    <option key={emo.id} value={emo.id}>
                      {emo.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {capabilities.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 space-y-1">
                <div className="flex items-center gap-2 font-medium text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Model Capability Notice</span>
                </div>
                {capabilities.warnings.map((w, idx) => (
                  <p key={idx} className="text-amber-200/90 leading-relaxed pl-5">
                    {w}
                  </p>
                ))}
              </div>
            )}

            <textarea
              dir="auto"
              value={text}
              onChange={(e) => updateTextWithHistory(e.target.value)}
              rows={9}
              aria-label="Speech script editor"
              placeholder={
                multiSpeakerMode
                  ? 'Speaker 1: Enter dialogue line...\nSpeaker 2: Reply line...'
                  : 'Write or paste your narration script in Urdu (اردو), Hindi (हिन्दी), Roman Urdu/Hindi, or English...'
              }
              className="w-full rounded-lg bg-[#09090B] border border-white/10 p-4 text-sm text-zinc-100 placeholder:text-zinc-600 leading-relaxed focus:outline-none focus:border-indigo-500 resize-y"
            />

            {multiSpeakerMode && detectedSpeakers.length > 0 && (
              <div className="rounded-lg border border-white/[0.08] bg-[#09090B] p-4 space-y-3">
                <p className="text-xs font-medium text-zinc-300">Speaker Voice Assignments</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {detectedSpeakers.map((spk) => {
                    const current = speakerAssignments[spk] || { voiceId, style: '' };
                    return (
                      <div key={spk} className="space-y-1.5">
                        <label className="block text-xs font-medium text-cyan-300">{spk}</label>
                        <select
                          value={current.voiceId}
                          onChange={(e) =>
                            setSpeakerAssignments((prev) => ({
                              ...prev,
                              [spk]: { ...current, voiceId: e.target.value },
                            }))
                          }
                          className="w-full rounded-md bg-[#111115] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
                        >
                          {availableVoices.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} ({v.accent})
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500 font-mono tabular-nums">
                <span>{charCount} chars</span>
                <span>{wordCount} words</span>
                <label className="inline-flex items-center gap-1.5 font-sans text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={longForm || charCount > 1400}
                    onChange={(e) => setLongForm(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  <span>Long-form background chunking</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
                <span>{loading ? 'Synthesizing...' : 'Generate Speech'}</span>
              </button>
            </div>

            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300 space-y-1">
                <div className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{notice}</span>
                </div>
                {detectedBadge && <p className="text-[11px] text-emerald-200/80 pl-5">Language resolved: {detectedBadge}</p>}
              </div>
            )}
            {serverWarnings.length > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 space-y-1">
                {serverWarnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            )}

            {trackedJob && trackedJob.status !== 'completed' && (
              <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs text-indigo-200">
                  <span>Long-form synthesis job ({trackedJob.status})</span>
                  <span className="font-mono tabular-nums">{trackedJob.progress}%</span>
                </div>
                <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div className="h-full bg-indigo-500 transition-all" style={{ width: `${trackedJob.progress}%` }} />
                </div>
                {trackedJob.errorMessage && <p className="text-xs text-red-300">{trackedJob.errorMessage}</p>}
              </div>
            )}
          </div>

          {activeTake && (
            <AudioPlayer
              src={activeTake.url}
              title={activeTake.title}
              providerName={activeTake.providerName}
              voiceName={activeTake.voiceName}
              subtitle={`${activeTake.model} · ${activeTake.emotionLabel}`}
              filename={activeTake.filename}
              mimeType={activeTake.mimeType}
              initialDurationSec={activeTake.durationSec}
              onRegenerate={() => void handleGenerate()}
            />
          )}
        </div>

        {/* Right: Provider, Model, Voice & Voice Delivery Settings */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-zinc-100">Synthesis Engine</h2>

            <div className="space-y-1.5">
              <label htmlFor="tts-provider" className="block text-xs font-medium text-zinc-400">
                Provider
              </label>
              <select
                id="tts-provider"
                value={provider}
                onChange={(e) => setProvider(e.target.value as ProviderId)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              >
                {catalog
                  .filter((p) => p.features.tts)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tts-model" className="block text-xs font-medium text-zinc-400">
                Model
              </label>
              <select
                id="tts-model"
                value={activeModelId}
                onChange={(e) => setModel(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              >
                {ttsModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tts-voice" className="block text-xs font-medium text-zinc-400">
                Voice
              </label>
              <select
                id="tts-voice"
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              >
                {availableVoices.length === 0 ? (
                  <option value={voiceId}>{voiceId}</option>
                ) : (
                  availableVoices.map((v) => (
                    <option key={`${v.provider}-${v.id}`} value={v.id}>
                      {v.name}{' '}
                      {v.voiceSection === 'cloned' || v.category === 'cloned'
                        ? '(Cloned)'
                        : v.voiceSection === 'designed'
                          ? '(Designed)'
                          : v.voiceSection === 'imported'
                            ? '(Imported)'
                            : `(${v.accent})`}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tts-format" className="block text-xs font-medium text-zinc-400">
                Output Format
              </label>
              <select
                id="tts-format"
                value={format}
                onChange={(e) => setFormat(e.target.value as 'wav' | 'mp3' | 'opus' | 'aac' | 'flac')}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              >
                {(activeProviderMeta?.outputFormats || ['wav']).map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>

            {/* Voice Delivery Settings scoped to model support */}
            <div className="pt-3 border-t border-white/[0.06] space-y-3.5">
              <p className="text-xs font-medium text-zinc-300">Voice Delivery Settings</p>

              {capabilities.supportsIntensity && (
                <div className="space-y-1.5">
                  <span className="block text-xs text-zinc-400">Emotion Intensity</span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#09090B] border border-white/10">
                    {(['low', 'medium', 'high'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setEmotionIntensity(lvl)}
                        className={`py-1.5 rounded text-xs font-medium capitalize transition-colors ${
                          emotionIntensity === lvl
                            ? 'bg-indigo-600 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {capabilities.supportsSpeakingStyle && (
                <div className="space-y-1.5">
                  <label htmlFor="tts-speaking-style" className="block text-xs text-zinc-400">
                    Speaking Style
                  </label>
                  <input
                    id="tts-speaking-style"
                    type="text"
                    value={speakingStyle}
                    onChange={(e) => setSpeakingStyle(e.target.value)}
                    placeholder="e.g. Conversational, Poetic Urdu Mushaira, News Anchor"
                    className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
              )}

              {capabilities.supportsSpeed && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-zinc-400">
                    <label htmlFor="tts-speed">Voice Speed</label>
                    <span className="font-mono tabular-nums">{speed.toFixed(2)}x</span>
                  </div>
                  <input
                    id="tts-speed"
                    type="range"
                    min={0.7}
                    max={1.3}
                    step={0.05}
                    value={speed}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}

              {supportedControls.includes('stability') && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-zinc-400">
                    <label htmlFor="tts-stability">Voice Stability</label>
                    <span className="font-mono tabular-nums">{stability.toFixed(2)}</span>
                  </div>
                  <input
                    id="tts-stability"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={stability}
                    onChange={(e) => setStability(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}

              {capabilities.supportsExpressiveness && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-zinc-400">
                    <label htmlFor="tts-expressiveness">Expressiveness</label>
                    <span className="font-mono tabular-nums">{expressiveness.toFixed(2)}</span>
                  </div>
                  <input
                    id="tts-expressiveness"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={expressiveness}
                    onChange={(e) => setExpressiveness(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}

              {capabilities.supportsPitch && (
                <div className="space-y-1.5">
                  <label htmlFor="tts-pitch" className="block text-xs text-zinc-400">
                    Pitch
                  </label>
                  <select
                    id="tts-pitch"
                    value={pitch}
                    onChange={(e) => setPitch(e.target.value as PitchLevel)}
                    className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="low">Low (Deep Register)</option>
                    <option value="natural">Natural</option>
                    <option value="high">High (Bright Register)</option>
                  </select>
                </div>
              )}

              {supportedControls.includes('similarity') && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-zinc-400">
                    <label htmlFor="tts-similarity">Similarity Boost</label>
                    <span className="font-mono tabular-nums">{similarity.toFixed(2)}</span>
                  </div>
                  <input
                    id="tts-similarity"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={similarity}
                    onChange={(e) => setSimilarity(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}

              {supportedControls.includes('speakerBoost') && (
                <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={speakerBoost}
                    onChange={(e) => setSpeakerBoost(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  <span>Speaker Boost</span>
                </label>
              )}
            </div>
          </div>

          {ttsHistory.length > 0 && (
            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-zinc-100">Recent TTS Takes</h3>
              <div className="divide-y divide-white/[0.06]">
                {ttsHistory.map((item) => {
                  const available = Boolean(item.fileAvailable !== false && item.downloadUrl);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!available}
                      onClick={() => {
                        if (!available || !item.downloadUrl) return;
                        const itemProvider = catalog.find((p) => p.id === item.provider)?.name || item.provider;
                        setActiveTake({
                          url: item.downloadUrl,
                          title: item.title,
                          providerName: itemProvider,
                          model: item.model,
                          voiceName: item.voiceName || item.voiceId || 'Default',
                          emotionLabel: typeof item.settings?.emotion === 'string' ? item.settings.emotion : 'Saved take',
                          durationSec: item.durationSec,
                          mimeType: item.mimeType || null,
                          filename: item.filename || null,
                        });
                      }}
                      className="w-full text-left py-2 hover:bg-white/[0.03] disabled:opacity-50 disabled:cursor-not-allowed px-1.5 rounded transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-zinc-200 truncate">{item.title}</p>
                        {item.durationSec !== null && item.durationSec > 0 && (
                          <span className="text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
                            {formatAudioClock(item.durationSec)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 truncate">
                        {item.provider}
                        {item.voiceName ? ` · ${item.voiceName}` : ''}
                        {available ? ` · ${item.status}` : ' · Audio unavailable'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
