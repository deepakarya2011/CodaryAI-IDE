import fs from 'node:fs';
import { watch, type FSWatcher } from 'chokidar';
import type { FileChangeEventDTO, FileChangeType } from '@nexus/shared';
import type { WorkspacePathRegistry } from './pathSecurity.js';

export type FileChangeListener = (event: FileChangeEventDTO) => void;

const IGNORED_WATCH_SEGMENTS = /(^|[\\/])(node_modules|\.git)([\\/]|$)/;

export class FileWatcherService {
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly listeners = new Set<FileChangeListener>();

  constructor(private readonly registry: WorkspacePathRegistry) {}

  onChange(listener: FileChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  watchRoot(rootId: string): void {
    if (this.watchers.has(rootId)) return;
    const root = this.registry.getRoot(rootId);

    const watcher = watch(root.realPath, {
      ignored: IGNORED_WATCH_SEGMENTS,
      persistent: true,
      ignoreInitial: true,
      awaitWriteFinish: {
        stabilityThreshold: 80,
        pollInterval: 25,
      },
    });

    const emit = (type: FileChangeType, fullPath: string) => {
      const rel = this.registry.toRelativePosix(rootId, fullPath);
      if (!rel) return;

      let mtimeMs: number | undefined;
      if (type === 'add' || type === 'change') {
        try {
          mtimeMs = fs.statSync(fullPath).mtimeMs;
        } catch {
          mtimeMs = undefined;
        }
      }

      const payload: FileChangeEventDTO = {
        rootId,
        path: rel,
        type,
        timestamp: new Date().toISOString(),
        mtimeMs,
      };

      for (const listener of this.listeners) {
        listener(payload);
      }
    };

    watcher.on('add', (p) => emit('add', p));
    watcher.on('change', (p) => emit('change', p));
    watcher.on('unlink', (p) => emit('unlink', p));
    watcher.on('addDir', (p) => emit('addDir', p));
    watcher.on('unlinkDir', (p) => emit('unlinkDir', p));

    this.watchers.set(rootId, watcher);
  }

  async unwatchRoot(rootId: string): Promise<void> {
    const watcher = this.watchers.get(rootId);
    if (!watcher) return;
    this.watchers.delete(rootId);
    await watcher.close();
  }

  async closeAll(): Promise<void> {
    const entries = Array.from(this.watchers.values());
    this.watchers.clear();
    await Promise.all(entries.map((w) => w.close()));
  }
}
