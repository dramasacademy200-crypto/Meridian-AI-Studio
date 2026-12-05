import type { StudioTimeline } from './studioEngine';

export function encodeFloat32ToWav(channels: Float32Array[], sampleRate: number): Blob {
  const numChannels = channels.length;
  const numFrames = channels[0].length;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function renderTimelineToWav(timeline: StudioTimeline): Promise<Blob> {
  const sampleRate = 44100;
  const anySolo = timeline.tracks.some((t) => t.solo);
  const activeTracks = timeline.tracks.filter((t) => (anySolo ? t.solo : !t.muted));

  let maxEnd = 1;
  const decodedCache = new Map<string, AudioBuffer>();
  const probeCtx = new AudioContext({ sampleRate });

  try {
    for (const track of activeTracks) {
      for (const clip of track.clips) {
        if (!decodedCache.has(clip.url)) {
          const resp = await fetch(clip.url, { credentials: 'include' });
          if (!resp.ok) continue;
          const arrBuf = await resp.arrayBuffer();
          const audioBuf = await probeCtx.decodeAudioData(arrBuf);
          decodedCache.set(clip.url, audioBuf);
        }
        const effectiveDur = Math.max(0.1, clip.durationSec - clip.trimStartSec - clip.trimEndSec);
        maxEnd = Math.max(maxEnd, clip.startSec + effectiveDur);
      }
    }
  } finally {
    await probeCtx.close();
  }

  const totalFrames = Math.ceil(maxEnd * sampleRate);
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);

  for (const track of activeTracks) {
    for (const clip of track.clips) {
      const audioBuf = decodedCache.get(clip.url);
      if (!audioBuf) continue;

      const source = offline.createBufferSource();
      source.buffer = audioBuf;

      const gain = offline.createGain();
      const targetVol = Math.max(0, Math.min(1.5, track.volume * clip.volume));
      const effectiveDur = Math.max(0.1, Math.min(audioBuf.duration - clip.trimStartSec, clip.durationSec - clip.trimStartSec - clip.trimEndSec));

      gain.gain.setValueAtTime(clip.fadeInSec > 0 ? 0.0001 : targetVol, clip.startSec);
      if (clip.fadeInSec > 0) {
        gain.gain.linearRampToValueAtTime(targetVol, clip.startSec + Math.min(clip.fadeInSec, effectiveDur / 2));
      }
      if (clip.fadeOutSec > 0) {
        const fadeStart = Math.max(clip.startSec, clip.startSec + effectiveDur - Math.min(clip.fadeOutSec, effectiveDur / 2));
        gain.gain.setValueAtTime(targetVol, fadeStart);
        gain.gain.linearRampToValueAtTime(0.0001, clip.startSec + effectiveDur);
      }

      source.connect(gain);
      gain.connect(offline.destination);
      source.start(clip.startSec, clip.trimStartSec, effectiveDur);
    }
  }

  const rendered = await offline.startRendering();
  const ch0 = rendered.getChannelData(0);
  const ch1 = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : ch0;
  return encodeFloat32ToWav([ch0, ch1], rendered.sampleRate);
}

export async function probeAudioDuration(url: string): Promise<number> {
  const ctx = new AudioContext();
  try {
    const resp = await fetch(url, { credentials: 'include' });
    const buf = await resp.arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf);
    return Number(decoded.duration.toFixed(2));
  } catch {
    return 4;
  } finally {
    await ctx.close();
  }
}

export class MicrophoneWavRecorder {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private sampleRate = 16000;

  async start(): Promise<void> {
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.ctx = new AudioContext({ sampleRate: 16000 });
    this.sampleRate = this.ctx.sampleRate;
    const source = this.ctx.createMediaStreamSource(this.stream);
    this.processor = this.ctx.createScriptProcessor(4096, 1, 1);
    this.processor.onaudioprocess = (e) => {
      const data = e.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(data));
    };
    source.connect(this.processor);
    this.processor.connect(this.ctx.destination);
  }

  async stop(): Promise<{ blob: Blob; durationSec: number }> {
    this.processor?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    const sr = this.sampleRate;
    await this.ctx?.close();

    const totalLen = this.chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of this.chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const blob = encodeFloat32ToWav([merged], sr);
    return { blob, durationSec: Number((totalLen / sr).toFixed(2)) };
  }
}
