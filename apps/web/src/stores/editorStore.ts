import { create } from 'zustand';
import { bridgeApi, BridgeClientError } from '@/lib/bridgeClient';
import { detectLanguageFromPath } from '@/lib/language';
import { useBridgeStore } from './bridgeStore';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

export interface EditorTab {
  id: string;
  name: string;
  path: string;
  language: string;
  content: string;
  savedContent: string;
  isDirty: boolean;
  /** Present when backed by a real Local Bridge file on disk */
  rootId?: string;
  diskMtimeMs?: number;
  externalChange?: boolean;
  saveStatus?: SaveStatus;
  errorMessage?: string | null;
  isBinary?: boolean;
}

const WELCOME_SCRATCH_CONTENT = `// Project Nexus — Scratch Buffer
// Manual coding works immediately without any AI provider configured.
// Open the File Explorer (left sidebar) and connect the Local Bridge (127.0.0.1:4001)
// to browse, edit, and save real files directly to your PC.

export interface NexusConfig {
  workspace: string;
  aiOptional: boolean;
  localBridgePort: number;
}

export const defaultConfig: NexusConfig = {
  workspace: 'Default Workspace',
  aiOptional: true,
  localBridgePort: 4001,
};

console.log('Project Nexus ready:', defaultConfig);
`;

export function makeDiskTabId(rootId: string, relPath: string): string {
  return `disk:${rootId}:${relPath}`;
}

interface EditorState {
  tabs: EditorTab[];
  activeTabId: string | null;
  minimap: boolean;
  wordWrap: boolean;
  fontSize: number;
  openTab: (tab: Omit<EditorTab, 'savedContent' | 'isDirty'>) => void;
  openDiskFile: (rootId: string, relPath: string) => Promise<void>;
  reloadTabFromDisk: (id: string) => Promise<void>;
  saveTab: (id: string, options?: { force?: boolean }) => Promise<boolean>;
  dismissExternalChange: (id: string) => void;
  handleExternalFileEvent: (rootId: string, relPath: string, type: string) => Promise<void>;
  updateTabPath: (rootId: string, oldPath: string, newPath: string) => void;
  closeTabsByPathPrefix: (rootId: string, targetPath: string) => void;
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  updateContent: (id: string, content: string) => void;
  markSaved: (id: string) => void;
  toggleMinimap: () => void;
  toggleWordWrap: () => void;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  tabs: [
    {
      id: 'scratch-welcome',
      name: 'scratch.ts',
      path: 'scratch.ts',
      language: 'typescript',
      content: WELCOME_SCRATCH_CONTENT,
      savedContent: WELCOME_SCRATCH_CONTENT,
      isDirty: false,
      saveStatus: 'idle',
    },
  ],
  activeTabId: 'scratch-welcome',
  minimap: true,
  wordWrap: false,
  fontSize: 13,

  openTab: (tab) =>
    set((state) => {
      const existing = state.tabs.find((t) => t.id === tab.id);
      if (existing) {
        return { activeTabId: existing.id };
      }
      return {
        tabs: [
          ...state.tabs,
          { ...tab, savedContent: tab.content, isDirty: false, saveStatus: 'idle' },
        ],
        activeTabId: tab.id,
      };
    }),

  openDiskFile: async (rootId, relPath) => {
    const tabId = makeDiskTabId(rootId, relPath);
    const existing = get().tabs.find((t) => t.id === tabId);
    if (existing) {
      set({ activeTabId: existing.id });
      return;
    }

    const { url, token } = useBridgeStore.getState();
    const file = await bridgeApi.fs.read(url, token, rootId, relPath);

    set((state) => ({
      tabs: [
        ...state.tabs,
        {
          id: tabId,
          name: file.name,
          path: file.path,
          rootId: file.rootId,
          language: detectLanguageFromPath(file.path),
          content: file.content,
          savedContent: file.content,
          isDirty: false,
          diskMtimeMs: file.mtimeMs,
          externalChange: false,
          saveStatus: 'idle',
          errorMessage: file.isBinary ? 'Binary file cannot be edited as UTF-8 text.' : null,
          isBinary: file.isBinary,
        },
      ],
      activeTabId: tabId,
    }));
  },

  reloadTabFromDisk: async (id) => {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab?.rootId) return;

    const { url, token } = useBridgeStore.getState();
    try {
      const file = await bridgeApi.fs.read(url, token, tab.rootId, tab.path);
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? {
                ...t,
                content: file.content,
                savedContent: file.content,
                isDirty: false,
                diskMtimeMs: file.mtimeMs,
                externalChange: false,
                saveStatus: 'idle',
                errorMessage: null,
                isBinary: file.isBinary,
              }
            : t,
        ),
      }));
    } catch (err) {
      const msg = err instanceof BridgeClientError ? err.message : 'Failed to reload file from disk.';
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, saveStatus: 'error', errorMessage: msg } : t,
        ),
      }));
    }
  },

  saveTab: async (id, options = {}) => {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return false;
    if (tab.isBinary) return false;

    // Scratch buffer (non-disk) save
    if (!tab.rootId) {
      get().markSaved(id);
      return true;
    }

    const { url, token } = useBridgeStore.getState();
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id ? { ...t, saveStatus: 'saving', errorMessage: null } : t,
      ),
    }));

    try {
      const result = await bridgeApi.fs.write(
        url,
        token,
        tab.rootId,
        tab.path,
        tab.content,
        options.force ? undefined : tab.diskMtimeMs,
      );
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? {
                ...t,
                savedContent: tab.content,
                isDirty: t.content !== tab.content,
                diskMtimeMs: result.mtimeMs,
                externalChange: false,
                saveStatus: 'saved',
                errorMessage: null,
              }
            : t,
        ),
      }));
      return true;
    } catch (err) {
      if (err instanceof BridgeClientError && err.code === 'FILE_MODIFIED_EXTERNALLY') {
        set((state) => ({
          tabs: state.tabs.map((t) =>
            t.id === id
              ? {
                  ...t,
                  saveStatus: 'conflict',
                  externalChange: true,
                  errorMessage: err.message,
                }
              : t,
          ),
        }));
        return false;
      }

      const msg = err instanceof BridgeClientError ? err.message : 'Failed to save file to disk.';
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, saveStatus: 'error', errorMessage: msg } : t,
        ),
      }));
      return false;
    }
  },

  dismissExternalChange: (id) =>
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id
          ? {
              ...t,
              externalChange: false,
              saveStatus: t.saveStatus === 'conflict' ? 'idle' : t.saveStatus,
              errorMessage: t.saveStatus === 'conflict' ? null : t.errorMessage,
            }
          : t,
      ),
    })),

  handleExternalFileEvent: async (rootId, relPath, type) => {
    const tabId = makeDiskTabId(rootId, relPath);
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab) return;

    if (type === 'unlink') {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === tabId
            ? {
                ...t,
                externalChange: true,
                errorMessage: 'This file was deleted or moved on disk.',
              }
            : t,
        ),
      }));
      return;
    }

    if (type === 'change') {
      // Never silently overwrite unsaved user edits
      if (tab.isDirty) {
        set((state) => ({
          tabs: state.tabs.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  externalChange: true,
                  saveStatus: 'conflict',
                  errorMessage: 'File changed on disk. Reload to discard local edits or save to overwrite.',
                }
              : t,
          ),
        }));
        return;
      }

      // Clean buffer — reload quietly from disk
      await get().reloadTabFromDisk(tabId);
    }
  },

  updateTabPath: (rootId, oldPath, newPath) =>
    set((state) => {
      const oldId = makeDiskTabId(rootId, oldPath);
      const newId = makeDiskTabId(rootId, newPath);
      const newName = newPath.split('/').pop() ?? newPath;
      return {
        tabs: state.tabs.map((tab) =>
          tab.id === oldId
            ? {
                ...tab,
                id: newId,
                name: newName,
                path: newPath,
                language: detectLanguageFromPath(newPath),
              }
            : tab,
        ),
        activeTabId: state.activeTabId === oldId ? newId : state.activeTabId,
      };
    }),

  closeTabsByPathPrefix: (rootId, targetPath) =>
    set((state) => {
      const prefix = `${targetPath}/`;
      const nextTabs = state.tabs.filter(
        (t) => !(t.rootId === rootId && (t.path === targetPath || t.path.startsWith(prefix))),
      );
      const nextActive =
        state.activeTabId && nextTabs.some((t) => t.id === state.activeTabId)
          ? state.activeTabId
          : (nextTabs[nextTabs.length - 1]?.id ?? null);
      return { tabs: nextTabs, activeTabId: nextActive };
    }),

  closeTab: (id) =>
    set((state) => {
      const nextTabs = state.tabs.filter((t) => t.id !== id);
      const nextActive =
        state.activeTabId === id
          ? (nextTabs[nextTabs.length - 1]?.id ?? null)
          : state.activeTabId;
      return { tabs: nextTabs, activeTabId: nextActive };
    }),

  setActiveTab: (id) => set({ activeTabId: id }),

  updateContent: (id, content) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === id
          ? {
              ...tab,
              content,
              isDirty: content !== tab.savedContent,
              saveStatus: tab.saveStatus === 'saved' ? 'idle' : tab.saveStatus,
            }
          : tab,
      ),
    })),

  markSaved: (id) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === id
          ? { ...tab, savedContent: tab.content, isDirty: false, saveStatus: 'saved' }
          : tab,
      ),
    })),

  toggleMinimap: () => set((s) => ({ minimap: !s.minimap })),
  toggleWordWrap: () => set((s) => ({ wordWrap: !s.wordWrap })),
}));
