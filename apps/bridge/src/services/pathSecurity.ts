import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BridgeWorkspaceRootDTO } from '@nexus/shared';
import { BridgeError } from '../errors.js';

interface RegisteredRoot extends BridgeWorkspaceRootDTO {
  realPath: string;
}

/**
 * Strict workspace allowlist and canonical path validator.
 * Every filesystem operation must pass through this registry.
 */
export class WorkspacePathRegistry {
  private readonly roots = new Map<string, RegisteredRoot>();

  registerRoot(rawPath: string, customName?: string): BridgeWorkspaceRootDTO {
    if (!rawPath || rawPath.includes('\0')) {
      throw new BridgeError(400, 'INVALID_PATH', 'Workspace path is invalid.');
    }

    const resolved = path.resolve(rawPath);
    if (!fs.existsSync(resolved)) {
      throw new BridgeError(404, 'PATH_NOT_FOUND', `Folder does not exist: ${resolved}`);
    }

    let realPath: string;
    let stat: fs.Stats;
    try {
      realPath = fs.realpathSync(resolved);
      stat = fs.statSync(realPath);
    } catch {
      throw new BridgeError(403, 'PATH_ACCESS_DENIED', `Cannot access folder: ${resolved}`);
    }

    if (!stat.isDirectory()) {
      throw new BridgeError(400, 'NOT_A_DIRECTORY', 'Workspace root must be a directory.');
    }

    // Reuse existing root if the exact canonical folder is already registered
    for (const existing of this.roots.values()) {
      if (this.normalizeForComparison(existing.realPath) === this.normalizeForComparison(realPath)) {
        return this.toDTO(existing);
      }
    }

    const id = crypto.createHash('sha256').update(realPath).digest('hex').slice(0, 16);
    const name = customName?.trim() || path.basename(realPath) || realPath;
    const entry: RegisteredRoot = {
      id,
      name,
      path: realPath,
      realPath,
      addedAt: new Date().toISOString(),
    };
    this.roots.set(id, entry);
    return this.toDTO(entry);
  }

  unregisterRoot(rootId: string): boolean {
    return this.roots.delete(rootId);
  }

  listRoots(): BridgeWorkspaceRootDTO[] {
    return Array.from(this.roots.values()).map((r) => this.toDTO(r));
  }

  getRoot(rootId: string): RegisteredRoot {
    const root = this.roots.get(rootId);
    if (!root) {
      throw new BridgeError(
        404,
        'ROOT_NOT_REGISTERED',
        'Workspace folder is not registered or allowed by the Local Bridge.',
      );
    }
    return root;
  }

  /**
   * Resolves a user-supplied relative (or inside-root absolute) path and verifies:
   * 1. No null bytes.
   * 2. Lexical resolution stays inside the approved workspace root.
   * 3. Canonical realpath (or nearest existing ancestor's realpath for new files)
   *    stays inside the approved workspace root (prevents symlink escapes).
   */
  resolveSafePath(
    rootId: string,
    inputPath: string,
    options: { allowRoot?: boolean; mustExist?: boolean } = {},
  ): { root: RegisteredRoot; fullPath: string; relativePath: string } {
    const { allowRoot = false, mustExist = false } = options;
    const root = this.getRoot(rootId);

    if (typeof inputPath !== 'string' || inputPath.includes('\0')) {
      throw new BridgeError(400, 'INVALID_PATH', 'Path contains invalid characters.');
    }

    const cleaned = inputPath.replace(/\\/g, '/').trim();
    if (!cleaned || cleaned === '.' || cleaned === '/') {
      if (!allowRoot) {
        throw new BridgeError(400, 'ROOT_OPERATION_BLOCKED', 'This operation cannot target the workspace root directly.');
      }
      return { root, fullPath: root.realPath, relativePath: '' };
    }

    // Disallow Windows drive-letter or UNC absolute paths unless strictly inside root
    const candidate = path.isAbsolute(inputPath)
      ? path.resolve(inputPath)
      : path.resolve(root.realPath, cleaned);

    this.assertInsideRoot(root.realPath, candidate);

    // Check symlink escapes against nearest existing ancestor
    const realTarget = this.resolveNearestRealPath(candidate);
    this.assertInsideRoot(root.realPath, realTarget);

    if (mustExist && !fs.existsSync(candidate)) {
      throw new BridgeError(404, 'PATH_NOT_FOUND', `Path does not exist: ${cleaned}`);
    }

    // If the entry itself is a symlink pointing outside root, block it explicitly
    if (fs.existsSync(candidate)) {
      let actualReal: string;
      try {
        actualReal = fs.realpathSync(candidate);
      } catch {
        throw new BridgeError(403, 'PATH_ACCESS_DENIED', `Cannot resolve path: ${cleaned}`);
      }
      this.assertInsideRoot(root.realPath, actualReal);
    }

    const rel = path.relative(root.realPath, candidate).replace(/\\/g, '/');
    if (!rel && !allowRoot) {
      throw new BridgeError(400, 'ROOT_OPERATION_BLOCKED', 'This operation cannot target the workspace root directly.');
    }

    return {
      root,
      fullPath: candidate,
      relativePath: rel,
    };
  }

  toRelativePosix(rootId: string, absolutePath: string): string {
    const root = this.getRoot(rootId);
    return path.relative(root.realPath, absolutePath).replace(/\\/g, '/');
  }

  private resolveNearestRealPath(targetPath: string): string {
    let current = path.resolve(targetPath);
    const tail: string[] = [];

    while (!fs.existsSync(current)) {
      const parent = path.dirname(current);
      if (parent === current) break;
      tail.unshift(path.basename(current));
      current = parent;
    }

    let realBase: string;
    try {
      realBase = fs.realpathSync(current);
    } catch {
      realBase = current;
    }

    return tail.length > 0 ? path.resolve(realBase, ...tail) : realBase;
  }

  private assertInsideRoot(realRoot: string, targetPath: string): void {
    const rootCmp = this.normalizeForComparison(realRoot);
    const targetCmp = this.normalizeForComparison(targetPath);
    const relative = path.relative(rootCmp, targetCmp);

    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new BridgeError(
        403,
        'PATH_TRAVERSAL_BLOCKED',
        'Access denied: path resolves outside the approved workspace root.',
      );
    }
  }

  private normalizeForComparison(p: string): string {
    const normalized = path.resolve(p);
    return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
  }

  private toDTO(entry: RegisteredRoot): BridgeWorkspaceRootDTO {
    return {
      id: entry.id,
      name: entry.name,
      path: entry.path,
      addedAt: entry.addedAt,
    };
  }
}
