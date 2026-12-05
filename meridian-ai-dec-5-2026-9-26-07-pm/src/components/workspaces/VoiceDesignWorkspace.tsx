import React, { useState } from 'react';
import { Loader2, Sparkles, Wand2 } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { ProviderId, VoiceItem } from '../../types';
import { AudioPlayer } from '../AudioPlayer';

interface VoiceDesignWorkspaceProps {
  myVoices: VoiceItem[];
  onRefresh: () => Promise<void>;
}

export const VoiceDesignWorkspace: React.FC<VoiceDesignWorkspaceProps> = ({ myVoices, onRefresh }) => {
  const [mode, setMode] = useState<'design' | 'remix'>('design');
  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [name, setName] = useState('Executive Narrator');
  const [prompt, setPrompt] = useState(
    'A mature male narrator with a deep, warm, confident voice, balanced studio resonance, and crisp articulation.'
  );
  const [previewText, setPreviewText] = useState(
    'Every great broadcast begins with clarity, steady pacing, and unmistakable presence in the room.'
  );
  const [accent, setAccent] = useState('American');
  const [style, setStyle] = useState('Documentary');
  const [tone, setTone] = useState('Confident');
  const [ageGroup, setAgeGroup] = useState('mature');
  const [depth, setDepth] = useState('Deep');
  const [energy, setEnergy] = useState('Steady');
  const [language, setLanguage] = useState('en-US');
  const [baseVoiceId, setBaseVoiceId] = useState('Charon');
  const [saveVoice, setSaveVoice] = useState(true);

  // Remix fields
  const [sourceVoiceName, setSourceVoiceName] = useState(myVoices[0]?.name || 'Studio Voice');
  const [variationPrompt, setVariationPrompt] = useState('Slightly warmer, calmer pacing with softer sibilance.');
  const [newRemixName, setNewRemixName] = useState('Studio Voice — Warm Variation');

  const [loading, setLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDesign = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      const compositePrompt = `${prompt} Accent: ${accent}. Style: ${style}. Emotional tone: ${tone}. Age: ${ageGroup}. Vocal depth: ${depth}. Energy: ${energy}.`;
      const res = await apiFetch<{ previewUrl: string; savedVoice?: { name: string }; note?: string }>('/api/voices/design', {
        method: 'POST',
        body: JSON.stringify({
          provider,
          name,
          prompt: compositePrompt,
          previewText,
          accent,
          style,
          ageGroup,
          language,
          baseVoiceId,
          saveVoice,
        }),
      });
      setPreviewUrl(res.previewUrl);
      setNotice(
        res.savedVoice
          ? `Voice "${res.savedVoice.name}" generated and saved to My Voices.`
          : res.note || 'Voice design preview ready.'
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice Design failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRemix = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ previewUrl: string; notice: string }>('/api/voices/remix', {
        method: 'POST',
        body: JSON.stringify({
          sourceVoiceName,
          variationPrompt,
          newVoiceName: newRemixName,
          previewText,
        }),
      });
      setPreviewUrl(res.previewUrl);
      setNotice(res.notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice Remix failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">AI Voice Design & Remix</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Describe a vocal persona in natural language or generate an independent variation without altering saved
            voice IDs.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111115] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => setMode('design')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              mode === 'design' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Voice Design
          </button>
          <button
            type="button"
            onClick={() => setMode('remix')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              mode === 'remix' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Voice Remix
          </button>
        </div>
      </div>

      {mode === 'design' ? (
        <form onSubmit={handleDesign} className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="vd-provider" className="block text-xs font-medium text-zinc-300">
                Engine
              </label>
              <select
                id="vd-provider"
                value={provider}
                onChange={(e) => setProvider(e.target.value as ProviderId)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              >
                <option value="gemini">Google Gemini (gemini-3.8-flash-tts)</option>
                <option value="elevenlabs">ElevenLabs Text-to-Voice</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="vd-name" className="block text-xs font-medium text-zinc-300">
                Persona Name
              </label>
              <input
                id="vd-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              />
            </div>

            {provider === 'gemini' && (
              <div className="space-y-1.5">
                <label htmlFor="vd-base" className="block text-xs font-medium text-zinc-300">
                  Base Vocal Anchor
                </label>
                <select
                  id="vd-base"
                  value={baseVoiceId}
                  onChange={(e) => setBaseVoiceId(e.target.value)}
                  className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="Charon">Charon (Deep)</option>
                  <option value="Kore">Kore (Warm)</option>
                  <option value="Puck">Puck (Bright)</option>
                  <option value="Fenrir">Fenrir (Assertive)</option>
                  <option value="Aoede">Aoede (Literary)</option>
                  <option value="Zephyr">Zephyr (Balanced)</option>
                </select>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="vd-prompt" className="block text-xs font-medium text-zinc-300">
              Natural Language Voice Description
            </label>
            <textarea
              id="vd-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 p-3 text-xs text-zinc-100"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Accent</label>
              <input
                type="text"
                value={accent}
                onChange={(e) => setAccent(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Style</label>
              <input
                type="text"
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Emotion</label>
              <input
                type="text"
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Age</label>
              <select
                value={ageGroup}
                onChange={(e) => setAgeGroup(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
              >
                <option value="young_adult">Young Adult</option>
                <option value="adult">Adult</option>
                <option value="mature">Mature</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Depth</label>
              <select
                value={depth}
                onChange={(e) => setDepth(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
              >
                <option value="Light">Light</option>
                <option value="Medium">Medium</option>
                <option value="Deep">Deep</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Energy</label>
              <select
                value={energy}
                onChange={(e) => setEnergy(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
              >
                <option value="Calm">Calm</option>
                <option value="Steady">Steady</option>
                <option value="High">High</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="vd-preview-text" className="block text-xs font-medium text-zinc-300">
              Sample Text to Speak
            </label>
            <input
              id="vd-preview-text"
              type="text"
              value={previewText}
              onChange={(e) => setPreviewText(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={saveVoice}
                onChange={(e) => setSaveVoice(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>Save voice persona to My Voices</span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{loading ? 'Designing Voice...' : 'Generate Voice Preview'}</span>
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleRemix} className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-5">
          <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 px-4 py-3 text-xs text-cyan-200">
            Voice Remix creates a separate, independent voice variation via ElevenLabs Text-to-Voice without mutating or
            overwriting your existing saved voice ID.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">Reference Voice</label>
              <input
                type="text"
                value={sourceVoiceName}
                onChange={(e) => setSourceVoiceName(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">New Variation Name</label>
              <input
                type="text"
                value={newRemixName}
                onChange={(e) => setNewRemixName(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Variation Direction</label>
            <textarea
              rows={3}
              value={variationPrompt}
              onChange={(e) => setVariationPrompt(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 p-3 text-xs text-zinc-100"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            <span>{loading ? 'Remixing...' : 'Generate Separate Remix'}</span>
          </button>
        </form>
      )}

      {error && <p className="text-xs text-red-400">{error}</p>}
      {notice && <p className="text-xs text-emerald-400">{notice}</p>}
      {previewUrl && <AudioPlayer src={previewUrl} title="Designed Voice Preview" />}
    </div>
  );
};
