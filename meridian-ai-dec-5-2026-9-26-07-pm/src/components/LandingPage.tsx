import React, { useState } from 'react';
import { ArrowRight, AudioWaveform, KeyRound, Layers, Mic2, ShieldCheck, X } from 'lucide-react';
import { MeridianLogo } from './MeridianLogo';

interface LandingPageProps {
  onNavigateAuth: (mode: 'login' | 'register') => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigateAuth }) => {
  const [legalTab, setLegalTab] = useState<'privacy' | 'terms' | null>(null);

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="border-b border-white/[0.08] bg-[#09090B]/95 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a href="#top" className="shrink-0">
            <MeridianLogo />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-400">
            <a href="#capabilities" className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#byok" className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0">
              Provider Hub
            </a>
            <a href="#studio" className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0">
              Audio Studio
            </a>
            <a href="#security" className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <span>Open Studio</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Split Section */}
        <section className="max-w-7xl mx-auto px-6 pt-16 pb-20 lg:pt-24 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-7">
              <p className="text-sm font-medium text-cyan-400 tracking-wide">
                Your All-in-One AI Voice & Audio Studio
              </p>
              <h1
                className="font-display font-semibold tracking-tight text-zinc-50 leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.75rem)', textWrap: 'balance' }}
              >
                Unified voice synthesis, dubbing, and mastering under your own keys
              </h1>
              <p className="text-base text-zinc-400 leading-relaxed max-w-xl">
                Meridian AI brings speech synthesis, authorized voice cloning, transcription, multi-language dubbing,
                sound effects, Lyria music, voice agents, and a multi-track browser timeline into one studio workspace.
                Connect ElevenLabs, Google Gemini, OpenAI, or custom endpoints with zero vendor lock-in.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigateAuth('register')}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Create Studio Account</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateAuth('login')}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg border border-white/15 hover:bg-white/5 text-zinc-200 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Sign In to Workspace</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[340px] rounded-xl overflow-hidden border border-white/10 bg-[#111115] relative">
                <img
                  src="/src/assets/images/hero_meridian_studio_1796444882658.jpg"
                  alt="Meridian AI acoustic mastering console and vocal booth"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/20 to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-zinc-100">Multi-Provider Production Architecture</p>
                    <p className="text-xs text-zinc-300">
                      ElevenLabs · Google Gemini 3.8 & 4 · OpenAI Audio · Custom HTTPS APIs
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4-column studio scope row below hero split */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mt-16 pt-12 border-t border-white/[0.08]">
            <div>
              <p className="font-mono text-2xl font-semibold text-zinc-100 tabular-nums">17</p>
              <p className="text-sm font-medium text-zinc-300 mt-1">Integrated Studios</p>
              <p className="text-xs text-zinc-500 mt-1">TTS, Cloning, Dubbing, STT, SFX, Music, Agents, Timeline</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-zinc-100 tabular-nums">AES-256-GCM</p>
              <p className="text-sm font-medium text-zinc-300 mt-1">Key Encryption at Rest</p>
              <p className="text-xs text-zinc-500 mt-1">Server-side credential vault isolated per authenticated user</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-zinc-100 tabular-nums">4</p>
              <p className="text-sm font-medium text-zinc-300 mt-1">Provider Adapters</p>
              <p className="text-xs text-zinc-500 mt-1">Capability-aware routing without silent provider swaps</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-zinc-100 tabular-nums">44.1 kHz</p>
              <p className="text-sm font-medium text-zinc-300 mt-1">Web Audio Export</p>
              <p className="text-xs text-zinc-500 mt-1">Multi-track clip split, trim, fade, and offline WAV rendering</p>
            </div>
          </div>
        </section>

        {/* Core Capabilities Bento Grid */}
        <section id="capabilities" className="max-w-7xl mx-auto px-6 py-20 border-t border-white/[0.08]">
          <div className="max-w-2xl mb-12">
            <h2 className="font-display text-3xl font-semibold tracking-tight text-zinc-50">
              01. Complete audio production workflows
            </h2>
            <p className="text-sm text-zinc-400 mt-3 leading-relaxed">
              Every tool routes through a capability-aware provider adapter so unsupported controls never mislead you and
              saved voice identities remain consistent across projects.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-xl border border-white/[0.08] bg-[#111115] overflow-hidden grid grid-cols-1 md:grid-cols-2">
              <div className="p-7 flex flex-col justify-between space-y-6">
                <div>
                  <Mic2 className="w-5 h-5 text-indigo-400 mb-4" />
                  <h3 className="font-display text-xl font-semibold text-zinc-100">
                    Speech Studio, Voice Design & Authorized Cloning
                  </h3>
                  <p className="text-sm text-zinc-400 mt-3 leading-relaxed">
                    Draft long-form narration with automatic paragraph chunking, multi-speaker dialogue assignments, and
                    pronunciation dictionaries. Clone authorized voices via ElevenLabs or sculpt custom vocal personas
                    with Voice Design.
                  </p>
                </div>
                <p className="text-xs text-zinc-500">
                  Long-form background jobs · Persistent voice IDs · Consent verification
                </p>
              </div>
              <div className="min-h-[240px]">
                <img
                  src="/src/assets/images/voice_designer_waveform_1796444886530.jpg"
                  alt="Acoustic titanium wave sculpture representing voice design"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-7 flex flex-col justify-between space-y-6">
              <div>
                <KeyRound className="w-5 h-5 text-cyan-400 mb-4" />
                <h3 className="font-display text-xl font-semibold text-zinc-100">Bring Your Own API Keys</h3>
                <p className="text-sm text-zinc-400 mt-3 leading-relaxed">
                  Save multiple keys per provider, verify credentials live against official endpoints, inspect real
                  provider quotas when exposed, and switch default engines transparently.
                </p>
              </div>
              <p className="text-xs text-zinc-500">Never stored in browser storage · Encrypted per account</p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-7 flex flex-col justify-between space-y-6">
              <div>
                <Layers className="w-5 h-5 text-indigo-400 mb-4" />
                <h3 className="font-display text-xl font-semibold text-zinc-100">
                  Browser Multi-Track Audio Studio
                </h3>
                <p className="text-sm text-zinc-400 mt-3 leading-relaxed">
                  Import generated takes or local recordings onto multi-track lanes. Split clips at the playhead, trim
                  endpoints, adjust fade-in and fade-out ramps, mute/solo tracks, and render mixed WAV masters.
                </p>
              </div>
              <p className="text-xs text-zinc-500">OfflineAudioContext mastering · Undo/Redo stack</p>
            </div>

            <div className="lg:col-span-2 rounded-xl border border-white/[0.08] bg-[#111115] overflow-hidden grid grid-cols-1 md:grid-cols-2">
              <div className="min-h-[240px]">
                <img
                  src="/src/assets/images/dubbing_cinema_suite_1796444882707.jpg"
                  alt="Post-production cinema localization and dubbing suite"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-7 flex flex-col justify-between space-y-6">
                <div>
                  <AudioWaveform className="w-5 h-5 text-cyan-400 mb-4" />
                  <h3 className="font-display text-xl font-semibold text-zinc-100">
                    Transcription, AI Dubbing & Live Voice Agents
                  </h3>
                  <p className="text-sm text-zinc-400 mt-3 leading-relaxed">
                    Extract timestamped transcripts with SRT/VTT export, run multi-stage localized dubbing pipelines
                    with speaker voice mapping, compose music via Gemini Lyria, and test real-time Gemini 4 Live agents.
                  </p>
                </div>
                <p className="text-xs text-zinc-500">Synchronized transcript playback · SRT/VTT export</p>
              </div>
            </div>
          </div>
        </section>

        {/* Provider Hub & Security Section */}
        <section id="byok" className="max-w-7xl mx-auto px-6 py-20 border-t border-white/[0.08]">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
            <div className="space-y-4">
              <h2 className="font-display text-3xl font-semibold tracking-tight text-zinc-50">
                02. Transparent provider capability matrix
              </h2>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Each provider supports a distinct set of audio modalities. Meridian enforces capability awareness at the
                interface and API layer so you always know which engine handles each job.
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#111115] overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] text-zinc-400">
                  <tr>
                    <th className="py-3 px-4 font-medium">Provider</th>
                    <th className="py-3 px-4 font-medium">TTS & STT</th>
                    <th className="py-3 px-4 font-medium">Cloning & SFX</th>
                    <th className="py-3 px-4 font-medium">Chat, Live & Music</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-zinc-200">
                  <tr>
                    <td className="py-3 px-4 font-medium">ElevenLabs</td>
                    <td className="py-3 px-4 text-zinc-300">TTS, Multi-Speaker, Scribe STT</td>
                    <td className="py-3 px-4 text-cyan-300">Instant/Pro Clone, Design, STS, SFX</td>
                    <td className="py-3 px-4 text-zinc-500">Not offered</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-medium">Google Gemini</td>
                    <td className="py-3 px-4 text-zinc-300">Gemini 3.8 TTS, 3.5 Transcribe</td>
                    <td className="py-3 px-4 text-zinc-400">Text-prompted Voice Design</td>
                    <td className="py-3 px-4 text-cyan-300">Gemini 4, Live Agents, Lyria</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-medium">OpenAI</td>
                    <td className="py-3 px-4 text-zinc-300">GPT-4o Mini TTS, Whisper</td>
                    <td className="py-3 px-4 text-zinc-500">Not offered</td>
                    <td className="py-3 px-4 text-zinc-300">GPT-4o Intelligence & Agents</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-medium">Custom HTTPS</td>
                    <td className="py-3 px-4 text-zinc-300">OpenAI-compatible Speech/STT</td>
                    <td className="py-3 px-4 text-zinc-500">Not offered</td>
                    <td className="py-3 px-4 text-zinc-300">Compatible Chat Completions</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section id="security" className="max-w-7xl mx-auto px-6 py-16 border-t border-white/[0.08]">
          <div id="studio" className="rounded-xl border border-white/[0.08] bg-[#111115] p-8 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 text-cyan-400 text-xs font-medium">
                <ShieldCheck className="w-4 h-4" />
                <span>Security, Authorization & Consent Controls</span>
              </div>
              <h2 className="font-display text-2xl font-semibold text-zinc-100">
                Built for private workspaces and authorized voice production
              </h2>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Credentials are encrypted server-side with AES-256-GCM, custom URLs are screened against private network
                ranges, audio files are served via short-lived signed URLs, and voice cloning requires explicit consent.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateAuth('register')}
              className="px-6 py-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Launch Meridian Studio
            </button>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08] py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
          <div className="flex items-center gap-3">
            <MeridianLogo compact />
            <span>Meridian AI Studio · Multi-Provider Voice & Audio Intelligence</span>
          </div>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => setLegalTab('privacy')} className="hover:text-zinc-300 transition-colors">
              Privacy Policy
            </button>
            <button type="button" onClick={() => setLegalTab('terms')} className="hover:text-zinc-300 transition-colors">
              Terms of Service
            </button>
          </div>
        </div>
      </footer>

      {legalTab && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-xl w-full rounded-xl border border-white/10 bg-[#111115] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-zinc-100">
                {legalTab === 'privacy' ? 'Meridian AI Privacy Policy' : 'Meridian AI Terms of Service'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalTab(null)}
                aria-label="Close legal dialog"
                className="p-1.5 rounded-lg hover:bg-white/5 text-zinc-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-zinc-300 leading-relaxed space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {legalTab === 'privacy' ? (
                <>
                  <p>
                    <strong>Credential Isolation:</strong> Provider API keys submitted in the API Connection Center are
                    encrypted at rest using AES-256-GCM on the server, never stored in browser storage, and never
                    returned in raw form to clients.
                  </p>
                  <p>
                    <strong>Media & Transcript Privacy:</strong> Uploaded recordings, synthesized files, transcripts,
                    projects, and chat documents are scoped strictly to your authenticated user ID and served through
                    time-limited signed download URLs.
                  </p>
                  <p>
                    <strong>Data Portability & Deletion:</strong> You may export your metadata and delete your account
                    and stored media files at any time from Settings.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <strong>Bring Your Own API Key (BYOK):</strong> Audio synthesis, transcription, dubbing, and AI
                    responses execute against your connected provider accounts subject to your provider quotas, billing,
                    and rate limits.
                  </p>
                  <p>
                    <strong>Authorized Voice Cloning Only:</strong> You may only clone voices you own or have explicit
                    documented permission to synthesize. Deceptive impersonation, fraud, or unauthorized likeness cloning
                    is strictly prohibited.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
