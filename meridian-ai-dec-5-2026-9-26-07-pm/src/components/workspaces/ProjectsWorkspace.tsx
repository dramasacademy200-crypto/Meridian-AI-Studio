import React, { useMemo, useState } from 'react';
import { Copy, Edit3, FolderPlus, Search, Star, Trash2 } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { ProjectRecord, ProviderId } from '../../types';

interface ProjectsWorkspaceProps {
  projects: ProjectRecord[];
  onRefresh: () => Promise<void>;
  onOpenInTts: (project: ProjectRecord) => void;
  onOpenInStudio: () => void;
}

export const ProjectsWorkspace: React.FC<ProjectsWorkspaceProps> = ({
  projects,
  onRefresh,
  onOpenInTts,
  onOpenInStudio,
}) => {
  const [search, setSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newProvider, setNewProvider] = useState<ProviderId>('gemini');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [creating, setCreating] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
    );
  }, [projects, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      await apiFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          description: newDesc.trim(),
          provider: newProvider,
        }),
      });
      setNewName('');
      setNewDesc('');
      await onRefresh();
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">My Projects</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Organize narration scripts, voice configurations, and multi-track studio timelines across sessions.
          </p>
        </div>

        <div className="relative min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects..."
            className="w-full rounded-lg bg-[#111115] border border-white/10 pl-8 pr-3 py-2 text-xs text-zinc-100"
          />
        </div>
      </div>

      <form onSubmit={handleCreate} className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[200px] space-y-1">
          <label htmlFor="proj-name" className="block text-xs text-zinc-400">
            Project Name
          </label>
          <input
            id="proj-name"
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g. Audiobook Chapter 04"
            className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
          />
        </div>
        <div className="flex-1 min-w-[200px] space-y-1">
          <label htmlFor="proj-desc" className="block text-xs text-zinc-400">
            Description
          </label>
          <input
            id="proj-desc"
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Optional summary"
            className="w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="proj-prov" className="block text-xs text-zinc-400">
            Default Provider
          </label>
          <select
            id="proj-prov"
            value={newProvider}
            onChange={(e) => setNewProvider(e.target.value as ProviderId)}
            className="rounded-lg bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-zinc-100"
          >
            <option value="gemini">Google Gemini</option>
            <option value="elevenlabs">ElevenLabs</option>
            <option value="openai">OpenAI</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>Create Project</span>
        </button>
      </form>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-10 text-center text-xs text-zinc-500">
          No projects found. Create one above or save directly from Text to Speech Studio.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((p) => (
            <div key={p.id} className="rounded-xl border border-white/[0.08] bg-[#111115] p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                {renamingId === p.id ? (
                  <div className="flex gap-2 flex-1">
                    <input
                      type="text"
                      value={renameVal}
                      onChange={(e) => setRenameVal(e.target.value)}
                      className="flex-1 rounded bg-[#09090B] border border-white/15 px-2.5 py-1 text-xs text-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/projects/${p.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ name: renameVal }),
                        });
                        setRenamingId(null);
                        await onRefresh();
                      }}
                      className="px-3 py-1 rounded bg-indigo-600 text-xs text-white"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">{p.name}</h3>
                    <p className="text-xs text-zinc-400 mt-0.5">{p.description || 'No description'}</p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/projects/${p.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ isFavorite: !p.is_favorite }),
                    });
                    await onRefresh();
                  }}
                  aria-label={`Favorite ${p.name}`}
                  className={p.is_favorite ? 'text-amber-400' : 'text-zinc-500 hover:text-zinc-200'}
                >
                  <Star className="w-4 h-4" fill={p.is_favorite ? 'currentColor' : 'none'} />
                </button>
              </div>

              <p className="text-xs text-zinc-500 font-mono">
                {p.provider} · {p.model} · Voice: {p.voice_id} · Updated {new Date(p.updated_at).toLocaleDateString()}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => onOpenInTts(p)}
                  className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
                >
                  Open in TTS
                </button>
                <button
                  type="button"
                  onClick={onOpenInStudio}
                  className="px-3 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-200"
                >
                  Audio Studio
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenamingId(p.id);
                    setRenameVal(p.name);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-300"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Rename</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/projects/${p.id}/duplicate`, { method: 'POST' });
                    await onRefresh();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-300"
                >
                  <Copy className="w-3 h-3" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/projects/${p.id}`, { method: 'DELETE' });
                    await onRefresh();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-500/20 hover:bg-red-500/10 text-xs text-red-300"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
