import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeliveryPrompt,
  detectSpeechLanguage,
  evaluateTtsCapabilities,
  TTS_EMOTIONS,
  TTS_LANGUAGES,
} from './ttsCatalog';

test('TTS catalog contains required languages and all 14 emotions', () => {
  const langCodes = TTS_LANGUAGES.map((l) => l.code);
  assert.ok(langCodes.includes('auto'));
  assert.ok(langCodes.includes('ur'));
  assert.ok(langCodes.includes('hi'));
  assert.ok(langCodes.includes('en'));
  assert.ok(langCodes.includes('ur-Latn'));
  assert.ok(langCodes.includes('hi-Latn'));

  assert.equal(TTS_EMOTIONS.length, 14);
  const labels = TTS_EMOTIONS.map((e) => e.label);
  for (const expected of [
    'Neutral / Natural',
    'Happy 😊',
    'Sad 😢',
    'Emotional / Heartbroken 💔',
    'Angry 😠',
    'Excited 🤩',
    'Calm 😌',
    'Fearful 😨',
    'Romantic ❤️',
    'Suspenseful 😱',
    'Inspirational 💪',
    'Storytelling 🎙️',
    'Whispering 🤫',
    'News Reporter 📰',
  ]) {
    assert.ok(labels.includes(expected), `Missing emotion ${expected}`);
  }
});

test('detectSpeechLanguage accurately classifies Urdu, Hindi, Roman Urdu, Roman Hindi, Arabic, and English', () => {
  assert.equal(detectSpeechLanguage('السلام علیکم، آپ کیسے ہیں؟ آج موسم بہت خوبصورت ہے۔').code, 'ur');
  assert.equal(detectSpeechLanguage('नमस्ते, आज का दिन बहुत सुंदर है।').code, 'hi');
  assert.equal(detectSpeechLanguage('Aap kaise hain? Mujhe bohat khushi hui, dil se shukriya.').code, 'ur-Latn');
  assert.equal(detectSpeechLanguage('Namaste mitr, aapka swagat hai, dhanyawad.').code, 'hi-Latn');
  assert.equal(detectSpeechLanguage('مرحبا بكم في الاستوديو الصوتي اليوم').code, 'ar-SA');
  assert.equal(detectSpeechLanguage('The northern weather station detected strong winds at dawn.').code, 'en');
});

test('evaluateTtsCapabilities warns honestly when model does not support emotion, pitch, or language', () => {
  const openaiLegacy = evaluateTtsCapabilities({
    provider: 'openai',
    model: 'tts-1',
    language: 'ur',
    resolvedLanguage: 'ur',
    emotion: 'sad',
    pitch: 'low',
  });
  assert.equal(openaiLegacy.supportsEmotion, false);
  assert.equal(openaiLegacy.supportsPitch, false);
  assert.ok(openaiLegacy.warnings.length >= 2);

  const elevenMulti = evaluateTtsCapabilities({
    provider: 'elevenlabs',
    model: 'eleven_multilingual_v2',
    language: 'ur-Latn',
    resolvedLanguage: 'ur-Latn',
    emotion: 'whispering',
    pitch: 'high',
  });
  assert.equal(elevenMulti.supportsEmotion, false);
  assert.ok(elevenMulti.warnings.some((w) => w.includes('Roman Urdu/Hindi')));
  assert.ok(elevenMulti.warnings.some((w) => w.includes('Eleven v3')));

  const geminiFlash = evaluateTtsCapabilities({
    provider: 'gemini',
    model: 'gemini-3.8-flash-tts',
    language: 'auto',
    resolvedLanguage: 'ur-Latn',
    emotion: 'heartbroken',
    pitch: 'low',
  });
  assert.equal(geminiFlash.supportsEmotion, true);
  assert.equal(geminiFlash.supportsPitch, true);
  assert.equal(geminiFlash.warnings.length, 0);
});

test('buildDeliveryPrompt embeds Roman Urdu phonology, intensity, style, and pitch', () => {
  const prompt = buildDeliveryPrompt({
    languageCode: 'ur-Latn',
    emotion: 'heartbroken',
    intensity: 'high',
    speakingStyle: 'Poetic storytelling',
    expressiveness: 0.85,
    pitch: 'low',
    speed: 0.9,
  });
  assert.ok(prompt.includes('Roman Urdu'));
  assert.ok(prompt.includes('NOT English pronunciation rules'));
  assert.ok(prompt.includes('Emotional / Heartbroken'));
  assert.ok(prompt.includes('high-intensity'));
  assert.ok(prompt.includes('Poetic storytelling'));
  assert.ok(prompt.includes('lower, deeper chest register'));
});
