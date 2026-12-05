import React, { useEffect, useState } from 'react';
import { Download, Key, LogOut, Save, Trash2 } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { ProviderId, User, UserSettings } from '../../types';

interface SettingsWorkspaceProps {
  user: User;
  settings: UserSettings | null;
  onRefreshSettings: () => Promise<void>;
  onAccountDeleted: () => void;
}

export const SettingsWorkspace: React.FC<SettingsWorkspaceProps> = ({
  user,
  settings,
  onRefreshSettings,
  onAccountDeleted,
}) => {
  const [name, setName] = useState(user.name);
  const [theme, setTheme] = useState<'dark' | 'light'>(settings?.theme || 'dark');
  const [language, setLanguage] = useState(settings?.language || 'en');
  const [defaultProvider, setDefaultProvider] = useState<ProviderId>(settings?.default_provider || 'gemini');
  const [defaultModel, setDefaultModel] = useState(settings?.default_model || 'gemini-3.8-flash-lite-tts');
  const [defaultVoiceId, setDefaultVoiceId] = useState(settings?.default_voice_id || 'Kore');
  const [audioFormat, setAudioFormat] = useState(settings?.audio_format || 'wav');
  const [sampleRate, setSampleRate] = useState(settings?.sample_rate || 24000);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [sessions, setSessions] = useState<Array<{ id: string; user_agent: string; ip_address: string; created_at: string }>>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string>('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = async () => {
    try {
      const res = await apiFetch<{
        sessions: Array<{ id: string; user_agent: string; ip_address: string; created_at: string }>;
        currentSessionId: string;
      }>('/api/settings');
      setSessions(res.sessions);
      setCurrentSessionId(res.currentSessionId);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          theme,
          language,
          defaultProvider,
          defaultModel,
          defaultVoiceId,
          audioFormat,
          sampleRate,
        }),
      });
      if (theme === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      await onRefreshSettings();
      setNotice('Preferences updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences.');
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/settings/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice('Password changed successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password change failed.');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-semibold text-zinc-50">User Settings</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Manage your profile, default synthesis engine, active sessions, data portability, and account deletion.
        </p>
      </div>

      {notice && <p className="text-xs text-emerald-400">{notice}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}

      <form onSubmit={handleSavePrefs} className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-4">
        <h2 className="text-sm font-semibold text-zinc-100">Profile & Studio Defaults</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="block text-xs text-zinc-400">Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-zinc-400">Email</label>
            <input
              type="email"
              value={user.email}
              disabled
              className="w-full rounded-lg bg-[#09090B] border border-white/5 px-3 py-2 text-xs text-zinc-500"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-zinc-400">Default Provider</label>
            <select
              value={defaultProvider}
              onChange={(e) => setDefaultProvider(e.target.value as ProviderId)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              <option value="gemini">Google Gemini</option>
              <option value="elevenlabs">ElevenLabs</option>
              <option value="openai">OpenAI</option>
              <option value="custom">Custom Compatible</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-zinc-400">Default Model</label>
            <input
              type="text"
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-zinc-400">Default Voice ID</label>
            <input
              type="text"
              value={defaultVoiceId}
              onChange={(e) => setDefaultVoiceId(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-zinc-400">Audio Format / Sample Rate</label>
            <div className="flex gap-2">
              <select
                value={audioFormat}
                onChange={(e) => setAudioFormat(e.target.value)}
                className="flex-1 rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              >
                <option value="wav">WAV</option>
                <option value="mp3">MP3</option>
              </select>
              <select
                value={sampleRate}
                onChange={(e) => setSampleRate(Number(e.target.value))}
                className="flex-1 rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs font-mono text-zinc-100"
              >
                <option value={24000}>24000 Hz</option>
                <option value={44100}>44100 Hz</option>
                <option value={48000}>48000 Hz</option>
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-zinc-400">Interface Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              <option value="en">English</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="de">German</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-zinc-400">Workspace Theme</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as 'dark' | 'light')}
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
            >
              <option value="dark">Obsidian Dark (Default)</option>
              <option value="light">Studio Contrast</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save Settings</span>
        </button>
      </form>

      <form onSubmit={handlePasswordChange} className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-4">
        <h2 className="text-sm font-semibold text-zinc-100">Change Password</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
          />
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (8+ chars)"
            className="rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-medium text-zinc-200"
        >
          <Key className="w-3.5 h-3.5" />
          <span>Update Password</span>
        </button>
      </form>

      <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-3">
        <h2 className="text-sm font-semibold text-zinc-100">Active Sessions</h2>
        <div className="divide-y divide-white/[0.06]">
          {sessions.map((s) => (
            <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
              <div>
                <p className="text-zinc-200">
                  {s.user_agent ? s.user_agent.slice(0, 60) : 'Browser Session'}
                  {s.id === currentSessionId && <span className="text-cyan-400"> · Current</span>}
                </p>
                <p className="text-zinc-500 font-mono">
                  {s.ip_address || 'local'} · {new Date(s.created_at).toLocaleString()}
                </p>
              </div>
              {s.id !== currentSessionId && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/settings/sessions/${s.id}`, { method: 'DELETE' });
                    await loadSessions();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/10 text-zinc-300 hover:bg-white/5"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Revoke</span>
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-zinc-100">Data Export & Account Deletion</h2>
          <p className="text-xs text-zinc-400">
            Download a JSON archive of your projects, voices, and history (API keys excluded), or permanently delete
            your account.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href="/api/settings/export"
            download="meridian_account_export.json"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-medium text-zinc-200"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Data</span>
          </a>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-500/30 hover:bg-red-500/10 text-xs font-medium text-red-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Account</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={async () => {
                await apiFetch('/api/settings/account', { method: 'DELETE' });
                onAccountDeleted();
              }}
              className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white"
            >
              Confirm Permanent Deletion
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
