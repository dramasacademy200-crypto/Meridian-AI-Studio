import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Plug,
  Power,
  RefreshCw,
  ShieldAlert,
  Star,
  Trash2,
  Waves,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import type { ApiConnection, ProviderCatalogItem, ProviderId } from '../types';

interface ApiConnectionCenterProps {
  catalog: ProviderCatalogItem[];
  connections: ApiConnection[];
  serverGeminiConfigured: boolean;
  onRefresh: () => Promise<void>;
}

const PROVIDER_ICON: Record<ProviderId, React.ReactNode> = {
  elevenlabs: <Waves className="w-5 h-5 text-indigo-400" />,
  gemini: <Cpu className="w-5 h-5 text-cyan-400" />,
  openai: <KeyRound className="w-5 h-5 text-zinc-200" />,
  custom: <Globe className="w-5 h-5 text-indigo-300" />,
};

export const ApiConnectionCenter: React.FC<ApiConnectionCenterProps> = ({
  catalog,
  connections,
  serverGeminiConfigured,
  onRefresh,
}) => {
  const [inputs, setInputs] = useState<Record<string, { apiKey: string; label: string; baseUrl: string; show: boolean; isDefault: boolean }>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [busyConnId, setBusyConnId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, { type: 'ok' | 'err'; text: string }>>({});

  const getField = (pid: ProviderId) =>
    inputs[pid] || { apiKey: '', label: '', baseUrl: '', show: false, isDefault: false };

  const setField = (pid: ProviderId, patch: Partial<{ apiKey: string; label: string; baseUrl: string; show: boolean; isDefault: boolean }>) => {
    setInputs((prev) => ({
      ...prev,
      [pid]: { ...getField(pid), ...patch },
    }));
  };

  const handleSaveKey = async (pid: ProviderId) => {
    const field = getField(pid);
    setFeedback((p) => ({ ...p, [pid]: { type: 'ok', text: '' } }));
    if (!field.apiKey.trim()) {
      setFeedback((p) => ({ ...p, [pid]: { type: 'err', text: 'Enter an API key before saving.' } }));
      return;
    }
    setBusyProvider(pid);
    try {
      const res = await apiFetch<{ message: string }>('/api/connections', {
        method: 'POST',
        body: JSON.stringify({
          provider: pid,
          apiKey: field.apiKey.trim(),
          label: field.label.trim() || undefined,
          baseUrl: pid === 'custom' ? field.baseUrl.trim() : undefined,
          isDefault: field.isDefault,
        }),
      });
      setField(pid, { apiKey: '', label: '', baseUrl: '', show: false });
      setFeedback((p) => ({ ...p, [pid]: { type: 'ok', text: res.message } }));
      await onRefresh();
    } catch (err) {
      setFeedback((p) => ({ ...p, [pid]: { type: 'err', text: err instanceof Error ? err.message : 'Connection failed.' } }));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleTestConnection = async (conn: ApiConnection) => {
    setBusyConnId(conn.id);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(`/api/connections/${conn.id}/test`, {
        method: 'POST',
      });
      setFeedback((p) => ({
        ...p,
        [conn.provider]: { type: res.ok ? 'ok' : 'err', text: res.message },
      }));
      await onRefresh();
    } catch (err) {
      setFeedback((p) => ({
        ...p,
        [conn.provider]: { type: 'err', text: err instanceof Error ? err.message : 'Test failed.' },
      }));
    } finally {
      setBusyConnId(null);
    }
  };

  const handleToggleStatus = async (conn: ApiConnection) => {
    setBusyConnId(conn.id);
    try {
      const nextStatus = conn.status === 'connected' ? 'disconnected' : 'connected';
      await apiFetch(`/api/connections/${conn.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await onRefresh();
    } finally {
      setBusyConnId(null);
    }
  };

  const handleSetDefault = async (conn: ApiConnection) => {
    setBusyConnId(conn.id);
    try {
      await apiFetch(`/api/connections/${conn.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isDefault: true }),
      });
      await onRefresh();
    } finally {
      setBusyConnId(null);
    }
  };

  const handleDelete = async (conn: ApiConnection) => {
    setBusyConnId(conn.id);
    try {
      await apiFetch(`/api/connections/${conn.id}`, { method: 'DELETE' });
      await onRefresh();
    } finally {
      setBusyConnId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-zinc-50">API Connection Center</h2>
          <p className="text-sm text-zinc-400 mt-1">
            Connect your own provider API keys. Credentials are encrypted with AES-256-GCM on the server and never
            stored in browser storage.
          </p>
        </div>
        <p className="text-xs text-zinc-500">
          BYOK usage bills directly to your connected provider account
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {catalog.map((prov) => {
          const provConns = connections.filter((c) => c.provider === prov.id);
          const hasConnected = provConns.some((c) => c.status === 'connected') || (prov.id === 'gemini' && serverGeminiConfigured);
          const field = getField(prov.id);
          const fb = feedback[prov.id];
          const supportedFeatures = Object.entries(prov.features)
            .filter(([, ok]) => ok)
            .map(([k]) => k.replace(/_/g, ' '));

          return (
            <section
              key={prov.id}
              className="rounded-xl border border-white/[0.08] bg-[#111115] p-6 space-y-5 flex flex-col justify-between"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-lg bg-[#09090B] border border-white/[0.08]">
                      {PROVIDER_ICON[prov.id]}
                    </div>
                    <div>
                      <h3 className="font-display text-base font-semibold text-zinc-100">{prov.name}</h3>
                      <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{prov.tagline}</p>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium shrink-0">
                    {hasConnected ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">Connected</span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5 text-zinc-500" />
                        <span className="text-zinc-500">Not connected</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="text-xs text-zinc-400">
                  <span className="text-zinc-500">Capabilities: </span>
                  <span>{supportedFeatures.join(' · ')}</span>
                </div>

                {prov.id === 'gemini' && serverGeminiConfigured && provConns.length === 0 && (
                  <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 px-3.5 py-2.5 text-xs text-cyan-200">
                    Server environment Gemini key is active for Gemini models. You can also save your own Gemini key
                    below to override it.
                  </div>
                )}

                {/* Existing saved keys for this provider */}
                {provConns.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    {provConns.map((conn) => (
                      <div
                        key={conn.id}
                        className="rounded-lg border border-white/[0.07] bg-[#09090B] p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <p className="text-xs font-medium text-zinc-100">
                              {conn.label}
                              {conn.isDefault && (
                                <span className="text-cyan-400 font-normal"> · Default</span>
                              )}
                            </p>
                            <p className="font-mono text-xs text-zinc-400 tabular-nums">
                              {conn.keyHint} · {conn.status === 'connected' ? 'Active' : conn.status === 'disconnected' ? 'Disconnected' : 'Error'}
                              {conn.baseUrl ? ` · ${conn.baseUrl}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleTestConnection(conn)}
                              disabled={busyConnId === conn.id}
                              aria-label={`Test ${conn.label}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200 transition-colors"
                            >
                              {busyConnId === conn.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              <span>Test</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleStatus(conn)}
                              disabled={busyConnId === conn.id}
                              aria-label={`${conn.status === 'connected' ? 'Disconnect' : 'Connect'} ${conn.label}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200 transition-colors"
                            >
                              <Power className="w-3 h-3" />
                              <span>{conn.status === 'connected' ? 'Disconnect' : 'Connect'}</span>
                            </button>

                            {!conn.isDefault && (
                              <button
                                type="button"
                                onClick={() => handleSetDefault(conn)}
                                disabled={busyConnId === conn.id}
                                aria-label={`Set ${conn.label} as default`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200 transition-colors"
                              >
                                <Star className="w-3 h-3" />
                                <span>Default</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleDelete(conn)}
                              disabled={busyConnId === conn.id}
                              aria-label={`Delete ${conn.label}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-500/20 hover:bg-red-500/10 text-xs text-red-300 transition-colors"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-zinc-400">
                          {conn.quota?.available
                            ? conn.quota.summary
                            : 'Usage information is not available from this provider.'}
                        </p>

                        {conn.lastError && (
                          <p className="text-xs text-red-400">{conn.lastError}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add / Replace Key Form */}
              <div className="pt-4 border-t border-white/[0.06] space-y-3">
                {fb?.text && (
                  <p className={`text-xs ${fb.type === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
                    {fb.text}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor={`label-${prov.id}`} className="sr-only">
                      Key label for {prov.name}
                    </label>
                    <input
                      id={`label-${prov.id}`}
                      type="text"
                      value={field.label}
                      onChange={(e) => setField(prov.id, { label: e.target.value })}
                      placeholder={`Label (e.g. ${prov.name} Studio)`}
                      className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="relative">
                    <label htmlFor={`key-${prov.id}`} className="sr-only">
                      API Key for {prov.name}
                    </label>
                    <input
                      id={`key-${prov.id}`}
                      type={field.show ? 'text' : 'password'}
                      value={field.apiKey}
                      onChange={(e) => setField(prov.id, { apiKey: e.target.value })}
                      placeholder={`Paste ${prov.name} API key`}
                      className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 pr-9 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setField(prov.id, { show: !field.show })}
                      aria-label={field.show ? `Hide ${prov.name} key` : `Show ${prov.name} key`}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 p-1"
                    >
                      {field.show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {prov.supportsCustomBaseUrl && (
                  <div>
                    <label htmlFor={`url-${prov.id}`} className="sr-only">
                      Custom HTTPS Base URL
                    </label>
                    <input
                      id={`url-${prov.id}`}
                      type="url"
                      value={field.baseUrl}
                      onChange={(e) => setField(prov.id, { baseUrl: e.target.value })}
                      placeholder="https://api.example.com/v1"
                      className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={field.isDefault}
                      onChange={(e) => setField(prov.id, { isDefault: e.target.checked })}
                      className="rounded border-white/20 bg-[#09090B] accent-indigo-500"
                    />
                    <span>Set as default provider</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => handleSaveKey(prov.id)}
                    disabled={busyProvider === prov.id}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    {busyProvider === prov.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plug className="w-3.5 h-3.5" />
                    )}
                    <span>Save & Test Key</span>
                  </button>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
