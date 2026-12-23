import type { CheckpointFileSnapshot, CheckpointRecord, StagedFileChange } from './types.js';

export interface FileIOBridge {
  readFile(path: string): Promise<{ content: string; mtimeMs?: number } | null>;
  writeFile(path: string, content: string, expectedMtimeMs?: number): Promise<void>;
  deleteFile(path: string): Promise<void>;
  renameFile(oldPath: string, newPath: string): Promise<void>;
}

/**
 * Manages staged diffs, checkpoint creation before edits, and rollback.
 * Never overwrites a file silently when disk mtime differs from baseMtimeMs.
 */
export class AgentExecutor {
  private readonly checkpoints = new Map<string, CheckpointRecord>();

  async createCheckpoint(
    taskId: string,
    label: string,
    paths: string[],
    io: FileIOBridge,
  ): Promise<CheckpointRecord> {
    const files: CheckpointFileSnapshot[] = [];
    for (const filePath of paths) {
      const existing = await io.readFile(filePath);
      files.push({
        path: filePath,
        existed: existing !== null,
        content: existing?.content ?? '',
        mtimeMs: existing?.mtimeMs,
      });
    }

    const record: CheckpointRecord = {
      id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      taskId,
      label,
      createdAt: new Date().toISOString(),
      files,
    };
    this.checkpoints.set(record.id, record);
    return record;
  }

  async applyChange(change: StagedFileChange, io: FileIOBridge): Promise<StagedFileChange> {
    if (change.action === 'create') {
      await io.writeFile(change.path, change.proposedContent);
      return { ...change, status: 'accepted' };
    }

    if (change.action === 'edit') {
      const current = await io.readFile(change.path);
      if (
        change.baseMtimeMs !== undefined &&
        current?.mtimeMs !== undefined &&
        Math.abs(current.mtimeMs - change.baseMtimeMs) > 1
      ) {
        return {
          ...change,
          status: 'conflict',
          error: 'File was modified externally after this diff was staged.',
        };
      }
      await io.writeFile(change.path, change.proposedContent, change.baseMtimeMs);
      return { ...change, status: 'accepted' };
    }

    if (change.action === 'rename' && change.newPath) {
      await io.renameFile(change.path, change.newPath);
      return { ...change, status: 'accepted' };
    }

    if (change.action === 'delete') {
      await io.deleteFile(change.path);
      return { ...change, status: 'accepted' };
    }

    return { ...change, status: 'rejected', error: 'Unsupported staged action.' };
  }

  async restoreCheckpoint(checkpointId: string, io: FileIOBridge): Promise<boolean> {
    const checkpoint = this.checkpoints.get(checkpointId);
    if (!checkpoint) return false;

    for (const snap of checkpoint.files) {
      if (snap.existed) {
        await io.writeFile(snap.path, snap.content);
      } else {
        try {
          await io.deleteFile(snap.path);
        } catch {
          // Already removed
        }
      }
    }
    return true;
  }

  listCheckpoints(): CheckpointRecord[] {
    return Array.from(this.checkpoints.values());
  }
}
