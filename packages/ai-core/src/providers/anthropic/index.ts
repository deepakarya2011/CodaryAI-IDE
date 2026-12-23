import type { AIModelInfo } from '@nexus/shared';
import { AIProviderError, mapHttpStatusToError } from '../../errors/index.js';
import type {
  AIChatMessage,
  AIProviderAdapter,
  AIProviderRuntimeConfig,
  AISendOptions,
  AIStreamChunk,
  AITestConnectionResult,
  AIUsage,
} from '../../interfaces/index.js';
import { resolveModelInfo } from '../../modelCatalog/index.js';
import { parseSSEStream } from '../../streaming/sse.js';

const DEFAULT_BASE_URL = 'https://api.anthropic.com';
const ANTHROPIC_VERSION = '2023-06-01';

function splitSystemMessages(messages: AIChatMessage[]): {
  system?: string;
  conversation: Array<{ role: 'user' | 'assistant'; content: string }>;
} {
  const systemParts: string[] = [];
  const conversation: Array<{ role: 'user' | 'assistant'; content: string }> = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      systemParts.push(msg.content);
    } else {
      conversation.push({ role: msg.role, content: msg.content });
    }
  }

  return {
    system: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
    conversation,
  };
}

function buildHeaders(config: AIProviderRuntimeConfig): Record<string, string> {
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new AIProviderError('MISSING_API_KEY', 'Anthropic requires an API key.', 400);
  }
  return {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
  };
}

export const anthropicAdapter: AIProviderAdapter = {
  type: 'anthropic',
  supportsModelDiscovery: true,

  async listModels(config, signal): Promise<AIModelInfo[]> {
    const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/v1/models`, {
        method: 'GET',
        headers: buildHeaders(config),
        signal,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Request aborted.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', 'Unable to reach Anthropic API.', 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), 'Anthropic');
    }

    const json = (await response.json()) as {
      data?: Array<{ id?: string; display_name?: string }>;
    };

    return (json.data ?? [])
      .filter((m): m is { id: string; display_name?: string } => Boolean(m.id))
      .map((m) => resolveModelInfo('anthropic', m.id, m.display_name));
  },

  async testConnection(config, signal): Promise<AITestConnectionResult> {
    const start = Date.now();
    const models = await this.listModels(config, signal);
    return {
      ok: true,
      latencyMs: Date.now() - start,
      modelCount: models.length,
      message: `Connected to Anthropic (${models.length} models available).`,
    };
  },

  async sendMessage(config, options): Promise<{ content: string; usage?: AIUsage }> {
    const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    const { system, conversation } = splitSystemMessages(options.messages);

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/v1/messages`, {
        method: 'POST',
        headers: buildHeaders(config),
        signal: options.signal,
        body: JSON.stringify({
          model: options.model,
          max_tokens: options.maxTokens ?? 4096,
          stream: false,
          ...(system ? { system } : {}),
          messages: conversation,
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        }),
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Request aborted.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', 'Unable to reach Anthropic API.', 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), 'Anthropic');
    }

    const json = (await response.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const text = (json.content ?? [])
      .filter((b) => b.type === 'text' && b.text)
      .map((b) => b.text)
      .join('');

    return {
      content: text,
      usage: json.usage
        ? {
            promptTokens: json.usage.input_tokens,
            completionTokens: json.usage.output_tokens,
            totalTokens: (json.usage.input_tokens ?? 0) + (json.usage.output_tokens ?? 0),
          }
        : undefined,
    };
  },

  async *streamMessage(config: AIProviderRuntimeConfig, options: AISendOptions): AsyncGenerator<AIStreamChunk, void, unknown> {
    const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    const { system, conversation } = splitSystemMessages(options.messages);

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/v1/messages`, {
        method: 'POST',
        headers: buildHeaders(config),
        signal: options.signal,
        body: JSON.stringify({
          model: options.model,
          max_tokens: options.maxTokens ?? 4096,
          stream: true,
          ...(system ? { system } : {}),
          messages: conversation,
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        }),
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Generation stopped.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', 'Unable to reach Anthropic API.', 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), 'Anthropic');
    }
    if (!response.body) {
      throw new AIProviderError('INVALID_RESPONSE', 'Anthropic returned an empty stream.');
    }

    for await (const data of parseSSEStream(response.body, options.signal)) {
      let parsed: {
        type?: string;
        delta?: { type?: string; text?: string };
        message?: { usage?: { input_tokens?: number; output_tokens?: number } };
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }

      if (parsed.type === 'content_block_delta' && parsed.delta?.type === 'text_delta' && parsed.delta.text) {
        yield { type: 'delta', text: parsed.delta.text };
      } else if (parsed.type === 'message_delta' && parsed.usage) {
        yield {
          type: 'usage',
          usage: {
            promptTokens: parsed.usage.input_tokens,
            completionTokens: parsed.usage.output_tokens,
          },
        };
      } else if (parsed.type === 'message_stop') {
        break;
      }
    }

    yield { type: 'done' };
  },
};
