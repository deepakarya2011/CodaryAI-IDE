import { evaluateCommandSafety, type ApprovalManager } from './ApprovalManager.js';
import type { ToolRegistry } from './ToolRegistry.js';
import type { AgentMode, AgentToolName, ToolCallRequest, ToolExecutionRecord } from './types.js';

export type ToolHandler = (
  args: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<string>;

export interface DispatchOptions {
  taskId: string;
  mode: AgentMode;
  signal: AbortSignal;
  onEvent?: (record: ToolExecutionRecord) => void;
  onApprovalNeeded?: (record: ToolExecutionRecord) => void;
}

export class ToolDispatcher {
  constructor(
    private readonly registry: ToolRegistry,
    private readonly handlers: Partial<Record<AgentToolName, ToolHandler>>,
    private readonly approvalManager: ApprovalManager,
  ) {}

  async dispatch(request: ToolCallRequest, options: DispatchOptions): Promise<ToolExecutionRecord> {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const spec = this.registry.get(request.toolName);

    const makeRecord = (
      status: ToolExecutionRecord['status'],
      extra?: Partial<ToolExecutionRecord>,
    ): ToolExecutionRecord => ({
      id: request.id,
      taskId: options.taskId,
      toolName: request.toolName,
      args: request.args,
      status,
      startedAt,
      finishedAt: status === 'pending_approval' || status === 'running' ? undefined : new Date().toISOString(),
      durationMs: status === 'pending_approval' || status === 'running' ? undefined : Date.now() - startMs,
      ...extra,
    });

    if (!spec) {
      const blocked = makeRecord('blocked', { error: `Unapproved tool: ${request.toolName}` });
      options.onEvent?.(blocked);
      return blocked;
    }

    const validation = this.registry.validateArgs(request.toolName, request.args);
    if (!validation.ok) {
      const failed = makeRecord('failed', { error: validation.error });
      options.onEvent?.(failed);
      return failed;
    }

    // Strict mode restrictions
    if (options.mode === 'ask' && spec.mutating) {
      const blocked = makeRecord('blocked', {
        error: `Ask Mode is read-only. Tool "${spec.name}" is not permitted.`,
      });
      options.onEvent?.(blocked);
      return blocked;
    }

    if (options.mode === 'plan' && spec.mutating) {
      const blocked = makeRecord('blocked', {
        error: `Plan Mode cannot execute mutating tool "${spec.name}" before plan approval.`,
      });
      options.onEvent?.(blocked);
      return blocked;
    }

    // Safety check for shell commands
    if (
      spec.name === 'run_command' ||
      spec.name === 'run_tests' ||
      spec.name === 'run_build' ||
      spec.name === 'run_typecheck'
    ) {
      const cmd = String(validation.data.command ?? '');
      const safety = evaluateCommandSafety(cmd);
      if (!safety.allowed) {
        const blocked = makeRecord('blocked', { error: safety.reason });
        options.onEvent?.(blocked);
        return blocked;
      }
    }

    if (spec.requiresApproval && spec.category === 'terminal') {
      const pending = makeRecord('pending_approval');
      options.onApprovalNeeded?.(pending);
      options.onEvent?.(pending);

      const approved = await this.approvalManager.requestApproval(
        request.id,
        spec.name,
        String(validation.data.command ?? spec.description),
        validation.data,
      );
      if (!approved || options.signal.aborted) {
        const rejected = makeRecord('rejected', { error: 'Command rejected by user.' });
        options.onEvent?.(rejected);
        return rejected;
      }
    }

    const handler = this.handlers[spec.name];
    if (!handler) {
      const failed = makeRecord('failed', { error: `No handler registered for tool "${spec.name}".` });
      options.onEvent?.(failed);
      return failed;
    }

    options.onEvent?.(makeRecord('running'));
    try {
      const output = await handler(validation.data, options.signal);
      const done = makeRecord('succeeded', { output });
      options.onEvent?.(done);
      return done;
    } catch (err) {
      const failed = makeRecord('failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      options.onEvent?.(failed);
      return failed;
    }
  }
}
