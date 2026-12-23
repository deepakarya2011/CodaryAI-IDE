import { useState, type FormEvent } from 'react';
import {
  AI_PROVIDER_CATALOG,
  type AIProviderSummary,
  type AIProviderType,
} from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { api, ApiClientError } from '@/lib/api';
import { isDesktopApp } from '@/lib/desktop';
import { useAIStore } from '@/stores/aiStore';
import { useAuthStore } from '@/stores/authStore';

export function ProviderManagerModal() {
  const { providerManagerOpen, setProviderManagerOpen, setProviders } = useAIStore();
  const { user, setAuthModalOpen } = useAuthStore();
  const canManageAI = Boolean(user || isDesktopApp());
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState<AIProviderSummary | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const [type, setType] = useState<AIProviderType>('openai');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState('');
  const [defaultModel, setDefaultModel] = useState('');
  const [manualModels, setManualModels] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [isDefault, setIsDefault] = useState(false);

  const [statusMsg, setStatusMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const providersQuery = useQuery({
    queryKey: ['ai-providers'],
    queryFn: async () => {
      const data = await api.ai.providers.list();
      setProviders(data.providers);
      return data.providers;
    },
    enabled: Boolean(canManageAI && providerManagerOpen),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const models = manualModels
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);

      if (editing) {
        return api.ai.providers.update(editing.id, {
          name: name.trim(),
          baseUrl: baseUrl.trim() || null,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          enabled,
          isDefault,
          defaultModel: defaultModel.trim() || null,
          ...(models.length > 0 ? { models } : {}),
        });
      }

      return api.ai.providers.create({
        name: name.trim(),
        type,
        baseUrl: baseUrl.trim() || undefined,
        apiKey: apiKey.trim() || undefined,
        enabled,
        isDefault,
        defaultModel: defaultModel.trim() || undefined,
        models,
      });
    },
    onSuccess: () => {
      setStatusMsg({ tone: 'ok', text: editing ? 'Provider updated.' : 'Provider saved (encrypted).' });
      setApiKey('');
      setFormOpen(false);
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['ai-providers'] });
    },
    onError: (err) => {
      setStatusMsg({
        tone: 'err',
        text: err instanceof ApiClientError ? err.message : 'Failed to save provider.',
      });
    },
  });

  if (!providerManagerOpen) return null;

  const openCreateForm = (selectedType: AIProviderType = 'openai') => {
    const descriptor = AI_PROVIDER_CATALOG.find((c) => c.type === selectedType);
    setEditing(null);
    setType(selectedType);
    setName(descriptor?.label ?? '');
    setBaseUrl(descriptor?.defaultBaseUrl ?? '');
    setApiKey('');
    setDefaultModel('');
    setManualModels('');
    setEnabled(true);
    setIsDefault((providersQuery.data?.length ?? 0) === 0);
    setStatusMsg(null);
    setFormOpen(true);
  };

  const openEditForm = (p: AIProviderSummary) => {
    setEditing(p);
    setType(p.type);
    setName(p.name);
    setBaseUrl(p.baseUrl ?? '');
    setApiKey('');
    setDefaultModel(p.defaultModel ?? '');
    setManualModels(p.models.join(', '));
    setEnabled(p.enabled);
    setIsDefault(p.isDefault);
    setStatusMsg(null);
    setFormOpen(true);
  };

  const handleTest = async (id: string) => {
    setBusyId(id);
    setStatusMsg(null);
    try {
      const res = await api.ai.providers.test(id);
      setStatusMsg({ tone: 'ok', text: `${res.result.message} (${res.result.latencyMs}ms)` });
      queryClient.invalidateQueries({ queryKey: ['ai-providers'] });
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof ApiClientError ? err.message : 'Connection test failed.',
      });
      queryClient.invalidateQueries({ queryKey: ['ai-providers'] });
    } finally {
      setBusyId(null);
    }
  };

  const handleRefreshModels = async (id: string) => {
    setBusyId(id);
    setStatusMsg(null);
    try {
      const res = await api.ai.providers.refreshModels(id);
      setStatusMsg({ tone: 'ok', text: `Discovered ${res.models.length} models.` });
      queryClient.invalidateQueries({ queryKey: ['ai-providers'] });
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof ApiClientError ? err.message : 'Model discovery failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleEnabled = async (p: AIProviderSummary) => {
    setBusyId(p.id);
    try {
      await api.ai.providers.update(p.id, { enabled: !p.enabled });
      queryClient.invalidateQueries({ queryKey: ['ai-providers'] });
    } finally {
      setBusyId(null);
    }
  };

  const handleSetDefault = async (p: AIProviderSummary) => {
    setBusyId(p.id);
    try {
      await api.ai.providers.update(p.id, { isDefault: true });
      queryClient.invalidateQueries({ queryKey: ['ai-providers'] });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (p: AIProviderSummary) => {
    if (!window.confirm(`Delete provider "${p.name}"? Its encrypted API key will be removed.`)) {
      return;
    }
    setBusyId(p.id);
    try {
      await api.ai.providers.remove(p.id);
      setStatusMsg({ tone: 'ok', text: `Deleted ${p.name}.` });
      queryClient.invalidateQueries({ queryKey: ['ai-providers'] });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate();
  };

  const descriptor = AI_PROVIDER_CATALOG.find((c) => c.type === type);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-md border border-nexus-border bg-nexus-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-nexus-border px-4 py-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-nexus-accent" />
            <div>
              <h2 className="text-sm font-semibold text-nexus-text">AI Provider Manager (BYOK)</h2>
              <p className="flex items-center gap-1 text-[10px] text-nexus-muted">
                <ShieldCheck className="h-3 w-3 text-emerald-400" />
                Keys are encrypted server-side with AES-256-GCM and never stored in browser storage.
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={() => setProviderManagerOpen(false)}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
          {!canManageAI ? (
            <div className="space-y-3 rounded border border-nexus-border bg-nexus-bg p-4 text-center">
              <p className="text-xs text-nexus-muted">
                Sign in to securely store encrypted BYOK provider keys and chat history in MongoDB.
              </p>
              <Button
                size="sm"
                onClick={() => {
                  setProviderManagerOpen(false);
                  setAuthModalOpen(true);
                }}
              >
                Sign in / Register
              </Button>
            </div>
          ) : (
            <>
              {statusMsg && (
                <div
                  className={`rounded border px-3 py-2 text-[11px] ${
                    statusMsg.tone === 'ok'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-nexus-danger/30 bg-nexus-danger/10 text-red-300'
                  }`}
                >
                  {statusMsg.text}
                </div>
              )}

              {/* Provider Form */}
              {formOpen ? (
                <form
                  onSubmit={handleSubmit}
                  className="space-y-3 rounded border border-nexus-border bg-nexus-bg p-3.5"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold">
                      {editing ? `Edit ${editing.name}` : 'Add AI Provider'}
                    </h3>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setFormOpen(false);
                        setEditing(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-[11px] text-nexus-muted">Provider Type</span>
                      <select
                        disabled={Boolean(editing)}
                        value={type}
                        onChange={(e) => {
                          const nextType = e.target.value as AIProviderType;
                          setType(nextType);
                          const info = AI_PROVIDER_CATALOG.find((c) => c.type === nextType);
                          if (info && !editing) {
                            setName(info.label);
                            setBaseUrl(info.defaultBaseUrl ?? '');
                          }
                        }}
                        className="h-8 w-full rounded border border-nexus-border bg-nexus-panel px-2 text-xs text-nexus-text disabled:opacity-60"
                      >
                        {AI_PROVIDER_CATALOG.map((c) => (
                          <option key={c.type} value={c.type}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] text-nexus-muted">Display Name</span>
                      <Input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="My OpenAI"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[11px] text-nexus-muted">Base URL</span>
                    <Input
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder={descriptor?.defaultBaseUrl || 'https://api.example.com/v1'}
                      className="font-mono text-[11px]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] text-nexus-muted">
                      API Key{' '}
                      {editing?.hasApiKey
                        ? '(saved — leave blank to keep existing key)'
                        : descriptor?.requiresApiKey
                          ? '(required)'
                          : '(optional for local providers)'}
                    </span>
                    <Input
                      type="password"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={editing?.hasApiKey ? '••••••••••••••••' : 'Paste API key'}
                      className="font-mono text-[11px]"
                      autoComplete="off"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-[11px] text-nexus-muted">Default Model ID (optional)</span>
                      <Input
                        value={defaultModel}
                        onChange={(e) => setDefaultModel(e.target.value)}
                        placeholder="e.g. gpt-4o-mini"
                        className="font-mono text-[11px]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-nexus-muted">Manual Models (comma-separated)</span>
                      <Input
                        value={manualModels}
                        onChange={(e) => setManualModels(e.target.value)}
                        placeholder="model-a, model-b"
                        className="font-mono text-[11px]"
                      />
                    </label>
                  </div>

                  <div className="flex items-center gap-4 text-xs">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => setEnabled(e.target.checked)}
                        className="accent-nexus-accent"
                      />
                      Enabled
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={isDefault}
                        onChange={(e) => setIsDefault(e.target.checked)}
                        className="accent-nexus-accent"
                      />
                      Set as default provider
                    </label>
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={saveMutation.isPending}>
                      {saveMutation.isPending ? 'Saving...' : editing ? 'Update Provider' : 'Save Provider'}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-nexus-muted">
                    {providersQuery.data?.length ?? 0} configured provider(s)
                  </span>
                  <Button size="sm" onClick={() => openCreateForm('openai')}>
                    <Plus className="h-3.5 w-3.5" />
                    Add Provider
                  </Button>
                </div>
              )}

              {/* Saved Providers List */}
              {providersQuery.isError ? (
                <div className="rounded border border-nexus-danger/30 bg-nexus-danger/10 p-3 text-xs text-red-300">
                  MongoDB is disconnected or unreachable. Start MongoDB to manage encrypted providers.
                </div>
              ) : (providersQuery.data?.length ?? 0) === 0 ? (
                <div className="rounded border border-dashed border-nexus-border p-6 text-center text-xs text-nexus-muted">
                  No AI providers configured yet. Add OpenAI, Anthropic, Gemini, OpenRouter, Groq, DeepSeek, Ollama, LM Studio, or any custom OpenAI-compatible endpoint.
                </div>
              ) : (
                <div className="space-y-2">
                  {providersQuery.data!.map((p) => {
                    const busy = busyId === p.id;
                    return (
                      <div
                        key={p.id}
                        className="rounded border border-nexus-border bg-nexus-bg p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-nexus-text">{p.name}</span>
                              <Badge tone="neutral">{p.type}</Badge>
                              {p.isDefault && <Badge tone="accent">Default</Badge>}
                              {!p.enabled && <Badge tone="warn">Disabled</Badge>}
                              {p.lastTestStatus === 'connected' && (
                                <Badge tone="success">
                                  <CheckCircle2 className="h-2.5 w-2.5" /> Connected
                                </Badge>
                              )}
                              {p.lastTestStatus === 'error' && (
                                <Badge tone="danger">
                                  <XCircle className="h-2.5 w-2.5" /> Error
                                </Badge>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-nexus-dim">
                              <span>Key: {p.hasApiKey ? 'Encrypted' : 'None'}</span>
                              <span>•</span>
                              <span>Models: {p.models.length}</span>
                              {p.defaultModel && (
                                <>
                                  <span>•</span>
                                  <span>Default: {p.defaultModel}</span>
                                </>
                              )}
                            </div>
                            {p.lastError && (
                              <p className="mt-1 text-[10px] text-red-300">{p.lastError}</p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            <Button
                              variant="secondary"
                              size="sm"
                              className="h-6 px-2 text-[10px]"
                              disabled={busy}
                              onClick={() => void handleTest(p.id)}
                            >
                              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Test'}
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              className="h-6 px-2 text-[10px]"
                              disabled={busy}
                              onClick={() => void handleRefreshModels(p.id)}
                              title="Discover available models"
                            >
                              <RefreshCw className="h-3 w-3" />
                            </Button>
                            {!p.isDefault && (
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={busy}
                                onClick={() => void handleSetDefault(p)}
                                title="Set as default"
                              >
                                <Star className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-1.5 text-[10px]"
                              disabled={busy}
                              onClick={() => void handleToggleEnabled(p)}
                            >
                              {p.enabled ? 'Disable' : 'Enable'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEditForm(p)}
                              title="Edit provider"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => void handleDelete(p)}
                              title="Delete provider"
                            >
                              <Trash2 className="h-3.5 w-3.5 text-red-400" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
