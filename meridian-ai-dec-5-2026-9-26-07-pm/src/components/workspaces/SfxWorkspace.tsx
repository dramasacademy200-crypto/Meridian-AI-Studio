import React, { useState } from 'react';
import { Loader2, Volume2 } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { ApiConnection, GenerationItem } from '../../types';
import { AudioPlayer } from '../AudioPlayer';

interface SfxWorkspaceProps {
  connections: ApiConnection[];
  generations: GenerationItem[];
  onRefresh: () => Promise<void>;
}

const SFX_PRESETS = [
  'Heavy rain tapping steadily on a slate roof at night',
  'Measured footsteps echoing down a marble museum hallway',
  'Distant cinematic thunder rolling across a mountain valley',
  'Deep sci-fi orbital station engine room ambience',
  'Heavy oak library door opening with a subtle latch click',
];

export const SfxWorkspace: React.FC<SfxWorkspaceProps> = ({ connections, generations, onRefresh }) => {
  const [prompt, setPrompt] = useState(SFX_PRESETS[0]);
  const [durationSeconds, setDurationSeconds] = useState(4);
  const [promptInfluence, setPromptInfluence] = useState(0.35);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeUrl, setActiveUrl] = useState<string | null>(null);

  const hasElevenLabs = connections.some((c) => c.provider === 'elevenlabs' && c.status === 'connected');
  const sfxItems = generations.filter((g) => g.type === 'sfx');

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!hasElevenLabs) {
      setError('Sound Effects generation requires a connected ElevenLabs API key.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ generation: { downloadUrl: string } }>('/api/sfx/generate', {
        method: 'POST',
        body: JSON.stringify({ prompt, durationSeconds, promptInfluence }),
      });
      setActiveUrl(res.generation.downloadUrl);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sound effect generation failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-zinc-50">Sound Effects Generator</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Generate cinematic foley, ambient beds, and discrete audio cues via ElevenLabs Sound Effects.
        </p>
      </div>

      {!hasElevenLabs && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Connect an ElevenLabs API key in API Connections to generate sound effects. Gemini and OpenAI do not expose
          sound effects generation endpoints.
        </div>
      )}

      <form onSubmit={handleGenerate} className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="sfx-prompt" className="block text-xs font-medium text-zinc-300">
            Sound Description
          </label>
          <textarea
            id="sfx-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full rounded-lg bg-[#09090B] border border-white/10 p-3 text-xs text-zinc-100"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {SFX_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setPrompt(preset)}
              className="px-2.5 py-1 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-300"
            >
              {preset.slice(0, 34)}...
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Duration</span>
              <span className="font-mono tabular-nums">{durationSeconds}s</span>
            </div>
            <input
              type="range"
              min={1}
              max={22}
              step={0.5}
              value={durationSeconds}
              onChange={(e) => setDurationSeconds(Number(e.target.value))}
              className="w-full accent-indigo-500"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Prompt Adherence</span>
              <span className="font-mono tabular-nums">{promptInfluence.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={promptInfluence}
              onChange={(e) => setPromptInfluence(Number(e.target.value))}
              className="w-full accent-indigo-500"
            />
          </div>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
          <span>{loading ? 'Generating Sound...' : 'Generate Sound Effect'}</span>
        </button>
      </form>

      {activeUrl && <AudioPlayer src={activeUrl} title={prompt.slice(0, 48)} subtitle="ElevenLabs Sound Effects" />}

      {sfxItems.length > 0 && (
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Saved Sound Effects Library</h2>
          <div className="divide-y divide-white/[0.06]">
            {sfxItems.map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-zinc-100">{item.title}</p>
                  <p className="text-xs text-zinc-500 font-mono">{item.durationSec ? `${item.durationSec}s` : 'MP3'}</p>
                </div>
                {item.downloadUrl && (
                  <button
                    type="button"
                    onClick={() => setActiveUrl(item.downloadUrl)}
                    className="px-3 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
                  >
                    Play
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
