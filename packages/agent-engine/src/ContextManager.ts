export interface ContextFileEntry {
  path: string;
  content: string;
  language?: string;
}

export interface ContextBuildInput {
  goal: string;
  agentsMd?: string;
  projectSummary?: string;
  files: ContextFileEntry[];
  maxTotalChars?: number;
}

/**
 * Builds a bounded prompt context from user-approved files and AGENTS.md.
 * Never sends an unbounded workspace dump to the provider.
 */
export class ContextManager {
  buildSystemContext(input: ContextBuildInput): string {
    const budget = input.maxTotalChars ?? 32_000;
    const sections: string[] = [];
    let used = 0;

    if (input.agentsMd?.trim()) {
      const block = `## Project Instructions (AGENTS.md)\n${input.agentsMd.trim().slice(0, 6000)}`;
      sections.push(block);
      used += block.length;
    }

    if (input.projectSummary?.trim()) {
      const block = `## Workspace Summary\n${input.projectSummary.trim().slice(0, 4000)}`;
      sections.push(block);
      used += block.length;
    }

    for (const file of input.files) {
      if (used >= budget) break;
      const remaining = budget - used;
      const snippet = file.content.slice(0, Math.min(remaining, 10_000));
      const block = `### File: ${file.path}\n\`\`\`${file.language ?? ''}\n${snippet}\n\`\`\``;
      sections.push(block);
      used += block.length;
    }

    return sections.join('\n\n');
  }
}
