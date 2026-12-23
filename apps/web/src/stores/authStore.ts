import type { UserProfile } from '@nexus/shared';
import { create } from 'zustand';
import { api, getStoredToken, setStoredToken } from '@/lib/api';
import { isDesktopApp } from '@/lib/desktop';
import { connectSocket, disconnectSocket } from '@/lib/socket';

interface AuthState {
  user: UserProfile | null;
  token: string | null;
  initialized: boolean;
  authModalOpen: boolean;
  hydrate: () => Promise<void>;
  setSession: (token: string, user: UserProfile) => void;
  logout: () => void;
  setAuthModalOpen: (open: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: getStoredToken(),
  initialized: false,
  authModalOpen: false,

  hydrate: async () => {
    if (isDesktopApp()) {
      set({ initialized: true, user: null, token: null, authModalOpen: false });
      return;
    }
    const token = getStoredToken();
    if (!token) {
      set({ initialized: true, user: null, token: null });
      return;
    }
    try {
      const { user } = await api.auth.me();
      connectSocket();
      set({ user, token, initialized: true });
    } catch {
      setStoredToken(null);
      disconnectSocket();
      set({ user: null, token: null, initialized: true });
    }
  },

  setSession: (token, user) => {
    setStoredToken(token);
    connectSocket();
    set({ token, user, authModalOpen: false });
  },

  logout: () => {
    setStoredToken(null);
    disconnectSocket();
    set({ token: null, user: null });
  },

  setAuthModalOpen: (open) => {
    if (isDesktopApp()) {
      set({ authModalOpen: false });
      return;
    }
    set({ authModalOpen: open });
  },
}));
