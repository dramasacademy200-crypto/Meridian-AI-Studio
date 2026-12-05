export type ProviderId = 'elevenlabs' | 'gemini' | 'openai' | 'custom';

export type WorkspaceId =
  | 'overview'
  | 'tts'
  | 'voice-library'
  | 'voice-cloning'
  | 'voice-design'
  | 'voice-changer'
  | 'stt'
  | 'dubbing'
  | 'sfx'
  | 'music'
  | 'voice-agents'
  | 'audio-studio'
  | 'intelligence'
  | 'projects'
  | 'history'
  | 'api-connections'
  | 'settings'
  | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
}

export interface UserSettings {
  user_id: string;
  theme: 'dark' | 'light';
  language: string;
  default_provider: ProviderId;
  default_model: string;
  default_voice_id: string;
  audio_format: string;
  sample_rate: number;
  pronunciation_dict_json: string;
  updated_at: string;
}

export interface ProviderCatalogItem {
  id: ProviderId;
  name: string;
  tagline: string;
  authMethod: string;
  supportsCustomBaseUrl: boolean;
  quotaSupported: boolean;
  features: Record<string, boolean>;
  models: {
    tts: Array<{ id: string; label: string; controls: string[]; multiSpeaker?: boolean }>;
    stt: Array<{ id: string; label: string }>;
    chat: Array<{ id: string; label: string }>;
    music: Array<{ id: string; label: string; paidRequired?: boolean }>;
    sound_effects: Array<{ id: string; label: string }>;
    voice_changer: Array<{ id: string; label: string }>;
  };
  outputFormats: string[];
  notes: Record<string, string>;
}

export interface ApiConnection {
  id: string;
  provider: ProviderId;
  label: string;
  keyHint: string;
  baseUrl: string | null;
  isDefault: boolean;
  status: 'connected' | 'disconnected' | 'error';
  lastTestedAt: string | null;
  lastError: string | null;
  quota: {
    available: boolean;
    summary: string;
    characterCount?: number;
    characterLimit?: number;
    tier?: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export type VoiceSectionCategory = 'cloned' | 'designed' | 'imported' | 'default';

export interface VoiceItem {
  id: string;
  provider: ProviderId;
  providerVoiceId: string;
  name: string;
  description: string;
  category: string;
  voiceSection?: VoiceSectionCategory;
  language: string;
  accent: string;
  gender: string;
  ageGroup: string;
  style: string;
  cloneType?: string;
  consentVerified?: boolean;
  isFavorite?: boolean;
  isLocalRecord?: boolean;
  status?: string;
  previewUrl: string | null;
  createdAt?: string;
}

export interface VoiceSections {
  cloned: VoiceItem[];
  designed: VoiceItem[];
  imported: VoiceItem[];
  default: VoiceItem[];
}

export interface ElevenLabsAccountStatus {
  connected: boolean;
  canListVoices: boolean;
  canUseInTts: boolean;
  canCloneInstant: boolean;
  canCloneProfessional: boolean;
  tier: string | null;
  error: string | null;
  errorCode: 'unauthorized' | 'missing_voices_read' | 'forbidden' | 'network_error' | null;
}

export interface TtsLanguageOption {
  code: string;
  label: string;
  nativeName: string;
  script: 'auto' | 'arabic' | 'devanagari' | 'latin' | 'cjk';
  isRomanized?: boolean;
}

export interface TtsEmotionOption {
  id: string;
  label: string;
  direction: string;
  elevenV3Tag?: string;
}

export interface GenerationItem {
  id: string;
  projectId: string | null;
  type: string;
  title: string;
  provider: ProviderId;
  model: string;
  voiceId: string | null;
  promptText: string;
  settings: Record<string, unknown>;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  fileId: string | null;
  downloadUrl: string | null;
  fileAvailable?: boolean;
  filename?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  voiceName?: string | null;
  durationSec: number | null;
  errorMessage: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface BackgroundJob {
  id: string;
  type: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  result: Record<string, unknown> | null;
  errorMessage: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface TranscriptionItem {
  id: string;
  sourceUrl: string | null;
  provider: ProviderId;
  model: string;
  language: string;
  detectedLanguage: string;
  fullText: string;
  segments: TranscriptSegment[];
  speakers: string[];
  srt: string;
  vtt: string;
  status: string;
  createdAt: string;
}

export interface DubbingJob {
  id: string;
  provider: ProviderId;
  sourceLang: string;
  targetLang: string;
  stage: string;
  progress: number;
  status: string;
  originalTranscript: string;
  translatedSegments: TranscriptSegment[];
  speakerMap: Record<string, string>;
  sourceUrl: string | null;
  outputUrl: string | null;
  subtitleSrt: string;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceAgent {
  id: string;
  name: string;
  description: string;
  system_prompt: string;
  knowledge_base: string;
  greeting_message: string;
  rules_json: string;
  provider: ProviderId;
  model: string;
  voice_id: string;
  language: string;
  tools_json: string;
  deployment_mode: string;
  created_at: string;
  updated_at: string;
}

export interface ConversationItem {
  id: string;
  title: string;
  provider: ProviderId;
  model: string;
  system_instruction: string;
  temperature: number;
  max_tokens: number;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  conversation_id?: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  text_content: string;
  provider: ProviderId;
  model: string;
  voice_id: string;
  voice_settings_json: string;
  timeline_json: string;
  is_favorite: number;
  created_at: string;
  updated_at: string;
}
