import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  FastForward,
  Loader2,
  Pause,
  Play,
  Rewind,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  downloadAudioFile,
  fetchAudioBlobWithProgress,
  formatAudioClock,
} from '../utils/audioDownload';

interface AudioPlayerProps {
  src: string;
  title?: string;
  subtitle?: string;
  voiceName?: string | null;
  providerName?: string | null;
  filename?: string | null;
  mimeType?: string | null;
  initialDurationSec?: number | null;
  onRegenerate?: () => void;
  externalSeekSec?: number | null;
  onTimeUpdate?: (timeSec: number) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
  src,
  title,
  subtitle,
  voiceName,
  providerName,
  filename,
  mimeType,
  initialDurationSec,
  onRegenerate,
  externalSeekSec,
  onTimeUpdate,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [playableSrc, setPlayableSrc] = useState<string>(src);
  const [resolvedMime, setResolvedMime] = useState<string | null>(mimeType || null);
  const [resolvedFilename, setResolvedFilename] = useState<string | null>(filename || null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(
    typeof initialDurationSec === 'number' && Number.isFinite(initialDurationSec) && initialDurationSec > 0
      ? initialDurationSec
      : 0
  );
  const [durationLoading, setDurationLoading] = useState(true);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(
      typeof initialDurationSec === 'number' && Number.isFinite(initialDurationSec) && initialDurationSec > 0
        ? initialDurationSec
        : 0
    );
    setDurationLoading(true);
    setAudioError(null);
    setDownloadError(null);
    setResolvedMime(mimeType || null);
    setResolvedFilename(filename || null);
    setPeaks([]);

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    const controller = new AbortController();
    let cancelled = false;

    (async () => {
      try {
        const { blob, contentType, serverFilename } = await fetchAudioBlobWithProgress(src, {
          signal: controller.signal,
        });
        if (cancelled) return;

        if (contentType) setResolvedMime(contentType);
        if (serverFilename) setResolvedFilename(serverFilename);

        const localBlobUrl = URL.createObjectURL(blob);
        objectUrlRef.current = localBlobUrl;
        setPlayableSrc(localBlobUrl);

        const buf = await blob.arrayBuffer();
        if (cancelled) return;

        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        try {
          const decoded = await ctx.decodeAudioData(buf.slice(0));
          if (cancelled) return;

          if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
            setDuration(decoded.duration);
          }

          const ch = decoded.getChannelData(0);
          const bars = 64;
          const block = Math.max(1, Math.floor(ch.length / bars));
          const computed: number[] = [];
          for (let i = 0; i < bars; i++) {
            let max = 0;
            const start = i * block;
            const end = Math.min(ch.length, start + block);
            const step = Math.max(1, Math.floor(block / 16));
            for (let j = start; j < end; j += step) {
              const v = Math.abs(ch[j]);
              if (v > max) max = v;
            }
            computed.push(Math.max(0.08, Math.min(1, max)));
          }
          setPeaks(computed);
          setDurationLoading(false);
        } finally {
          await ctx.close().catch(() => {});
        }
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        // If cross-origin preview blocked fetch, fall back directly to <audio src={src}> metadata loading
        if (/^https?:\/\//i.test(src)) {
          setPlayableSrc(src);
          setPeaks(Array.from({ length: 64 }, (_, i) => 0.25 + 0.4 * Math.abs(Math.sin(i * 0.42))));
        } else {
          setAudioError(err instanceof Error ? err.message : 'Unable to load audio file.');
          setDurationLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [src, initialDurationSec, mimeType, filename]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, playableSrc]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted, playableSrc]);

  useEffect(() => {
    if (typeof externalSeekSec === 'number' && audioRef.current) {
      const clamped = Math.max(0, duration > 0 ? Math.min(duration, externalSeekSec) : externalSeekSec);
      audioRef.current.currentTime = clamped;
      setCurrentTime(clamped);
    }
  }, [externalSeekSec, duration]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const bars = peaks.length > 0 ? peaks : Array.from({ length: 64 }, () => 0.22);
    const ratio = duration > 0 ? Math.min(1, currentTime / duration) : 0;
    const barW = width / bars.length;

    bars.forEach((amp, idx) => {
      const x = idx * barW + 1;
      const w = Math.max(2, barW - 2);
      const h = Math.max(4, amp * (height - 8));
      const y = (height - h) / 2;
      const barPos = (idx + 0.5) / bars.length;
      ctx.fillStyle = barPos <= ratio ? '#22D3EE' : 'rgba(161, 161, 170, 0.32)';
      ctx.fillRect(x, y, w, h);
    });
  }, [peaks, currentTime, duration]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    setAudioError(null);
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        el.playbackRate = playbackRate;
        await el.play();
        setPlaying(true);
      } catch (err) {
        setAudioError(err instanceof Error ? err.message : 'Browser could not start audio playback.');
      }
    }
  };

  const handleReplay = async () => {
    const el = audioRef.current;
    if (!el) return;
    setAudioError(null);
    el.currentTime = 0;
    setCurrentTime(0);
    el.playbackRate = playbackRate;
    try {
      await el.play();
      setPlaying(true);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Replay failed.');
    }
  };

  const handleStop = () => {
    const el = audioRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    setCurrentTime(0);
    setPlaying(false);
  };

  const handleSkip = (deltaSec: number) => {
    const el = audioRef.current;
    if (!el) return;
    const maxTime = duration > 0 ? duration : Number.isFinite(el.duration) ? el.duration : 0;
    const nextTime = Math.max(0, maxTime > 0 ? Math.min(maxTime, el.currentTime + deltaSec) : el.currentTime + deltaSec);
    el.currentTime = nextTime;
    setCurrentTime(nextTime);
    onTimeUpdate?.(nextTime);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
    }
    setCurrentTime(val);
    onTimeUpdate?.(val);
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!duration || !canvasRef.current || !audioRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nextTime = ratio * duration;
    audioRef.current.currentTime = nextTime;
    setCurrentTime(nextTime);
    onTimeUpdate?.(nextTime);
  };

  const handleDownload = async () => {
    setDownloadError(null);
    setDownloading(true);
    setDownloadPercent(0);
    try {
      await downloadAudioFile({
        url: src,
        filename: resolvedFilename,
        title,
        voiceName,
        provider: providerName,
        mimeType: resolvedMime,
        onProgress: (p) => setDownloadPercent(p.percent),
      });
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
      setDownloadPercent(null);
    }
  };

  const remainingTime = duration > 0 ? Math.max(0, duration - currentTime) : 0;

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4 space-y-3">
      <audio
        ref={audioRef}
        src={playableSrc}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          el.playbackRate = playbackRate;
          el.volume = muted ? 0 : volume;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration((prev) => (prev > 0 ? prev : el.duration));
            setDurationLoading(false);
          }
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            setDurationLoading(false);
          }
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          onTimeUpdate?.(t);
        }}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setDurationLoading(false);
          setPlaying(false);
          setAudioError('Audio stream could not be decoded or is no longer available.');
        }}
      />

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          {title && <p className="text-sm font-medium text-zinc-100 truncate">{title}</p>}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
            {providerName && <span className="text-indigo-300 font-medium">{providerName}</span>}
            {providerName && voiceName && <span className="text-zinc-600">·</span>}
            {voiceName && <span>Voice: <span className="text-zinc-200">{voiceName}</span></span>}
            {subtitle && (providerName || voiceName) && <span className="text-zinc-600">·</span>}
            {subtitle && <span className="truncate">{subtitle}</span>}
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs tabular-nums text-zinc-300 shrink-0">
          {durationLoading ? (
            <span className="inline-flex items-center gap-1.5 text-cyan-300">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Calculating duration...</span>
            </span>
          ) : (
            <>
              <span>{formatAudioClock(currentTime)}</span>
              <span className="text-zinc-600">/</span>
              <span>{formatAudioClock(duration)}</span>
              <span className="text-zinc-500">(-{formatAudioClock(remainingTime)})</span>
            </>
          )}
        </div>
      </div>

      <canvas
        ref={canvasRef}
        width={640}
        height={48}
        onClick={handleCanvasClick}
        className="w-full h-12 rounded-lg bg-[#09090B] border border-white/[0.06] cursor-pointer"
        aria-label="Audio waveform scrubber"
      />

      <input
        type="range"
        min={0}
        max={duration > 0 ? duration : 1}
        step={0.05}
        value={Math.min(currentTime, duration > 0 ? duration : 1)}
        onChange={handleSeek}
        aria-label="Seek audio position"
        className="w-full accent-indigo-500 h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? 'Pause audio' : 'Play audio'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleReplay()}
            aria-label="Replay audio from start"
            title="Replay"
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Replay</span>
          </button>

          <button
            type="button"
            onClick={() => handleSkip(-10)}
            aria-label="Seek backward 10 seconds"
            title="Back 10s"
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-zinc-200 text-xs font-mono transition-colors whitespace-nowrap shrink-0"
          >
            <Rewind className="w-3.5 h-3.5" />
            <span>10s</span>
          </button>

          <button
            type="button"
            onClick={() => handleSkip(10)}
            aria-label="Seek forward 10 seconds"
            title="Forward 10s"
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-zinc-200 text-xs font-mono transition-colors whitespace-nowrap shrink-0"
          >
            <span>10s</span>
            <FastForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleStop}
            aria-label="Stop audio"
            title="Stop"
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Square className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Stop</span>
          </button>

          {onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <span>Regenerate</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
          <label className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
            <span>Speed</span>
            <select
              aria-label="Playback speed"
              value={playbackRate}
              onChange={(e) => {
                const next = Number(e.target.value);
                setPlaybackRate(next);
                if (audioRef.current) audioRef.current.playbackRate = next;
              }}
              className="bg-[#09090B] border border-white/10 rounded-md px-2 py-1 text-xs text-zinc-200 font-mono tabular-nums"
            >
              {SPEED_OPTIONS.map((rate) => (
                <option key={rate} value={rate}>
                  {rate === 1 ? '1x' : `${rate}x`}
                </option>
              ))}
            </select>
          </label>

          <div className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted || volume === 0 ? 'Unmute audio' : 'Mute audio'}
              className="p-1 text-zinc-300 hover:text-white"
            >
              {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                setMuted(v === 0);
                if (audioRef.current) audioRef.current.volume = v;
              }}
              aria-label="Audio volume"
              className="w-20 accent-cyan-400"
            />
          </div>

          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={downloading}
            aria-label="Download audio"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 disabled:opacity-60 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>
              {downloading
                ? downloadPercent !== null
                  ? `Downloading ${downloadPercent}%`
                  : 'Downloading...'
                : 'Download'}
            </span>
          </button>
        </div>
      </div>

      {(audioError || downloadError) && (
        <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{downloadError || audioError}</span>
        </div>
      )}
    </div>
  );
};
