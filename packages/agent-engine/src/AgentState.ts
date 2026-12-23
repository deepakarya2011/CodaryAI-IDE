import type { AgentMode, AgentPhase } from './types.js';

export interface AgentStateSnapshot {
  taskId: string;
  mode: AgentMode;
  phase: AgentPhase;
  goal: string;
  iteration: number;
  maxIterations: number;
  startedAt: number;
  promptTokens: number;
  completionTokens: number;
  aborted: boolean;
  lastError: string | null;
}

export class AgentState {
  private snapshot: AgentStateSnapshot;

  constructor(taskId: string, mode: AgentMode, goal: string, maxIterations = 8) {
    this.snapshot = {
      taskId,
      mode,
      phase: 'idle',
      goal,
      iteration: 0,
      maxIterations: Math.max(1, Math.min(25, maxIterations)),
      startedAt: Date.now(),
      promptTokens: 0,
      completionTokens: 0,
      aborted: false,
      lastError: null,
    };
  }

  get current(): Readonly<AgentStateSnapshot> {
    return this.snapshot;
  }

  setPhase(phase: AgentPhase): void {
    this.snapshot = { ...this.snapshot, phase };
  }

  incrementIteration(): boolean {
    if (this.snapshot.iteration >= this.snapshot.maxIterations) {
      return false;
    }
    this.snapshot = { ...this.snapshot, iteration: this.snapshot.iteration + 1 };
    return true;
  }

  addUsage(promptTokens = 0, completionTokens = 0): void {
    this.snapshot = {
      ...this.snapshot,
      promptTokens: this.snapshot.promptTokens + promptTokens,
      completionTokens: this.snapshot.completionTokens + completionTokens,
    };
  }

  fail(errorMessage: string): void {
    this.snapshot = {
      ...this.snapshot,
      phase: 'failed',
      lastError: errorMessage,
    };
  }

  cancel(): void {
    this.snapshot = {
      ...this.snapshot,
      phase: 'cancelled',
      aborted: true,
    };
  }

  complete(): void {
    this.snapshot = {
      ...this.snapshot,
      phase: 'completed',
    };
  }

  get elapsedMs(): number {
    return Date.now() - this.snapshot.startedAt;
  }
}
