import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPronunciationDictionary,
  chunkLongFormText,
  concatenateMp3Buffers,
  concatenateWavBuffers,
  estimateMp3DurationSeconds,
  estimateWavDurationSeconds,
  formatSegmentsToSrt,
  formatSegmentsToVtt,
  inspectAudioBuffer,
  parseMultiSpeakerScript,
  sanitizeDownloadFilename,
} from './audioUtils';
import { wrapPcmAsWav } from './providers';

function buildSyntheticMp3(frameCount: number): Buffer {
  // MPEG-1 Layer III, 128 kbps, 44100 Hz, Stereo -> 417 bytes per frame, 26.122ms per frame
  const header = Buffer.from([0xff, 0xfb, 0x90, 0x00]);
  const frameLen = 417;
  const frames: Buffer[] = [];
  for (let i = 0; i < frameCount; i++) {
    const f = Buffer.alloc(frameLen, 0x55);
    header.copy(f, 0);
    frames.push(f);
  }
  return Buffer.concat(frames);
}

test('chunkLongFormText preserves paragraphs and respects maxChars bounds', () => {
  const text = [
    'Paragraph one introduces the acoustic scene with clarity.',
    'Paragraph two continues the story with balanced pacing and clear pronunciation cues.',
    'Paragraph three concludes the opening chapter.',
  ].join('\n\n');

  const chunks = chunkLongFormText(text, 85);
  assert.equal(chunks.length, 3);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 85);
  }
});

test('parseMultiSpeakerScript groups dialogue turns by speaker label', () => {
  const script = `
    Alex: Welcome back to Meridian Studio.
    Continuing the intro line.
    Sam: Glad to be here today.
  `;
  const turns = parseMultiSpeakerScript(script);
  assert.equal(turns.length, 2);
  assert.deepEqual(turns[0], {
    speaker: 'Alex',
    text: 'Welcome back to Meridian Studio. Continuing the intro line.',
  });
  assert.deepEqual(turns[1], {
    speaker: 'Sam',
    text: 'Glad to be here today.',
  });
});

test('concatenateWavBuffers merges PCM frames and updates WAV duration accurately', () => {
  const pcmA = Buffer.alloc(24000, 1);
  const pcmB = Buffer.alloc(24000, 2);
  const wavA = wrapPcmAsWav(pcmA, 24000);
  const wavB = wrapPcmAsWav(pcmB, 24000);

  const merged = concatenateWavBuffers([wavA, wavB]);
  assert.equal(merged.toString('ascii', 0, 4), 'RIFF');
  assert.equal(merged.toString('ascii', 8, 12), 'WAVE');
  assert.equal(estimateWavDurationSeconds(merged), 1);
});

test('inspectAudioBuffer auto-wraps raw Gemini PCM into playable WAV and parses MP3/FLAC/Opus durations', () => {
  // Raw 24kHz 16-bit mono PCM (2 seconds = 96000 bytes)
  const rawPcm = Buffer.alloc(96000, 7);
  const wrapped = inspectAudioBuffer(rawPcm, 'audio/L16;codec=pcm;rate=24000', 'wav');
  assert.equal(wrapped.mimeType, 'audio/wav');
  assert.equal(wrapped.extension, 'wav');
  assert.equal(wrapped.buffer.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wrapped.durationSec, 2);

  // Synthetic MP3 (38 frames ~= 0.99s) + ID3v2 header
  const mp3Frames = buildSyntheticMp3(38);
  const id3 = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const mp3WithId3 = Buffer.concat([id3, mp3Frames]);
  const mp3Inspected = inspectAudioBuffer(mp3WithId3, 'audio/mpeg', 'mp3');
  assert.equal(mp3Inspected.mimeType, 'audio/mpeg');
  assert.equal(mp3Inspected.extension, 'mp3');
  assert.ok(mp3Inspected.durationSec && mp3Inspected.durationSec > 0.95 && mp3Inspected.durationSec < 1.05);

  // Concatenate 2 MP3 chunks cleanly
  const mergedMp3 = concatenateMp3Buffers([mp3WithId3, mp3WithId3]);
  const mergedDur = estimateMp3DurationSeconds(mergedMp3);
  assert.ok(mergedDur && mergedDur > 1.9 && mergedDur < 2.1);

  // FLAC header (48000 Hz, 144000 samples = 3.0s)
  const flac = Buffer.alloc(42);
  flac.write('fLaC', 0, 'ascii');
  flac[4] = 0x80; // STREAMINFO
  flac[18] = (48000 >> 12) & 0xff;
  flac[19] = (48000 >> 4) & 0xff;
  flac[20] = (48000 & 0x0f) << 4;
  flac.writeUInt32BE(144000, 21);
  const flacInspected = inspectAudioBuffer(flac, 'audio/flac', 'flac');
  assert.equal(flacInspected.extension, 'flac');
  assert.equal(flacInspected.durationSec, 3);

  assert.equal(sanitizeDownloadFilename('My Studio Take #1!!', 'mp3'), 'my_studio_take_1.mp3');
});

test('formatSegmentsToSrt and formatSegmentsToVtt output valid timestamped captions', () => {
  const segments = [
    { id: 1, start: 0.5, end: 2.25, text: 'Hello studio.', speaker: 'Alex' },
    { id: 2, start: 2.5, end: 5.0, text: 'Recording active.' },
  ];
  const srt = formatSegmentsToSrt(segments);
  assert.ok(srt.includes('00:00:00,500 --> 00:00:02,250'));
  assert.ok(srt.includes('[Alex] Hello studio.'));

  const vtt = formatSegmentsToVtt(segments);
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:02.500 --> 00:00:05.000'));
  assert.ok(vtt.includes('<v Alex>Hello studio.'));
});

test('applyPronunciationDictionary replaces whole-word custom terms', () => {
  const output = applyPronunciationDictionary('Welcome to Meridian and SQLite API.', [
    { term: 'SQLite', replacement: 'Ess Cue Lite' },
    { term: 'API', replacement: 'A P I' },
  ]);
  assert.equal(output, 'Welcome to Meridian and Ess Cue Lite A P I.');
});
