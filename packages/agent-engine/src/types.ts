export type AgentMode = 'ask' | 'plan' | 'agent';

export type AgentPhase =
  | 'idle'
  | 'inspecting_project'
  | 'reading_files'
  | 'planning_changes'
  | 'awaiting_plan_approval'
  | 'editing_files'
  | 'awaiting_command_approval'
  | 'running_command'
  | 'running_tests'
  | 'analyzing_errors'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AgentToolName =
  // Project tools
  | 'list_files'
  | 'read_file'
  | 'search_files'
  | 'inspect_project'
  | 'get_project_structure'
  // File tools
  | 'create_file'
  | 'edit_file'
  | 'apply_patch'
  | 'rename_file'
  | 'delete_file'
  // Terminal tools
  | 'run_command'
  | 'get_command_output'
  | 'stop_command'
  // Testing tools
  | 'run_tests'
  | 'run_build'
  | 'run_typecheck';

export type ToolCategory = 'project' | 'file' | 'terminal' | 'testing';

export interface ToolCallRequest {
  id: string;
  toolName: AgentToolName;
  args: Record<string, unknown>;
}

export interface ToolExecutionRecord {
  id: string;
  taskId: string;
  toolName: AgentToolName;
  args: Record<string, unknown>;
  status: 'pending_approval' | 'running' | 'succeeded' | 'failed' | 'rejected' | 'blocked';
  output?: string;
  error?: string;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
}

export interface StagedFileChange {
  id: string;
  taskId: string;
  path: string;
  action: 'create' | 'edit' | 'delete' | 'rename';
  newPath?: string;
  originalContent: string;
  proposedContent: string;
  baseMtimeMs?: number;
  status: 'pending' | 'accepted' | 'rejected' | 'conflict';
  error?: string;
}

export interface CheckpointFileSnapshot {
  path: string;
  existed: boolean;
  content: string;
  mtimeMs?: number;
}

export interface CheckpointRecord {
  id: string;
  taskId: string;
  label: string;
  createdAt: string;
  files: CheckpointFileSnapshot[];
}

export interface AgentPlanStep {
  order: number;
  title: string;
  targetFiles: string[];
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
}

export interface AgentPlan {
  goal: string;
  summary: string;
  steps: AgentPlanStep[];
  filesToModify: string[];
}

export interface AgentTaskSummary {
  taskId: string;
  mode: AgentMode;
  phase: AgentPhase;
  iterations: number;
  maxIterations: number;
  filesStaged: number;
  filesAccepted: number;
  toolCalls: number;
  promptTokens: number;
  completionTokens: number;
  durationMs: number;
  finalMessage?: string;
}

export type AgentEvent =
  | { type: 'phase'; phase: AgentPhase; message?: string }
  | { type: 'plan'; plan: AgentPlan }
  | { type: 'tool_call'; record: ToolExecutionRecord }
  | { type: 'tool_result'; record: ToolExecutionRecord }
  | { type: 'staged_change'; change: StagedFileChange }
  | { type: 'checkpoint'; checkpoint: CheckpointRecord }
  | { type: 'delta'; text: string }
  | { type: 'summary'; summary: AgentTaskSummary }
  | { type: 'error'; message: string };
