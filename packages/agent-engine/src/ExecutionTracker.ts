import type { AgentState } from './AgentState.js';
import type { AgentTaskSummary, ToolExecutionRecord } from './types.js';

export class ExecutionTracker {
  private readonly records: ToolExecutionRecord[] = [];
  private filesStaged = 0;
  private filesAccepted = 0;

  recordTool(record: ToolExecutionRecord): void {
    const idx = this.records.findIndex((r) => r.id === record.id);
    if (idx >= 0) {
      this.records[idx] = record;
    } else {
      this.records.push(record);
    }
  }

  incrementStaged(): void {
    this.filesStaged += 1;
  }

  incrementAccepted(): void {
    this.filesAccepted += 1;
  }

  getTimeline(): ToolExecutionRecord[] {
    return [...this.records];
  }

  buildSummary(state: AgentState, finalMessage?: string): AgentTaskSummary {
    const snap = state.current;
    return {
      taskId: snap.taskId,
      mode: snap.mode,
      phase: snap.phase,
      iterations: snap.iteration,
      maxIterations: snap.maxIterations,
      filesStaged: this.filesStaged,
      filesAccepted: this.filesAccepted,
      toolCalls: this.records.length,
      promptTokens: snap.promptTokens,
      completionTokens: snap.completionTokens,
      durationMs: state.elapsedMs,
      finalMessage,
    };
  }
}
