import React, { useEffect, useState } from 'react';
import { Shield, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { User } from '../../types';

interface AdminWorkspaceProps {
  user: User;
  onRefreshUser: () => Promise<void>;
}

interface AdminOverview {
  health: {
    status: string;
    uptimeSec: number;
    memoryMb: number;
    serverGeminiConfigured: boolean;
  };
  users: Array<{ id: string; email: string; name: string; role: 'user' | 'admin'; created_at: string }>;
  jobs: Array<{ id: string; type: string; status: string; progress: number; error_message: string | null; created_at: string }>;
  storageStats: { fileCount: number; totalBytes: number };
  providerStats: Array<{ provider: string; status: string; count: number }>;
  auditLogs: Array<{ id: string; user_id: string | null; action: string; resource_type: string; created_at: string }>;
}

export const AdminWorkspace: React.FC<AdminWorkspaceProps> = ({ user, onRefreshUser }) => {
  const [bootstrapStatus, setBootstrapStatus] = useState<{ hasAdmin: boolean; envPasscodeConfigured: boolean } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const bs = await apiFetch<{ hasAdmin: boolean; envPasscodeConfigured: boolean }>('/api/admin/bootstrap-status');
      setBootstrapStatus(bs);
      if (user.role === 'admin') {
        const ov = await apiFetch<AdminOverview>('/api/admin/overview');
        setOverview(ov);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin status.');
    }
  };

  useEffect(() => {
    void loadData();
  }, [user.role]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/admin/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setNotice('Administrator privileges activated for your account.');
      await onRefreshUser();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin claim failed.');
    }
  };

  if (user.role !== 'admin') {
    return (
      <div className="max-w-lg space-y-5">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">Platform Administration</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Restricted console for system health, user management, storage telemetry, and job queues.
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-cyan-400">
            <Shield className="w-4 h-4" />
            <span>Administrator Verification</span>
          </div>

          {bootstrapStatus && !bootstrapStatus.hasAdmin && !bootstrapStatus.envPasscodeConfigured ? (
            <form onSubmit={handleClaimAdmin} className="space-y-3">
              <p className="text-xs text-zinc-300 leading-relaxed">
                No workspace administrator has been claimed yet. Claim first-run administrator ownership for{' '}
                <span className="font-mono text-zinc-100">{user.email}</span>.
              </p>
              {error && <p className="text-xs text-red-400">{error}</p>}
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
              >
                Claim First-Run Admin Role
              </button>
            </form>
          ) : bootstrapStatus?.envPasscodeConfigured ? (
            <form onSubmit={handleClaimAdmin} className="space-y-3">
              <p className="text-xs text-zinc-400">
                Enter the configured platform administrator passcode (`MERIDIAN_ADMIN_PASSCODE`).
              </p>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Admin passcode"
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
              />
              {error && <p className="text-xs text-red-400">{error}</p>}
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
              >
                Verify Admin Passcode
              </button>
            </form>
          ) : (
            <p className="text-xs text-zinc-400">
              An administrator is already configured for this workspace. Ask an existing administrator to promote your
              account.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">Admin & Platform Management</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Platform health, user roles, background workers, and audit trail (user API keys are never exposed).
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
          <ShieldCheck className="w-4 h-4" />
          <span>Admin Active</span>
        </span>
      </div>

      {notice && <p className="text-xs text-emerald-400">{notice}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}

      {overview && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4">
              <p className="text-xs text-zinc-400">Service Health</p>
              <p className="font-mono text-xl font-semibold text-emerald-400 mt-1">{overview.health.status}</p>
              <p className="text-xs text-zinc-500 font-mono mt-1 tabular-nums">Uptime {overview.health.uptimeSec}s</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4">
              <p className="text-xs text-zinc-400">Registered Users</p>
              <p className="font-mono text-xl font-semibold text-zinc-100 mt-1 tabular-nums">{overview.users.length}</p>
              <p className="text-xs text-zinc-500 mt-1">Isolated workspaces</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4">
              <p className="text-xs text-zinc-400">Stored Media Files</p>
              <p className="font-mono text-xl font-semibold text-zinc-100 mt-1 tabular-nums">
                {overview.storageStats.fileCount}
              </p>
              <p className="text-xs text-zinc-500 font-mono mt-1 tabular-nums">
                {(overview.storageStats.totalBytes / 1024 / 1024).toFixed(2)} MB
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4">
              <p className="text-xs text-zinc-400">Process RSS Memory</p>
              <p className="font-mono text-xl font-semibold text-zinc-100 mt-1 tabular-nums">
                {overview.health.memoryMb} MB
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                Server Gemini: {overview.health.serverGeminiConfigured ? 'Configured' : 'BYOK only'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-zinc-100">User Management</h2>
              <div className="divide-y divide-white/[0.06]">
                {overview.users.map((u) => (
                  <div key={u.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-medium text-zinc-100">{u.name}</p>
                      <p className="text-zinc-500 font-mono">{u.email}</p>
                    </div>
                    <select
                      value={u.role}
                      disabled={u.id === user.id}
                      onChange={async (e) => {
                        await apiFetch(`/api/admin/users/${u.id}/role`, {
                          method: 'PATCH',
                          body: JSON.stringify({ role: e.target.value }),
                        });
                        await loadData();
                      }}
                      className="rounded bg-[#09090B] border border-white/10 px-2 py-1 text-xs text-zinc-200"
                    >
                      <option value="user">user</option>
                      <option value="admin">admin</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-zinc-100">Recent Audit Events</h2>
              <div className="divide-y divide-white/[0.06] max-h-72 overflow-y-auto">
                {overview.auditLogs.map((log) => (
                  <div key={log.id} className="py-2 text-xs flex items-center justify-between gap-2">
                    <span className="font-mono text-zinc-300">{log.action}</span>
                    <span className="text-zinc-500 font-mono tabular-nums">
                      {new Date(log.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
