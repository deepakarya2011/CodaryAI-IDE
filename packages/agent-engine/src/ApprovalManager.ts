export interface CommandSafetyResult {
  allowed: boolean;
  reason?: string;
}

const BLOCKED_COMMAND_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  { regex: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\s+(\/|\\|~|\$HOME|[a-zA-Z]:\\?)(?=$|\s|;|&|\|)/i, reason: 'Recursive root deletion is blocked.' },
  { regex: /\b(format|diskpart|fdisk|mkfs)\b/i, reason: 'Disk formatting/partitioning commands are blocked.' },
  { regex: /\b(sudo|runas|chmod\s+777\s+\/)\b/i, reason: 'Privilege escalation commands are blocked.' },
  { regex: /\bgit\s+push\s+.*(--force|-f)\b/i, reason: 'Force push is blocked by default safety rules.' },
  { regex: /\bgit\s+reset\s+--hard\b/i, reason: 'Hard git reset is blocked to prevent data loss.' },
  { regex: /\b(shutdown|reboot|Stop-Computer|Restart-Computer)\b/i, reason: 'System power commands are blocked.' },
  { regex: /\bRemove-Item\b.*-Recurse.*\b([a-zA-Z]:\\?|\/)\s*($|;|\|)/i, reason: 'Recursive root removal is blocked.' },
];

export function evaluateCommandSafety(command: string): CommandSafetyResult {
  const trimmed = command.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Command cannot be empty.' };
  }
  for (const rule of BLOCKED_COMMAND_PATTERNS) {
    if (rule.regex.test(trimmed)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true };
}

export interface ApprovalRequest {
  id: string;
  toolName: string;
  summary: string;
  args: Record<string, unknown>;
  decision: 'pending' | 'approved' | 'rejected';
}

export class ApprovalManager {
  private readonly requests = new Map<string, ApprovalRequest>();
  private readonly resolvers = new Map<string, (approved: boolean) => void>();

  requestApproval(id: string, toolName: string, summary: string, args: Record<string, unknown>): Promise<boolean> {
    const req: ApprovalRequest = { id, toolName, summary, args, decision: 'pending' };
    this.requests.set(id, req);
    return new Promise<boolean>((resolve) => {
      this.resolvers.set(id, resolve);
    });
  }

  resolve(id: string, approved: boolean): boolean {
    const req = this.requests.get(id);
    const resolver = this.resolvers.get(id);
    if (!req || !resolver) return false;
    req.decision = approved ? 'approved' : 'rejected';
    this.resolvers.delete(id);
    resolver(approved);
    return true;
  }

  cancelAll(): void {
    for (const [id, resolver] of this.resolvers.entries()) {
      const req = this.requests.get(id);
      if (req) req.decision = 'rejected';
      resolver(false);
    }
    this.resolvers.clear();
  }

  listPending(): ApprovalRequest[] {
    return Array.from(this.requests.values()).filter((r) => r.decision === 'pending');
  }
}
