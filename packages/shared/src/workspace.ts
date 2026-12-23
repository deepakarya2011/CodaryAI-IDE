import { z } from 'zod';

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1, 'Workspace name is required').max(80),
  description: z.string().trim().max(400).optional(),
});

export const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(400).optional(),
  activeProjectId: z.string().nullable().optional(),
  layoutState: z
    .object({
      leftSidebarOpen: z.boolean().optional(),
      leftSidebarWidth: z.number().min(180).max(520).optional(),
      rightSidebarOpen: z.boolean().optional(),
      rightSidebarWidth: z.number().min(260).max(640).optional(),
      bottomPanelOpen: z.boolean().optional(),
      bottomPanelHeight: z.number().min(120).max(500).optional(),
      activeLeftView: z.string().optional(),
      activeRightTab: z.string().optional(),
      activeBottomTab: z.string().optional(),
    })
    .optional(),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

export interface WorkspaceLayoutState {
  leftSidebarOpen: boolean;
  leftSidebarWidth: number;
  rightSidebarOpen: boolean;
  rightSidebarWidth: number;
  bottomPanelOpen: boolean;
  bottomPanelHeight: number;
  activeLeftView: string;
  activeRightTab: string;
  activeBottomTab: string;
}

export interface WorkspaceDTO {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  description?: string;
  activeProjectId?: string | null;
  layoutState: WorkspaceLayoutState;
  projectCount?: number;
  createdAt: string;
  updatedAt: string;
}
