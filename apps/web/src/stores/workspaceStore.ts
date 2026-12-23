import type { ProjectDTO, WorkspaceDTO } from '@nexus/shared';
import { create } from 'zustand';

interface WorkspaceState {
  workspaces: WorkspaceDTO[];
  activeWorkspaceId: string | null;
  projects: ProjectDTO[];
  activeProjectId: string | null;
  setWorkspaces: (workspaces: WorkspaceDTO[]) => void;
  setActiveWorkspaceId: (id: string | null) => void;
  setProjects: (projects: ProjectDTO[]) => void;
  setActiveProjectId: (id: string | null) => void;
  getActiveWorkspace: () => WorkspaceDTO | null;
  getActiveProject: () => ProjectDTO | null;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  workspaces: [],
  activeWorkspaceId: null,
  projects: [],
  activeProjectId: null,

  setWorkspaces: (workspaces) =>
    set((state) => ({
      workspaces,
      activeWorkspaceId:
        state.activeWorkspaceId && workspaces.some((w) => w.id === state.activeWorkspaceId)
          ? state.activeWorkspaceId
          : (workspaces[0]?.id ?? null),
    })),

  setActiveWorkspaceId: (id) => set({ activeWorkspaceId: id }),

  setProjects: (projects) =>
    set((state) => ({
      projects,
      activeProjectId:
        state.activeProjectId && projects.some((p) => p.id === state.activeProjectId)
          ? state.activeProjectId
          : (projects[0]?.id ?? null),
    })),

  setActiveProjectId: (id) => set({ activeProjectId: id }),

  getActiveWorkspace: () => {
    const { workspaces, activeWorkspaceId } = get();
    return workspaces.find((w) => w.id === activeWorkspaceId) ?? null;
  },

  getActiveProject: () => {
    const { projects, activeProjectId } = get();
    return projects.find((p) => p.id === activeProjectId) ?? null;
  },
}));
