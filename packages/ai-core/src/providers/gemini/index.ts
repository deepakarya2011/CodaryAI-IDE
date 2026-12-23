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

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export function toGeminiContents(messages: AIChatMessage[]) {
  const systemParts: string[] = [];
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      systemParts.push(msg.content);
      continue;
    }
    const role: 'user' | 'model' = msg.role === 'assistant' ? 'model' : 'user';
    const text = msg.content?.trim() ? msg.content : ' ';
    const prev = contents[contents.length - 1];
    // Gemini strictly requires alternating user/model turns.
    // Merge adjacent same-role messages (e.g. after a cancelled/failed turn or retry).
    if (prev && prev.role === role) {
      prev.parts.push({ text });
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }

  // Gemini also rejects conversations that start with a model turn
  while (contents.length > 0 && contents[0].role === 'model') {
    contents.shift();
  }

  return {
    systemInstruction:
      systemParts.length > 0
        ? { parts: [{ text: systemParts.join('\n\n') }] }
        : undefined,
    contents,
  };
}

function requireKey(config: AIProviderRuntimeConfig): string {
  const key = config.apiKey?.trim();
  if (!key) {
    throw new AIProviderError('MISSING_API_KEY', 'Google Gemini requires an API key.', 400);
  }
  return key;
}

export const geminiAdapter: AIProviderAdapter = {
  type: 'gemini',
  supportsModelDiscovery: true,

  async listModels(config, signal): Promise<AIModelInfo[]> {
    const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    const apiKey = requireKey(config);

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/models?key=${encodeURIComponent(apiKey)}`, {
        method: 'GET',
        signal,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Request aborted.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', 'Unable to reach Google Gemini API.', 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), 'Google Gemini');
    }

    const json = (await response.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        inputTokenLimit?: number;
        supportedGenerationMethods?: string[];
      }>;
    };

    return (json.models ?? [])
      .filter((m) => Boolean(m.name) && (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => {
        const cleanId = (m.name ?? '').replace(/^models\//, '');
        return resolveModelInfo('gemini', cleanId, m.displayName, m.inputTokenLimit ?? null);
      });
  },

  async testConnection(config, signal): Promise<AITestConnectionResult> {
    const start = Date.now();
    const models = await this.listModels(config, signal);
    return {
      ok: true,
      latencyMs: Date.now() - start,
      modelCount: models.length,
      message: `Connected to Google Gemini (${models.length} models available).`,
    };
  },

  async sendMessage(config, options): Promise<{ content: string; usage?: AIUsage }> {
    const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    const apiKey = requireKey(config);
    const { systemInstruction, contents } = toGeminiContents(options.messages);
    const modelId = options.model.replace(/^models\//, '');

    let response: Response;
    try {
      response = await fetch(
        `${baseUrl}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: options.signal,
          body: JSON.stringify({
            ...(systemInstruction ? { systemInstruction } : {}),
            contents,
            generationConfig: {
              ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
              ...(options.maxTokens !== undefined ? { maxOutputTokens: options.maxTokens } : {}),
            },
          }),
        },
      );
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Request aborted.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', 'Unable to reach Google Gemini API.', 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), 'Google Gemini');
    }

    const json = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
    };

    const content = (json.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join('');

    return {
      content,
      usage: json.usageMetadata
        ? {
            promptTokens: json.usageMetadata.promptTokenCount,
            completionTokens: json.usageMetadata.candidatesTokenCount,
            totalTokens: json.usageMetadata.totalTokenCount,
          }
        : undefined,
    };
  },

  async *streamMessage(config: AIProviderRuntimeConfig, options: AISendOptions): AsyncGenerator<AIStreamChunk, void, unknown> {
    const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    const apiKey = requireKey(config);
    const { systemInstruction, contents } = toGeminiContents(options.messages);
    const modelId = options.model.replace(/^models\//, '');

    let response: Response;
    try {
      response = await fetch(
        `${baseUrl}/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: options.signal,
          body: JSON.stringify({
            ...(systemInstruction ? { systemInstruction } : {}),
            contents,
            generationConfig: {
              ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
              ...(options.maxTokens !== undefined ? { maxOutputTokens: options.maxTokens } : {}),
            },
          }),
        },
      );
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new AIProviderError('ABORTED', 'Generation stopped.', 499);
      }
      throw new AIProviderError('NETWORK_ERROR', 'Unable to reach Google Gemini API.', 502);
    }

    if (!response.ok) {
      throw mapHttpStatusToError(response.status, await response.text(), 'Google Gemini');
    }
    if (!response.body) {
      throw new AIProviderError('INVALID_RESPONSE', 'Google Gemini returned an empty stream.');
    }

    for await (const data of parseSSEStream(response.body, options.signal)) {
      let parsed: {
        error?: { message?: string; code?: number; status?: string };
        candidates?: Array<{
          finishReason?: string;
          content?: {
            parts?: Array<{
              text?: string;
              functionCall?: { name?: string; args?: Record<string, unknown> };
            }>;
          };
        }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      };
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }

      if (parsed.error?.message) {
        throw new AIProviderError(
          'PROVIDER_ERROR',
          `Google Gemini error: ${parsed.error.message}`,
          parsed.error.code && parsed.error.code >= 400 ? parsed.error.code : 502,
        );
      }

      const candidate = parsed.candidates?.[0];
      const parts = candidate?.content?.parts ?? [];
      const deltaText = parts.map((p) => p.text ?? '').join('');
      if (deltaText) {
        yield { type: 'delta', text: deltaText };
      }

      // Surface native Gemini functionCall parts seamlessly as structured tool_call blocks
      for (const part of parts) {
        if (part.functionCall?.name) {
          const fcBlock = `\n\`\`\`tool_call\n${JSON.stringify({
            tool: part.functionCall.name,
            args: part.functionCall.args ?? {},
          })}\n\`\`\`\n`;
          yield { type: 'delta', text: fcBlock };
        }
      }

      if (parsed.usageMetadata) {
        yield {
          type: 'usage',
          usage: {
            promptTokens: parsed.usageMetadata.promptTokenCount,
            completionTokens: parsed.usageMetadata.candidatesTokenCount,
            totalTokens: parsed.usageMetadata.totalTokenCount,
          },
        };
      }
    }

    yield { type: 'done' };
  },
};
