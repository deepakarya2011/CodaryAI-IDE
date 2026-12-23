import { AI_PROVIDER_CATALOG } from '@nexus/shared';
import { getDesktopApi } from '@/lib/desktop';
import type {
  AIModelInfo,
  AIProviderDescriptor,
  AIProviderSummary,
  AuthResponse,
  ChatMessageDTO,
  ChatStreamRequestInput,
  ConversationDTO,
  CreateAIProviderInput,
  CreateConversationInput,
  CreateProjectInput,
  CreateWorkspaceInput,
  LoginInput,
  ProjectDTO,
  ProjectTemplateInfo,
  RegisterInput,
  ServiceHealth,
  UpdateAIProviderInput,
  UpdateConversationInput,
  UpdateWorkspaceInput,
  UserProfile,
  WorkspaceDTO,
} from '@nexus/shared';

const TOKEN_STORAGE_KEY = 'nexus.auth.token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(path, { ...init, headers });
  if (response.status === 204) {
    return undefined as T;
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    data = undefined;
  }

  if (!response.ok) {
    const errPayload = (data as { error?: { code?: string; message?: string } } | undefined)?.error;
    throw new ApiClientError(
      response.status,
      errPayload?.code ?? 'REQUEST_FAILED',
      errPayload?.message ?? `Request failed (${response.status})`,
    );
  }

  return data as T;
}

export const api = {
  health: () => request<ServiceHealth>('/api/health'),

  auth: {
    register: (body: RegisterInput) =>
      request<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    login: (body: LoginInput) =>
      request<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    me: () => request<{ user: UserProfile }>('/api/auth/me'),
  },

  workspaces: {
    list: () => request<{ workspaces: WorkspaceDTO[] }>('/api/workspaces'),
    create: (body: CreateWorkspaceInput) =>
      request<{ workspace: WorkspaceDTO }>('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (id: string, body: UpdateWorkspaceInput) =>
      request<{ workspace: WorkspaceDTO }>(`/api/workspaces/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<void>(`/api/workspaces/${id}`, { method: 'DELETE' }),
  },

  projects: {
    templates: () => request<{ templates: ProjectTemplateInfo[] }>('/api/projects/templates'),
    list: (params?: { workspaceId?: string; search?: string }) => {
      const sp = new URLSearchParams();
      if (params?.workspaceId) sp.set('workspaceId', params.workspaceId);
      if (params?.search) sp.set('search', params.search);
      const query = sp.toString();
      return request<{ projects: ProjectDTO[] }>(`/api/projects${query ? `?${query}` : ''}`);
    },
    create: (body: CreateProjectInput) =>
      request<{ project: ProjectDTO }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    remove: (id: string) =>
      request<void>(`/api/projects/${id}`, { method: 'DELETE' }),
  },

  ai: {
    catalog: async () => {
      if (getDesktopApi()) return { catalog: AI_PROVIDER_CATALOG };
      return request<{ catalog: AIProviderDescriptor[] }>('/api/ai/providers/catalog');
    },

    providers: {
      list: async () => {
        const desktop = getDesktopApi();
        if (desktop) return { providers: (await desktop.db.listProviders()) as AIProviderSummary[] };
        return request<{ providers: AIProviderSummary[] }>('/api/ai/providers');
      },
      create: async (body: CreateAIProviderInput) => {
        const desktop = getDesktopApi();
        if (desktop) return { provider: (await desktop.db.saveProvider(body)) as AIProviderSummary };
        return request<{ provider: AIProviderSummary }>('/api/ai/providers', {
          method: 'POST',
          body: JSON.stringify(body),
        });
      },
      update: async (id: string, body: UpdateAIProviderInput) => {
        const desktop = getDesktopApi();
        if (desktop) {
          const list = (await desktop.db.listProviders()) as AIProviderSummary[];
          const existing = list.find((p) => p.id === id);
          if (!existing) throw new ApiClientError(404, 'NOT_FOUND', 'Provider not found.');
          const provider = (await desktop.db.saveProvider({
            id,
            name: body.name ?? existing.name,
            type: existing.type,
            baseUrl: body.baseUrl !== undefined ? body.baseUrl : existing.baseUrl,
            apiKey: body.apiKey,
            enabled: body.enabled ?? existing.enabled,
            isDefault: body.isDefault ?? existing.isDefault,
            defaultModel: body.defaultModel !== undefined ? body.defaultModel : existing.defaultModel,
            models: body.models ?? existing.models,
          })) as AIProviderSummary;
          return { provider };
        }
        return request<{ provider: AIProviderSummary }>(`/api/ai/providers/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      },
      remove: async (id: string) => {
        const desktop = getDesktopApi();
        if (desktop) return desktop.db.deleteProvider(id);
        return request<void>(`/api/ai/providers/${id}`, { method: 'DELETE' });
      },
      test: async (id: string) => {
        const desktop = getDesktopApi();
        if (desktop) {
          return (await desktop.ai.testProvider(id)) as {
            result: { ok: boolean; latencyMs: number; modelCount?: number; message: string };
            provider: AIProviderSummary;
          };
        }
        return request<{
          result: { ok: boolean; latencyMs: number; modelCount?: number; message: string };
          provider: AIProviderSummary;
        }>(`/api/ai/providers/${id}/test`, { method: 'POST' });
      },
      refreshModels: async (id: string) => {
        const desktop = getDesktopApi();
        if (desktop) {
          return (await desktop.ai.refreshModels(id)) as {
            models: AIModelInfo[];
            provider: AIProviderSummary;
          };
        }
        return request<{ models: AIModelInfo[]; provider: AIProviderSummary }>(
          `/api/ai/providers/${id}/models/refresh`,
          { method: 'POST' },
        );
      },
    },

    conversations: {
      list: async (projectId?: string) => {
        const desktop = getDesktopApi();
        if (desktop) return { conversations: (await desktop.db.listConversations(projectId)) as ConversationDTO[] };
        return request<{ conversations: ConversationDTO[] }>(
          `/api/ai/conversations${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`,
        );
      },
      create: async (body: CreateConversationInput) => {
        const desktop = getDesktopApi();
        if (desktop) {
          const conversation = (await desktop.db.createConversation(
            body.title ?? 'New Conversation',
            body.projectId ?? null,
            body.providerId ?? null,
            body.modelName ?? null,
          )) as ConversationDTO;
          return { conversation };
        }
        return request<{ conversation: ConversationDTO }>('/api/ai/conversations', {
          method: 'POST',
          body: JSON.stringify(body),
        });
      },
      update: async (id: string, body: UpdateConversationInput) => {
        const desktop = getDesktopApi();
        if (desktop) {
          const conversation = (await desktop.db.updateConversation(id, body)) as ConversationDTO;
          return { conversation };
        }
        return request<{ conversation: ConversationDTO }>(`/api/ai/conversations/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      },
      remove: async (id: string) => {
        const desktop = getDesktopApi();
        if (desktop) return desktop.db.deleteConversation(id);
        return request<void>(`/api/ai/conversations/${id}`, { method: 'DELETE' });
      },
      messages: async (id: string) => {
        const desktop = getDesktopApi();
        if (desktop) return { messages: (await desktop.db.listMessages(id)) as ChatMessageDTO[] };
        return request<{ messages: ChatMessageDTO[] }>(`/api/ai/conversations/${id}/messages`);
      },
    },
  },
};

export interface StreamHandlers {
  onUserMessage?: (msg: ChatMessageDTO) => void;
  onDelta: (text: string) => void;
  onDone: (msg: ChatMessageDTO | null, aborted: boolean) => void;
  onError: (code: string, message: string) => void;
  onPhase?: (phase: string) => void;
  onToolEvent?: (record: { id: string; toolName: string; status: 'running' | 'succeeded' | 'failed'; summary: string }) => void;
  onStagedChange?: (change: {
    rootId: string;
    path: string;
    action: 'create' | 'edit' | 'delete';
    originalContent: string;
    proposedContent: string;
    baseMtimeMs?: number;
  }) => void;
}

export async function streamAIChat(
  body: ChatStreamRequestInput & { mode?: 'ask' | 'plan' | 'agent'; rootId?: string | null; maxIterations?: number },
  signal: AbortSignal,
  handlers: StreamHandlers,
): Promise<void> {
  const desktop = getDesktopApi();
  if (desktop) {
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const off = desktop.on('ai:stream', (raw) => {
      const payload = raw as {
        requestId: string;
        event: 'user_message' | 'delta' | 'done' | 'error' | 'phase' | 'tool_call' | 'tool_result' | 'staged_change';
        message?: ChatMessageDTO | null;
        text?: string;
        aborted?: boolean;
        code?: string;
        phase?: string;
        record?: { id: string; toolName: string; status: 'running' | 'succeeded' | 'failed'; summary: string };
        change?: {
          rootId: string;
          path: string;
          action: 'create' | 'edit' | 'delete';
          originalContent: string;
          proposedContent: string;
          baseMtimeMs?: number;
        };
      };
      if (payload.requestId !== requestId) return;
      if (payload.event === 'user_message' && payload.message) {
        handlers.onUserMessage?.(payload.message);
      } else if (payload.event === 'delta' && typeof payload.text === 'string') {
        handlers.onDelta(payload.text);
      } else if (payload.event === 'phase' && payload.phase) {
        handlers.onPhase?.(payload.phase);
      } else if ((payload.event === 'tool_call' || payload.event === 'tool_result') && payload.record) {
        handlers.onToolEvent?.(payload.record);
      } else if (payload.event === 'staged_change' && payload.change) {
        handlers.onStagedChange?.(payload.change);
      } else if (payload.event === 'done') {
        off();
        handlers.onDone(payload.message ?? null, Boolean(payload.aborted));
      } else if (payload.event === 'error') {
        off();
        handlers.onError(payload.code ?? 'STREAM_ERROR', String((raw as { message?: string }).message ?? 'Streaming error.'));
      }
    });

    const onAbort = () => {
      void desktop.ai.abortStream(requestId);
    };
    signal.addEventListener('abort', onAbort, { once: true });

    try {
      await desktop.ai.streamChat({ requestId, ...body });
    } finally {
      signal.removeEventListener('abort', onAbort);
      off();
    }
    return;
  }

  const token = getStoredToken();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch('/api/ai/chat/stream', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let code = 'STREAM_FAILED';
    try {
      const errData = await response.json();
      code = errData?.error?.code ?? code;
      message = errData?.error?.message ?? message;
    } catch {
      // ignore
    }
    handlers.onError(code, message);
    return;
  }

  if (!response.body) {
    handlers.onError('EMPTY_STREAM', 'Server returned an empty response stream.');
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = 'message';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
          currentEvent = 'message';
          continue;
        }
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const raw = line.slice(5).trim();
          if (!raw) continue;
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(raw);
          } catch {
            continue;
          }

          if (currentEvent === 'user_message') {
            handlers.onUserMessage?.(payload as unknown as ChatMessageDTO);
          } else if (currentEvent === 'delta' && typeof payload.text === 'string') {
            handlers.onDelta(payload.text);
          } else if (currentEvent === 'done') {
            handlers.onDone(
              (payload.message as ChatMessageDTO | null) ?? null,
              Boolean(payload.aborted),
            );
          } else if (currentEvent === 'error') {
            handlers.onError(
              String(payload.code ?? 'STREAM_ERROR'),
              String(payload.message ?? 'Streaming error.'),
            );
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
