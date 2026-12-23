import { AgentExecutor } from './AgentExecutor.js';
import { AgentLoop, type AgentLoopOptions } from './AgentLoop.js';
import { ApprovalManager } from './ApprovalManager.js';
import { ContextManager } from './ContextManager.js';
import { ToolDispatcher, type ToolHandler } from './ToolDispatcher.js';
import { ToolRegistry } from './ToolRegistry.js';
import type { AgentToolName } from './types.js';

export class AgentOrchestrator {
  readonly registry = new ToolRegistry();
  readonly approvalManager = new ApprovalManager();
  readonly contextManager = new ContextManager();
  readonly executor = new AgentExecutor();
  private readonly loop = new AgentLoop();
  private activeController: AbortController | null = null;

  createDispatcher(handlers: Partial<Record<AgentToolName, ToolHandler>>): ToolDispatcher {
    return new ToolDispatcher(this.registry, handlers, this.approvalManager);
  }

  async runTask(options: Omit<AgentLoopOptions, 'signal'>) {
    this.stop();
    const controller = new AbortController();
    this.activeController = controller;
    try {
      return await this.loop.run({ ...options, signal: controller.signal });
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }

  stop(): void {
    this.approvalManager.cancelAll();
    this.activeController?.abort();
    this.activeController = null;
  }
}
