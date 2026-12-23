import type { AIProviderType } from '@nexus/shared';
import type { AIProviderAdapter } from '../interfaces/index.js';
import { anthropicAdapter } from '../providers/anthropic/index.js';
import { customAdapter } from '../providers/custom/index.js';
import { deepseekAdapter } from '../providers/deepseek/index.js';
import { geminiAdapter } from '../providers/gemini/index.js';
import { groqAdapter } from '../providers/groq/index.js';
import { lmstudioAdapter } from '../providers/lmstudio/index.js';
import { ollamaAdapter } from '../providers/ollama/index.js';
import { openaiAdapter } from '../providers/openai/index.js';
import { openrouterAdapter } from '../providers/openrouter/index.js';

const ADAPTER_REGISTRY: Record<AIProviderType, AIProviderAdapter> = {
  openai: openaiAdapter,
  anthropic: anthropicAdapter,
  gemini: geminiAdapter,
  openrouter: openrouterAdapter,
  groq: groqAdapter,
  deepseek: deepseekAdapter,
  ollama: ollamaAdapter,
  lmstudio: lmstudioAdapter,
  custom: customAdapter,
};

export function getProviderAdapter(type: AIProviderType): AIProviderAdapter {
  return ADAPTER_REGISTRY[type];
}

export function listRegisteredProviders(): AIProviderType[] {
  return Object.keys(ADAPTER_REGISTRY) as AIProviderType[];
}
