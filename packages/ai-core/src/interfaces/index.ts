import type { AIModelInfo, AIProviderType } from '@nexus/shared';

export interface AIProviderRuntimeConfig {
  type: AIProviderType;
  name: string;
  baseUrl?: string;
  apiKey?: string;
}

export interface AIChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AIUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface AISendOptions {
  model: string;
  messages: AIChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface AIStreamChunk {
  type: 'delta' | 'usage' | 'done';
  text?: string;
  usage?: AIUsage;
}

export interface AITestConnectionResult {
  ok: boolean;
  latencyMs: number;
  modelCount?: number;
  message: string;
}

export interface AIProviderAdapter {
  readonly type: AIProviderType;
  readonly supportsModelDiscovery: boolean;
  testConnection(config: AIProviderRuntimeConfig, signal?: AbortSignal): Promise<AITestConnectionResult>;
  listModels(config: AIProviderRuntimeConfig, signal?: AbortSignal): Promise<AIModelInfo[]>;
  sendMessage(
    config: AIProviderRuntimeConfig,
    options: AISendOptions,
  ): Promise<{ content: string; usage?: AIUsage }>;
  streamMessage(
    config: AIProviderRuntimeConfig,
    options: AISendOptions,
  ): AsyncGenerator<AIStreamChunk, void, unknown>;
}
