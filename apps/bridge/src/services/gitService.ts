import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { BridgeError } from '../errors.js';
import type { WorkspacePathRegistry } from './pathSecurity.js';

const execFileAsync = promisify(execFile);

const SENSITIVE_ENV_KEY = /(KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;

function sanitizedEnv(): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { GIT_TERMINAL_PROMPT: '0' };
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || SENSITIVE_ENV_KEY.test(k)) continue;
    clean[k] = v;
  }
  return clean;
}

export interface GitFileStatus {
  path: string;
  originalPath?: string;
  indexStatus: string;
  worktreeStatus: string;
  category: 'staged' | 'modified' | 'untracked' | 'deleted' | 'renamed' | 'conflicted';
}

export interface GitStatusDTO {
  isRepo: boolean;
  branch: string;
  ahead: number;
  behind: number;
  files: GitFileStatus[];
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  conflictedCount: number;
}

export interface GitCommitDTO {
  hash: string;
  shortHash: string;
  author: string;
  email: string;
  date: string;
  message: string;
}

export interface GitBranchDTO {
  name: string;
  current: boolean;
  upstream?: string;
}

export class GitService {
  constructor(private readonly registry: WorkspacePathRegistry) {}

  private async runGit(rootId: string, args: string[], timeoutMs = 20_000): Promise<{ stdout: string; stderr: string }> {
    const safe = this.registry.resolveSafePath(rootId, '', { allowRoot: true, mustExist: true });
    try {
      const result = await execFileAsync('git', args, {
        cwd: safe.fullPath,
        env: sanitizedEnv(),
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
      return { stdout: result.stdout, stderr: result.stderr };
    } catch (err) {
      const e = err as { stderr?: string; stdout?: string; message?: string; code?: string };
      const detail = (e.stderr || e.stdout || e.message || 'Git command failed').trim();
      throw new BridgeError(400, 'GIT_ERROR', detail.slice(0, 600));
    }
  }

  async isRepo(rootId: string): Promise<boolean> {
    const safe = this.registry.resolveSafePath(rootId, '', { allowRoot: true, mustExist: true });
    return fs.existsSync(path.join(safe.fullPath, '.git'));
  }

  async init(rootId: string): Promise<{ initialized: true }> {
    await this.runGit(rootId, ['init']);
    return { initialized: true };
  }

  async status(rootId: string): Promise<GitStatusDTO> {
    if (!(await this.isRepo(rootId))) {
      return {
        isRepo: false,
        branch: '',
        ahead: 0,
        behind: 0,
        files: [],
        stagedCount: 0,
        unstagedCount: 0,
        untrackedCount: 0,
        conflictedCount: 0,
      };
    }

    const { stdout } = await this.runGit(rootId, ['status', '--porcelain=v1', '-b']);
    const lines = stdout.split(/\r?\n/).filter(Boolean);
    let branch = 'HEAD';
    let ahead = 0;
    let behind = 0;
    const files: GitFileStatus[] = [];

    for (const line of lines) {
      if (line.startsWith('## ')) {
        const header = line.slice(3);
        const branchPart = header.split('...')[0].replace(/^No commits yet on /, '').trim();
        branch = branchPart || 'HEAD';
        const aheadMatch = header.match(/ahead (\d+)/);
        const behindMatch = header.match(/behind (\d+)/);
        if (aheadMatch) ahead = Number(aheadMatch[1]);
        if (behindMatch) behind = Number(behindMatch[1]);
        continue;
      }

      const indexStatus = line[0] ?? ' ';
      const worktreeStatus = line[1] ?? ' ';
      const rawPath = line.slice(3);
      let filePath = rawPath;
      let originalPath: string | undefined;

      if (rawPath.includes(' -> ')) {
        const parts = rawPath.split(' -> ');
        originalPath = parts[0];
        filePath = parts[1];
      }

      let category: GitFileStatus['category'] = 'modified';
      if (
        indexStatus === 'U' ||
        worktreeStatus === 'U' ||
        (indexStatus === 'A' && worktreeStatus === 'A') ||
        (indexStatus === 'D' && worktreeStatus === 'D')
      ) {
        category = 'conflicted';
      } else if (indexStatus === '?' && worktreeStatus === '?') {
        category = 'untracked';
      } else if (indexStatus === 'R') {
        category = 'renamed';
      } else if (indexStatus === 'D' || worktreeStatus === 'D') {
        category = 'deleted';
      } else if (indexStatus !== ' ') {
        category = 'staged';
      }

      files.push({
        path: filePath,
        originalPath,
        indexStatus,
        worktreeStatus,
        category,
      });
    }

    return {
      isRepo: true,
      branch,
      ahead,
      behind,
      files,
      stagedCount: files.filter((f) => f.indexStatus !== ' ' && f.indexStatus !== '?').length,
      unstagedCount: files.filter((f) => f.worktreeStatus !== ' ' && f.worktreeStatus !== '?').length,
      untrackedCount: files.filter((f) => f.category === 'untracked').length,
      conflictedCount: files.filter((f) => f.category === 'conflicted').length,
    };
  }

  async listBranches(rootId: string): Promise<GitBranchDTO[]> {
    const { stdout } = await this.runGit(rootId, [
      'for-each-ref',
      '--format=%(HEAD)|%(refname:short)|%(upstream:short)',
      'refs/heads',
    ]);
    return stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [head, name, upstream] = line.split('|');
        return {
          name,
          current: head === '*',
          upstream: upstream || undefined,
        };
      });
  }

  async createBranch(rootId: string, name: string, checkout = true): Promise<void> {
    if (!/^[a-zA-Z0-9._/-]+$/.test(name) || name.startsWith('-')) {
      throw new BridgeError(400, 'INVALID_BRANCH_NAME', 'Invalid Git branch name.');
    }
    if (checkout) {
      await this.runGit(rootId, ['checkout', '-b', name]);
    } else {
      await this.runGit(rootId, ['branch', name]);
    }
  }

  async switchBranch(rootId: string, name: string): Promise<void> {
    if (!name || name.startsWith('-')) {
      throw new BridgeError(400, 'INVALID_BRANCH_NAME', 'Invalid Git branch name.');
    }
    const st = await this.status(rootId);
    if (st.stagedCount > 0 || st.unstagedCount > 0) {
      throw new BridgeError(
        409,
        'UNCOMMITTED_CHANGES',
        'Commit or stash your uncommitted changes before switching branches.',
      );
    }
    await this.runGit(rootId, ['checkout', name]);
  }

  async renameBranch(rootId: string, newName: string): Promise<void> {
    if (!/^[a-zA-Z0-9._/-]+$/.test(newName) || newName.startsWith('-')) {
      throw new BridgeError(400, 'INVALID_BRANCH_NAME', 'Invalid Git branch name.');
    }
    await this.runGit(rootId, ['branch', '-m', newName]);
  }

  async deleteBranch(rootId: string, name: string, force = false): Promise<void> {
    const branches = await this.listBranches(rootId);
    const target = branches.find((b) => b.name === name);
    if (!target) {
      throw new BridgeError(404, 'BRANCH_NOT_FOUND', `Branch not found: ${name}`);
    }
    if (target.current) {
      throw new BridgeError(400, 'CANNOT_DELETE_CURRENT', 'Cannot delete the currently checked-out branch.');
    }
    await this.runGit(rootId, ['branch', force ? '-D' : '-d', name]);
  }

  async stage(rootId: string, paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    await this.runGit(rootId, ['add', '--', ...paths]);
  }

  async stageAll(rootId: string): Promise<void> {
    await this.runGit(rootId, ['add', '-A']);
  }

  async unstage(rootId: string, paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    await this.runGit(rootId, ['reset', 'HEAD', '--', ...paths]);
  }

  async unstageAll(rootId: string): Promise<void> {
    await this.runGit(rootId, ['reset', 'HEAD']);
  }

  async commit(rootId: string, message: string): Promise<{ hash: string }> {
    const trimmed = message.trim();
    if (!trimmed) {
      throw new BridgeError(400, 'EMPTY_COMMIT_MESSAGE', 'Commit message is required.');
    }
    await this.runGit(rootId, ['commit', '-m', trimmed]);
    const { stdout } = await this.runGit(rootId, ['rev-parse', 'HEAD']);
    return { hash: stdout.trim() };
  }

  async log(rootId: string, limit = 25): Promise<GitCommitDTO[]> {
    try {
      const { stdout } = await this.runGit(rootId, [
        'log',
        `-n`,
        String(Math.min(100, Math.max(1, limit))),
        '--pretty=format:%H|%h|%an|%ae|%aI|%s',
      ]);
      return stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [hash, shortHash, author, email, date, ...msgParts] = line.split('|');
          return { hash, shortHash, author, email, date, message: msgParts.join('|') };
        });
    } catch {
      return [];
    }
  }

  async diff(rootId: string, filePath?: string, staged = false): Promise<string> {
    const args = ['diff'];
    if (staged) args.push('--cached');
    if (filePath) args.push('--', filePath);
    const { stdout } = await this.runGit(rootId, args);
    return stdout;
  }

  async remotes(rootId: string): Promise<Array<{ name: string; url: string }>> {
    const { stdout } = await this.runGit(rootId, ['remote', '-v']);
    const seen = new Set<string>();
    const out: Array<{ name: string; url: string }> = [];
    for (const line of stdout.split(/\r?\n/).filter(Boolean)) {
      const match = line.match(/^(\S+)\s+(\S+)/);
      if (match && !seen.has(match[1])) {
        seen.add(match[1]);
        out.push({ name: match[1], url: match[2] });
      }
    }
    return out;
  }

  async fetch(rootId: string): Promise<string> {
    const { stdout, stderr } = await this.runGit(rootId, ['fetch'], 30_000);
    return (stdout + stderr).trim() || 'Fetched.';
  }

  async pull(rootId: string): Promise<string> {
    const { stdout, stderr } = await this.runGit(rootId, ['pull'], 30_000);
    return (stdout + stderr).trim() || 'Pulled.';
  }

  async push(rootId: string, force = false, confirmedForce = false): Promise<string> {
    if (force && !confirmedForce) {
      throw new BridgeError(
        403,
        'FORCE_PUSH_BLOCKED',
        'Force push requires explicit strong confirmation.',
      );
    }
    const args = force ? ['push', '--force-with-lease'] : ['push'];
    const { stdout, stderr } = await this.runGit(rootId, args, 30_000);
    return (stdout + stderr).trim() || 'Pushed.';
  }

  async stash(rootId: string, message?: string): Promise<string> {
    const args = message?.trim() ? ['stash', 'push', '-m', message.trim()] : ['stash', 'push'];
    const { stdout } = await this.runGit(rootId, args);
    return stdout.trim();
  }

  async applyStash(rootId: string): Promise<string> {
    const { stdout } = await this.runGit(rootId, ['stash', 'pop']);
    return stdout.trim();
  }
}
