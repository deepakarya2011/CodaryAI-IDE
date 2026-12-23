import type { AIProviderSummary } from '@nexus/shared';
import { create } from 'zustand';

const SELECTED_PROVIDER_KEY = 'nexus.ai.selectedProviderId';
const SELECTED_MODEL_KEY = 'nexus.ai.selectedModel';

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string | null): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

interface AIStoreState {
  providers: AIProviderSummary[];
  selectedProviderId: string | null;
  selectedModel: string;
  providerManagerOpen: boolean;
  setProviders: (providers: AIProviderSummary[]) => void;
  setSelectedProviderId: (id: string | null) => void;
  setSelectedModel: (model: string) => void;
  setProviderManagerOpen: (open: boolean) => void;
  getSelectedProvider: () => AIProviderSummary | null;
}

/**
 * NOTE: Never stores API keys in browser storage.
 * Only non-sensitive provider/model selection IDs are persisted locally.
 */
export const useAIStore = create<AIStoreState>((set, get) => ({
  providers: [],
  selectedProviderId: safeGet(SELECTED_PROVIDER_KEY),
  selectedModel: safeGet(SELECTED_MODEL_KEY) ?? '',
  providerManagerOpen: false,

  setProviders: (providers) =>
    set((state) => {
      const enabled = providers.filter((p) => p.enabled);
      const validCurrent = enabled.find((p) => p.id === state.selectedProviderId);
      const fallback = enabled.find((p) => p.isDefault) ?? enabled[0] ?? null;
      const chosen = validCurrent ?? fallback;
      const nextModel =
        chosen?.id === state.selectedProviderId && state.selectedModel
          ? state.selectedModel
          : (chosen?.defaultModel ?? chosen?.models[0] ?? '');
      return {
        providers,
        selectedProviderId: chosen?.id ?? null,
        selectedModel: nextModel,
      };
    }),

  setSelectedProviderId: (id) => {
    safeSet(SELECTED_PROVIDER_KEY, id);
    const provider = get().providers.find((p) => p.id === id);
    const defaultModel = provider?.defaultModel ?? provider?.models[0] ?? '';
    safeSet(SELECTED_MODEL_KEY, defaultModel || null);
    set({ selectedProviderId: id, selectedModel: defaultModel });
  },

  setSelectedModel: (model) => {
    safeSet(SELECTED_MODEL_KEY, model || null);
    set({ selectedModel: model });
  },

  setProviderManagerOpen: (open) => set({ providerManagerOpen: open }),

  getSelectedProvider: () => {
    const { providers, selectedProviderId } = get();
    return providers.find((p) => p.id === selectedProviderId) ?? null;
  },
}));
