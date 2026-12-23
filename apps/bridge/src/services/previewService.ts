import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BridgeError } from '../errors.js';
import type { WorkspacePathRegistry } from './pathSecurity.js';

export interface ProjectDetectionDTO {
  projectType: 'vite' | 'nextjs' | 'react' | 'node' | 'unknown';
  packageManager: 'npm' | 'pnpm' | 'yarn' | 'bun';
  scripts: Record<string, string>;
  suggestedCommand: string;
}

export interface PreviewServerDTO {
  rootId: string;
  command: string;
  status: 'starting' | 'running' | 'stopped' | 'error';
  detectedUrl: string | null;
  detectedPort: number | null;
  logs: string[];
  error?: string;
  startedAt: string;
}

interface InternalPreview {
  rootId: string;
  command: string;
  status: PreviewServerDTO['status'];
  detectedUrl: string | null;
  detectedPort: number | null;
  logs: string[];
  error?: string;
  startedAt: string;
  proc: ChildProcess;
}

const URL_PORT_REGEX = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})(?:\/[^\s\x1b]*)?/i;
const MAX_LOG_LINES = 200;

export function extractDetectedUrlAndPort(text: string): { url: string; port: number } | null {
  // Strip ANSI escape codes before parsing
  const clean = text.replace(/\x1b\[[0-9;]*m/g, '');
  const match = clean.match(URL_PORT_REGEX);
  if (!match) return null;
  const port = Number(match[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
  };
}

export class PreviewService {
  private readonly servers = new Map<string, InternalPreview>();

  constructor(private readonly registry: WorkspacePathRegistry) {}

  detectProject(rootId: string): ProjectDetectionDTO {
    const safe = this.registry.resolveSafePath(rootId, '', { allowRoot: true, mustExist: true });
    const dir = safe.fullPath;

    let packageManager: ProjectDetectionDTO['packageManager'] = 'npm';
    if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) packageManager = 'pnpm';
    else if (fs.existsSync(path.join(dir, 'yarn.lock'))) packageManager = 'yarn';
    else if (fs.existsSync(path.join(dir, 'bun.lockb'))) packageManager = 'bun';

    let scripts: Record<string, string> = {};
    let deps: Record<string, string> = {};
    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
          scripts?: Record<string, string>;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        scripts = pkg.scripts ?? {};
        deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      } catch {
        // ignore invalid package.json
      }
    }

    let projectType: ProjectDetectionDTO['projectType'] = 'unknown';
    if (deps.next) projectType = 'nextjs';
    else if (deps.vite) projectType = 'vite';
    else if (deps.react) projectType = 'react';
    else if (scripts.start || scripts.dev) projectType = 'node';

    const suggestedScript = scripts.dev ? 'dev' : scripts.start ? 'start' : '';
    const suggestedCommand = suggestedScript ? `${packageManager} run ${suggestedScript}` : '';

    return { projectType, packageManager, scripts, suggestedCommand };
  }

  startServer(rootId: string, command?: string): PreviewServerDTO {
    const existing = this.servers.get(rootId);
    if (existing && (existing.status === 'running' || existing.status === 'starting')) {
      return this.toDTO(existing);
    }

    const safe = this.registry.resolveSafePath(rootId, '', { allowRoot: true, mustExist: true });
    const detection = this.detectProject(rootId);
    const chosenCommand = (command?.trim() || detection.suggestedCommand).trim();
    if (!chosenCommand) {
      throw new BridgeError(
        400,
        'NO_START_SCRIPT',
        'No dev or start script detected. Provide a custom start command.',
      );
    }

    const shell = process.platform === 'win32' ? 'powershell.exe' : 'bash';
    const args =
      process.platform === 'win32'
        ? ['-NoProfile', '-NonInteractive', '-Command', chosenCommand]
        : ['-c', chosenCommand];

    const proc = spawn(shell, args, {
      cwd: safe.fullPath,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const entry: InternalPreview = {
      rootId,
      command: chosenCommand,
      status: 'starting',
      detectedUrl: null,
      detectedPort: null,
      logs: [`[preview] Starting: ${chosenCommand}`],
      startedAt: new Date().toISOString(),
      proc,
    };

    const ingest = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      const lines = text.split(/\r?\n/).filter(Boolean);
      entry.logs.push(...lines);
      if (entry.logs.length > MAX_LOG_LINES) {
        entry.logs.splice(0, entry.logs.length - MAX_LOG_LINES);
      }

      if (!entry.detectedUrl) {
        const found = extractDetectedUrlAndPort(text);
        if (found) {
          entry.detectedUrl = found.url;
          entry.detectedPort = found.port;
          entry.status = 'running';
        }
      }

      if (/EADDRINUSE|already in use/i.test(text)) {
        entry.error = 'Port conflict detected: the requested port is already in use.';
      }
    };

    proc.stdout?.on('data', ingest);
    proc.stderr?.on('data', ingest);

    proc.on('error', (err) => {
      entry.status = 'error';
      entry.error = err.message;
      entry.logs.push(`[preview] Error: ${err.message}`);
    });

    proc.on('close', (code) => {
      if (entry.status !== 'error') {
        entry.status = 'stopped';
      }
      entry.logs.push(`[preview] Process exited with code ${code ?? 'null'}.`);
    });

    this.servers.set(rootId, entry);
    return this.toDTO(entry);
  }

  getStatus(rootId: string): PreviewServerDTO | null {
    const entry = this.servers.get(rootId);
    return entry ? this.toDTO(entry) : null;
  }

  stopServer(rootId: string): PreviewServerDTO | null {
    const entry = this.servers.get(rootId);
    if (!entry) return null;
    try {
      entry.proc.kill('SIGTERM');
    } catch {
      // ignore already exited
    }
    entry.status = 'stopped';
    entry.logs.push('[preview] Server stopped by user.');
    return this.toDTO(entry);
  }

  restartServer(rootId: string, command?: string): PreviewServerDTO {
    const prev = this.servers.get(rootId);
    const cmd = command || prev?.command;
    this.stopServer(rootId);
    this.servers.delete(rootId);
    return this.startServer(rootId, cmd);
  }

  stopAll(): void {
    for (const rootId of this.servers.keys()) {
      this.stopServer(rootId);
    }
  }

  private toDTO(e: InternalPreview): PreviewServerDTO {
    return {
      rootId: e.rootId,
      command: e.command,
      status: e.status,
      detectedUrl: e.detectedUrl,
      detectedPort: e.detectedPort,
      logs: [...e.logs],
      error: e.error,
      startedAt: e.startedAt,
    };
  }
}
