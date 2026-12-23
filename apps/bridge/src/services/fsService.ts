import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  FileNodeDTO,
  FileReadResultDTO,
  FileSearchResultDTO,
  FileWriteResultDTO,
} from '@nexus/shared';
import { BridgeError } from '../errors.js';
import type { WorkspacePathRegistry } from './pathSecurity.js';

const DEFAULT_IGNORED_NAMES = new Set([
  'node_modules',
  '.git',
  '.DS_Store',
  'Thumbs.db',
]);

function isLikelyBinary(buffer: Buffer): boolean {
  const sampleSize = Math.min(buffer.length, 4096);
  for (let i = 0; i < sampleSize; i += 1) {
    if (buffer[i] === 0) {
      return true;
    }
  }
  return false;
}

export class FileSystemService {
  constructor(
    private readonly registry: WorkspacePathRegistry,
    private readonly maxFileSizeBytes: number,
  ) {}

  async listDirectory(
    rootId: string,
    relativePath = '',
    depth = 1,
    includeIgnored = false,
  ): Promise<FileNodeDTO[]> {
    const { fullPath, relativePath: safeRel } = this.registry.resolveSafePath(rootId, relativePath, {
      allowRoot: true,
      mustExist: true,
    });

    const stat = await fs.stat(fullPath);
    if (!stat.isDirectory()) {
      throw new BridgeError(400, 'NOT_A_DIRECTORY', 'Requested path is not a directory.');
    }

    return this.readDirRecursive(rootId, fullPath, safeRel, depth, includeIgnored);
  }

  private async readDirRecursive(
    rootId: string,
    dirPath: string,
    relDir: string,
    depth: number,
    includeIgnored: boolean,
  ): Promise<FileNodeDTO[]> {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const nodes: FileNodeDTO[] = [];

    for (const entry of entries) {
      if (!includeIgnored && DEFAULT_IGNORED_NAMES.has(entry.name)) {
        continue;
      }

      const childRel = relDir ? `${relDir}/${entry.name}` : entry.name;
      let childSafe: { fullPath: string; relativePath: string };
      try {
        // Skip symlinks that escape the approved workspace root
        childSafe = this.registry.resolveSafePath(rootId, childRel, { mustExist: true });
      } catch {
        continue;
      }

      let stat;
      try {
        stat = await fs.stat(childSafe.fullPath);
      } catch {
        continue;
      }

      const isDir = stat.isDirectory();
      const ext = isDir ? undefined : path.extname(entry.name).replace(/^\./, '').toLowerCase() || undefined;

      const node: FileNodeDTO = {
        name: entry.name,
        path: childSafe.relativePath,
        type: isDir ? 'directory' : 'file',
        extension: ext,
        size: isDir ? undefined : stat.size,
        modifiedAt: stat.mtime.toISOString(),
        mtimeMs: stat.mtimeMs,
      };

      if (isDir && depth > 1) {
        try {
          node.children = await this.readDirRecursive(
            rootId,
            childSafe.fullPath,
            childSafe.relativePath,
            depth - 1,
            includeIgnored,
          );
        } catch {
          node.children = [];
        }
      }

      nodes.push(node);
    }

    // Directories first, then alphabetical
    nodes.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'directory' ? -1 : 1;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    return nodes;
  }

  async readFile(rootId: string, relativePath: string): Promise<FileReadResultDTO> {
    const { fullPath, relativePath: safeRel } = this.registry.resolveSafePath(rootId, relativePath, {
      mustExist: true,
    });

    const stat = await fs.stat(fullPath);
    if (stat.isDirectory()) {
      throw new BridgeError(400, 'IS_A_DIRECTORY', 'Cannot read a directory as a file.');
    }

    if (stat.size > this.maxFileSizeBytes) {
      throw new BridgeError(
        413,
        'FILE_TOO_LARGE',
        `File exceeds maximum allowed size of ${Math.round(this.maxFileSizeBytes / (1024 * 1024))} MB.`,
        { size: stat.size, maxFileSizeBytes: this.maxFileSizeBytes },
      );
    }

    const buffer = await fs.readFile(fullPath);
    const binary = isLikelyBinary(buffer);

    return {
      rootId,
      path: safeRel,
      name: path.basename(fullPath),
      content: binary ? '' : buffer.toString('utf8'),
      encoding: 'utf8',
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      modifiedAt: stat.mtime.toISOString(),
      isBinary: binary,
    };
  }

  async writeFile(
    rootId: string,
    relativePath: string,
    content: string,
    expectedMtimeMs?: number,
  ): Promise<FileWriteResultDTO> {
    const { fullPath, relativePath: safeRel } = this.registry.resolveSafePath(rootId, relativePath);

    const byteLength = Buffer.byteLength(content, 'utf8');
    if (byteLength > this.maxFileSizeBytes) {
      throw new BridgeError(
        413,
        'FILE_TOO_LARGE',
        `Content exceeds maximum allowed size of ${Math.round(this.maxFileSizeBytes / (1024 * 1024))} MB.`,
        { size: byteLength, maxFileSizeBytes: this.maxFileSizeBytes },
      );
    }

    // Detect external modification conflict before overwriting
    if (expectedMtimeMs !== undefined) {
      try {
        const existingStat = await fs.stat(fullPath);
        if (Math.abs(existingStat.mtimeMs - expectedMtimeMs) > 1) {
          throw new BridgeError(
            409,
            'FILE_MODIFIED_EXTERNALLY',
            'This file was modified externally on disk since you opened it.',
            {
              diskMtimeMs: existingStat.mtimeMs,
              expectedMtimeMs,
              modifiedAt: existingStat.mtime.toISOString(),
            },
          );
        }
      } catch (err) {
        if (err instanceof BridgeError) throw err;
        // File might have been deleted externally — proceed to write cleanly
      }
    }

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, 'utf8');
    const stat = await fs.stat(fullPath);

    return {
      rootId,
      path: safeRel,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      modifiedAt: stat.mtime.toISOString(),
    };
  }

  async createFile(
    rootId: string,
    relativePath: string,
    content = '',
  ): Promise<FileWriteResultDTO> {
    const { fullPath, relativePath: safeRel } = this.registry.resolveSafePath(rootId, relativePath);
    const byteLength = Buffer.byteLength(content, 'utf8');
    if (byteLength > this.maxFileSizeBytes) {
      throw new BridgeError(413, 'FILE_TOO_LARGE', 'Content exceeds maximum allowed file size.');
    }

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    try {
      const handle = await fs.open(fullPath, 'wx');
      await handle.writeFile(content, 'utf8');
      await handle.close();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new BridgeError(409, 'ALREADY_EXISTS', `File already exists: ${safeRel}`);
      }
      throw err;
    }

    const stat = await fs.stat(fullPath);
    return {
      rootId,
      path: safeRel,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      modifiedAt: stat.mtime.toISOString(),
    };
  }

  async createDirectory(rootId: string, relativePath: string): Promise<{ rootId: string; path: string }> {
    const { fullPath, relativePath: safeRel } = this.registry.resolveSafePath(rootId, relativePath);
    await fs.mkdir(fullPath, { recursive: true });
    return { rootId, path: safeRel };
  }

  async rename(
    rootId: string,
    oldPath: string,
    newPath: string,
  ): Promise<{ rootId: string; oldPath: string; newPath: string }> {
    const source = this.registry.resolveSafePath(rootId, oldPath, { mustExist: true });
    const target = this.registry.resolveSafePath(rootId, newPath);

    await fs.mkdir(path.dirname(target.fullPath), { recursive: true });
    await fs.rename(source.fullPath, target.fullPath);

    return { rootId, oldPath: source.relativePath, newPath: target.relativePath };
  }

  async delete(rootId: string, relativePath: string, recursive = false): Promise<{ rootId: string; path: string }> {
    const { fullPath, relativePath: safeRel } = this.registry.resolveSafePath(rootId, relativePath, {
      mustExist: true,
    });

    const stat = await fs.stat(fullPath);
    if (stat.isDirectory() && !recursive) {
      throw new BridgeError(
        400,
        'RECURSIVE_REQUIRED',
        'Deleting a directory requires explicit recursive confirmation.',
      );
    }

    await fs.rm(fullPath, { recursive, force: false });
    return { rootId, path: safeRel };
  }

  async copy(
    rootId: string,
    sourcePath: string,
    destPath: string,
  ): Promise<{ rootId: string; sourcePath: string; destPath: string }> {
    const source = this.registry.resolveSafePath(rootId, sourcePath, { mustExist: true });
    const target = this.registry.resolveSafePath(rootId, destPath);

    await fs.mkdir(path.dirname(target.fullPath), { recursive: true });
    await fs.cp(source.fullPath, target.fullPath, { recursive: true, errorOnExist: false });

    return { rootId, sourcePath: source.relativePath, destPath: target.relativePath };
  }

  async move(
    rootId: string,
    sourcePath: string,
    destPath: string,
  ): Promise<{ rootId: string; sourcePath: string; destPath: string }> {
    const source = this.registry.resolveSafePath(rootId, sourcePath, { mustExist: true });
    const target = this.registry.resolveSafePath(rootId, destPath);

    await fs.mkdir(path.dirname(target.fullPath), { recursive: true });
    try {
      await fs.rename(source.fullPath, target.fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EXDEV') {
        await fs.cp(source.fullPath, target.fullPath, { recursive: true });
        await fs.rm(source.fullPath, { recursive: true, force: true });
      } else {
        throw err;
      }
    }

    return { rootId, sourcePath: source.relativePath, destPath: target.relativePath };
  }

  async searchFiles(
    rootId: string,
    query: string,
    limit = 50,
  ): Promise<FileSearchResultDTO[]> {
    const root = this.registry.getRoot(rootId);
    const needle = query.toLowerCase();
    const results: FileSearchResultDTO[] = [];

    const walk = async (dirPath: string, relDir: string) => {
      if (results.length >= limit) return;
      let entries;
      try {
        entries = await fs.readdir(dirPath, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (results.length >= limit) return;
        if (DEFAULT_IGNORED_NAMES.has(entry.name)) continue;

        const childRel = relDir ? `${relDir}/${entry.name}` : entry.name;
        let childSafe;
        try {
          childSafe = this.registry.resolveSafePath(rootId, childRel, { mustExist: true });
        } catch {
          continue;
        }

        const isDir = entry.isDirectory();
        if (entry.name.toLowerCase().includes(needle)) {
          results.push({
            name: entry.name,
            path: childSafe.relativePath,
            type: isDir ? 'directory' : 'file',
            extension: isDir
              ? undefined
              : path.extname(entry.name).replace(/^\./, '').toLowerCase() || undefined,
          });
        }

        if (isDir) {
          await walk(childSafe.fullPath, childSafe.relativePath);
        }
      }
    };

    await walk(root.realPath, '');
    return results;
  }
}
