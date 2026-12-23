import { describe, expect, it } from 'vitest';
import {
  getProviderAdapter,
  listRegisteredProviders,
  resolveModelInfo,
  scrubSecrets,
  parseSSEStream,
  parseNDJSONStream,
  toGeminiContents,
} from './index.js';

describe('@nexus/ai-core', () => {
  it('registers all 9 required AI providers', () => {
    const types = listRegisteredProviders();
    expect(types).toHaveLength(9);
    for (const expected of [
      'openai',
      'anthropic',
      'gemini',
      'openrouter',
      'groq',
      'deepseek',
      'ollama',
      'lmstudio',
      'custom',
    ] as const) {
      expect(getProviderAdapter(expected).type).toBe(expected);
    }
  });

  it('distinguishes verified model capabilities from unknown ones', () => {
    const known = resolveModelInfo('openai', 'gpt-4o');
    expect(known.capabilities.verified).toBe(true);
    expect(known.capabilities.toolCalling).toBe(true);
    expect(known.capabilities.vision).toBe(true);
    expect(known.capabilities.contextWindow).toBe(128000);

    const unknown = resolveModelInfo('ollama', 'my-custom-local-model:7b');
    expect(unknown.capabilities.verified).toBe(false);
    expect(unknown.capabilities.toolCalling).toBeNull();
    expect(unknown.capabilities.vision).toBeNull();
    expect(unknown.capabilities.contextWindow).toBeNull();
  });

  it('scrubs API keys and Bearer tokens from error messages', () => {
    const raw =
      'Failed with Bearer eyJhbGciOiJIUzI1NiJ9.abc and sk-proj-1234567890abcdef and gsk_1234567890abcdef1234';
    const clean = scrubSecrets(raw);
    expect(clean).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(clean).not.toContain('sk-proj-1234567890abcdef');
    expect(clean).not.toContain('gsk_1234567890abcdef1234');
    expect(clean).toContain('[REDACTED]');
    expect(clean).toContain('[REDACTED_KEY]');
  });

  it('parses chunked SSE streams cleanly', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"text":"hel'));
        controller.enqueue(encoder.encode('lo"}\n\ndata: [DONE]\n\n'));
        controller.close();
      },
    });
    const out: string[] = [];
    for await (const chunk of parseSSEStream(stream)) {
      out.push(chunk);
    }
    expect(out).toEqual(['{"text":"hello"}', '[DONE]']);
  });

  it('parses NDJSON streams cleanly', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"a":1}\n{"b":'));
        controller.enqueue(encoder.encode('2}\n'));
        controller.close();
      },
    });
    const out: string[] = [];
    for await (const line of parseNDJSONStream(stream)) {
      out.push(line);
    }
    expect(out).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('merges consecutive same-role turns and strips leading model turn for Gemini', () => {
    const result = toGeminiContents([
      { role: 'system', content: 'sys rule' },
      { role: 'assistant', content: 'stale assistant' },
      { role: 'user', content: 'first user' },
      { role: 'user', content: 'retry user' },
      { role: 'assistant', content: 'reply' },
      { role: 'user', content: 'next' },
    ]);
    expect(result.systemInstruction?.parts[0].text).toBe('sys rule');
    expect(result.contents).toHaveLength(3);
    expect(result.contents[0].role).toBe('user');
    expect(result.contents[0].parts).toHaveLength(2);
    expect(result.contents[1].role).toBe('model');
    expect(result.contents[2].role).toBe('user');
  });
});
