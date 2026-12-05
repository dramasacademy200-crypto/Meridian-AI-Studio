export interface TtsLanguageOption {
  code: string;
  label: string;
  nativeName: string;
  script: 'auto' | 'arabic' | 'devanagari' | 'latin' | 'cjk';
  isRomanized?: boolean;
}

export const TTS_LANGUAGES: TtsLanguageOption[] = [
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

export interface TtsEmotionOption {
  id: string;
  label: string;
  direction: string;
  elevenV3Tag?: string;
}

export const TTS_EMOTIONS: TtsEmotionOption[] = [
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

export type EmotionIntensity = 'low' | 'medium' | 'high';
export type PitchLevel = 'low' | 'natural' | 'high';

export interface TtsDeliverySettings {
  language?: string;
  emotion?: string;
  emotionIntensity?: EmotionIntensity;
  speakingStyle?: string;
  style?: string | number;
  speed?: number;
  stability?: number;
  similarity?: number;
  expressiveness?: number;
  pitch?: PitchLevel;
  speakerBoost?: boolean;
}

const URDU_SPECIFIC_CHARS = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1\u06CC\u06D2]/;
const ARABIC_SCRIPT_CHARS = /[\u0600-\u06FF\u0750-\u077F]/;
const DEVANAGARI_CHARS = /[\u0900-\u097F]/;

// Common Roman Urdu / Roman Hindi lexicon tokens for deterministic auto-detection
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

export function detectSpeechLanguage(text: string): {
  code: string;
  label: string;
  reason: string;
} {
  const sample = text.trim();
  if (!sample) {
    return { code: 'en', label: 'English', reason: 'Empty input defaulted to English' };
  }

  if (DEVANAGARI_CHARS.test(sample)) {
    return { code: 'hi', label: 'Hindi (हिन्दी)', reason: 'Detected Devanagari script' };
  }

  if (URDU_SPECIFIC_CHARS.test(sample)) {
    return { code: 'ur', label: 'Urdu (اردو)', reason: 'Detected Urdu Nastaliq/Perso-Arabic characters' };
  }

  if (ARABIC_SCRIPT_CHARS.test(sample)) {
    // Check common Urdu words written without Urdu-specific letters, else Arabic
    if (/(میں|اور|ہے|ہیں|کا|کی|کو|نہیں)/.test(sample)) {
      return { code: 'ur', label: 'Urdu (اردو)', reason: 'Detected Urdu vocabulary in Arabic script' };
    }
    return { code: 'ar-SA', label: 'Arabic (العربية)', reason: 'Detected Arabic script' };
  }

  const tokens = sample
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let urduHits = 0;
  let hindiHits = 0;
  for (const tok of tokens) {
    if (ROMAN_URDU_MARKERS.has(tok)) urduHits++;
    if (ROMAN_HINDI_EXTRA.has(tok)) hindiHits++;
  }

  if (hindiHits > 0 && hindiHits >= urduHits) {
    return { code: 'hi-Latn', label: 'Roman Hindi', reason: 'Detected Roman Hindi vocabulary' };
  }
  if (urduHits >= 2 || (tokens.length <= 5 && urduHits >= 1)) {
    return { code: 'ur-Latn', label: 'Roman Urdu', reason: 'Detected Roman Urdu vocabulary' };
  }

  return { code: 'en', label: 'English', reason: 'Detected Latin English text' };
}

export function resolveEmotionOption(emotionIdOrLabel?: string): TtsEmotionOption {
  if (!emotionIdOrLabel) return TTS_EMOTIONS[0];
  const lower = emotionIdOrLabel.trim().toLowerCase();
  const match = TTS_EMOTIONS.find(
    (e) => e.id.toLowerCase() === lower || e.label.toLowerCase() === lower || e.label.toLowerCase().includes(lower)
  );
  return match || TTS_EMOTIONS[0];
}

export function evaluateTtsCapabilities(params: {
  provider: string;
  model: string;
  language: string;
  resolvedLanguage: string;
  emotion: string;
  pitch?: PitchLevel;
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
  const { provider, model, language, resolvedLanguage, emotion, pitch } = params;
  const warnings: string[] = [];
  const emotionObj = resolveEmotionOption(emotion);
  const hasNonNeutralEmotion = emotionObj.id !== 'neutral';
  const isRomanIndic = resolvedLanguage === 'ur-Latn' || resolvedLanguage === 'hi-Latn';
  const isUrdu = resolvedLanguage === 'ur';

  if (provider === 'gemini') {
    if (model === 'gemini-3.8-flash-lite-tts' && hasNonNeutralEmotion) {
      warnings.push(
        'Gemini 3.8 Flash TTS offers stronger emotional nuance than Flash Lite TTS; switching to Flash TTS is recommended for dramatic emotions.'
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
    // tts-1 / tts-1-hd
    if (hasNonNeutralEmotion || (pitch && pitch !== 'natural')) {
      warnings.push(
        `${model} does not support emotion, pitch, or speaking style prompts. Switch to GPT-4o Mini TTS or Gemini 3.8 TTS for emotional control.`
      );
    }
    if (isRomanIndic || isUrdu) {
      warnings.push(
        `${model} has limited Urdu/Roman-script phonology compared to GPT-4o Mini TTS, Gemini 3.8 TTS, or Eleven v3.`
      );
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
        'ElevenLabs works best with native Urdu (اردو) or Hindi (हिन्दी) scripts. Roman Urdu/Hindi may be read with English phonetics; use native script or Gemini 3.8 TTS / GPT-4o Mini TTS for Romanized text.'
      );
    }
    if (isUrdu && !isV3) {
      warnings.push(
        `${model} does not officially support Urdu (ur) script. Select "Eleven v3" for native Urdu & Hindi, or use Gemini 3.8 TTS.`
      );
    }
    if (pitch && pitch !== 'natural') {
      warnings.push('ElevenLabs TTS API does not expose a direct pitch parameter; pitch is determined by the selected voice.');
    }
    if (!isV3 && hasNonNeutralEmotion) {
      warnings.push(
        `${model} does not support discrete emotion labels directly; Stability and Expressiveness (style) modulate vocal variation, or switch to Eleven v3 / Gemini 3.8 TTS.`
      );
    }
    if (language === 'auto' && isV3) {
      // No warning needed, eleven_v3 auto-detects 70+ languages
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

  // Custom OpenAI-compatible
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

export function buildLanguageGuidance(langCode: string): string {
  switch (langCode) {
    case 'ur':
      return 'Language: Urdu (اردو). Pronounce native Urdu Perso-Arabic script with authentic Urdu phonology, clear ezafe/nuqta articulation, natural breath pauses, and respect Urdu punctuation (۔ ، ؟).';
    case 'hi':
      return 'Language: Hindi (हिन्दी). Pronounce Devanagari script with authentic Hindi phonology, accurate retroflex/aspirated consonants, and respect Hindi punctuation (। , ?).';
    case 'ur-Latn':
      return 'Language: Roman Urdu. The script is Urdu written in Latin letters (e.g., "aap kaise hain", "dil", "khushi"). Pronounce every word using natural spoken Urdu phonology and cadence, NOT English pronunciation rules. Preserve punctuation and sentence flow.';
    case 'hi-Latn':
      return 'Language: Roman Hindi. The script is Hindi written in Latin letters. Pronounce every word using natural spoken Hindi phonology and cadence, NOT English pronunciation rules. Preserve punctuation and sentence flow.';
    case 'en':
    case 'en-US':
      return 'Language: English (US). Natural articulation preserving punctuation pauses.';
    case 'en-GB':
      return 'Language: English (UK). Natural British articulation preserving punctuation pauses.';
    case 'ar-SA':
      return 'Language: Arabic. Authentic Modern Standard Arabic pronunciation.';
    default:
      return `Language: ${langCode}. Pronounce naturally in this language preserving punctuation and flow.`;
  }
}

export function buildDeliveryPrompt(params: {
  languageCode: string;
  emotion?: string;
  intensity?: EmotionIntensity;
  speakingStyle?: string;
  speed?: number;
  expressiveness?: number;
  pitch?: PitchLevel;
}): string {
  const emotionObj = resolveEmotionOption(params.emotion);
  const parts: string[] = [buildLanguageGuidance(params.languageCode)];

  if (emotionObj.id !== 'neutral') {
    const intensityWord =
      params.intensity === 'high'
        ? 'strong, unmistakable high-intensity'
        : params.intensity === 'low'
          ? 'subtle, restrained low-intensity'
          : 'clear, balanced medium-intensity';
    parts.push(`Emotional delivery: ${emotionObj.label} with ${intensityWord} expression — ${emotionObj.direction}.`);
  } else {
    parts.push(`Emotional delivery: ${emotionObj.direction}.`);
  }

  if (params.speakingStyle && params.speakingStyle.trim()) {
    parts.push(`Speaking style: ${params.speakingStyle.trim()}.`);
  }

  if (typeof params.expressiveness === 'number' && params.expressiveness > 0) {
    const expLabel = params.expressiveness >= 0.7 ? 'highly expressive dynamic range' : params.expressiveness >= 0.35 ? 'moderately expressive cadence' : 'measured understated delivery';
    parts.push(`Expressiveness: ${expLabel}.`);
  }

  if (params.pitch && params.pitch !== 'natural') {
    parts.push(
      params.pitch === 'low'
        ? 'Vocal pitch: lower, deeper chest register.'
        : 'Vocal pitch: slightly higher, brighter vocal register.'
    );
  }

  if (typeof params.speed === 'number' && Math.abs(params.speed - 1.0) >= 0.08) {
    parts.push(
      params.speed < 1.0
        ? `Pacing: unhurried slower pace (~${params.speed.toFixed(2)}x).`
        : `Pacing: brisker energetic pace (~${params.speed.toFixed(2)}x).`
    );
  }

  return parts.join(' ');
}

export function mapToElevenLabsIsoLanguage(langCode: string): string | undefined {
  const base = langCode.split('-')[0].toLowerCase();
  if (langCode === 'ur-Latn' || langCode === 'hi-Latn' || langCode === 'auto') {
    return undefined;
  }
  if (['ur', 'hi', 'en', 'es', 'fr', 'de', 'ja', 'ar'].includes(base)) {
    return base;
  }
  return undefined;
}
