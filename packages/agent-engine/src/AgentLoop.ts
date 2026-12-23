import type { AIChatMessage, AIUsage } from '@nexus/ai-core';
import { AgentPlanner, parseToolCallBlocks } from './AgentPlanner.js';
import { AgentState } from './AgentState.js';
import { ExecutionTracker } from './ExecutionTracker.js';
import type { ToolDispatcher } from './ToolDispatcher.js';
import type { AgentEvent, AgentMode } from './types.js';

export interface LLMRunner {
  generate(
    messages: AIChatMessage[],
    signal: AbortSignal,
    onDelta?: (text: string) => void,
  ): Promise<{ content: string; usage?: AIUsage }>;
}

export interface AgentLoopOptions {
  taskId: string;
  mode: AgentMode;
  goal: string;
  context?: string;
  maxIterations?: number;
  timeoutMs?: number;
  llm: LLMRunner;
  dispatcher: ToolDispatcher;
  signal: AbortSignal;
  onEvent: (event: AgentEvent) => void;
}

export class AgentLoop {
  private readonly planner = new AgentPlanner();

  async run(options: AgentLoopOptions) {
    const state = new AgentState(
      options.taskId,
      options.mode,
      options.goal,
      options.maxIterations ?? 6,
    );
    const tracker = new ExecutionTracker();

    const timeoutController = new AbortController();
    const timeoutId = options.timeoutMs
      ? setTimeout(() => timeoutController.abort(), options.timeoutMs)
      : null;

    const combinedSignal = timeoutController.signal;
    const onParentAbort = () => timeoutController.abort();
    options.signal.addEventListener('abort', onParentAbort, { once: true });

    try {
      if (options.mode === 'ask') {
        state.setPhase('inspecting_project');
        options.onEvent({ type: 'phase', phase: 'inspecting_project' });
        const messages: AIChatMessage[] = [
          {
            role: 'system',
            content:
              'You are in ASK mode (read-only). Answer accurately using the provided context. Never claim to have modified files or executed commands.',
          },
          {
            role: 'user',
            content: options.context ? `${options.context}\n\n${options.goal}` : options.goal,
          },
        ];
        const res = await options.llm.generate(messages, combinedSignal, (text) =>
          options.onEvent({ type: 'delta', text }),
        );
        state.addUsage(res.usage?.promptTokens, res.usage?.completionTokens);
        state.complete();
        const summary = tracker.buildSummary(state, res.content);
        options.onEvent({ type: 'phase', phase: 'completed' });
        options.onEvent({ type: 'summary', summary });
        return summary;
      }

      if (options.mode === 'plan') {
        state.setPhase('planning_changes');
        options.onEvent({ type: 'phase', phase: 'planning_changes' });
        const prompt = this.planner.buildPlanPrompt(options.goal, options.context ?? '');
        const res = await options.llm.generate(
          [{ role: 'user', content: prompt }],
          combinedSignal,
          (text) => options.onEvent({ type: 'delta', text }),
        );
        state.addUsage(res.usage?.promptTokens, res.usage?.completionTokens);
        const plan = this.planner.parsePlan(options.goal, res.content);
        options.onEvent({ type: 'plan', plan });
        state.setPhase('awaiting_plan_approval');
        options.onEvent({ type: 'phase', phase: 'awaiting_plan_approval' });
        const summary = tracker.buildSummary(state, res.content);
        options.onEvent({ type: 'summary', summary });
        return summary;
      }

      // Agent Mode — iterative tool-calling loop with max iteration guard
      const messages: AIChatMessage[] = [
        {
          role: 'system',
          content: [
            'You are Project Nexus Agent Mode. To invoke an approved tool, emit a fenced block:',
            '```tool_call',
            '{"tool":"read_file","args":{"path":"src/index.ts"}}',
            '```',
            'Only call tools when needed. When finished, respond directly with a concise summary without tool_call blocks.',
            options.context ?? '',
          ]
            .filter(Boolean)
            .join('\n\n'),
        },
        { role: 'user', content: options.goal },
      ];

      let lastAssistantText = '';
      while (state.incrementIteration()) {
        if (combinedSignal.aborted) {
          state.cancel();
          options.onEvent({ type: 'phase', phase: 'cancelled' });
          break;
        }

        state.setPhase('analyzing_errors');
        options.onEvent({ type: 'phase', phase: state.current.iteration === 1 ? 'inspecting_project' : 'analyzing_errors' });

        const res = await options.llm.generate(messages, combinedSignal, (text) =>
          options.onEvent({ type: 'delta', text }),
        );
        state.addUsage(res.usage?.promptTokens, res.usage?.completionTokens);
        lastAssistantText = res.content;

        const toolCalls = parseToolCallBlocks(res.content);
        if (toolCalls.length === 0) {
          state.complete();
          options.onEvent({ type: 'phase', phase: 'completed' });
          break;
        }

        messages.push({ role: 'assistant', content: res.content });

        for (const call of toolCalls) {
          if (combinedSignal.aborted) break;
          const record = await options.dispatcher.dispatch(call, {
            taskId: options.taskId,
            mode: options.mode,
            signal: combinedSignal,
            onEvent: (rec) => {
              tracker.recordTool(rec);
              if (rec.status === 'pending_approval') {
                state.setPhase('awaiting_command_approval');
                options.onEvent({ type: 'phase', phase: 'awaiting_command_approval' });
              }
              options.onEvent({
                type: rec.status === 'running' || rec.status === 'pending_approval' ? 'tool_call' : 'tool_result',
                record: rec,
              });
            },
          });

          messages.push({
            role: 'user',
            content: `Tool result (${record.toolName}, status=${record.status}):\n${record.output ?? record.error ?? ''}`,
          });
        }
      }

      if (state.current.phase !== 'completed' && state.current.phase !== 'cancelled') {
        state.complete();
        options.onEvent({ type: 'phase', phase: 'completed' });
      }

      const summary = tracker.buildSummary(state, lastAssistantText);
      options.onEvent({ type: 'summary', summary });
      return summary;
    } catch (err) {
      if (combinedSignal.aborted) {
        state.cancel();
        options.onEvent({ type: 'phase', phase: 'cancelled' });
      } else {
        const message = err instanceof Error ? err.message : String(err);
        state.fail(message);
        options.onEvent({ type: 'error', message });
        options.onEvent({ type: 'phase', phase: 'failed' });
      }
      const summary = tracker.buildSummary(state);
      options.onEvent({ type: 'summary', summary });
      return summary;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      options.signal.removeEventListener('abort', onParentAbort);
    }
  }
}
