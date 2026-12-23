import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { BridgeError } from '../errors.js';
import type { WorkspacePathRegistry } from './pathSecurity.js';

export type ShellKind = 'powershell' | 'cmd' | 'bash' | 'sh';

export interface TerminalOutputEvent {
  sessionId: string;
  rootId: string;
  stream: 'stdout' | 'stderr';
  chunk: string;
  timestamp: string;
}

export interface TerminalExitEvent {
  sessionId: string;
  rootId: string;
  exitCode: number | null;
  status: 'exited' | 'killed' | 'timed_out' | 'error';
  timestamp: string;
}

export interface TerminalSessionSummary {
  sessionId: string;
  rootId: string;
  command: string;
  cwd: string;
  shell: ShellKind;
  status: 'running' | 'exited' | 'killed' | 'timed_out' | 'error';
  exitCode: number | null;
  startedAt: string;
  endedAt?: string;
  outputTruncated: boolean;
}

interface InternalSession extends TerminalSessionSummary {
  proc: ChildProcess;
  output: string;
  timer: NodeJS.Timeout | null;
}

const MAX_OUTPUT_BYTES = 512 * 1024; // 512 KB
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 300_000;

const BLOCKED_COMMAND_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  { regex: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\s+(\/|\\|~|\$HOME|[a-zA-Z]:\\?)(?=$|\s|;|&|\|)/i, reason: 'Recursive root deletion is blocked.' },
  { regex: /\b(format|diskpart|fdisk|mkfs)\b/i, reason: 'Disk formatting/partitioning commands are blocked.' },
  { regex: /\b(sudo|runas|chmod\s+777\s+\/)\b/i, reason: 'Privilege escalation commands are blocked.' },
  { regex: /\bgit\s+push\s+.*(--force|-f)\b/i, reason: 'Force push is blocked.' },
  { regex: /\bgit\s+reset\s+--hard\b/i, reason: 'Hard git reset is blocked.' },
  { regex: /\b(shutdown|reboot|Stop-Computer|Restart-Computer)\b/i, reason: 'System power commands are blocked.' },
];

const SENSITIVE_ENV_KEY = /(KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;

function sanitizeEnv(): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (SENSITIVE_ENV_KEY.test(key)) continue;
    clean[key] = value;
  }
  return clean;
}

function defaultShellForPlatform(): ShellKind {
  return process.platform === 'win32' ? 'powershell' : 'bash';
}

function resolveShellInvocation(shell: ShellKind, command: string): { cmd: string; args: string[] } {
  switch (shell) {
    case 'powershell':
      return { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', command] };
    case 'cmd':
      return { cmd: 'cmd.exe', args: ['/d', '/s', '/c', command] };
    case 'bash':
      return { cmd: 'bash', args: ['-c', command] };
    case 'sh':
      return { cmd: 'sh', args: ['-c', command] };
  }
}

export class TerminalService {
  private readonly sessions = new Map<string, InternalSession>();
  private readonly outputListeners = new Set<(event: TerminalOutputEvent) => void>();
  private readonly exitListeners = new Set<(event: TerminalExitEvent) => void>();

  constructor(private readonly registry: WorkspacePathRegistry) {}

  onOutput(listener: (event: TerminalOutputEvent) => void): () => void {
    this.outputListeners.add(listener);
    return () => this.outputListeners.delete(listener);
  }

  onExit(listener: (event: TerminalExitEvent) => void): () => void {
    this.exitListeners.add(listener);
    return () => this.exitListeners.delete(listener);
  }

  validateCommandSafety(command: string): void {
    const trimmed = command.trim();
    if (!trimmed) {
      throw new BridgeError(400, 'INVALID_COMMAND', 'Command cannot be empty.');
    }
    for (const rule of BLOCKED_COMMAND_PATTERNS) {
      if (rule.regex.test(trimmed)) {
        throw new BridgeError(403, 'DANGEROUS_COMMAND_BLOCKED', rule.reason);
      }
    }
  }

  runCommand(options: {
    rootId: string;
    command: string;
    cwd?: string;
    shell?: ShellKind;
    timeoutMs?: number;
    approved: boolean;
  }): TerminalSessionSummary {
    if (!options.approved) {
      throw new BridgeError(
        403,
        'APPROVAL_REQUIRED',
        'Explicit user approval is required before executing terminal commands.',
      );
    }

    this.validateCommandSafety(options.command);

    const safeCwd = this.registry.resolveSafePath(options.rootId, options.cwd ?? '', {
      allowRoot: true,
      mustExist: true,
    });

    const shell = options.shell ?? defaultShellForPlatform();
    const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(1000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS));
    const invocation = resolveShellInvocation(shell, options.command);
    const sessionId = `term-${crypto.randomBytes(6).toString('hex')}`;

    const proc = spawn(invocation.cmd, invocation.args, {
      cwd: safeCwd.fullPath,
      env: sanitizeEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const session: InternalSession = {
      sessionId,
      rootId: options.rootId,
      command: options.command,
      cwd: safeCwd.relativePath || '.',
      shell,
      status: 'running',
      exitCode: null,
      startedAt: new Date().toISOString(),
      outputTruncated: false,
      proc,
      output: '',
      timer: null,
    };

    const appendOutput = (stream: 'stdout' | 'stderr', data: Buffer) => {
      if (session.outputTruncated) return;
      const chunk = data.toString('utf8');
      if (Buffer.byteLength(session.output, 'utf8') + data.byteLength > MAX_OUTPUT_BYTES) {
        session.outputTruncated = true;
        const notice = '\n[nexus-terminal] Output truncated (512 KB limit reached).\n';
        session.output += notice;
        this.emitOutput({ sessionId, rootId: options.rootId, stream, chunk: notice, timestamp: new Date().toISOString() });
        return;
      }
      session.output += chunk;
      this.emitOutput({ sessionId, rootId: options.rootId, stream, chunk, timestamp: new Date().toISOString() });
    };

    proc.stdout?.on('data', (d: Buffer) => appendOutput('stdout', d));
    proc.stderr?.on('data', (d: Buffer) => appendOutput('stderr', d));

    const finish = (status: TerminalExitEvent['status'], exitCode: number | null) => {
      if (session.status !== 'running') return;
      if (session.timer) {
        clearTimeout(session.timer);
        session.timer = null;
      }
      session.status = status;
      session.exitCode = exitCode;
      session.endedAt = new Date().toISOString();
      this.emitExit({ sessionId, rootId: options.rootId, exitCode, status, timestamp: session.endedAt });
    };

    proc.on('error', (err) => {
      session.output += `\n[nexus-terminal] Process error: ${err.message}\n`;
      finish('error', -1);
    });

    proc.on('close', (code) => {
      finish(code === 0 ? 'exited' : 'exited', code);
    });

    session.timer = setTimeout(() => {
      if (session.status === 'running') {
        proc.kill('SIGTERM');
        setTimeout(() => {
          if (session.status === 'running') proc.kill('SIGKILL');
        }, 1500);
        finish('timed_out', null);
      }
    }, timeoutMs);

    this.sessions.set(sessionId, session);
    return this.toSummary(session);
  }

  getOutput(sessionId: string): { session: TerminalSessionSummary; output: string } {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new BridgeError(404, 'SESSION_NOT_FOUND', 'Terminal session not found.');
    }
    return { session: this.toSummary(session), output: session.output };
  }

  stopSession(sessionId: string): TerminalSessionSummary {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new BridgeError(404, 'SESSION_NOT_FOUND', 'Terminal session not found.');
    }
    if (session.status === 'running') {
      if (session.timer) {
        clearTimeout(session.timer);
        session.timer = null;
      }
      session.proc.kill('SIGTERM');
      session.status = 'killed';
      session.endedAt = new Date().toISOString();
      this.emitExit({
        sessionId,
        rootId: session.rootId,
        exitCode: session.exitCode,
        status: 'killed',
        timestamp: session.endedAt,
      });
    }
    return this.toSummary(session);
  }

  listSessions(rootId?: string): TerminalSessionSummary[] {
    const list = Array.from(this.sessions.values());
    return (rootId ? list.filter((s) => s.rootId === rootId) : list).map((s) => this.toSummary(s));
  }

  killAll(): void {
    for (const session of this.sessions.values()) {
      if (session.status === 'running') {
        if (session.timer) clearTimeout(session.timer);
        session.proc.kill('SIGTERM');
      }
    }
  }

  private emitOutput(event: TerminalOutputEvent): void {
    for (const listener of this.outputListeners) listener(event);
  }

  private emitExit(event: TerminalExitEvent): void {
    for (const listener of this.exitListeners) listener(event);
  }

  private toSummary(s: InternalSession): TerminalSessionSummary {
    return {
      sessionId: s.sessionId,
      rootId: s.rootId,
      command: s.command,
      cwd: s.cwd,
      shell: s.shell,
      status: s.status,
      exitCode: s.exitCode,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      outputTruncated: s.outputTruncated,
    };
  }
}
