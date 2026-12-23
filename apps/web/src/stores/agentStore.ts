import { create } from 'zustand';
import { bridgeApi, BridgeClientError } from '@/lib/bridgeClient';
import { useBridgeStore } from './bridgeStore';

export type AgentMode = 'ask' | 'plan' | 'agent';

export interface StagedDiff {
  id: string;
  rootId: string;
  path: string;
  action: 'create' | 'edit' | 'delete';
  originalContent: string;
  proposedContent: string;
  baseMtimeMs?: number;
  status: 'pending' | 'accepted' | 'rejected' | 'conflict';
  error?: string;
}

export interface CheckpointEntry {
  id: string;
  rootId: string;
  label: string;
  createdAt: string;
  files: Array<{ path: string; existed: boolean; content: string }>;
}

export interface TimelineEntry {
  id: string;
  toolName: string;
  status: 'pending_approval' | 'running' | 'succeeded' | 'failed' | 'rejected' | 'blocked';
  summary: string;
  timestamp: string;
}

interface AgentStoreState {
  mode: AgentMode;
  phase: string;
  diffModalOpen: boolean;
  stagedDiffs: StagedDiff[];
  activeDiffId: string | null;
  checkpoints: CheckpointEntry[];
  timeline: TimelineEntry[];
  terminalOutput: string;
  activeTerminalSessionId: string | null;
  terminalRunning: boolean;

  setMode: (mode: AgentMode) => void;
  setPhase: (phase: string) => void;
  setDiffModalOpen: (open: boolean) => void;
  setActiveDiffId: (id: string | null) => void;
  stageDiff: (diff: Omit<StagedDiff, 'id' | 'status'>) => void;
  acceptDiff: (id: string) => Promise<void>;
  rejectDiff: (id: string) => void;
  acceptAllDiffs: () => Promise<void>;
  rejectAllDiffs: () => void;
  restoreCheckpoint: (checkpointId: string) => Promise<void>;
  addTimelineEntry: (entry: Omit<TimelineEntry, 'timestamp'>) => void;
  clearTimeline: () => void;
  appendTerminalOutput: (chunk: string) => void;
  clearTerminalOutput: () => void;
  setActiveTerminalSession: (sessionId: string | null, running: boolean) => void;
}

export const useAgentStore = create<AgentStoreState>((set, get) => ({
  mode: 'agent',
  phase: 'idle',
  diffModalOpen: false,
  stagedDiffs: [],
  activeDiffId: null,
  checkpoints: [],
  timeline: [],
  terminalOutput: '',
  activeTerminalSessionId: null,
  terminalRunning: false,

  setMode: (mode) => set({ mode }),
  setPhase: (phase) => set({ phase }),
  setDiffModalOpen: (open) => set({ diffModalOpen: open }),
  setActiveDiffId: (id) => set({ activeDiffId: id }),

  stageDiff: (diff) => {
    const id = `diff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const next: StagedDiff = { ...diff, id, status: 'pending' };
    set((s) => ({
      stagedDiffs: [...s.stagedDiffs, next],
      activeDiffId: s.activeDiffId ?? id,
    }));
  },

  acceptDiff: async (id) => {
    const target = get().stagedDiffs.find((d) => d.id === id);
    if (!target || target.status !== 'pending') return;

    const { url, token } = useBridgeStore.getState();

    // Save checkpoint before applying change
    let existed = target.action !== 'create';
    let snapshotContent = target.originalContent;
    if (existed) {
      try {
        const current = await bridgeApi.fs.read(url, token, target.rootId, target.path);
        snapshotContent = current.content;
      } catch {
        existed = false;
      }
    }

    const checkpoint: CheckpointEntry = {
      id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      rootId: target.rootId,
      label: `Before ${target.action} ${target.path}`,
      createdAt: new Date().toISOString(),
      files: [{ path: target.path, existed, content: snapshotContent }],
    };

    try {
      if (target.action === 'delete') {
        await bridgeApi.fs.delete(url, token, target.rootId, target.path, false);
      } else {
        await bridgeApi.fs.write(
          url,
          token,
          target.rootId,
          target.path,
          target.proposedContent,
          target.action === 'edit' ? target.baseMtimeMs : undefined,
        );
      }

      set((s) => ({
        checkpoints: [checkpoint, ...s.checkpoints].slice(0, 30),
        stagedDiffs: s.stagedDiffs.map((d) =>
          d.id === id ? { ...d, status: 'accepted', error: undefined } : d,
        ),
      }));
    } catch (err) {
      const isConflict =
        err instanceof BridgeClientError && err.code === 'FILE_MODIFIED_EXTERNALLY';
      set((s) => ({
        stagedDiffs: s.stagedDiffs.map((d) =>
          d.id === id
            ? {
                ...d,
                status: isConflict ? 'conflict' : 'pending',
                error: err instanceof BridgeClientError ? err.message : 'Failed to apply diff.',
              }
            : d,
        ),
      }));
    }
  },

  rejectDiff: (id) =>
    set((s) => ({
      stagedDiffs: s.stagedDiffs.map((d) =>
        d.id === id ? { ...d, status: 'rejected' } : d,
      ),
    })),

  acceptAllDiffs: async () => {
    const pending = get().stagedDiffs.filter((d) => d.status === 'pending');
    for (const d of pending) {
      await get().acceptDiff(d.id);
    }
  },

  rejectAllDiffs: () =>
    set((s) => ({
      stagedDiffs: s.stagedDiffs.map((d) =>
        d.status === 'pending' ? { ...d, status: 'rejected' } : d,
      ),
    })),

  restoreCheckpoint: async (checkpointId) => {
    const cp = get().checkpoints.find((c) => c.id === checkpointId);
    if (!cp) return;
    const { url, token } = useBridgeStore.getState();

    for (const file of cp.files) {
      if (file.existed) {
        await bridgeApi.fs.write(url, token, cp.rootId, file.path, file.content);
      } else {
        try {
          await bridgeApi.fs.delete(url, token, cp.rootId, file.path, false);
        } catch {
          // already removed
        }
      }
    }
  },

  addTimelineEntry: (entry) =>
    set((s) => {
      const next: TimelineEntry = { ...entry, timestamp: new Date().toISOString() };
      const idx = s.timeline.findIndex((t) => t.id === entry.id);
      if (idx >= 0) {
        const copy = [...s.timeline];
        copy[idx] = next;
        return { timeline: copy };
      }
      return { timeline: [...s.timeline, next].slice(-50) };
    }),

  clearTimeline: () => set({ timeline: [] }),
  appendTerminalOutput: (chunk) =>
    set((s) => ({ terminalOutput: (s.terminalOutput + chunk).slice(-100_000) })),
  clearTerminalOutput: () => set({ terminalOutput: '' }),
  setActiveTerminalSession: (sessionId, running) =>
    set({ activeTerminalSessionId: sessionId, terminalRunning: running }),
}));
