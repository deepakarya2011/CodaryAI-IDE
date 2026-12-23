import { create } from 'zustand';
import { isDesktopApp } from '@/lib/desktop';

export type LeftView =
  | 'projects'
  | 'explorer'
  | 'search'
  | 'git'
  | 'extensions'
  | 'agents'
  | 'settings';

export type RightTab = 'chat' | 'agent' | 'plan';
export type BottomTab = 'terminal' | 'problems' | 'output' | 'debug' | 'logs' | 'tests';

interface UIState {
  leftSidebarOpen: boolean;
  leftSidebarWidth: number;
  rightSidebarOpen: boolean;
  rightSidebarWidth: number;
  bottomPanelOpen: boolean;
  bottomPanelHeight: number;
  activeLeftView: LeftView;
  activeRightTab: RightTab;
  activeBottomTab: BottomTab;
  createProjectModalOpen: boolean;
  previewOpen: boolean;
  commandPaletteOpen: boolean;
  setLeftView: (view: LeftView) => void;
  toggleLeftSidebar: () => void;
  setLeftSidebarWidth: (width: number) => void;
  setRightTab: (tab: RightTab) => void;
  toggleRightSidebar: () => void;
  setRightSidebarWidth: (width: number) => void;
  setBottomTab: (tab: BottomTab) => void;
  toggleBottomPanel: () => void;
  setBottomPanelHeight: (height: number) => void;
  setCreateProjectModalOpen: (open: boolean) => void;
  setPreviewOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

export const useUIStore = create<UIState>((set) => ({
  leftSidebarOpen: true,
  leftSidebarWidth: 264,
  rightSidebarOpen: true,
  rightSidebarWidth: 340,
  bottomPanelOpen: true,
  bottomPanelHeight: 200,
  activeLeftView: isDesktopApp() ? 'explorer' : 'projects',
  activeRightTab: 'agent',
  activeBottomTab: 'terminal',
  createProjectModalOpen: false,
  previewOpen: false,
  commandPaletteOpen: false,

  setLeftView: (view) =>
    set((state) => ({
      activeLeftView: view,
      leftSidebarOpen: state.activeLeftView === view ? !state.leftSidebarOpen : true,
    })),
  toggleLeftSidebar: () => set((s) => ({ leftSidebarOpen: !s.leftSidebarOpen })),
  setLeftSidebarWidth: (width) =>
    set({ leftSidebarWidth: Math.min(480, Math.max(190, width)) }),

  setRightTab: (tab) => set({ activeRightTab: tab, rightSidebarOpen: true }),
  toggleRightSidebar: () => set((s) => ({ rightSidebarOpen: !s.rightSidebarOpen })),
  setRightSidebarWidth: (width) =>
    set({ rightSidebarWidth: Math.min(600, Math.max(260, width)) }),

  setBottomTab: (tab) => set({ activeBottomTab: tab, bottomPanelOpen: true }),
  toggleBottomPanel: () => set((s) => ({ bottomPanelOpen: !s.bottomPanelOpen })),
  setBottomPanelHeight: (height) =>
    set({ bottomPanelHeight: Math.min(460, Math.max(120, height)) }),

  setCreateProjectModalOpen: (open) => set({ createProjectModalOpen: open }),
  setPreviewOpen: (open) => set({ previewOpen: open }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
}));
