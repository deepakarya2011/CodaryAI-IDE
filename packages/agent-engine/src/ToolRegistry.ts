import { z, type ZodTypeAny } from 'zod';
import type { AgentToolName, ToolCategory } from './types.js';

export interface RegisteredToolSpec {
  name: AgentToolName;
  category: ToolCategory;
  description: string;
  mutating: boolean;
  requiresApproval: boolean;
  schema: ZodTypeAny;
}

export const TOOL_SCHEMAS: Record<AgentToolName, ZodTypeAny> = {
  // Project tools
  list_files: z.object({
    path: z.string().default(''),
    depth: z.number().int().min(1).max(4).default(2),
  }),
  read_file: z.object({
    path: z.string().min(1),
  }),
  search_files: z.object({
    query: z.string().min(1).max(200),
    limit: z.number().int().min(1).max(100).default(30),
  }),
  inspect_project: z.object({}),
  get_project_structure: z.object({
    maxDepth: z.number().int().min(1).max(4).default(2),
  }),

  // File tools
  create_file: z.object({
    path: z.string().min(1),
    content: z.string(),
  }),
  edit_file: z.object({
    path: z.string().min(1),
    content: z.string(),
    summary: z.string().max(240).optional(),
  }),
  apply_patch: z.object({
    path: z.string().min(1),
    search: z.string().min(1),
    replace: z.string(),
  }),
  rename_file: z.object({
    oldPath: z.string().min(1),
    newPath: z.string().min(1),
  }),
  delete_file: z.object({
    path: z.string().min(1),
    recursive: z.boolean().default(false),
  }),

  // Terminal tools
  run_command: z.object({
    command: z.string().min(1).max(2000),
    cwd: z.string().default(''),
    shell: z.enum(['powershell', 'cmd', 'bash', 'sh']).optional(),
    timeoutMs: z.number().int().min(1000).max(300_000).default(60_000),
  }),
  get_command_output: z.object({
    sessionId: z.string().min(1),
  }),
  stop_command: z.object({
    sessionId: z.string().min(1),
  }),

  // Testing tools
  run_tests: z.object({
    command: z.string().default('npm test'),
  }),
  run_build: z.object({
    command: z.string().default('npm run build'),
  }),
  run_typecheck: z.object({
    command: z.string().default('npm run typecheck'),
  }),
};

const TOOL_SPECS: RegisteredToolSpec[] = [
  { name: 'list_files', category: 'project', description: 'List files in a directory.', mutating: false, requiresApproval: false, schema: TOOL_SCHEMAS.list_files },
  { name: 'read_file', category: 'project', description: 'Read a UTF-8 file from the workspace.', mutating: false, requiresApproval: false, schema: TOOL_SCHEMAS.read_file },
  { name: 'search_files', category: 'project', description: 'Search workspace files by name.', mutating: false, requiresApproval: false, schema: TOOL_SCHEMAS.search_files },
  { name: 'inspect_project', category: 'project', description: 'Inspect root manifests and project metadata.', mutating: false, requiresApproval: false, schema: TOOL_SCHEMAS.inspect_project },
  { name: 'get_project_structure', category: 'project', description: 'Return workspace directory tree summary.', mutating: false, requiresApproval: false, schema: TOOL_SCHEMAS.get_project_structure },

  { name: 'create_file', category: 'file', description: 'Stage creation of a new file.', mutating: true, requiresApproval: true, schema: TOOL_SCHEMAS.create_file },
  { name: 'edit_file', category: 'file', description: 'Stage a full file edit for diff review.', mutating: true, requiresApproval: true, schema: TOOL_SCHEMAS.edit_file },
  { name: 'apply_patch', category: 'file', description: 'Stage a targeted search/replace patch.', mutating: true, requiresApproval: true, schema: TOOL_SCHEMAS.apply_patch },
  { name: 'rename_file', category: 'file', description: 'Stage renaming or moving a file.', mutating: true, requiresApproval: true, schema: TOOL_SCHEMAS.rename_file },
  { name: 'delete_file', category: 'file', description: 'Stage deletion of a file (requires approval).', mutating: true, requiresApproval: true, schema: TOOL_SCHEMAS.delete_file },

  { name: 'run_command', category: 'terminal', description: 'Run a workspace command with approval.', mutating: true, requiresApproval: true, schema: TOOL_SCHEMAS.run_command },
  { name: 'get_command_output', category: 'terminal', description: 'Read output of a running/finished command.', mutating: false, requiresApproval: false, schema: TOOL_SCHEMAS.get_command_output },
  { name: 'stop_command', category: 'terminal', description: 'Stop a running command session.', mutating: true, requiresApproval: false, schema: TOOL_SCHEMAS.stop_command },

  { name: 'run_tests', category: 'testing', description: 'Run project test suite with approval.', mutating: true, requiresApproval: true, schema: TOOL_SCHEMAS.run_tests },
  { name: 'run_build', category: 'testing', description: 'Run project build with approval.', mutating: true, requiresApproval: true, schema: TOOL_SCHEMAS.run_build },
  { name: 'run_typecheck', category: 'testing', description: 'Run TypeScript typecheck with approval.', mutating: true, requiresApproval: true, schema: TOOL_SCHEMAS.run_typecheck },
];

export class ToolRegistry {
  private readonly tools = new Map<AgentToolName, RegisteredToolSpec>();

  constructor() {
    for (const spec of TOOL_SPECS) {
      this.tools.set(spec.name, spec);
    }
  }

  get(name: string): RegisteredToolSpec | undefined {
    return this.tools.get(name as AgentToolName);
  }

  list(): RegisteredToolSpec[] {
    return Array.from(this.tools.values());
  }

  validateArgs(name: string, args: unknown): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
    const spec = this.get(name);
    if (!spec) {
      return { ok: false, error: `Unknown or unapproved tool: ${name}` };
    }
    const parsed = spec.schema.safeParse(args ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        error: `Invalid arguments for ${name}: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`,
      };
    }
    return { ok: true, data: parsed.data as Record<string, unknown> };
  }
}
