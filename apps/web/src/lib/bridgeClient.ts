import { io, type Socket } from 'socket.io-client';
import { getDesktopApi } from '@/lib/desktop';
import {
  BRIDGE_DEFAULT_URL,
  type BridgeHealthDTO,
  type BridgeWorkspaceRootDTO,
  type FileChangeEventDTO,
  type FileNodeDTO,
  type FileReadResultDTO,
  type FileSearchResultDTO,
  type FileWriteResultDTO,
} from '@nexus/shared';

export class BridgeClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'BridgeClientError';
  }
}

async function bridgeRequest<T>(
  baseUrl: string,
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('x-bridge-token', token);
  }

  let response: Response;
  try {
    response = await fetch(`${normalizedBase}${path}`, { ...init, headers });
  } catch {
    throw new BridgeClientError(
      0,
      'BRIDGE_UNREACHABLE',
      `Cannot reach Local Bridge at ${normalizedBase}. Make sure "npm run dev:bridge" is running.`,
    );
  }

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
    const errObj = (data as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
    throw new BridgeClientError(
      response.status,
      errObj?.code ?? 'BRIDGE_ERROR',
      errObj?.message ?? `Bridge request failed (${response.status}).`,
      errObj?.details,
    );
  }

  return data as T;
}

export const bridgeApi = {
  health: async (baseUrl = BRIDGE_DEFAULT_URL): Promise<BridgeHealthDTO> => {
    const desktop = getDesktopApi();
    if (desktop) {
      const db = await desktop.db.health();
      return {
        status: db.ok ? 'ok' : 'ok',
        phase: 2,
        version: '1.0.0',
        platform: desktop.platform,
        uptimeSeconds: 0,
        authRequired: false,
        maxFileSizeBytes: 5 * 1024 * 1024,
        registeredRootsCount: (await desktop.workspace.list()).length,
        timestamp: new Date().toISOString(),
      };
    }
    return bridgeRequest<BridgeHealthDTO>(baseUrl, '', '/api/health');
  },

  workspaces: {
    list: async (baseUrl: string, token: string) => {
      const desktop = getDesktopApi();
      if (desktop) return { roots: await desktop.workspace.list() };
      return bridgeRequest<{ roots: BridgeWorkspaceRootDTO[] }>(baseUrl, token, '/api/workspaces');
    },
    register: async (baseUrl: string, token: string, folderPath: string, name?: string) => {
      const desktop = getDesktopApi();
      if (desktop) return { root: await desktop.workspace.register(folderPath, name) };
      return bridgeRequest<{ root: BridgeWorkspaceRootDTO }>(baseUrl, token, '/api/workspaces/register', {
        method: 'POST',
        body: JSON.stringify({ path: folderPath, name }),
      });
    },
    unregister: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) return desktop.workspace.unregister(rootId);
      return bridgeRequest<void>(baseUrl, token, `/api/workspaces/${encodeURIComponent(rootId)}`, {
        method: 'DELETE',
      });
    },
  },

  fs: {
    list: async (baseUrl: string, token: string, rootId: string, path = '', depth = 1) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const entries = (await desktop.fs.list(rootId, path, depth)) as FileNodeDTO[];
        return { rootId, path, entries };
      }
      const sp = new URLSearchParams({ rootId, path, depth: String(depth) });
      return bridgeRequest<{ rootId: string; path: string; entries: FileNodeDTO[] }>(
        baseUrl,
        token,
        `/api/fs/list?${sp.toString()}`,
      );
    },
    read: async (baseUrl: string, token: string, rootId: string, path: string) => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.fs.read(rootId, path)) as FileReadResultDTO;
      const sp = new URLSearchParams({ rootId, path });
      return bridgeRequest<FileReadResultDTO>(baseUrl, token, `/api/fs/read?${sp.toString()}`);
    },
    write: async (
      baseUrl: string,
      token: string,
      rootId: string,
      path: string,
      content: string,
      expectedMtimeMs?: number,
    ) => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.fs.write(rootId, path, content, expectedMtimeMs)) as FileWriteResultDTO;
      return bridgeRequest<FileWriteResultDTO>(baseUrl, token, '/api/fs/write', {
        method: 'POST',
        body: JSON.stringify({ rootId, path, content, expectedMtimeMs }),
      });
    },
    createFile: async (baseUrl: string, token: string, rootId: string, path: string, content = '') => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.fs.createFile(rootId, path, content)) as FileWriteResultDTO;
      return bridgeRequest<FileWriteResultDTO>(baseUrl, token, '/api/fs/create-file', {
        method: 'POST',
        body: JSON.stringify({ rootId, path, content }),
      });
    },
    createDir: async (baseUrl: string, token: string, rootId: string, path: string) => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.fs.createDir(rootId, path)) as { rootId: string; path: string };
      return bridgeRequest<{ rootId: string; path: string }>(baseUrl, token, '/api/fs/create-dir', {
        method: 'POST',
        body: JSON.stringify({ rootId, path }),
      });
    },
    rename: async (baseUrl: string, token: string, rootId: string, oldPath: string, newPath: string) => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.fs.rename(rootId, oldPath, newPath)) as { rootId: string; oldPath: string; newPath: string };
      return bridgeRequest<{ rootId: string; oldPath: string; newPath: string }>(
        baseUrl,
        token,
        '/api/fs/rename',
        {
          method: 'POST',
          body: JSON.stringify({ rootId, oldPath, newPath }),
        },
      );
    },
    delete: async (baseUrl: string, token: string, rootId: string, path: string, recursive = false) => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.fs.delete(rootId, path, recursive)) as { rootId: string; path: string };
      return bridgeRequest<{ rootId: string; path: string }>(baseUrl, token, '/api/fs/delete', {
        method: 'POST',
        body: JSON.stringify({ rootId, path, recursive }),
      });
    },
    copy: async (baseUrl: string, token: string, rootId: string, sourcePath: string, destPath: string) => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.fs.copy(rootId, sourcePath, destPath)) as { rootId: string; sourcePath: string; destPath: string };
      return bridgeRequest<{ rootId: string; sourcePath: string; destPath: string }>(
        baseUrl,
        token,
        '/api/fs/copy',
        {
          method: 'POST',
          body: JSON.stringify({ rootId, sourcePath, destPath }),
        },
      );
    },
    move: async (baseUrl: string, token: string, rootId: string, sourcePath: string, destPath: string) => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.fs.move(rootId, sourcePath, destPath)) as { rootId: string; sourcePath: string; destPath: string };
      return bridgeRequest<{ rootId: string; sourcePath: string; destPath: string }>(
        baseUrl,
        token,
        '/api/fs/move',
        {
          method: 'POST',
          body: JSON.stringify({ rootId, sourcePath, destPath }),
        },
      );
    },
    search: async (baseUrl: string, token: string, rootId: string, query: string, limit = 50) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const results = (await desktop.fs.search(rootId, query, limit)) as FileSearchResultDTO[];
        return { rootId, query, results };
      }
      const sp = new URLSearchParams({ rootId, query, limit: String(limit) });
      return bridgeRequest<{ rootId: string; query: string; results: FileSearchResultDTO[] }>(
        baseUrl,
        token,
        `/api/fs/search?${sp.toString()}`,
      );
    },
  },

  terminal: {
    sessions: async (baseUrl: string, token: string, rootId?: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const sessions = (await desktop.terminal.sessions(rootId)) as Array<{
          sessionId: string;
          rootId: string;
          command: string;
          cwd: string;
          status: string;
          exitCode: number | null;
        }>;
        return { sessions };
      }
      return bridgeRequest<{ sessions: Array<{ sessionId: string; rootId: string; command: string; cwd: string; status: string; exitCode: number | null }> }>(
        baseUrl,
        token,
        `/api/terminal/sessions${rootId ? `?rootId=${encodeURIComponent(rootId)}` : ''}`,
      );
    },
    run: async (
      baseUrl: string,
      token: string,
      body: { rootId: string; command: string; cwd?: string; shell?: 'powershell' | 'cmd' | 'bash' | 'sh'; timeoutMs?: number; approved: boolean },
    ) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const session = (await desktop.terminal.run(body)) as {
          sessionId: string;
          rootId: string;
          command: string;
          cwd: string;
          status: string;
          exitCode: number | null;
        };
        return { session };
      }
      return bridgeRequest<{ session: { sessionId: string; rootId: string; command: string; cwd: string; status: string; exitCode: number | null } }>(
        baseUrl,
        token,
        '/api/terminal/run',
        { method: 'POST', body: JSON.stringify(body) },
      );
    },
    output: async (baseUrl: string, token: string, sessionId: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        return (await desktop.terminal.output(sessionId)) as {
          session: { sessionId: string; status: string; exitCode: number | null };
          output: string;
        };
      }
      return bridgeRequest<{ session: { sessionId: string; status: string; exitCode: number | null }; output: string }>(
        baseUrl,
        token,
        `/api/terminal/${encodeURIComponent(sessionId)}/output`,
      );
    },
    stop: async (baseUrl: string, token: string, sessionId: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const session = (await desktop.terminal.stop(sessionId)) as { sessionId: string; status: string };
        return { session };
      }
      return bridgeRequest<{ session: { sessionId: string; status: string } }>(
        baseUrl,
        token,
        `/api/terminal/${encodeURIComponent(sessionId)}/stop`,
        { method: 'POST' },
      );
    },
  },

  git: {
    status: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        return (await desktop.git.status(rootId)) as {
          isRepo: boolean;
          branch: string;
          ahead: number;
          behind: number;
          files: Array<{
            path: string;
            indexStatus: string;
            worktreeStatus: string;
            category: 'staged' | 'modified' | 'untracked' | 'deleted' | 'renamed' | 'conflicted';
          }>;
          stagedCount: number;
          unstagedCount: number;
          untrackedCount: number;
          conflictedCount: number;
        };
      }
      return bridgeRequest<{
        isRepo: boolean;
        branch: string;
        ahead: number;
        behind: number;
        files: Array<{
          path: string;
          indexStatus: string;
          worktreeStatus: string;
          category: 'staged' | 'modified' | 'untracked' | 'deleted' | 'renamed' | 'conflicted';
        }>;
        stagedCount: number;
        unstagedCount: number;
        untrackedCount: number;
        conflictedCount: number;
      }>(baseUrl, token, `/api/git/status?rootId=${encodeURIComponent(rootId)}`);
    },
    init: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.git.init(rootId)) as { initialized: true };
      return bridgeRequest<{ initialized: true }>(baseUrl, token, '/api/git/init', {
        method: 'POST',
        body: JSON.stringify({ rootId }),
      });
    },
    branches: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const branches = (await desktop.git.branches(rootId)) as Array<{ name: string; current: boolean; upstream?: string }>;
        return { branches };
      }
      return bridgeRequest<{ branches: Array<{ name: string; current: boolean; upstream?: string }> }>(
        baseUrl,
        token,
        `/api/git/branches?rootId=${encodeURIComponent(rootId)}`,
      );
    },
    createBranch: async (baseUrl: string, token: string, rootId: string, name: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        await desktop.git.createBranch(rootId, name, true);
        return { ok: true as const };
      }
      return bridgeRequest<{ ok: true }>(baseUrl, token, '/api/git/branch/create', {
        method: 'POST',
        body: JSON.stringify({ rootId, name, checkout: true }),
      });
    },
    switchBranch: async (baseUrl: string, token: string, rootId: string, name: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        await desktop.git.switchBranch(rootId, name);
        return { ok: true as const };
      }
      return bridgeRequest<{ ok: true }>(baseUrl, token, '/api/git/branch/switch', {
        method: 'POST',
        body: JSON.stringify({ rootId, name }),
      });
    },
    stage: async (baseUrl: string, token: string, rootId: string, paths?: string[], all = false) => {
      const desktop = getDesktopApi();
      if (desktop) {
        await desktop.git.stage(rootId, paths, all);
        return { ok: true as const };
      }
      return bridgeRequest<{ ok: true }>(baseUrl, token, '/api/git/stage', {
        method: 'POST',
        body: JSON.stringify({ rootId, paths, all }),
      });
    },
    unstage: async (baseUrl: string, token: string, rootId: string, paths?: string[], all = false) => {
      const desktop = getDesktopApi();
      if (desktop) {
        await desktop.git.unstage(rootId, paths, all);
        return { ok: true as const };
      }
      return bridgeRequest<{ ok: true }>(baseUrl, token, '/api/git/unstage', {
        method: 'POST',
        body: JSON.stringify({ rootId, paths, all }),
      });
    },
    commit: async (baseUrl: string, token: string, rootId: string, message: string) => {
      const desktop = getDesktopApi();
      if (desktop) return (await desktop.git.commit(rootId, message)) as { hash: string };
      return bridgeRequest<{ hash: string }>(baseUrl, token, '/api/git/commit', {
        method: 'POST',
        body: JSON.stringify({ rootId, message }),
      });
    },
    log: async (baseUrl: string, token: string, rootId: string, limit = 15) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const commits = (await desktop.git.log(rootId, limit)) as Array<{
          hash: string;
          shortHash: string;
          author: string;
          date: string;
          message: string;
        }>;
        return { commits };
      }
      return bridgeRequest<{ commits: Array<{ hash: string; shortHash: string; author: string; date: string; message: string }> }>(
        baseUrl,
        token,
        `/api/git/log?rootId=${encodeURIComponent(rootId)}&limit=${limit}`,
      );
    },
    diff: async (baseUrl: string, token: string, rootId: string, path?: string, staged = false) => {
      const desktop = getDesktopApi();
      if (desktop) return { diff: (await desktop.git.diff(rootId, path, staged)) as string };
      const sp = new URLSearchParams({ rootId, staged: String(staged) });
      if (path) sp.set('path', path);
      return bridgeRequest<{ diff: string }>(baseUrl, token, `/api/git/diff?${sp.toString()}`);
    },
    pull: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) return { output: (await desktop.git.pull(rootId)) as string };
      return bridgeRequest<{ output: string }>(baseUrl, token, '/api/git/pull', {
        method: 'POST',
        body: JSON.stringify({ rootId }),
      });
    },
    push: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) return { output: (await desktop.git.push(rootId, false, false)) as string };
      return bridgeRequest<{ output: string }>(baseUrl, token, '/api/git/push', {
        method: 'POST',
        body: JSON.stringify({ rootId }),
      });
    },
    stash: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) return { output: (await desktop.git.stash(rootId)) as string };
      return bridgeRequest<{ output: string }>(baseUrl, token, '/api/git/stash', {
        method: 'POST',
        body: JSON.stringify({ rootId }),
      });
    },
    applyStash: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) return { output: (await desktop.git.applyStash(rootId)) as string };
      return bridgeRequest<{ output: string }>(baseUrl, token, '/api/git/stash/apply', {
        method: 'POST',
        body: JSON.stringify({ rootId }),
      });
    },
  },

  preview: {
    detect: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        return (await desktop.preview.detect(rootId)) as {
          projectType: string;
          packageManager: string;
          scripts: Record<string, string>;
          suggestedCommand: string;
        };
      }
      return bridgeRequest<{
        projectType: string;
        packageManager: string;
        scripts: Record<string, string>;
        suggestedCommand: string;
      }>(baseUrl, token, `/api/preview/detect?rootId=${encodeURIComponent(rootId)}`);
    },
    status: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const server = (await desktop.preview.status(rootId)) as {
          rootId: string;
          command: string;
          status: 'starting' | 'running' | 'stopped' | 'error';
          detectedUrl: string | null;
          detectedPort: number | null;
          logs: string[];
          error?: string;
        } | null;
        return { server };
      }
      return bridgeRequest<{
        server: {
          rootId: string;
          command: string;
          status: 'starting' | 'running' | 'stopped' | 'error';
          detectedUrl: string | null;
          detectedPort: number | null;
          logs: string[];
          error?: string;
        } | null;
      }>(baseUrl, token, `/api/preview/status?rootId=${encodeURIComponent(rootId)}`);
    },
    start: async (baseUrl: string, token: string, rootId: string, command?: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const server = (await desktop.preview.start(rootId, command)) as {
          rootId: string;
          command: string;
          status: 'starting' | 'running' | 'stopped' | 'error';
          detectedUrl: string | null;
          detectedPort: number | null;
          logs: string[];
          error?: string;
        };
        return { server };
      }
      return bridgeRequest<{
        server: {
          rootId: string;
          command: string;
          status: 'starting' | 'running' | 'stopped' | 'error';
          detectedUrl: string | null;
          detectedPort: number | null;
          logs: string[];
          error?: string;
        };
      }>(baseUrl, token, '/api/preview/start', {
        method: 'POST',
        body: JSON.stringify({ rootId, command }),
      });
    },
    stop: async (baseUrl: string, token: string, rootId: string) => {
      const desktop = getDesktopApi();
      if (desktop) return { server: await desktop.preview.stop(rootId) };
      return bridgeRequest<{ server: unknown }>(baseUrl, token, '/api/preview/stop', {
        method: 'POST',
        body: JSON.stringify({ rootId }),
      });
    },
    restart: async (baseUrl: string, token: string, rootId: string, command?: string) => {
      const desktop = getDesktopApi();
      if (desktop) {
        const server = (await desktop.preview.restart(rootId, command)) as {
          rootId: string;
          command: string;
          status: 'starting' | 'running' | 'stopped' | 'error';
          detectedUrl: string | null;
          detectedPort: number | null;
          logs: string[];
          error?: string;
        };
        return { server };
      }
      return bridgeRequest<{
        server: {
          rootId: string;
          command: string;
          status: 'starting' | 'running' | 'stopped' | 'error';
          detectedUrl: string | null;
          detectedPort: number | null;
          logs: string[];
          error?: string;
        };
      }>(baseUrl, token, '/api/preview/restart', {
        method: 'POST',
        body: JSON.stringify({ rootId, command }),
      });
    },
  },
};

export interface BridgeTerminalOutputEvent {
  sessionId: string;
  rootId: string;
  stream: 'stdout' | 'stderr';
  chunk: string;
  timestamp: string;
}

export interface BridgeTerminalExitEvent {
  sessionId: string;
  rootId: string;
  exitCode: number | null;
  status: string;
  timestamp: string;
}

export interface BridgeSocketHandlers {
  onConnect: () => void;
  onDisconnect: () => void;
  onReconnecting: () => void;
  onConnectError: (err: Error) => void;
  onFileChange: (event: FileChangeEventDTO) => void;
  onTerminalOutput?: (event: BridgeTerminalOutputEvent) => void;
  onTerminalExit?: (event: BridgeTerminalExitEvent) => void;
}

export function createBridgeSocket(
  baseUrl: string,
  token: string,
  handlers: BridgeSocketHandlers,
): Socket {
  const socket = io(baseUrl.replace(/\/+$/, ''), {
    auth: { token },
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  socket.on('connect', handlers.onConnect);
  socket.on('disconnect', handlers.onDisconnect);
  socket.io.on('reconnect_attempt', handlers.onReconnecting);
  socket.on('connect_error', handlers.onConnectError);
  socket.on('fs:change', handlers.onFileChange);
  if (handlers.onTerminalOutput) {
    socket.on('terminal:output', handlers.onTerminalOutput);
  }
  if (handlers.onTerminalExit) {
    socket.on('terminal:exit', handlers.onTerminalExit);
  }

  return socket;
}
