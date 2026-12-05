export interface DialogueTurn {
  speaker: string;
  text: string;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export function chunkLongFormText(text: string, maxChars = 1200): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) continue;

    if (trimmedPara.length <= maxChars) {
      if (current && current.length + 2 + trimmedPara.length > maxChars) {
        pushCurrent();
      }
      current = current ? `${current}\n\n${trimmedPara}` : trimmedPara;
      continue;
    }

    // Split oversized paragraph by sentence boundaries
    const sentences = trimmedPara.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [trimmedPara];
    for (const sentence of sentences) {
      const s = sentence.trim();
      if (!s) continue;
      if (s.length > maxChars) {
        pushCurrent();
        // Hard split on word boundaries if single sentence exceeds maxChars
        let wordsBuf = '';
        for (const word of s.split(/\s+/)) {
          if (wordsBuf && wordsBuf.length + 1 + word.length > maxChars) {
            chunks.push(wordsBuf.trim());
            wordsBuf = word;
          } else {
            wordsBuf = wordsBuf ? `${wordsBuf} ${word}` : word;
          }
        }
        if (wordsBuf.trim()) chunks.push(wordsBuf.trim());
        continue;
      }

      if (current && current.length + 1 + s.length > maxChars) {
        pushCurrent();
      }
      current = current ? `${current} ${s}` : s;
    }
    pushCurrent();
  }

  pushCurrent();
  return chunks;
}

export function parseMultiSpeakerScript(script: string): DialogueTurn[] {
  const lines = script.replace(/\r\n/g, '\n').split('\n');
  const turns: DialogueTurn[] = [];
  const lineRegex = /^([A-Za-z0-9 _.-]{1,40}):\s*(.+)$/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(lineRegex);
    if (match) {
      turns.push({ speaker: match[1].trim(), text: match[2].trim() });
    } else if (turns.length > 0) {
      turns[turns.length - 1].text += ` ${line}`;
    } else {
      turns.push({ speaker: 'Narrator', text: line });
    }
  }
  return turns;
}

export function extractWavDataChunk(wav: Buffer): { header: Buffer; data: Buffer; byteRate: number } {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Invalid WAV buffer');
  }
  let offset = 12;
  let byteRate = wav.readUInt32LE(28);
  let dataStart = 44;
  let dataEnd = wav.length;
  let foundData = false;

  while (offset + 8 <= wav.length) {
    const chunkId = wav.toString('ascii', offset, offset + 4);
    const chunkSize = wav.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;
    const payloadEnd = Math.min(wav.length, payloadStart + chunkSize);

    if (chunkId === 'fmt ' && payloadStart + 12 <= wav.length) {
      byteRate = wav.readUInt32LE(payloadStart + 8);
    } else if (chunkId === 'data') {
      dataStart = payloadStart;
      dataEnd = payloadEnd;
      foundData = true;
      break;
    }
    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  return {
    header: wav.subarray(0, foundData ? dataStart : 44),
    data: wav.subarray(dataStart, dataEnd),
    byteRate,
  };
}

export function concatenateWavBuffers(buffers: Buffer[]): Buffer {
  if (buffers.length === 0) {
    throw new Error('Cannot concatenate empty WAV list');
  }
  if (buffers.length === 1) return buffers[0];

  const first = extractWavDataChunk(buffers[0]);
  const dataParts: Buffer[] = [first.data];
  for (let i = 1; i < buffers.length; i++) {
    const next = extractWavDataChunk(buffers[i]);
    dataParts.push(next.data);
  }

  const combinedData = Buffer.concat(dataParts);
  const header = Buffer.from(first.header);
  const totalFileSizeMinus8 = header.length - 8 + combinedData.length;
  header.writeUInt32LE(totalFileSizeMinus8, 4);
  header.writeUInt32LE(combinedData.length, header.length - 4);
  return Buffer.concat([header, combinedData]);
}

export function wrapRawPcmAsWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function estimateWavDurationSeconds(wav: Buffer): number | null {
  try {
    if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
      return null;
    }
    const { data, byteRate } = extractWavDataChunk(wav);
    if (!byteRate || byteRate <= 0) return null;
    return Number((data.length / byteRate).toFixed(2));
  } catch {
    return null;
  }
}

const MP3_BITRATE_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MP3_BITRATE_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MP3_SR_V1 = [44100, 48000, 32000, 0];
const MP3_SR_V2 = [22050, 24000, 16000, 0];
const MP3_SR_V25 = [11025, 12000, 8000, 0];

function getId3v2Size(buf: Buffer): number {
  if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'ID3') {
    const size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    const hasFooter = (buf[5] & 0x10) !== 0;
    return Math.min(buf.length, 10 + size + (hasFooter ? 10 : 0));
  }
  return 0;
}

export function stripId3Tags(mp3: Buffer): Buffer {
  const start = getId3v2Size(mp3);
  let end = mp3.length;
  if (end - start >= 128 && mp3.toString('ascii', end - 128, end - 125) === 'TAG') {
    end -= 128;
  }
  return mp3.subarray(start, end);
}

export function concatenateMp3Buffers(buffers: Buffer[]): Buffer {
  if (buffers.length === 0) {
    throw new Error('Cannot concatenate empty MP3 list');
  }
  if (buffers.length === 1) return buffers[0];
  const parts: Buffer[] = [stripId3Tags(buffers[0])];
  for (let i = 1; i < buffers.length; i++) {
    parts.push(stripId3Tags(buffers[i]));
  }
  return Buffer.concat(parts);
}

export function estimateMp3DurationSeconds(mp3: Buffer): number | null {
  try {
    if (mp3.length < 4) return null;
    let offset = getId3v2Size(mp3);
    const endLimit =
      mp3.length - offset >= 128 && mp3.toString('ascii', mp3.length - 128, mp3.length - 125) === 'TAG'
        ? mp3.length - 128
        : mp3.length;

    let totalSeconds = 0;
    let parsedFrames = 0;

    while (offset + 4 <= endLimit) {
      if (mp3[offset] !== 0xff || (mp3[offset + 1] & 0xe0) !== 0xe0) {
        offset++;
        continue;
      }

      const b1 = mp3[offset + 1];
      const b2 = mp3[offset + 2];
      const b3 = mp3[offset + 3];

      const versionBits = (b1 >> 3) & 0x03; // 3=MPEG1, 2=MPEG2, 0=MPEG2.5
      const layerBits = (b1 >> 1) & 0x03; // 1=Layer III
      const bitrateIdx = (b2 >> 4) & 0x0f;
      const srIdx = (b2 >> 2) & 0x03;
      const padding = (b2 >> 1) & 0x01;
      const channelMode = (b3 >> 6) & 0x03; // 3=mono

      if (versionBits === 1 || layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || srIdx === 3) {
        offset++;
        continue;
      }

      const isMpeg1 = versionBits === 3;
      const sampleRate = isMpeg1 ? MP3_SR_V1[srIdx] : versionBits === 2 ? MP3_SR_V2[srIdx] : MP3_SR_V25[srIdx];
      const bitrateKbps = isMpeg1 ? MP3_BITRATE_V1_L3[bitrateIdx] : MP3_BITRATE_V2_L3[bitrateIdx];
      if (!sampleRate || !bitrateKbps) {
        offset++;
        continue;
      }

      const samplesPerFrame = isMpeg1 ? 1152 : 576;
      const frameLength = Math.floor(((samplesPerFrame / 8) * bitrateKbps * 1000) / sampleRate) + padding;
      if (frameLength < 4 || offset + frameLength > endLimit) {
        break;
      }

      // Check Xing / Info VBR/CBR header inside the first valid frame
      if (parsedFrames === 0) {
        const sideInfoSize = isMpeg1 ? (channelMode === 3 ? 17 : 32) : channelMode === 3 ? 9 : 17;
        const xingOffset = offset + 4 + sideInfoSize;
        if (xingOffset + 12 <= offset + frameLength) {
          const tag = mp3.toString('ascii', xingOffset, xingOffset + 4);
          if (tag === 'Xing' || tag === 'Info') {
            const flags = mp3.readUInt32BE(xingOffset + 4);
            if ((flags & 0x01) !== 0 && xingOffset + 12 <= offset + frameLength) {
              const frameCount = mp3.readUInt32BE(xingOffset + 8);
              if (frameCount > 0) {
                return Number(((frameCount * samplesPerFrame) / sampleRate).toFixed(2));
              }
            }
          }
        }
        const vbriOffset = offset + 4 + 32;
        if (vbriOffset + 18 <= offset + frameLength && mp3.toString('ascii', vbriOffset, vbriOffset + 4) === 'VBRI') {
          const frameCount = mp3.readUInt32BE(vbriOffset + 14);
          if (frameCount > 0) {
            return Number(((frameCount * samplesPerFrame) / sampleRate).toFixed(2));
          }
        }
      }

      totalSeconds += samplesPerFrame / sampleRate;
      parsedFrames++;
      offset += frameLength;
    }

    return parsedFrames > 0 ? Number(totalSeconds.toFixed(2)) : null;
  } catch {
    return null;
  }
}

export function estimateFlacDurationSeconds(flac: Buffer): number | null {
  try {
    if (flac.length < 42 || flac.toString('ascii', 0, 4) !== 'fLaC') return null;
    // STREAMINFO block starts at byte 4 (4-byte block header + 34 bytes metadata)
    const blockType = flac[4] & 0x7f;
    if (blockType !== 0) return null;
    const sampleRate = (flac[18] << 12) | (flac[19] << 4) | (flac[20] >> 4);
    const totalSamplesHigh = BigInt(flac[20] & 0x0f);
    const totalSamplesLow = BigInt(flac.readUInt32BE(21));
    const totalSamples = Number((totalSamplesHigh << 32n) | totalSamplesLow);
    if (!sampleRate || totalSamples <= 0) return null;
    return Number((totalSamples / sampleRate).toFixed(2));
  } catch {
    return null;
  }
}

export function estimateOggOpusDurationSeconds(ogg: Buffer): number | null {
  try {
    if (ogg.length < 47 || ogg.toString('ascii', 0, 4) !== 'OggS') return null;
    let preSkip = 0;
    const headerSegs = ogg[26];
    const payloadStart = 27 + headerSegs;
    if (payloadStart + 12 <= ogg.length && ogg.toString('ascii', payloadStart, payloadStart + 8) === 'OpusHead') {
      preSkip = ogg.readUInt16LE(payloadStart + 10);
    } else {
      return null;
    }

    // Scan backwards from the end for the last OggS page
    for (let i = ogg.length - 27; i >= 0; i--) {
      if (ogg[i] === 0x4f && ogg[i + 1] === 0x67 && ogg[i + 2] === 0x67 && ogg[i + 3] === 0x53) {
        const granule = ogg.readBigInt64LE(i + 6);
        if (granule > 0n) {
          const samples = Math.max(0, Number(granule) - preSkip);
          return Number((samples / 48000).toFixed(2));
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface InspectedAudio {
  buffer: Buffer;
  mimeType: string;
  extension: string;
  durationSec: number | null;
}

export function inspectAudioBuffer(rawBuffer: Buffer, hintMime?: string, hintFormat?: string): InspectedAudio {
  if (!rawBuffer || rawBuffer.length === 0) {
    throw new Error('Provider returned an empty audio payload.');
  }

  const normalizedHint = (hintMime || '').toLowerCase();

  // 1. RIFF WAVE container
  if (rawBuffer.length >= 44 && rawBuffer.toString('ascii', 0, 4) === 'RIFF' && rawBuffer.toString('ascii', 8, 12) === 'WAVE') {
    return {
      buffer: rawBuffer,
      mimeType: 'audio/wav',
      extension: 'wav',
      durationSec: estimateWavDurationSeconds(rawBuffer),
    };
  }

  // 2. FLAC container
  if (rawBuffer.length >= 42 && rawBuffer.toString('ascii', 0, 4) === 'fLaC') {
    return {
      buffer: rawBuffer,
      mimeType: 'audio/flac',
      extension: 'flac',
      durationSec: estimateFlacDurationSeconds(rawBuffer),
    };
  }

  // 3. OGG / Opus container
  if (rawBuffer.length >= 28 && rawBuffer.toString('ascii', 0, 4) === 'OggS') {
    const isOpus = rawBuffer.includes(Buffer.from('OpusHead'));
    return {
      buffer: rawBuffer,
      mimeType: isOpus ? 'audio/ogg; codecs=opus' : 'audio/ogg',
      extension: isOpus && hintFormat === 'opus' ? 'opus' : 'ogg',
      durationSec: isOpus ? estimateOggOpusDurationSeconds(rawBuffer) : null,
    };
  }

  // 4. MP3 (ID3 tag or MPEG sync frame)
  const hasId3 = rawBuffer.length >= 10 && rawBuffer.toString('ascii', 0, 3) === 'ID3';
  const hasMp3Sync = rawBuffer.length >= 2 && rawBuffer[0] === 0xff && (rawBuffer[1] & 0xe0) === 0xe0;
  const isAdtsAac = rawBuffer.length >= 2 && rawBuffer[0] === 0xff && (rawBuffer[1] & 0xf6) === 0xf0;

  if ((normalizedHint.includes('aac') || hintFormat === 'aac') && isAdtsAac) {
    return {
      buffer: rawBuffer,
      mimeType: 'audio/aac',
      extension: 'aac',
      durationSec: null,
    };
  }

  if (hasId3 || (hasMp3Sync && !normalizedHint.includes('pcm') && !normalizedHint.includes('l16')) || normalizedHint.includes('mpeg') || normalizedHint.includes('mp3')) {
    return {
      buffer: rawBuffer,
      mimeType: 'audio/mpeg',
      extension: 'mp3',
      durationSec: estimateMp3DurationSeconds(rawBuffer),
    };
  }

  // 5. MP4 / M4A container
  if (rawBuffer.length >= 12 && rawBuffer.toString('ascii', 4, 8) === 'ftyp') {
    return {
      buffer: rawBuffer,
      mimeType: 'audio/mp4',
      extension: 'm4a',
      durationSec: null,
    };
  }

  // 6. Raw PCM (e.g. Gemini audio/L16;codec=pcm;rate=24000 or ElevenLabs pcm_24000) -> wrap into playable WAV
  if (normalizedHint.includes('pcm') || normalizedHint.includes('l16') || hintFormat === 'pcm' || hintFormat === 'wav') {
    const rateMatch = normalizedHint.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Math.max(8000, Math.min(192000, Number(rateMatch[1]))) : 24000;
    const wav = wrapRawPcmAsWav(rawBuffer, sampleRate, 1, 16);
    return {
      buffer: wav,
      mimeType: 'audio/wav',
      extension: 'wav',
      durationSec: estimateWavDurationSeconds(wav),
    };
  }

  // Fallback based on hint
  if (normalizedHint.includes('aac') || hintFormat === 'aac') {
    return { buffer: rawBuffer, mimeType: 'audio/aac', extension: 'aac', durationSec: null };
  }
  return {
    buffer: rawBuffer,
    mimeType: hintMime || 'audio/mpeg',
    extension: hintFormat === 'wav' ? 'wav' : 'mp3',
    durationSec: estimateMp3DurationSeconds(rawBuffer),
  };
}

export function sanitizeDownloadFilename(baseName: string, extension: string): string {
  const cleanExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'wav';
  const stem = baseName
    .trim()
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return `${stem || 'meridian_audio'}.${cleanExt}`;
}

export function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

export function formatSegmentsToSrt(segments: TranscriptSegment[]): string {
  return segments
    .map((seg, idx) => {
      const prefix = seg.speaker ? `[${seg.speaker}] ` : '';
      return `${idx + 1}\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n${prefix}${seg.text.trim()}\n`;
    })
    .join('\n');
}

export function formatSegmentsToVtt(segments: TranscriptSegment[]): string {
  const body = segments
    .map((seg) => {
      const prefix = seg.speaker ? `<v ${seg.speaker}>` : '';
      return `${formatVttTime(seg.start)} --> ${formatVttTime(seg.end)}\n${prefix}${seg.text.trim()}\n`;
    })
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export function applyPronunciationDictionary(
  text: string,
  entries: Array<{ term: string; replacement: string }>
): string {
  let out = text;
  for (const entry of entries) {
    if (!entry.term.trim() || !entry.replacement.trim()) continue;
    const escaped = entry.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}\\b`, 'g'), entry.replacement);
  }
  return out;
}
