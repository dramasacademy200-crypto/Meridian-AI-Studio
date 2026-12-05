/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiFetch } from './api/client';
import { AuthViews } from './components/AuthViews';
import { DashboardShell } from './components/DashboardShell';
import { LandingPage } from './components/LandingPage';
import type { User, UserSettings } from './types';

type AppRoute = 'landing' | 'login' | 'register' | 'dashboard';

export default function App() {
  const [route, setRoute] = useState<AppRoute>('landing');
  const [checkingSession, setCheckingSession] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);

  const hydrateSession = useCallback(async () => {
    try {
      const res = await apiFetch<{ authenticated: boolean; user: User | null; settings: UserSettings | null }>('/api/auth/session');
      if (res.authenticated && res.user) {
        setUser(res.user);
        setSettings(res.settings);
        setRoute('dashboard');
      } else {
        setUser(null);
        setSettings(null);
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') {
          setRoute('login');
        }
      }
    } catch {
      setUser(null);
      setSettings(null);
    } finally {
      setCheckingSession(false);
    }
  }, []);

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings?.theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [settings?.theme]);

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#09090B] text-zinc-300 flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
          <span>Loading Meridian Studio...</span>
        </div>
      </div>
    );
  }

  if (route === 'dashboard' && user) {
    return (
      <DashboardShell
        user={user}
        settings={settings}
        onRefreshUser={hydrateSession}
        onLoggedOut={() => {
          setUser(null);
          setSettings(null);
          setRoute('landing');
        }}
      />
    );
  }

  if (route === 'login' || route === 'register') {
    return (
      <AuthViews
        initialMode={route}
        onBackLanding={() => setRoute('landing')}
        onAuthenticated={(loggedUser) => {
          setUser(loggedUser);
          setRoute('dashboard');
          void hydrateSession();
        }}
      />
    );
  }

  return <LandingPage onNavigateAuth={(mode) => setRoute(mode)} />;
}
