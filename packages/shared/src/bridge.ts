import { z } from 'zod';

export const BRIDGE_DEFAULT_HOST = '127.0.0.1';
export const BRIDGE_DEFAULT_PORT = 4001;
export const BRIDGE_DEFAULT_URL = `http://${BRIDGE_DEFAULT_HOST}:${BRIDGE_DEFAULT_PORT}`;
export const BRIDGE_DEFAULT_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export type BridgeConnectionState = 'connected' | 'disconnected' | 'reconnecting';

export interface BridgeStatusDTO {
  connected: boolean;
  url: string;
  version?: string;
  platform?: string;
  allowedRoots: string[];
  lastHeartbeat?: string;
}

export interface BridgeWorkspaceRootDTO {
  id: string;
  name: string;
  path: string;
  addedAt: string;
}

export interface BridgeHealthDTO {
  status: 'ok';
  phase: 2;
  version: string;
  platform: string;
  uptimeSeconds: number;
  authRequired: boolean;
  maxFileSizeBytes: number;
  registeredRootsCount: number;
  timestamp: string;
}

export interface FileNodeDTO {
  name: string;
  /** Workspace-relative POSIX-style path (e.g. "src/index.ts") */
  path: string;
  type: 'file' | 'directory';
  extension?: string;
  size?: number;
  modifiedAt?: string;
  mtimeMs?: number;
  children?: FileNodeDTO[];
}

export interface FileReadResultDTO {
  rootId: string;
  path: string;
  name: string;
  content: string;
  encoding: 'utf8';
  size: number;
  mtimeMs: number;
  modifiedAt: string;
  isBinary: boolean;
}

export interface FileWriteResultDTO {
  rootId: string;
  path: string;
  size: number;
  mtimeMs: number;
  modifiedAt: string;
}

export interface FileSearchResultDTO {
  name: string;
  path: string;
  type: 'file' | 'directory';
  extension?: string;
}

export type FileChangeType = 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';

export interface FileChangeEventDTO {
  rootId: string;
  path: string;
  type: FileChangeType;
  timestamp: string;
  mtimeMs?: number;
}

// ============================================================
// Zod Validation Schemas
// ============================================================

export const registerWorkspaceRootSchema = z.object({
  path: z.string().trim().min(1, 'Folder path is required').max(1024),
  name: z.string().trim().min(1).max(120).optional(),
});

export const fsListSchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  path: z.string().default(''),
  depth: z.coerce.number().int().min(1).max(6).default(1),
  includeIgnored: z.coerce.boolean().default(false),
});

export const fsReadSchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  path: z.string().min(1, 'File path is required'),
});

export const fsWriteSchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  path: z.string().min(1, 'File path is required'),
  content: z.string(),
  expectedMtimeMs: z.number().optional(),
});

export const fsCreateFileSchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  path: z.string().min(1, 'File path is required'),
  content: z.string().default(''),
});

export const fsCreateDirSchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  path: z.string().min(1, 'Directory path is required'),
});

export const fsRenameSchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  oldPath: z.string().min(1, 'Current path is required'),
  newPath: z.string().min(1, 'New path is required'),
});

export const fsDeleteSchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  path: z.string().min(1, 'Path is required'),
  recursive: z.boolean().default(false),
});

export const fsCopySchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  sourcePath: z.string().min(1, 'Source path is required'),
  destPath: z.string().min(1, 'Destination path is required'),
});

export const fsMoveSchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  sourcePath: z.string().min(1, 'Source path is required'),
  destPath: z.string().min(1, 'Destination path is required'),
});

export const fsSearchSchema = z.object({
  rootId: z.string().min(1, 'Workspace rootId is required'),
  query: z.string().trim().min(1, 'Search query is required').max(200),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
