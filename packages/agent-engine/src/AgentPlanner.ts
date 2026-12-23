import type { AgentPlan, AgentToolName, ToolCallRequest } from './types.js';

/**
 * Universal fallback parser for providers/models without native tool calling.
 * Extracts structured ```tool_call { "tool": "...", "args": {...} } ``` blocks.
 * Always creates a fresh RegExp instance to avoid global lastIndex state leaks.
 */
export function parseToolCallBlocks(text: string): ToolCallRequest[] {
  const calls: ToolCallRequest[] = [];
  const regex = /```tool_call[ \t]*\r?\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  let seq = 1;

  while ((match = regex.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim()) as {
        tool?: string;
        toolName?: string;
        args?: Record<string, unknown>;
      };
      const name = (parsed.tool || parsed.toolName) as AgentToolName | undefined;
      if (!name) continue;
      calls.push({
        id: `tc-${Date.now()}-${seq++}`,
        toolName: name,
        args: parsed.args && typeof parsed.args === 'object' ? parsed.args : {},
      });
    } catch {
      // Ignore malformed tool call blocks
    }
  }

  return calls;
}

export class AgentPlanner {
  buildPlanPrompt(goal: string, context: string): string {
    return [
      'You are the planner for Project Nexus (CodAryAI IDE).',
      'Produce a concise, actionable implementation plan in Markdown.',
      'List every file that will need to be created or modified.',
      'Do NOT pretend to have already modified files.',
      '',
      context ? `## Context\n${context}` : '',
      `## Task\n${goal}`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  parsePlan(goal: string, planText: string): AgentPlan {
    const lines = planText.split(/\r?\n/);
    const steps: AgentPlan['steps'] = [];
    const fileSet = new Set<string>();

    const fileRegex = /`([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)`/g;
    let fileMatch: RegExpExecArray | null;
    while ((fileMatch = fileRegex.exec(planText)) !== null) {
      fileSet.add(fileMatch[1]);
    }

    let order = 1;
    for (const line of lines) {
      const stepMatch = line.match(/^\s*(?:\d+\.|-|\*)\s+(.+)$/);
      if (stepMatch && stepMatch[1].trim().length > 4) {
        const title = stepMatch[1].trim().slice(0, 140);
        const targetFiles: string[] = [];
        const localFileRegex = /`([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)`/g;
        let fm: RegExpExecArray | null;
        while ((fm = localFileRegex.exec(title)) !== null) {
          targetFiles.push(fm[1]);
        }
        steps.push({ order: order++, title, targetFiles, status: 'pending' });
        if (steps.length >= 12) break;
      }
    }

    return {
      goal,
      summary: planText.trim().slice(0, 2000),
      steps,
      filesToModify: Array.from(fileSet),
    };
  }
}
