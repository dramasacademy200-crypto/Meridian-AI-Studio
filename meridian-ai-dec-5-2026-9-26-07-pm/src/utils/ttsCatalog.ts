import type { TtsEmotionOption, TtsLanguageOption } from '../types';

export type EmotionIntensity = 'low' | 'medium' | 'high';
export type PitchLevel = 'low' | 'natural' | 'high';

export const DEFAULT_TTS_LANGUAGES: TtsLanguageOption[] = [
  { code: 'auto', label: 'Auto Detect', nativeName: 'Automatic script & language detection', script: 'auto' },
  { code: 'ur', label: 'Urdu (اردو)', nativeName: 'اردو', script: 'arabic' },
  { code: 'hi', label: 'Hindi (हिन्दी)', nativeName: 'हिन्दी', script: 'devanagari' },
  { code: 'en', label: 'English', nativeName: 'English', script: 'latin' },
  { code: 'ur-Latn', label: 'Roman Urdu', nativeName: 'Roman Urdu', script: 'latin', isRomanized: true },
  { code: 'hi-Latn', label: 'Roman Hindi', nativeName: 'Roman Hindi', script: 'latin', isRomanized: true },
  { code: 'en-US', label: 'English (US)', nativeName: 'English (US)', script: 'latin' },
  { code: 'en-GB', label: 'English (UK)', nativeName: 'English (UK)', script: 'latin' },
  { code: 'ar-SA', label: 'Arabic (العربية)', nativeName: 'العربية', script: 'arabic' },
  { code: 'es-ES', label: 'Spanish', nativeName: 'Español', script: 'latin' },
  { code: 'fr-FR', label: 'French', nativeName: 'Français', script: 'latin' },
  { code: 'de-DE', label: 'German', nativeName: 'Deutsch', script: 'latin' },
  { code: 'ja-JP', label: 'Japanese', nativeName: '日本語', script: 'cjk' },
];

export const DEFAULT_TTS_EMOTIONS: TtsEmotionOption[] = [
  { id: 'neutral', label: 'Neutral / Natural', direction: 'Natural, balanced, authentic conversational delivery', elevenV3Tag: '' },
  { id: 'happy', label: 'Happy 😊', direction: 'Bright, cheerful, smiling warmth and uplifting energy', elevenV3Tag: '[cheerfully]' },
  { id: 'sad', label: 'Sad 😢', direction: 'Sorrowful, heavy-hearted, softer cadence with gentle downward inflection', elevenV3Tag: '[sadly]' },
  { id: 'heartbroken', label: 'Emotional / Heartbroken 💔', direction: 'Deeply emotional, vulnerable, quivering heartfelt sincerity and poignant pauses', elevenV3Tag: '[sorrowfully]' },
  { id: 'angry', label: 'Angry 😠', direction: 'Tense, forceful, sharp emphasis and firm assertive intensity', elevenV3Tag: '[angrily]' },
  { id: 'excited', label: 'Excited 🤩', direction: 'High-energy, enthusiastic, lively upward inflection and vibrant pace', elevenV3Tag: '[excitedly]' },
  { id: 'calm', label: 'Calm 😌', direction: 'Serene, soothing, unhurried breathy composure and steady warmth', elevenV3Tag: '[calmly]' },
  { id: 'fearful', label: 'Fearful 😨', direction: 'Anxious, trembling urgency, cautious breath and heightened tension', elevenV3Tag: '[nervously]' },
  { id: 'romantic', label: 'Romantic ❤️', direction: 'Affectionate, intimate, velvety warmth and tender phrasing', elevenV3Tag: '[warmly]' },
  { id: 'suspenseful', label: 'Suspenseful 😱', direction: 'Dramatic, mysterious, hushed anticipation with deliberate pauses', elevenV3Tag: '[dramatically]' },
  { id: 'inspirational', label: 'Inspirational 💪', direction: 'Uplifting, resolute, empowering conviction and motivating clarity', elevenV3Tag: '[confidently]' },
  { id: 'storytelling', label: 'Storytelling 🎙️', direction: 'Captivating narrative arc, expressive imagery, and rhythmic cadence', elevenV3Tag: '[expressively]' },
  { id: 'whispering', label: 'Whispering 🤫', direction: 'Soft, close-mic whispered delivery with gentle breathiness', elevenV3Tag: '[whispers]' },
  { id: 'news_reporter', label: 'News Reporter 📰', direction: 'Crisp, authoritative broadcast anchor pacing with clear articulation', elevenV3Tag: '[professionally]' },
];

const URDU_SPECIFIC_CHARS = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1\u06CC\u06D2]/;
const ARABIC_SCRIPT_CHARS = /[\u0600-\u06FF\u0750-\u077F]/;
const DEVANAGARI_CHARS = /[\u0900-\u097F]/;

const ROMAN_URDU_MARKERS = new Set([
  'aap', 'acha', 'achha', 'alhamdulillah', 'allah', 'bahut', 'bohot', 'batao', 'dard', 'dil',
  'dost', 'duniya', 'gham', 'guzarish', 'hai', 'hain', 'hum', 'inshallah', 'ishq', 'jao', 'kahan',
  'kaise', 'khuda', 'khush', 'khushi', 'kuch', 'kya', 'kyun', 'lekin', 'magar', 'mein', 'mera',
  'meri', 'mohabbat', 'mujhe', 'nahi', 'nahin', 'pyar', 'pyaar', 'raat', 'raha', 'rahi', 'shukriya',
  'subah', 'tera', 'teri', 'tum', 'tumhara', 'urdu', 'waqt', 'yaad', 'yaar', 'yahan', 'zindagi',
]);

const ROMAN_HINDI_EXTRA = new Set([
  'namaste', 'dhanyawad', 'dhanyavaad', 'hindi', 'kripaya', 'swagat', 'mitr', 'prem', 'asha',
  'samay', 'jeevan', 'sapna', 'desh', 'bharat', 'pranam', 'shubh', 'suno', 'dekho', 'samjho',
]);

export function detectClientSpeechLanguage(text: string): { code: string; label: string; reason: string } {
  const sample = text.trim();
  if (!sample) return { code: 'en', label: 'English', reason: 'Empty input' };
  if (DEVANAGARI_CHARS.test(sample)) return { code: 'hi', label: 'Hindi (हिन्दी)', reason: 'Devanagari script' };
  if (URDU_SPECIFIC_CHARS.test(sample)) return { code: 'ur', label: 'Urdu (اردو)', reason: 'Urdu script' };
  if (ARABIC_SCRIPT_CHARS.test(sample)) {
    if (/(میں|اور|ہے|ہیں|کا|کی|کو|نہیں)/.test(sample)) {
      return { code: 'ur', label: 'Urdu (اردو)', reason: 'Urdu vocabulary' };
    }
    return { code: 'ar-SA', label: 'Arabic (العربية)', reason: 'Arabic script' };
  }
  const tokens = sample.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  let urduHits = 0;
  let hindiHits = 0;
  for (const tok of tokens) {
    if (ROMAN_URDU_MARKERS.has(tok)) urduHits++;
    if (ROMAN_HINDI_EXTRA.has(tok)) hindiHits++;
  }
  if (hindiHits > 0 && hindiHits >= urduHits) {
    return { code: 'hi-Latn', label: 'Roman Hindi', reason: 'Roman Hindi vocabulary' };
  }
  if (urduHits >= 2 || (tokens.length <= 5 && urduHits >= 1)) {
    return { code: 'ur-Latn', label: 'Roman Urdu', reason: 'Roman Urdu vocabulary' };
  }
  return { code: 'en', label: 'English', reason: 'Latin English script' };
}

export function evaluateClientTtsCapabilities(params: {
  provider: string;
  model: string;
  resolvedLanguage: string;
  emotion: string;
  pitch: PitchLevel;
}): {
  warnings: string[];
  supportsEmotion: boolean;
  supportsIntensity: boolean;
  supportsSpeakingStyle: boolean;
  supportsStability: boolean;
  supportsExpressiveness: boolean;
  supportsPitch: boolean;
  supportsSpeed: boolean;
} {
  const { provider, model, resolvedLanguage, emotion, pitch } = params;
  const warnings: string[] = [];
  const hasNonNeutralEmotion = emotion !== 'neutral' && emotion !== 'Neutral / Natural' && emotion !== 'Neutral';
  const isRomanIndic = resolvedLanguage === 'ur-Latn' || resolvedLanguage === 'hi-Latn';
  const isUrdu = resolvedLanguage === 'ur';

  if (provider === 'gemini') {
    if (model === 'gemini-3.8-flash-lite-tts' && hasNonNeutralEmotion) {
      warnings.push(
        'Gemini 3.8 Flash TTS offers richer emotional expression than Flash Lite TTS; consider switching to Flash TTS for intense emotional takes.'
      );
    }
    return {
      warnings,
      supportsEmotion: true,
      supportsIntensity: true,
      supportsSpeakingStyle: true,
      supportsStability: false,
      supportsExpressiveness: true,
      supportsPitch: true,
      supportsSpeed: true,
    };
  }

  if (provider === 'openai') {
    if (model === 'gpt-4o-mini-tts') {
      return {
        warnings,
        supportsEmotion: true,
        supportsIntensity: true,
        supportsSpeakingStyle: true,
        supportsStability: false,
        supportsExpressiveness: true,
        supportsPitch: true,
        supportsSpeed: true,
      };
    }
    if (hasNonNeutralEmotion || pitch !== 'natural') {
      warnings.push(`${model} does not support emotion, pitch, or speaking style prompts. Switch to GPT-4o Mini TTS or Gemini 3.8 TTS.`);
    }
    if (isRomanIndic || isUrdu) {
      warnings.push(`${model} has limited Urdu and Roman-script phonology compared to GPT-4o Mini TTS, Gemini 3.8 TTS, or Eleven v3.`);
    }
    return {
      warnings,
      supportsEmotion: false,
      supportsIntensity: false,
      supportsSpeakingStyle: false,
      supportsStability: false,
      supportsExpressiveness: false,
      supportsPitch: false,
      supportsSpeed: true,
    };
  }

  if (provider === 'elevenlabs') {
    const isV3 = model === 'eleven_v3';
    const isMultiV2 = model === 'eleven_multilingual_v2';
    if (isRomanIndic) {
      warnings.push(
        'ElevenLabs works best with native Urdu (اردو) or Hindi (हिन्दी) scripts. Roman Urdu/Hindi may read with English phonetics; use Gemini 3.8 TTS or GPT-4o Mini TTS for Romanized scripts.'
      );
    }
    if (isUrdu && !isV3) {
      warnings.push(`${model} does not natively support Urdu (ur) script. Select "Eleven v3" for native Urdu & Hindi, or use Gemini 3.8 TTS.`);
    }
    if (pitch !== 'natural') {
      warnings.push('ElevenLabs does not expose a direct Pitch slider; vocal pitch follows the selected voice profile.');
    }
    if (!isV3 && hasNonNeutralEmotion) {
      warnings.push(`${model} does not accept discrete emotion presets directly; switch to "Eleven v3" or Gemini 3.8 TTS for direct emotional delivery.`);
    }
    return {
      warnings,
      supportsEmotion: isV3,
      supportsIntensity: isV3 || isMultiV2,
      supportsSpeakingStyle: false,
      supportsStability: true,
      supportsExpressiveness: isMultiV2 || isV3,
      supportsPitch: false,
      supportsSpeed: true,
    };
  }

  if (hasNonNeutralEmotion || isRomanIndic) {
    warnings.push('Custom OpenAI-compatible endpoints only guarantee standard TTS text and speed parameters.');
  }
  return {
    warnings,
    supportsEmotion: false,
    supportsIntensity: false,
    supportsSpeakingStyle: false,
    supportsStability: false,
    supportsExpressiveness: false,
    supportsPitch: false,
    supportsSpeed: true,
  };
}
