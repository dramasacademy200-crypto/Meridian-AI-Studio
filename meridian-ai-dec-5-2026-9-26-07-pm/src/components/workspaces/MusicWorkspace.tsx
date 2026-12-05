import React, { useState } from 'react';
import { Loader2, Music } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { GenerationItem } from '../../types';
import { AudioPlayer } from '../AudioPlayer';

interface MusicWorkspaceProps {
  generations: GenerationItem[];
  onRefresh: () => Promise<void>;
}

export const MusicWorkspace: React.FC<MusicWorkspaceProps> = ({ generations, onRefresh }) => {
  const [model, setModel] = useState<'lyria-3-clip-preview' | 'lyria-3-pro-preview'>('lyria-3-clip-preview');
  const [prompt, setPrompt] = useState('Atmospheric minimal piano and warm analog synth pads building slowly for a documentary score.');
  const [genre, setGenre] = useState('Ambient Cinematic');
  const [mood, setMood] = useState('Reflective');
  const [tempo, setTempo] = useState('88');
  const [instrumentalOnly, setInstrumentalOnly] = useState(true);
  const [lyricsInput, setLyricsInput] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [generatedLyrics, setGeneratedLyrics] = useState('');

  const musicItems = generations.filter((g) => g.type === 'music');

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ generation: { downloadUrl: string; lyrics?: string } }>('/api/music/generate', {
        method: 'POST',
        body: JSON.stringify({
          model,
          prompt,
          genre,
          mood,
          tempo,
          instrumentalOnly,
          lyrics: lyricsInput,
        }),
      });
      setActiveUrl(res.generation.downloadUrl);
      setGeneratedLyrics(res.generation.lyrics || '');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Music generation failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-zinc-50">AI Music Studio</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Compose original scores and tracks powered by Google Lyria 3. Note: Lyria models require a billing-enabled
          Google Gemini API key.
        </p>
      </div>

      <form onSubmit={handleGenerate} className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Model</label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value as 'lyria-3-clip-preview' | 'lyria-3-pro-preview')}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              <option value="lyria-3-clip-preview">Lyria 3 Clip (30s)</option>
              <option value="lyria-3-pro-preview">Lyria 3 Pro (Full Track)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Genre</label>
            <input
              type="text"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Mood</label>
            <input
              type="text"
              value={mood}
              onChange={(e) => setMood(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Tempo (BPM)</label>
            <input
              type="number"
              min={40}
              max={200}
              value={tempo}
              onChange={(e) => setTempo(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs font-mono text-zinc-100"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-300">Composition Prompt</label>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full rounded-lg bg-[#09090B] border border-white/10 p-3 text-xs text-zinc-100"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={instrumentalOnly}
            onChange={(e) => setInstrumentalOnly(e.target.checked)}
            className="accent-indigo-500"
          />
          <span>Instrumental only (no vocals)</span>
        </label>

        {!instrumentalOnly && (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Optional Lyrics</label>
            <textarea
              rows={3}
              value={lyricsInput}
              onChange={(e) => setLyricsInput(e.target.value)}
              placeholder="Write verse or chorus lyrics..."
              className="w-full rounded-lg bg-[#09090B] border border-white/10 p-3 text-xs text-zinc-100"
            />
          </div>
        )}

        {error && <p className="text-xs text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Music className="w-4 h-4" />}
          <span>{loading ? 'Composing Track...' : 'Generate Music'}</span>
        </button>
      </form>

      {activeUrl && <AudioPlayer src={activeUrl} title={prompt.slice(0, 48)} subtitle={`Google ${model}`} />}

      {generatedLyrics && (
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-2">
          <h3 className="text-sm font-semibold text-zinc-100">Generated Lyrics / Notes</h3>
          <pre className="text-xs text-zinc-300 whitespace-pre-wrap font-sans leading-relaxed">{generatedLyrics}</pre>
        </div>
      )}

      {musicItems.length > 0 && (
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Music Library</h2>
          <div className="divide-y divide-white/[0.06]">
            {musicItems.map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-zinc-100">{item.title}</p>
                  <p className="text-xs text-zinc-500">{item.model}</p>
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
