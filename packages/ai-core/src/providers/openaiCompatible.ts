import type { AIModelInfo, AIProviderType } from '@nexus/shared';
import { AIProviderError, mapHttpStatusToError } from '../errors/index.js';
import type {
  AIProviderAdapter,
  AIProviderRuntimeConfig,
  AISendOptions,
  AIStreamChunk,
  AITestConnectionResult,
  AIUsage,
} from '../interfaces/index.js';
import { resolveModelInfo } from '../modelCatalog/index.js';
import { parseSSEStream } from '../streaming/sse.js';

export interface OpenAICompatibleOptions {
  type: AIProviderType;
  label: string;
  defaultBaseUrl?: string;
  requiresApiKey: boolean;
  extraHeaders?: Record<string, string>;
}

/**
 * Reusable OpenAI-compatible Chat Completions adapter.
 * Shared by OpenAI, OpenRouter, Groq, DeepSeek, LM Studio, and Custom endpoints.
 */
export function createOpenAICompatibleAdapter(
  spec: OpenAICompatibleOptions,
): AIProviderAdapter {
  const resolveBaseUrl = (config: AIProviderRuntimeConfig): string => {
    const raw = (config.baseUrl || spec.defaultBaseUrl || '').trim().replace(/\/+$/, '');
    if (!raw) {
      throw new AIProviderError(
        'INVALID_RESPONSE',
        `${spec.label} requires a valid Base URL.`,
        400,
      );
    }
    return raw;
  };

  const buildHeaders = (config: AIProviderRuntimeConfig): Record<string, string> => {
    const apiKey = config.apiKey?.trim();
    if (spec.requiresApiKey && !apiKey) {
      throw new AIProviderError(
        'MISSING_API_KEY',
        `${spec.label} requires an API key.`,
        400,
      );
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(spec.extraHeaders ?? {}),
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    return headers;
  };

  const listModels = async (
    config: AIProviderRuntimeConfig,
    signal?: AbortSignal,
  ): Promise<AIModelInfo[]> => {
    const baseUrl = resolveBaseUrl(config);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        headers: buildHeaders(config),
        signal,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Request aborted.', 499);
      }
      throw new AIProviderError(
        'NETWORK_ERROR',
        `Unable to reach ${spec.label} at ${baseUrl}.`,
        502,
      );
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), spec.label);
    }

    const json = (await response.json()) as {
      data?: Array<{ id?: string; name?: string; context_length?: number }>;
    };

    const models = (json.data ?? [])
      .filter((m): m is { id: string; name?: string; context_length?: number } => Boolean(m.id))
      .map((m) => resolveModelInfo(spec.type, m.id, m.name, m.context_length ?? null));

    models.sort((a, b) => a.id.localeCompare(b.id));
    return models;
  };

  const testConnection = async (
    config: AIProviderRuntimeConfig,
    signal?: AbortSignal,
  ): Promise<AITestConnectionResult> => {
    const start = Date.now();
    const models = await listModels(config, signal);
    return {
      ok: true,
      latencyMs: Date.now() - start,
      modelCount: models.length,
      message: `Connected to ${spec.label} (${models.length} models available).`,
    };
  };

  const sendMessage = async (
    config: AIProviderRuntimeConfig,
    options: AISendOptions,
  ): Promise<{ content: string; usage?: AIUsage }> => {
    const baseUrl = resolveBaseUrl(config);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: buildHeaders(config),
        signal: options.signal,
        body: JSON.stringify({
          model: options.model,
          messages: options.messages,
          stream: false,
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
          ...(options.maxTokens !== undefined ? { max_tokens: options.maxTokens } : {}),
        }),
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Request aborted.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', `Unable to reach ${spec.label}.`, 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), spec.label);
    }

    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };

    return {
      content: json.choices?.[0]?.message?.content ?? '',
      usage: json.usage
        ? {
            promptTokens: json.usage.prompt_tokens,
            completionTokens: json.usage.completion_tokens,
            totalTokens: json.usage.total_tokens,
          }
        : undefined,
    };
  };

  async function* streamMessage(
    config: AIProviderRuntimeConfig,
    options: AISendOptions,
  ): AsyncGenerator<AIStreamChunk, void, unknown> {
    const baseUrl = resolveBaseUrl(config);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: buildHeaders(config),
        signal: options.signal,
        body: JSON.stringify({
          model: options.model,
          messages: options.messages,
          stream: true,
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
          ...(options.maxTokens !== undefined ? { max_tokens: options.maxTokens } : {}),
        }),
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Generation stopped.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', `Unable to reach ${spec.label}.`, 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), spec.label);
    }
    if (!response.body) {
      throw new AIProviderError('INVALID_RESPONSE', `${spec.label} returned an empty stream.`);
    }

    for await (const data of parseSSEStream(response.body, options.signal)) {
      if (data === '[DONE]') break;
      let parsed: {
        choices?: Array<{ delta?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }

      const deltaText = parsed.choices?.[0]?.delta?.content;
      if (deltaText) {
        yield { type: 'delta', text: deltaText };
      }
      if (parsed.usage) {
        yield {
          type: 'usage',
          usage: {
            promptTokens: parsed.usage.prompt_tokens,
            completionTokens: parsed.usage.completion_tokens,
            totalTokens: parsed.usage.total_tokens,
          },
        };
      }
    }

    yield { type: 'done' };
  }

  return {
    type: spec.type,
    supportsModelDiscovery: true,
    testConnection,
    listModels,
    sendMessage,
    streamMessage,
  };
}
