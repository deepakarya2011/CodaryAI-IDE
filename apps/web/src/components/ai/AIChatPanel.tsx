import { useEffect, useRef, useState } from 'react';
import type { ChatMessageDTO } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  KeyRound,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { MarkdownMessage } from '@/components/ai/MarkdownMessage';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { api, streamAIChat } from '@/lib/api';
import { isDesktopApp } from '@/lib/desktop';
import { useAgentStore } from '@/stores/agentStore';
import { useAIStore } from '@/stores/aiStore';
import { useAuthStore } from '@/stores/authStore';
import { useBridgeStore } from '@/stores/bridgeStore';
import { useEditorStore } from '@/stores/editorStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';

const EXAMPLE_PROMPTS = [
  'Explain how this file works and suggest improvements.',
  'Find potential bugs or edge cases in the attached code.',
  'Write unit tests for the active module.',
];

export function AIChatPanel() {
  const { user, setAuthModalOpen } = useAuthStore();
  const canUseAI = Boolean(user || isDesktopApp());
  const {
    providers,
    selectedProviderId,
    selectedModel,
    setProviders,
    setSelectedProviderId,
    setSelectedModel,
    setProviderManagerOpen,
  } = useAIStore();
  const activeProject = useWorkspaceStore((s) => s.getActiveProject());
  const activeEditorTab = useEditorStore((s) =>
    s.tabs.find((t) => t.id === s.activeTabId) ?? null,
  );
  const queryClient = useQueryClient();

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [prompt, setPrompt] = useState('');
  const [attachActiveFile, setAttachActiveFile] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);

  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const autoScrollRef = useRef(true);

  const providersQuery = useQuery({
    queryKey: ['ai-providers'],
    queryFn: async () => {
      const data = await api.ai.providers.list();
      setProviders(data.providers);
      return data.providers;
    },
    enabled: canUseAI,
  });

  const conversationsQuery = useQuery({
    queryKey: ['ai-conversations', activeProject?.id],
    queryFn: () => api.ai.conversations.list(activeProject?.id),
    enabled: canUseAI,
  });

  const conversations = conversationsQuery.data?.conversations ?? [];
  const enabledProviders = providers.filter((p) => p.enabled);
  const activeProvider =
    enabledProviders.find((p) => p.id === selectedProviderId) ?? enabledProviders[0] ?? null;
  const activeModelInfo = activeProvider?.modelCatalog?.find((m) => m.id === selectedModel);

  // Load messages when active conversation changes
  useEffect(() => {
    if (!activeConversationId || !canUseAI) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    void api.ai.conversations
      .messages(activeConversationId)
      .then((res) => {
        if (!cancelled) setMessages(res.messages);
      })
      .catch(() => {
        if (!cancelled) setErrorMsg('Failed to load conversation history.');
      });
    return () => {
      cancelled = true;
    };
  }, [activeConversationId, canUseAI]);

  // Select first conversation automatically when list loads
  useEffect(() => {
    if (!activeConversationId && conversations.length > 0) {
      setActiveConversationId(conversations[0].id);
      if (conversations[0].providerId) setSelectedProviderId(conversations[0].providerId);
      if (conversations[0].modelName) setSelectedModel(conversations[0].modelName);
    }
  }, [activeConversationId, conversations, setSelectedModel, setSelectedProviderId]);

  // Auto-scroll with user override
  useEffect(() => {
    if (autoScrollRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streamText]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    autoScrollRef.current = distanceFromBottom < 80;
  };

  const createConversationMutation = useMutation({
    mutationFn: () =>
      api.ai.conversations.create({
        projectId: activeProject?.id,
        title: 'New Conversation',
        providerId: activeProvider?.id ?? null,
        modelName: selectedModel || null,
      }),
    onSuccess: ({ conversation }) => {
      setActiveConversationId(conversation.id);
      setMessages([]);
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
    },
  });

  const handleRenameConversation = async () => {
    if (!activeConversationId) return;
    const current = conversations.find((c) => c.id === activeConversationId);
    const nextTitle = window.prompt('Rename conversation:', current?.title ?? '');
    if (!nextTitle?.trim()) return;
    await api.ai.conversations.update(activeConversationId, { title: nextTitle.trim() });
    queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
  };

  const handleDeleteConversation = async () => {
    if (!activeConversationId) return;
    if (!window.confirm('Delete this conversation and its history?')) return;
    await api.ai.conversations.remove(activeConversationId);
    setActiveConversationId(null);
    setMessages([]);
    queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const sendMessage = async (
    text: string,
    opts?: { regenerate?: boolean; editMessageId?: string },
  ) => {
    const trimmed = text.trim();
    if (!trimmed && !opts?.regenerate) return;
    if (!activeProvider || !selectedModel.trim()) {
      setProviderManagerOpen(true);
      return;
    }

    setErrorMsg(null);
    setLastFailedPrompt(null);
    autoScrollRef.current = true;

    let convId = activeConversationId;
    if (!convId) {
      const { conversation } = await api.ai.conversations.create({
        projectId: activeProject?.id,
        title: trimmed.slice(0, 60) || 'New Conversation',
        providerId: activeProvider.id,
        modelName: selectedModel.trim(),
      });
      convId = conversation.id;
      setActiveConversationId(convId);
      queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
    }

    if (opts?.editMessageId) {
      const idx = messages.findIndex((m) => m.id === opts.editMessageId);
      if (idx >= 0) setMessages((prev) => prev.slice(0, idx));
    } else if (opts?.regenerate) {
      setMessages((prev) =>
        prev.length > 0 && prev[prev.length - 1].role === 'assistant'
          ? prev.slice(0, -1)
          : prev,
      );
    }

    const attachments =
      attachActiveFile && activeEditorTab && !activeEditorTab.isBinary
        ? [
            {
              path: activeEditorTab.path,
              label: activeEditorTab.name,
              language: activeEditorTab.language,
              content: activeEditorTab.content.slice(0, 40_000),
            },
          ]
        : undefined;

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setStreamText('');
    setPrompt('');
    setEditingMsgId(null);

    try {
      const agentState = useAgentStore.getState();
      const activeRootId = useBridgeStore.getState().activeRootId;
      agentState.setPhase('inspecting_project');

      await streamAIChat(
        {
          conversationId: convId,
          providerId: activeProvider.id,
          model: selectedModel.trim(),
          message: trimmed || 'Regenerate',
          mode: agentState.mode,
          rootId: activeRootId,
          maxIterations: 8,
          editMessageId: opts?.editMessageId,
          regenerate: opts?.regenerate,
          attachments,
        },
        controller.signal,
        {
          onUserMessage: (msg) => setMessages((prev) => [...prev, msg]),
          onDelta: (delta) => setStreamText((prev) => prev + delta),
          onPhase: (phase) => useAgentStore.getState().setPhase(phase),
          onToolEvent: (record) => useAgentStore.getState().addTimelineEntry(record),
          onStagedChange: (change) => {
            useAgentStore.getState().stageDiff(change);
          },
          onDone: (msg) => {
            if (msg) setMessages((prev) => [...prev, msg]);
            setStreamText('');
            setStreaming(false);
            useAgentStore.getState().setPhase('completed');
            queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
          },
          onError: (_code, message) => {
            setErrorMsg(message);
            setLastFailedPrompt(trimmed);
            setStreaming(false);
            setStreamText('');
            useAgentStore.getState().setPhase('failed');
          },
        },
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorMsg('Connection interrupted during streaming.');
        setLastFailedPrompt(trimmed);
      }
      setStreaming(false);
      setStreamText('');
    } finally {
      abortRef.current = null;
    }
  };

  if (!canUseAI) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-5 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-nexus-border bg-nexus-bg">
          <Sparkles className="h-4 w-4 text-nexus-accent" />
        </div>
        <h3 className="text-xs font-semibold text-nexus-text">AI Chat (BYOK)</h3>
        <p className="mt-1.5 max-w-[240px] text-[11px] leading-relaxed text-nexus-muted">
          Sign in to configure encrypted API keys (OpenAI, Anthropic, Gemini, OpenRouter, Groq, DeepSeek, Ollama, LM Studio) and persist conversations.
        </p>
        <Button size="sm" className="mt-4" onClick={() => setAuthModalOpen(true)}>
          Sign in to Enable AI
        </Button>
      </div>
    );
  }

  if (!providersQuery.isLoading && enabledProviders.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-5 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-nexus-border bg-nexus-bg">
          <KeyRound className="h-4 w-4 text-nexus-accent" />
        </div>
        <h3 className="text-xs font-semibold text-nexus-text">No AI Provider Configured</h3>
        <p className="mt-1.5 max-w-[240px] text-[11px] leading-relaxed text-nexus-muted">
          Connect an AI model to start using your coding agent. Supports local Ollama / LM Studio, OpenAI, Claude, Gemini, OpenRouter, Groq, and DeepSeek.
        </p>
        <Button size="sm" className="mt-4" onClick={() => setProviderManagerOpen(true)}>
          Connect AI Model
        </Button>
      </div>
    );
  }

  const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Conversation bar */}
      <div className="flex items-center gap-1 border-b border-nexus-border-subtle px-2 py-1.5">
        <select
          value={activeConversationId ?? ''}
          onChange={(e) => setActiveConversationId(e.target.value || null)}
          className="h-6 min-w-0 flex-1 rounded border border-nexus-border bg-nexus-bg px-1.5 text-[11px] text-nexus-text"
        >
          {conversations.length === 0 && <option value="">New Conversation</option>}
          {conversations.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          onClick={() => createConversationMutation.mutate()}
          title="New conversation"
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          disabled={!activeConversationId}
          onClick={() => void handleRenameConversation()}
          title="Rename conversation"
        >
          <Pencil className="h-3 w-3" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          disabled={!activeConversationId}
          onClick={() => void handleDeleteConversation()}
          title="Delete conversation"
        >
          <Trash2 className="h-3 w-3 text-red-400" />
        </Button>
      </div>

      {/* Messages area */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
      >
        {messages.length === 0 && !streaming ? (
          <div className="space-y-2 py-4">
            <p className="text-center text-[11px] text-nexus-muted">
              Start a conversation or pick an example prompt:
            </p>
            <div className="space-y-1.5">
              {EXAMPLE_PROMPTS.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setPrompt(ex)}
                  className="block w-full rounded border border-nexus-border bg-nexus-bg px-2.5 py-2 text-left text-[11px] text-nexus-muted transition-colors hover:border-nexus-dim hover:text-nexus-text"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`group rounded border p-2.5 ${
                msg.role === 'user'
                  ? 'border-nexus-accent/30 bg-nexus-accent/10'
                  : 'border-nexus-border bg-nexus-bg'
              }`}
            >
              <div className="mb-1 flex items-center justify-between text-[10px] text-nexus-dim">
                <span className="font-semibold uppercase tracking-wider">
                  {msg.role === 'user' ? 'You' : msg.model || 'Assistant'}
                </span>
                <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(msg.content)}
                    className="rounded p-0.5 hover:bg-nexus-elevated hover:text-nexus-text"
                    title="Copy message"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  {msg.role === 'user' && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrompt(msg.content);
                        setEditingMsgId(msg.id);
                      }}
                      className="rounded p-0.5 hover:bg-nexus-elevated hover:text-nexus-text"
                      title="Edit and resend"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              <MarkdownMessage content={msg.content} />
            </div>
          ))
        )}

        {streaming && (
          <div className="rounded border border-nexus-border bg-nexus-bg p-2.5">
            <div className="mb-1 flex items-center justify-between text-[10px] text-nexus-dim">
              <span className="font-semibold uppercase tracking-wider">
                {selectedModel} • Generating...
              </span>
            </div>
            <MarkdownMessage content={streamText || 'Thinking...'} />
          </div>
        )}

        {errorMsg && (
          <div className="space-y-2 rounded border border-nexus-danger/30 bg-nexus-danger/10 p-2.5 text-[11px] text-red-300">
            <p>{errorMsg}</p>
            {lastFailedPrompt && (
              <Button
                variant="secondary"
                size="sm"
                className="h-6 px-2 text-[10px]"
                onClick={() => void sendMessage(lastFailedPrompt)}
              >
                <RotateCcw className="h-3 w-3" /> Retry
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-nexus-border-subtle p-2.5 space-y-2">
        {/* Provider & model controls */}
        <div className="flex items-center gap-1.5">
          <select
            value={activeProvider?.id ?? ''}
            onChange={(e) => setSelectedProviderId(e.target.value || null)}
            className="h-6 max-w-[120px] rounded border border-nexus-border bg-nexus-bg px-1.5 text-[10px] text-nexus-text"
          >
            {enabledProviders.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            list="nexus-model-options"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            placeholder="Model ID..."
            className="h-6 min-w-0 flex-1 rounded border border-nexus-border bg-nexus-bg px-1.5 font-mono text-[10px] text-nexus-text"
          />
          <datalist id="nexus-model-options">
            {(activeProvider?.models ?? []).map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => setProviderManagerOpen(true)}
            title="Manage AI Providers"
          >
            <KeyRound className="h-3 w-3" />
          </Button>
        </div>

        {/* Capability badge row (only shows verified info) */}
        {activeModelInfo?.capabilities.verified && (
          <div className="flex flex-wrap gap-1">
            {activeModelInfo.capabilities.contextWindow && (
              <Badge tone="neutral">
                {Math.round(activeModelInfo.capabilities.contextWindow / 1000)}k ctx
              </Badge>
            )}
            {activeModelInfo.capabilities.toolCalling && <Badge tone="accent">Tools</Badge>}
            {activeModelInfo.capabilities.vision && <Badge tone="accent">Vision</Badge>}
            {activeModelInfo.capabilities.reasoning && <Badge tone="warn">Reasoning</Badge>}
          </div>
        )}

        {/* Active file context chip */}
        {activeEditorTab && !activeEditorTab.isBinary && (
          <button
            type="button"
            onClick={() => setAttachActiveFile((v) => !v)}
            className={`flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10px] transition-colors ${
              attachActiveFile
                ? 'border-nexus-accent/50 bg-nexus-accent/15 text-nexus-text'
                : 'border-nexus-border bg-nexus-bg text-nexus-dim hover:text-nexus-muted'
            }`}
          >
            <Paperclip className="h-2.5 w-2.5" />
            <span>
              {attachActiveFile ? 'Attached:' : 'Attach'} {activeEditorTab.name}
            </span>
          </button>
        )}

        {editingMsgId && (
          <div className="flex items-center justify-between text-[10px] text-amber-300">
            <span>Editing message (will resend from here)</span>
            <button type="button" onClick={() => setEditingMsgId(null)}>
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-1.5">
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(prompt, editingMsgId ? { editMessageId: editingMsgId } : undefined);
              }
            }}
            placeholder="Ask anything... (Enter to send, Shift+Enter for newline)"
            className="min-h-[54px] flex-1 resize-none rounded border border-nexus-border bg-nexus-bg p-2 text-xs text-nexus-text placeholder:text-nexus-dim focus:outline-none focus:ring-1 focus:ring-nexus-accent"
          />
          {streaming ? (
            <Button
              variant="danger"
              size="icon"
              className="h-8 w-8"
              onClick={stopGeneration}
              title="Stop generation"
            >
              <Square className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <div className="flex flex-col gap-1">
              <Button
                size="icon"
                className="h-8 w-8"
                disabled={!prompt.trim()}
                onClick={() =>
                  void sendMessage(prompt, editingMsgId ? { editMessageId: editingMsgId } : undefined)
                }
                title="Send message"
              >
                <Send className="h-3.5 w-3.5" />
              </Button>
              {lastUserMessage && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-8"
                  onClick={() => void sendMessage(lastUserMessage.content, { regenerate: true })}
                  title="Regenerate last response"
                >
                  <RotateCcw className="h-3 w-3" />
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
