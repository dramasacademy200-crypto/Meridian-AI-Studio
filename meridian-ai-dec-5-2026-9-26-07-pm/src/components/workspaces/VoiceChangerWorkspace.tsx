import React, { useRef, useState } from 'react';
import { Loader2, Mic, RefreshCw, Square, Upload } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { ApiConnection, VoiceItem } from '../../types';
import { MicrophoneWavRecorder } from '../../utils/audioMixer';
import { AudioPlayer } from '../AudioPlayer';

interface VoiceChangerWorkspaceProps {
  connections: ApiConnection[];
  myVoices: VoiceItem[];
  libraryVoices: VoiceItem[];
}

export const VoiceChangerWorkspace: React.FC<VoiceChangerWorkspaceProps> = ({
  connections,
  myVoices,
  libraryVoices,
}) => {
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MicrophoneWavRecorder | null>(null);

  const elevenVoices = [...myVoices, ...libraryVoices].filter((v) => v.provider === 'elevenlabs');
  const [targetVoiceId, setTargetVoiceId] = useState(elevenVoices[0]?.id || '');
  const [modelId, setModelId] = useState('eleven_english_sts_v2');
  const [stability, setStability] = useState(0.5);
  const [similarity, setSimilarity] = useState(0.75);
  const [removeNoise, setRemoveNoise] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasElevenLabs = connections.some((c) => c.provider === 'elevenlabs' && c.status === 'connected');

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSourceBlob(file);
    setSourceName(file.name);
    setSourceUrl(URL.createObjectURL(file));
    setOutputUrl(null);
    setError(null);
  };

  const toggleMic = async () => {
    setError(null);
    if (!recording) {
      try {
        const rec = new MicrophoneWavRecorder();
        await rec.start();
        recorderRef.current = rec;
        setRecording(true);
      } catch {
        setError('Microphone access denied.');
      }
    } else if (recorderRef.current) {
      const res = await recorderRef.current.stop();
      setRecording(false);
      setSourceBlob(res.blob);
      setSourceName('mic_recording.wav');
      setSourceUrl(URL.createObjectURL(res.blob));
      setOutputUrl(null);
    }
  };

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!hasElevenLabs) {
      setError('Speech-to-Speech voice conversion requires a connected ElevenLabs API key.');
      return;
    }
    if (!sourceBlob) {
      setError('Upload or record source speech first.');
      return;
    }
    if (!targetVoiceId) {
      setError('Select a target ElevenLabs voice.');
      return;
    }

    setLoading(true);
    try {
      const form = new FormData();
      form.append('audio', sourceBlob, sourceName || 'source.wav');
      form.append('targetVoiceId', targetVoiceId);
      form.append('modelId', modelId);
      form.append('stability', String(stability));
      form.append('similarity', String(similarity));
      form.append('removeBackgroundNoise', String(removeNoise));

      const res = await apiFetch<{ sourceUrl: string; outputUrl: string }>('/api/voice-changer', {
        method: 'POST',
        body: form,
      });
      setSourceUrl(res.sourceUrl);
      setOutputUrl(res.outputUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice conversion failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-zinc-50">AI Voice Changer</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Transform recorded speech into another authorized voice while preserving timing, cadence, and inflection.
        </p>
      </div>

      {!hasElevenLabs && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Speech-to-Speech Voice Conversion requires a connected ElevenLabs API key. Other connected providers do not
          offer speech-to-speech voice conversion.
        </div>
      )}

      <form onSubmit={handleConvert} className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-medium text-zinc-200 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Audio</span>
            <input type="file" accept="audio/*" onChange={handleUpload} className="hidden" />
          </label>

          <button
            type="button"
            onClick={() => void toggleMic()}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium ${
              recording ? 'bg-red-600 text-white' : 'border border-white/15 hover:bg-white/5 text-zinc-200'
            }`}
          >
            {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            <span>{recording ? 'Stop Recording' : 'Record Microphone'}</span>
          </button>

          {sourceName && <span className="text-xs text-zinc-400 font-mono">{sourceName}</span>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="vc-voice" className="block text-xs font-medium text-zinc-300">
              Target Voice
            </label>
            <select
              id="vc-voice"
              value={targetVoiceId}
              onChange={(e) => setTargetVoiceId(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              {elevenVoices.length === 0 ? (
                <option value="">Connect ElevenLabs to load voices</option>
              ) : (
                elevenVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.category})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="vc-model" className="block text-xs font-medium text-zinc-300">
              Conversion Model
            </label>
            <select
              id="vc-model"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              <option value="eleven_english_sts_v2">Eleven English STS v2</option>
              <option value="eleven_multilingual_sts_v2">Eleven Multilingual STS v2</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Stability</span>
              <span className="font-mono tabular-nums">{stability.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={stability}
              onChange={(e) => setStability(Number(e.target.value))}
              className="w-full accent-indigo-500"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Similarity</span>
              <span className="font-mono tabular-nums">{similarity.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={similarity}
              onChange={(e) => setSimilarity(Number(e.target.value))}
              className="w-full accent-indigo-500"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer pt-2">
            <input
              type="checkbox"
              checked={removeNoise}
              onChange={(e) => setRemoveNoise(e.target.checked)}
              className="accent-indigo-500"
            />
            <span>Remove background noise</span>
          </label>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          <span>{loading ? 'Converting Speech...' : 'Convert Voice'}</span>
        </button>
      </form>

      {(sourceUrl || outputUrl) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {sourceUrl && <AudioPlayer src={sourceUrl} title="Before · Original Recording" />}
          {outputUrl && <AudioPlayer src={outputUrl} title="After · Converted Voice" />}
        </div>
      )}
    </div>
  );
};
