import React, { useEffect, useState } from 'react';
import {
  Copy,
  Edit3,
  FileText,
  Loader2,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { ChatMessage, ConversationItem, ProviderCatalogItem, ProviderId } from '../../types';

interface IntelligenceWorkspaceProps {
  catalog: ProviderCatalogItem[];
  onSendToTts: (scriptText: string) => void;
}

const PROMPT_TEMPLATES = [
  { label: 'YouTube Narration', prompt: 'Write a 60-second YouTube documentary narration about deep-sea acoustic mapping with vivid pacing cues.' },
  { label: 'Multi-Speaker Scene', prompt: 'Write a two-speaker dialogue scene between Alex and Sam discussing studio acoustics, formatted as "Alex: ..." and "Sam: ...".' },
  { label: 'Voiceover Polish', prompt: 'Rewrite this copy for warm, natural spoken delivery with clear breath pauses and pronunciation guidance.' },
];

export const IntelligenceWorkspace: React.FC<IntelligenceWorkspaceProps> = ({ catalog, onSendToTts }) => {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConv, setActiveConv] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);

  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [model, setModel] = useState('gemini-4-hydrogen');
  const [systemInstruction, setSystemInstruction] = useState(
    'You are Meridian Intelligence, an expert creative director for scriptwriting, dialogue formatting, pronunciation coaching, and TTS preparation.'
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');

  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const chatProviders = catalog.filter((p) => p.features.chat);
  const chatModels = chatProviders.find((p) => p.id === provider)?.models.chat || [];

  useEffect(() => {
    if (chatModels.length > 0 && !chatModels.some((m) => m.id === model)) {
      setModel(chatModels[0].id);
    }
  }, [provider, chatModels, model]);

  const loadConversations = async () => {
    try {
      const res = await apiFetch<{ conversations: ConversationItem[] }>('/api/conversations');
      setConversations(res.conversations);
      if (!activeConv && res.conversations.length > 0) {
        const first = res.conversations[0];
        setActiveConv(first);
        setProvider(first.provider);
        setModel(first.model);
        setSystemInstruction(first.system_instruction);
        await loadMessages(first.id);
      }
    } catch {
      // ignore
    }
  };

  const loadMessages = async (convId: string) => {
    const res = await apiFetch<{ messages: ChatMessage[] }>(`/api/conversations/${convId}/messages`);
    setMessages(res.messages);
  };

  useEffect(() => {
    void loadConversations();
  }, []);

  const handleNewConversation = async () => {
    setError(null);
    const res = await apiFetch<{ conversation: ConversationItem }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({
        title: `Creative Session ${conversations.length + 1}`,
        provider,
        model,
        systemInstruction,
      }),
    });
    setConversations((prev) => [res.conversation, ...prev]);
    setActiveConv(res.conversation);
    setMessages([]);
  };

  const handleSelectConversation = async (conv: ConversationItem) => {
    setActiveConv(conv);
    setProvider(conv.provider);
    setModel(conv.model);
    setSystemInstruction(conv.system_instruction);
    await loadMessages(conv.id);
  };

  const handleSend = async (overrideContent?: string) => {
    const textToSend = (overrideContent ?? input).trim();
    if (!textToSend && !docFile) return;
    setError(null);
    setSending(true);

    try {
      let targetConv = activeConv;
      if (!targetConv) {
        const created = await apiFetch<{ conversation: ConversationItem }>('/api/conversations', {
          method: 'POST',
          body: JSON.stringify({ title: textToSend.slice(0, 36) || 'New Session', provider, model, systemInstruction }),
        });
        targetConv = created.conversation;
        setActiveConv(targetConv);
        setConversations((prev) => [targetConv!, ...prev]);
      }

      const form = new FormData();
      form.append('content', textToSend);
      form.append('provider', provider);
      form.append('model', model);
      form.append('systemInstruction', systemInstruction);
      if (docFile) form.append('document', docFile);

      const res = await apiFetch<{ userMessage: ChatMessage; assistantMessage: ChatMessage }>(
        `/api/conversations/${targetConv.id}/messages`,
        { method: 'POST', body: form }
      );
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (!overrideContent) setInput('');
      setDocFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate intelligence response.');
    } finally {
      setSending(false);
    }
  };

  const handleRegenerateLast = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUser) {
      void handleSend(lastUser.content);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-50">Meridian Intelligence</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Creative partner for scriptwriting, multi-speaker formatting, pronunciation guidance, and document analysis.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleNewConversation()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Conversation</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Conversation Sidebar */}
        <div className="lg:col-span-3 space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4 space-y-3">
            <h2 className="text-xs font-semibold text-zinc-300">Conversations</h2>
            {conversations.length === 0 ? (
              <p className="text-xs text-zinc-500">No conversations yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-72 overflow-y-auto">
                {conversations.map((c) => (
                  <div
                    key={c.id}
                    className={`rounded-lg p-2 border transition-colors ${
                      activeConv?.id === c.id
                        ? 'border-indigo-500/40 bg-indigo-600/15'
                        : 'border-transparent hover:bg-white/[0.03]'
                    }`}
                  >
                    {renamingId === c.id ? (
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={renameTitle}
                          onChange={(e) => setRenameTitle(e.target.value)}
                          className="flex-1 rounded bg-[#09090B] border border-white/15 px-2 py-1 text-xs text-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/conversations/${c.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ title: renameTitle }),
                            });
                            setRenamingId(null);
                            await loadConversations();
                          }}
                          className="px-2 py-1 rounded bg-indigo-600 text-[11px] text-white"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => void handleSelectConversation(c)}
                          className="text-left text-xs text-zinc-200 truncate flex-1"
                        >
                          {c.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(c.id);
                            setRenameTitle(c.title);
                          }}
                          aria-label={`Rename ${c.title}`}
                          className="p-1 text-zinc-500 hover:text-zinc-200"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/conversations/${c.id}`, { method: 'DELETE' });
                            setConversations((prev) => prev.filter((item) => item.id !== c.id));
                            if (activeConv?.id === c.id) {
                              setActiveConv(null);
                              setMessages([]);
                            }
                          }}
                          aria-label={`Delete ${c.title}`}
                          className="p-1 text-zinc-500 hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4 space-y-3">
            <h2 className="text-xs font-semibold text-zinc-300">Model & Instructions</h2>
            <div className="space-y-1">
              <label className="block text-[11px] text-zinc-400">Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as ProviderId)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
              >
                {chatProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-zinc-400">Model</label>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100"
              >
                {chatModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-zinc-400">System Instructions</label>
              <textarea
                rows={4}
                value={systemInstruction}
                onChange={(e) => setSystemInstruction(e.target.value)}
                className="w-full rounded-lg bg-[#09090B] border border-white/10 p-2 text-xs text-zinc-100"
              />
            </div>
          </div>
        </div>

        {/* Main Chat Thread */}
        <div className="lg:col-span-9 rounded-xl border border-white/[0.08] bg-[#111115] flex flex-col min-h-[540px]">
          <div className="px-5 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span>{activeConv?.title || 'Meridian Intelligence'}</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PROMPT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => setInput(tpl.prompt)}
                  className="px-2.5 py-1 rounded-md border border-white/10 hover:bg-white/5 text-[11px] text-zinc-300"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[460px]">
            {messages.length === 0 ? (
              <div className="text-center py-14 space-y-2">
                <p className="text-sm font-medium text-zinc-200">Start a creative or voiceover workflow</p>
                <p className="text-xs text-zinc-500 max-w-md mx-auto">
                  Draft YouTube narrations, split multi-speaker scripts, translate copy, analyze uploaded text
                  documents, and send approved scripts straight to Text to Speech.
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-4 space-y-2 ${
                    m.role === 'user'
                      ? 'bg-indigo-600/15 border border-indigo-500/25 ml-8'
                      : 'bg-[#09090B] border border-white/[0.08] mr-8'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span className="font-semibold text-zinc-300">
                      {m.role === 'user' ? 'You' : 'Meridian Intelligence'}
                    </span>
                    {m.role === 'assistant' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(m.content);
                            setCopiedId(m.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 hover:text-zinc-200"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedId === m.id ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSendToTts(m.content)}
                          className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                        >
                          <Volume2 className="w-3 h-3" />
                          <span>Send to TTS</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-zinc-100 whitespace-pre-wrap leading-relaxed">{m.content}</p>
                </div>
              ))
            )}
          </div>

          <div className="p-4 border-t border-white/[0.08] space-y-3">
            {error && <p className="text-xs text-red-400">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/10 hover:bg-white/5 text-xs text-zinc-300 cursor-pointer">
                <FileText className="w-3.5 h-3.5" />
                <span>{docFile ? docFile.name : 'Attach Document (.txt, .md, .json)'}</span>
                <input
                  type="file"
                  accept=".txt,.md,.json,text/*"
                  onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>

              {messages.some((m) => m.role === 'user') && (
                <button
                  type="button"
                  onClick={handleRegenerateLast}
                  disabled={sending}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Regenerate last</span>
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Ask Meridian Intelligence to write a script, suggest voices, or analyze a document..."
                className="flex-1 rounded-lg bg-[#09090B] border border-white/10 p-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500 resize-none"
              />
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={sending}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 self-end"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>Send</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
