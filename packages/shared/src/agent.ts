export const AGENT_TOOL_NAMES = [
  'list_files',
  'read_file',
  'search_files',
  'create_file',
  'edit_file',
  'delete_file',
  'rename_file',
  'run_command',
  'get_git_status',
  'read_terminal_output',
] as const;

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

export type AgentSessionStatus =
  | 'idle'
  | 'planning'
  | 'awaiting_approval'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface AgentTaskDTO {
  id: string;
  sessionId: string;
  order: number;
  title: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'skipped';
}
