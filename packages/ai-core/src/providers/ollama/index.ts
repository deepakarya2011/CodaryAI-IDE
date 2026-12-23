import type { AIModelInfo } from '@nexus/shared';
import { AIProviderError, mapHttpStatusToError } from '../../errors/index.js';
import type {
  AIProviderAdapter,
  AIProviderRuntimeConfig,
  AISendOptions,
  AIStreamChunk,
  AITestConnectionResult,
  AIUsage,
} from '../../interfaces/index.js';
import { resolveModelInfo } from '../../modelCatalog/index.js';
import { parseNDJSONStream } from '../../streaming/sse.js';

const DEFAULT_BASE_URL = 'http://127.0.0.1:11434';

export const ollamaAdapter: AIProviderAdapter = {
  type: 'ollama',
  supportsModelDiscovery: true,

  async listModels(config, signal): Promise<AIModelInfo[]> {
    const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/tags`, { method: 'GET', signal });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Request aborted.', 499);
      }
      throw new AIProviderError(
        'NETWORK_ERROR',
        `Unable to reach local Ollama server at ${baseUrl}.`,
        502,
      );
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), 'Ollama');
    }

    const json = (await response.json()) as {
      models?: Array<{ name?: string; model?: string }>;
    };

    return (json.models ?? [])
      .map((m) => m.name || m.model)
      .filter((id): id is string => Boolean(id))
      .map((id) => resolveModelInfo('ollama', id));
  },

  async testConnection(config, signal): Promise<AITestConnectionResult> {
    const start = Date.now();
    const models = await this.listModels(config, signal);
    return {
      ok: true,
      latencyMs: Date.now() - start,
      modelCount: models.length,
      message: `Connected to Ollama (${models.length} local models found).`,
    };
  },

  async sendMessage(config, options): Promise<{ content: string; usage?: AIUsage }> {
    const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: options.signal,
        body: JSON.stringify({
          model: options.model,
          messages: options.messages,
          stream: false,
        }),
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Request aborted.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', 'Unable to reach local Ollama server.', 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), 'Ollama');
    }

    const json = (await response.json()) as {
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };

    return {
      content: json.message?.content ?? '',
      usage: {
        promptTokens: json.prompt_eval_count,
        completionTokens: json.eval_count,
        totalTokens: (json.prompt_eval_count ?? 0) + (json.eval_count ?? 0),
      },
    };
  },

  async *streamMessage(config: AIProviderRuntimeConfig, options: AISendOptions): AsyncGenerator<AIStreamChunk, void, unknown> {
    const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: options.signal,
        body: JSON.stringify({
          model: options.model,
          messages: options.messages,
          stream: true,
        }),
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Generation stopped.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', 'Unable to reach local Ollama server.', 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), 'Ollama');
    }
    if (!response.body) {
      throw new AIProviderError('INVALID_RESPONSE', 'Ollama returned an empty stream.');
    }

    for await (const line of parseNDJSONStream(response.body, options.signal)) {
      let parsed: {
        message?: { content?: string };
        done?: boolean;
        prompt_eval_count?: number;
        eval_count?: number;
      };
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }

      if (parsed.message?.content) {
        yield { type: 'delta', text: parsed.message.content };
      }
      if (parsed.done) {
        yield {
          type: 'usage',
          usage: {
            promptTokens: parsed.prompt_eval_count,
            completionTokens: parsed.eval_count,
            totalTokens: (parsed.prompt_eval_count ?? 0) + (parsed.eval_count ?? 0),
          },
        };
        break;
      }
    }

    yield { type: 'done' };
  },
};
