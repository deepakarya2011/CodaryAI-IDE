import {
  BRIDGE_DEFAULT_URL,
  type BridgeConnectionState,
  type BridgeWorkspaceRootDTO,
  type FileChangeEventDTO,
} from '@nexus/shared';
import type { Socket } from 'socket.io-client';
import { create } from 'zustand';
import {
  bridgeApi,
  BridgeClientError,
  createBridgeSocket,
  type BridgeTerminalExitEvent,
  type BridgeTerminalOutputEvent,
} from '@/lib/bridgeClient';
import { getDesktopApi, isDesktopApp } from '@/lib/desktop';

const URL_STORAGE_KEY = 'nexus.bridge.url';
const TOKEN_STORAGE_KEY = 'nexus.bridge.token';
const AUTOSAVE_STORAGE_KEY = 'nexus.editor.autoSave';
const AUTOSAVE_DELAY_KEY = 'nexus.editor.autoSaveDelayMs';
const LAST_ROOT_PATH_KEY = 'nexus.desktop.lastRootPath';

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors
  }
}

type ChangeSubscriber = (event: FileChangeEventDTO) => void;
const changeSubscribers = new Set<ChangeSubscriber>();

export function subscribeToBridgeFileChanges(listener: ChangeSubscriber): () => void {
  changeSubscribers.add(listener);
  return () => {
    changeSubscribers.delete(listener);
  };
}

type TerminalOutputSubscriber = (event: BridgeTerminalOutputEvent) => void;
const terminalOutputSubscribers = new Set<TerminalOutputSubscriber>();

export function subscribeToTerminalOutput(listener: TerminalOutputSubscriber): () => void {
  terminalOutputSubscribers.add(listener);
  return () => {
    terminalOutputSubscribers.delete(listener);
  };
}

type TerminalExitSubscriber = (event: BridgeTerminalExitEvent) => void;
const terminalExitSubscribers = new Set<TerminalExitSubscriber>();

export function subscribeToTerminalExit(listener: TerminalExitSubscriber): () => void {
  terminalExitSubscribers.add(listener);
  return () => {
    terminalExitSubscribers.delete(listener);
  };
}

let activeSocket: Socket | null = null;

interface BridgeState {
  url: string;
  token: string;
  connectionState: BridgeConnectionState;
  lastError: string | null;
  roots: BridgeWorkspaceRootDTO[];
  activeRootId: string | null;
  autoSave: boolean;
  autoSaveDelayMs: number;
  setUrl: (url: string) => void;
  setToken: (token: string) => void;
  setAutoSave: (enabled: boolean) => void;
  setAutoSaveDelayMs: (delayMs: number) => void;
  setActiveRootId: (rootId: string | null) => void;
  connect: (overrideUrl?: string, overrideToken?: string) => Promise<boolean>;
  disconnect: () => void;
  registerFolder: (folderPath: string, name?: string) => Promise<BridgeWorkspaceRootDTO>;
  unregisterFolder: (rootId: string) => Promise<void>;
  refreshRoots: () => Promise<void>;
}

export const useBridgeStore = create<BridgeState>((set, get) => ({
  url: safeGet(URL_STORAGE_KEY) || import.meta.env.VITE_BRIDGE_URL || BRIDGE_DEFAULT_URL,
  token: safeGet(TOKEN_STORAGE_KEY) || '',
  connectionState: isDesktopApp() ? 'connected' : 'disconnected',
  lastError: null,
  roots: [],
  activeRootId: null,
  autoSave: safeGet(AUTOSAVE_STORAGE_KEY) === 'true',
  autoSaveDelayMs: Number(safeGet(AUTOSAVE_DELAY_KEY) || 1200),

  setUrl: (url) => {
    safeSet(URL_STORAGE_KEY, url);
    set({ url });
  },

  setToken: (token) => {
    safeSet(TOKEN_STORAGE_KEY, token);
    set({ token });
  },

  setAutoSave: (enabled) => {
    safeSet(AUTOSAVE_STORAGE_KEY, String(enabled));
    set({ autoSave: enabled });
  },

  setAutoSaveDelayMs: (delayMs) => {
    const clamped = Math.min(10000, Math.max(300, Math.round(delayMs)));
    safeSet(AUTOSAVE_DELAY_KEY, String(clamped));
    set({ autoSaveDelayMs: clamped });
  },

  setActiveRootId: (rootId) => {
    const prev = get().activeRootId;
    if (activeSocket?.connected) {
      if (prev) activeSocket.emit('root:unsubscribe', prev);
      if (rootId) activeSocket.emit('root:subscribe', rootId);
    }
    set({ activeRootId: rootId });
  },

  connect: async (overrideUrl, overrideToken) => {
    const desktop = getDesktopApi();
    if (desktop) {
      const roots = await desktop.workspace.list();
      set({
        roots,
        activeRootId:
          get().activeRootId && roots.some((r) => r.id === get().activeRootId)
            ? get().activeRootId
            : (roots[0]?.id ?? null),
        connectionState: 'connected',
        lastError: null,
      });
      return true;
    }

    const url = (overrideUrl ?? get().url).trim().replace(/\/+$/, '');
    const token = (overrideToken ?? get().token).trim();

    if (!token) {
      set({
        connectionState: isDesktopApp() ? 'connected' : 'disconnected',
        lastError: 'Enter the Local Bridge pairing token shown in the bridge terminal.',
      });
      return false;
    }

    safeSet(URL_STORAGE_KEY, url);
    safeSet(TOKEN_STORAGE_KEY, token);
    set({ url, token, connectionState: 'reconnecting', lastError: null });

    try {
      await bridgeApi.health(url);
      const { roots } = await bridgeApi.workspaces.list(url, token);

      if (activeSocket) {
        activeSocket.disconnect();
        activeSocket = null;
      }

      const nextRootId =
        get().activeRootId && roots.some((r) => r.id === get().activeRootId)
          ? get().activeRootId
          : (roots[0]?.id ?? null);

      activeSocket = createBridgeSocket(url, token, {
        onConnect: () => {
          set({ connectionState: 'connected', lastError: null });
          const currentRoot = get().activeRootId;
          if (currentRoot) {
            activeSocket?.emit('root:subscribe', currentRoot);
          }
        },
        onDisconnect: () => {
          set({ connectionState: 'disconnected' });
        },
        onReconnecting: () => {
          set({ connectionState: 'reconnecting' });
        },
        onConnectError: (err) => {
          set({ connectionState: 'disconnected', lastError: err.message });
        },
        onFileChange: (event) => {
          for (const listener of changeSubscribers) {
            listener(event);
          }
        },
        onTerminalOutput: (event) => {
          for (const listener of terminalOutputSubscribers) {
            listener(event);
          }
        },
        onTerminalExit: (event) => {
          for (const listener of terminalExitSubscribers) {
            listener(event);
          }
        },
      });

      set({
        roots,
        activeRootId: nextRootId,
        connectionState: 'connected',
        lastError: null,
      });
      return true;
    } catch (err) {
      const msg =
        err instanceof BridgeClientError
          ? err.message
          : 'Failed to connect to Local Bridge.';
      set({ connectionState: 'disconnected', lastError: msg });
      return false;
    }
  },

  disconnect: () => {
    if (activeSocket) {
      activeSocket.disconnect();
      activeSocket = null;
    }
    set({ connectionState: 'disconnected', lastError: null });
  },

  registerFolder: async (folderPath, name) => {
    const { url, token } = get();
    const { root } = await bridgeApi.workspaces.register(url, token, folderPath, name);
    safeSet(LAST_ROOT_PATH_KEY, root.path);
    const { roots } = await bridgeApi.workspaces.list(url, token);
    const prev = get().activeRootId;
    if (activeSocket?.connected) {
      if (prev && prev !== root.id) activeSocket.emit('root:unsubscribe', prev);
      activeSocket.emit('root:subscribe', root.id);
    }
    set({ roots, activeRootId: root.id, lastError: null });
    return root;
  },

  unregisterFolder: async (rootId) => {
    const { url, token } = get();
    await bridgeApi.workspaces.unregister(url, token, rootId);
    const { roots } = await bridgeApi.workspaces.list(url, token);
    if (activeSocket?.connected) {
      activeSocket.emit('root:unsubscribe', rootId);
    }
    const nextActive = get().activeRootId === rootId ? (roots[0]?.id ?? null) : get().activeRootId;
    if (activeSocket?.connected && nextActive) {
      activeSocket.emit('root:subscribe', nextActive);
    }
    set({ roots, activeRootId: nextActive });
  },

  refreshRoots: async () => {
    const { url, token } = get();
    if (!token) return;
    const { roots } = await bridgeApi.workspaces.list(url, token);
    set({
      roots,
      activeRootId:
        get().activeRootId && roots.some((r) => r.id === get().activeRootId)
          ? get().activeRootId
          : (roots[0]?.id ?? null),
    });
  },
}));
