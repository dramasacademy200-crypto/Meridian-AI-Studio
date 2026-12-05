import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Loader2 } from 'lucide-react';
import { apiFetch, setMemorySessionToken } from '../api/client';
import type { User } from '../types';
import { MeridianLogo } from './MeridianLogo';

interface AuthViewsProps {
  initialMode: 'login' | 'register' | 'reset';
  onBackLanding: () => void;
  onAuthenticated: (user: User) => void;
}

export const AuthViews: React.FC<AuthViewsProps> = ({ initialMode, onBackLanding, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      if (mode === 'register') {
        const res = await apiFetch<{ user: User; sessionToken: string }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password }),
        });
        setMemorySessionToken(res.sessionToken);
        onAuthenticated(res.user);
      } else if (mode === 'login') {
        const res = await apiFetch<{ user: User; sessionToken: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setMemorySessionToken(res.sessionToken);
        onAuthenticated(res.user);
      } else if (!resetRequested) {
        const res = await apiFetch<{ message: string; previewResetCode?: string }>('/api/auth/reset-request', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setResetRequested(true);
        setPreviewCode(res.previewResetCode || null);
        setNotice(res.message);
      } else {
        const res = await apiFetch<{ message: string }>('/api/auth/reset-confirm', {
          method: 'POST',
          body: JSON.stringify({ email, code: resetCode, newPassword: password }),
        });
        setNotice(res.message);
        setMode('login');
        setResetRequested(false);
        setPassword('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ user: User; sessionToken: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'studio@meridian.audio', password: 'MeridianDemo!2026' }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col justify-between p-6">
      <div className="max-w-7xl w-full mx-auto flex items-center justify-between">
        <button
          type="button"
          onClick={onBackLanding}
          className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to overview</span>
        </button>
        <MeridianLogo />
      </div>

      <div className="max-w-md w-full mx-auto my-12 rounded-xl border border-white/[0.08] bg-[#111115] p-8 space-y-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-semibold text-zinc-50">
            {mode === 'login' ? 'Sign in to Meridian AI' : mode === 'register' ? 'Create your studio account' : 'Reset password'}
          </h1>
          <p className="text-xs text-zinc-400">
            {mode === 'login'
              ? 'Access your encrypted API connections, saved voices, and audio projects.'
              : mode === 'register'
                ? 'Set up a private workspace with BYOK provider support.'
                : 'Recover access to your Meridian AI studio account.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#09090B] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
              mode === 'login' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
              mode === 'register' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Register
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('reset');
              setResetRequested(false);
              setError(null);
            }}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
              mode === 'reset' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Reset
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-2.5 text-xs text-cyan-200 space-y-1">
            <p>{notice}</p>
            {previewCode && (
              <p className="font-mono text-xs text-cyan-300">Verification code: {previewCode}</p>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-name" className="block text-xs font-medium text-zinc-300">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-300">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="producer@studio.com"
              className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {mode === 'reset' && resetRequested && (
            <div className="space-y-1.5">
              <label htmlFor="auth-code" className="block text-xs font-medium text-zinc-300">
                Reset Verification Code
              </label>
              <input
                id="auth-code"
                type="text"
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="8-character code"
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3.5 py-2.5 text-sm font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}

          {(mode !== 'reset' || resetRequested) && (
            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-300">
                {mode === 'reset' ? 'New Password' : 'Password'}
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3.5 py-2.5 pr-10 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : resetRequested
                    ? 'Confirm New Password'
                    : 'Request Reset Code'}
            </span>
          </button>
        </form>

        {mode === 'login' && (
          <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
            <p className="text-xs text-zinc-400">Preview workspace with pre-seeded project & voice agent:</p>
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={loading}
              className="w-full py-2 px-4 rounded-lg border border-white/15 hover:bg-white/5 text-zinc-200 text-xs font-medium transition-colors"
            >
              Sign In to Demo Studio Account
            </button>
          </div>
        )}
      </div>

      <p className="text-center text-xs text-zinc-600">
        Meridian AI · Encrypted sessions and per-user isolated credential vault
      </p>
    </div>
  );
};
