import { describe, expect, it, vi } from 'vitest';
import {
  AgentOrchestrator,
  AgentPlanner,
  AgentState,
  evaluateCommandSafety,
  parseToolCallBlocks,
  type AgentEvent,
  type FileIOBridge,
} from './index.js';

function createMemoryIO(initial: Record<string, string> = {}): FileIOBridge {
  const files = new Map<string, { content: string; mtimeMs: number }>();
  let clock = 1000;
  for (const [k, v] of Object.entries(initial)) {
    files.set(k, { content: v, mtimeMs: clock++ });
  }
  return {
    async readFile(path) {
      return files.get(path) ?? null;
    },
    async writeFile(path, content) {
      files.set(path, { content, mtimeMs: clock++ });
    },
    async deleteFile(path) {
      files.delete(path);
    },
    async renameFile(oldPath, newPath) {
      const existing = files.get(oldPath);
      if (existing) {
        files.set(newPath, existing);
        files.delete(oldPath);
      }
    },
  };
}

describe('@nexus/agent-engine Phase 4', () => {
  it('enforces state transitions and iteration limits', () => {
    const state = new AgentState('t1', 'agent', 'Fix bug', 2);
    expect(state.current.phase).toBe('idle');
    expect(state.incrementIteration()).toBe(true);
    expect(state.incrementIteration()).toBe(true);
    expect(state.incrementIteration()).toBe(false);
    state.complete();
    expect(state.current.phase).toBe('completed');
  });

  it('registers all 16 approved tools and validates Zod args', () => {
    const orch = new AgentOrchestrator();
    expect(orch.registry.list().length).toBe(16);
    expect(orch.registry.validateArgs('read_file', { path: 'a.ts' }).ok).toBe(true);
    expect(orch.registry.validateArgs('read_file', {}).ok).toBe(false);
    expect(orch.registry.validateArgs('unknown_tool', {}).ok).toBe(false);
  });

  it('blocks dangerous shell commands', () => {
    expect(evaluateCommandSafety('rm -rf /').allowed).toBe(false);
    expect(evaluateCommandSafety('format C:').allowed).toBe(false);
    expect(evaluateCommandSafety('sudo apt update').allowed).toBe(false);
    expect(evaluateCommandSafety('git push --force origin main').allowed).toBe(false);
    expect(evaluateCommandSafety('git reset --hard HEAD~1').allowed).toBe(false);
    expect(evaluateCommandSafety('npm test').allowed).toBe(true);
  });

  it('blocks mutating tools in Ask and Plan modes', async () => {
    const orch = new AgentOrchestrator();
    const dispatcher = orch.createDispatcher({
      create_file: async () => 'created',
    });

    const controller = new AbortController();
    const askRes = await dispatcher.dispatch(
      { id: '1', toolName: 'create_file', args: { path: 'x.ts', content: 'hi' } },
      { taskId: 't1', mode: 'ask', signal: controller.signal },
    );
    expect(askRes.status).toBe('blocked');

    const planRes = await dispatcher.dispatch(
      { id: '2', toolName: 'create_file', args: { path: 'x.ts', content: 'hi' } },
      { taskId: 't1', mode: 'plan', signal: controller.signal },
    );
    expect(planRes.status).toBe('blocked');
  });

  it('requires explicit approval for terminal commands', async () => {
    const orch = new AgentOrchestrator();
    const runSpy = vi.fn(async () => 'ok');
    const dispatcher = orch.createDispatcher({ run_command: runSpy });
    const controller = new AbortController();

    const pendingPromise = dispatcher.dispatch(
      { id: 'cmd-1', toolName: 'run_command', args: { command: 'npm test' } },
      {
        taskId: 't1',
        mode: 'agent',
        signal: controller.signal,
        onApprovalNeeded: (rec) => {
          setTimeout(() => orch.approvalManager.resolve(rec.id, true), 10);
        },
      },
    );

    const result = await pendingPromise;
    expect(result.status).toBe('succeeded');
    expect(runSpy).toHaveBeenCalledTimes(1);
  });

  it('parses plans and tool_call fallback blocks', () => {
    const planner = new AgentPlanner();
    const plan = planner.parsePlan(
      'Add auth',
      '1. Update `src/auth.ts`\n2. Add test `src/auth.test.ts`',
    );
    expect(plan.steps).toHaveLength(2);
    expect(plan.filesToModify).toEqual(['src/auth.ts', 'src/auth.test.ts']);

    const calls = parseToolCallBlocks(
      'Let me inspect:\n```tool_call\n{"tool":"read_file","args":{"path":"package.json"}}\n```',
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].toolName).toBe('read_file');

    // Regression: CRLF line endings & repeated calls must not leak regex lastIndex
    const crlfCalls1 = parseToolCallBlocks(
      '```tool_call\r\n{"tool":"list_files","args":{"path":"","depth":2}}\r\n```',
    );
    const crlfCalls2 = parseToolCallBlocks(
      '```tool_call\r\n{"tool":"create_file","args":{"path":"a.ts","content":"export {}"}}\r\n```',
    );
    expect(crlfCalls1).toHaveLength(1);
    expect(crlfCalls1[0].toolName).toBe('list_files');
    expect(crlfCalls2).toHaveLength(1);
    expect(crlfCalls2[0].toolName).toBe('create_file');
  });

  it('creates checkpoints, detects conflicts, and rolls back cleanly', async () => {
    const orch = new AgentOrchestrator();
    const io = createMemoryIO({ 'src/index.ts': 'const a = 1;' });

    const cp = await orch.executor.createCheckpoint('t1', 'Before edit', ['src/index.ts'], io);
    const original = await io.readFile('src/index.ts');

    // Apply clean edit
    const applied = await orch.executor.applyChange(
      {
        id: 'c1',
        taskId: 't1',
        path: 'src/index.ts',
        action: 'edit',
        originalContent: 'const a = 1;',
        proposedContent: 'const a = 2;',
        baseMtimeMs: original?.mtimeMs,
        status: 'pending',
      },
      io,
    );
    expect(applied.status).toBe('accepted');
    expect((await io.readFile('src/index.ts'))?.content).toBe('const a = 2;');

    // Detect conflict with stale mtime
    const conflict = await orch.executor.applyChange(
      {
        id: 'c2',
        taskId: 't1',
        path: 'src/index.ts',
        action: 'edit',
        originalContent: 'const a = 1;',
        proposedContent: 'const a = 3;',
        baseMtimeMs: 1,
        status: 'pending',
      },
      io,
    );
    expect(conflict.status).toBe('conflict');

    // Rollback checkpoint
    expect(await orch.executor.restoreCheckpoint(cp.id, io)).toBe(true);
    expect((await io.readFile('src/index.ts'))?.content).toBe('const a = 1;');
  });

  it('runs bounded agent loop with cancellation support', async () => {
    const orch = new AgentOrchestrator();
    const events: AgentEvent[] = [];
    const dispatcher = orch.createDispatcher({
      read_file: async () => 'export const ok = true;',
    });

    let callCount = 0;
    const summary = await orch.runTask({
      taskId: 'loop-1',
      mode: 'agent',
      goal: 'Read index.ts and summarize',
      maxIterations: 4,
      dispatcher,
      llm: {
        async generate() {
          callCount += 1;
          if (callCount === 1) {
            return {
              content: '```tool_call\n{"tool":"read_file","args":{"path":"index.ts"}}\n```',
              usage: { promptTokens: 10, completionTokens: 5 },
            };
          }
          return {
            content: 'Done! index.ts exports ok = true.',
            usage: { promptTokens: 12, completionTokens: 8 },
          };
        },
      },
      onEvent: (e) => events.push(e),
    });

    expect(summary.phase).toBe('completed');
    expect(summary.iterations).toBe(2);
    expect(summary.toolCalls).toBeGreaterThanOrEqual(1);
    expect(summary.promptTokens).toBe(22);
    expect(events.some((e) => e.type === 'phase' && e.phase === 'completed')).toBe(true);
  });
});
