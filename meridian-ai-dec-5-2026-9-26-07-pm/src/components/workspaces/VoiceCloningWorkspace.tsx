import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Heart,
  Info,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { ApiError, apiFetch } from '../../api/client';
import type { ApiConnection, ElevenLabsAccountStatus, ProviderId, VoiceItem } from '../../types';
import { MicrophoneWavRecorder } from '../../utils/audioMixer';
import { AudioPlayer } from '../AudioPlayer';

interface VoiceCloningWorkspaceProps {
  connections: ApiConnection[];
  myVoices: VoiceItem[];
  elevenLabsStatus?: ElevenLabsAccountStatus | null;
  onRefresh: () => Promise<void>;
  onUseInTts: (provider: ProviderId, voiceId: string) => void;
}

export const VoiceCloningWorkspace: React.FC<VoiceCloningWorkspaceProps> = ({
  connections,
  myVoices,
  elevenLabsStatus,
  onRefresh,
  onUseInTts,
}) => {
  const [cloneType, setCloneType] = useState<'instant' | 'professional'>('instant');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('en');
  const [accent, setAccent] = useState('Neutral');
  const [consentVerified, setConsentVerified] = useState(false);

  const [sampleBlob, setSampleBlob] = useState<Blob | null>(null);
  const [sampleName, setSampleName] = useState('');
  const [samplePreviewUrl, setSamplePreviewUrl] = useState<string | null>(null);
  const [sampleDuration, setSampleDuration] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MicrophoneWavRecorder | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [planRestrictedNotice, setPlanRestrictedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingVoiceId, setEditingVoiceId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [playingVoiceUrl, setPlayingVoiceUrl] = useState<string | null>(null);
  const [playingVoiceTitle, setPlayingVoiceTitle] = useState('Voice Sample Preview');

  const hasElevenLabs = connections.some((c) => c.provider === 'elevenlabs' && c.status === 'connected');
  const cloneBlockedByPlan =
    planRestrictedNotice ||
    Boolean(
      elevenLabsStatus?.connected &&
        ((cloneType === 'instant' && !elevenLabsStatus.canCloneInstant) ||
          (cloneType === 'professional' && !elevenLabsStatus.canCloneProfessional && !elevenLabsStatus.canCloneInstant))
    );

  const handleRefreshVoices = async () => {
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

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
      setError('Please select a valid audio file (WAV, MP3, WebM, M4A).');
      return;
    }
    setError(null);
    setSampleBlob(file);
    setSampleName(file.name);
    const url = URL.createObjectURL(file);
    setSamplePreviewUrl(url);
    const probe = new Audio(url);
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration)) setSampleDuration(Number(probe.duration.toFixed(1)));
    };
  };

  const handleToggleRecord = async () => {
    setError(null);
    if (!recording) {
      try {
        const rec = new MicrophoneWavRecorder();
        await rec.start();
        recorderRef.current = rec;
        setRecording(true);
      } catch {
        setError('Microphone permission is required to record a voice sample.');
      }
    } else if (recorderRef.current) {
      const res = await recorderRef.current.stop();
      setRecording(false);
      setSampleBlob(res.blob);
      setSampleName('microphone_recording.wav');
      setSampleDuration(res.durationSec);
      setSamplePreviewUrl(URL.createObjectURL(res.blob));
    }
  };

  const handleCloneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!hasElevenLabs) {
      setError('Connect an ElevenLabs API key in API Connections to submit audio-sample voice clones.');
      return;
    }
    if (!name.trim()) {
      setError('Enter a name for this voice.');
      return;
    }
    if (!sampleBlob) {
      setError('Upload or record a clean voice sample first.');
      return;
    }
    if (!consentVerified) {
      setError('You must confirm ownership or explicit written authorization for this voice.');
      return;
    }

    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('name', name.trim());
      form.append('description', description.trim());
      form.append('language', language);
      form.append('accent', accent);
      form.append('cloneType', cloneType);
      form.append('consentVerified', 'true');
      form.append('files', sampleBlob, sampleName || 'sample.wav');

      await apiFetch('/api/voices/clone', { method: 'POST', body: form });
      setName('');
      setDescription('');
      setSampleBlob(null);
      setSamplePreviewUrl(null);
      setSampleDuration(null);
      setConsentVerified(false);
      setNotice('Voice cloned and saved with its permanent provider voice ID.');
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.payload?.errorCode === 'paid_plan_required') {
        setPlanRestrictedNotice(true);
      }
      setError(err instanceof Error ? err.message : 'Voice cloning failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    await apiFetch(`/api/voices/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: editName, description: editDesc }),
    });
    setEditingVoiceId(null);
    await onRefresh();
  };

  const handleToggleFav = async (v: VoiceItem) => {
    await apiFetch(`/api/voices/${v.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isFavorite: !v.isFavorite }),
    });
    await onRefresh();
  };

  const handleDeleteVoice = async (id: string) => {
    await apiFetch(`/api/voices/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">Voice Cloning Studio</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Clone authorized voices with permanent provider voice ID consistency across all projects.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefreshVoices()}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-xs font-medium text-zinc-200 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Refreshing...' : 'Refresh Voices'}</span>
        </button>
      </div>

      {!hasElevenLabs && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Voice Cloning requires an active ElevenLabs API key. Google Gemini and OpenAI do not expose audio-sample voice
          cloning endpoints. Connect ElevenLabs in API Connections to enable cloning.
        </div>
      )}

      {elevenLabsStatus?.connected && elevenLabsStatus.error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
          <p>{elevenLabsStatus.error} Previously saved local voices remain listed below.</p>
        </div>
      )}

      {cloneBlockedByPlan && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-start gap-2.5">
          <Info className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
          <p>
            Creating new voice clones requires a paid ElevenLabs subscription (
            {elevenLabsStatus?.tier ? `current tier: ${elevenLabsStatus.tier}` : 'paid_plan_required'}). All previously
            cloned voices remain preserved in My Voices and ready for Text to Speech.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleCloneSubmit} className="lg:col-span-6 rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-5">
          <div className="flex items-center gap-2 p-1 rounded-lg bg-[#09090B] border border-white/[0.06]">
            <button
              type="button"
              onClick={() => setCloneType('instant')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                cloneType === 'instant' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Instant Voice Cloning
            </button>
            <button
              type="button"
              onClick={() => setCloneType('professional')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                cloneType === 'professional' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Professional (Creator+)
            </button>
          </div>

          {cloneType === 'professional' && (
            <p className="text-xs text-zinc-400">
              Professional Voice Cloning requires an eligible paid ElevenLabs Creator or higher subscription on your
              connected key.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="clone-name" className="block text-xs font-medium text-zinc-300">
                Voice Name
              </label>
              <input
                id="clone-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Studio Narrator"
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="clone-accent" className="block text-xs font-medium text-zinc-300">
                Accent
              </label>
              <input
                id="clone-accent"
                type="text"
                value={accent}
                onChange={(e) => setAccent(e.target.value)}
                placeholder="American, Pakistani Urdu, Neutral"
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="clone-lang" className="block text-xs font-medium text-zinc-300">
                Language
              </label>
              <select
                id="clone-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              >
                <option value="en">English</option>
                <option value="ur">Urdu (اردو)</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
                <option value="de">German</option>
                <option value="ar">Arabic</option>
                <option value="ja">Japanese</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="clone-desc" className="block text-xs font-medium text-zinc-300">
                Description
              </label>
              <input
                id="clone-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Warm, articulate studio voice"
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              />
            </div>
          </div>

          {/* Sample Upload or Mic Recording */}
          <div className="rounded-lg border border-dashed border-white/15 bg-[#09090B] p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-medium text-zinc-200 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Audio Sample</span>
                <input type="file" accept="audio/*" onChange={handleFileChange} className="hidden" />
              </label>

              <button
                type="button"
                onClick={() => void handleToggleRecord()}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                  recording
                    ? 'bg-red-600 hover:bg-red-500 text-white'
                    : 'border border-white/15 hover:bg-white/5 text-zinc-200'
                }`}
              >
                {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{recording ? 'Stop Recording' : 'Record Microphone'}</span>
              </button>
            </div>

            {samplePreviewUrl && (
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>
                    {sampleName} {sampleDuration !== null ? `· ${sampleDuration}s` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSampleBlob(null);
                      setSamplePreviewUrl(null);
                      setSampleDuration(null);
                    }}
                    className="text-red-400 hover:text-red-300"
                  >
                    Remove sample
                  </button>
                </div>
                <audio controls src={samplePreviewUrl} className="w-full h-9" />
              </div>
            )}
          </div>

          <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer leading-relaxed">
            <input
              type="checkbox"
              checked={consentVerified}
              onChange={(e) => setConsentVerified(e.target.checked)}
              className="mt-0.5 accent-indigo-500"
            />
            <span>
              I confirm that this voice belongs to me or I hold explicit authorization from the speaker. I understand
              deceptive impersonation is strictly prohibited.
            </span>
          </label>

          {error && <p className="text-xs text-red-400">{error}</p>}
          {notice && (
            <p className="text-xs text-emerald-400 inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{notice}</span>
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || cloneBlockedByPlan}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            <span>
              {cloneBlockedByPlan
                ? 'New Cloning Requires Paid ElevenLabs Plan'
                : submitting
                  ? 'Cloning Voice...'
                  : 'Create Authorized Voice Clone'}
            </span>
          </button>
        </form>

        {/* My Voices Persistent Manager */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-zinc-100">My Voices ({myVoices.length})</h2>
              <span className="text-xs text-zinc-500">Synced with ElevenLabs & Studio IDs</span>
            </div>

            {myVoices.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">
                No custom cloned, designed, or imported voices found yet.
              </p>
            ) : (
              <div className="space-y-3">
                {myVoices.map((v) => (
                  <div key={`${v.provider}:${v.id}`} className="rounded-lg border border-white/[0.07] bg-[#09090B] p-4 space-y-2.5">
                    {editingVoiceId === v.id ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full rounded bg-[#111115] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
                        />
                        <input
                          type="text"
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          className="w-full rounded bg-[#111115] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(v.id)}
                            className="px-3 py-1 rounded bg-indigo-600 text-xs text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingVoiceId(null)}
                            className="px-3 py-1 rounded border border-white/10 text-xs text-zinc-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-zinc-100 truncate">{v.name}</p>
                            <p className="text-xs text-zinc-400 mt-0.5">{v.description || 'No description'}</p>
                            <p className="text-xs text-zinc-500 font-mono mt-1 truncate">
                              {v.provider} · {v.cloneType || v.category} · ID: {v.providerVoiceId}
                            </p>
                          </div>
                          {v.isLocalRecord !== false && (
                            <button
                              type="button"
                              onClick={() => void handleToggleFav(v)}
                              aria-label={`Favorite ${v.name}`}
                              className={`p-1.5 rounded-md ${v.isFavorite ? 'text-rose-400' : 'text-zinc-500 hover:text-zinc-200'}`}
                            >
                              <Heart className="w-4 h-4" fill={v.isFavorite ? 'currentColor' : 'none'} />
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {v.previewUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setPlayingVoiceUrl(v.previewUrl);
                                setPlayingVoiceTitle(`${v.name} Preview`);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
                            >
                              <Play className="w-3 h-3" />
                              <span>Preview</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onUseInTts(v.provider, v.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
                          >
                            <span>Use in TTS</span>
                          </button>
                          {v.isLocalRecord !== false && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingVoiceId(v.id);
                                  setEditName(v.name);
                                  setEditDesc(v.description);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-300"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteVoice(v.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-500/20 hover:bg-red-500/10 text-xs text-red-300"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {playingVoiceUrl && <AudioPlayer src={playingVoiceUrl} title={playingVoiceTitle} />}
        </div>
      </div>
    </div>
  );
};
