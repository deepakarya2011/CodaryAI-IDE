import type { AIModelInfo, AIProviderType, ModelCapabilities } from '@nexus/shared';

const UNKNOWN_CAPABILITIES: ModelCapabilities = {
  chat: true,
  streaming: true,
  toolCalling: null,
  vision: null,
  reasoning: null,
  contextWindow: null,
  verified: false,
};

/**
 * Only well-documented model families are marked verified: true.
 * Anything not matched returns unknown/null fields rather than guessing.
 */
const VERIFIED_RULES: Array<{
  match: RegExp;
  capabilities: Omit<ModelCapabilities, 'verified'>;
}> = [
  {
    match: /^gpt-4o(-mini)?/i,
    capabilities: { chat: true, streaming: true, toolCalling: true, vision: true, reasoning: false, contextWindow: 128000 },
  },
  {
    match: /^(o1|o3)(-mini)?/i,
    capabilities: { chat: true, streaming: true, toolCalling: true, vision: false, reasoning: true, contextWindow: 200000 },
  },
  {
    match: /^claude-(3-5|3-7|sonnet-4|opus-4)/i,
    capabilities: { chat: true, streaming: true, toolCalling: true, vision: true, reasoning: null, contextWindow: 200000 },
  },
  {
    match: /^gemini-(2\.0|2\.5|1\.5)-(flash|pro)/i,
    capabilities: { chat: true, streaming: true, toolCalling: true, vision: true, reasoning: null, contextWindow: 1000000 },
  },
  {
    match: /^deepseek-reasoner/i,
    capabilities: { chat: true, streaming: true, toolCalling: false, vision: false, reasoning: true, contextWindow: 64000 },
  },
  {
    match: /^deepseek-chat/i,
    capabilities: { chat: true, streaming: true, toolCalling: true, vision: false, reasoning: false, contextWindow: 64000 },
  },
];

export function resolveModelInfo(
  providerType: AIProviderType,
  id: string,
  displayName?: string,
  overrideContextWindow?: number | null,
): AIModelInfo {
  const rule = VERIFIED_RULES.find((r) => r.match.test(id));
  if (rule) {
    return {
      id,
      name: displayName || id,
      providerType,
      capabilities: {
        ...rule.capabilities,
        ...(overrideContextWindow ? { contextWindow: overrideContextWindow } : {}),
        verified: true,
      },
    };
  }

  return {
    id,
    name: displayName || id,
    providerType,
    capabilities: {
      ...UNKNOWN_CAPABILITIES,
      ...(overrideContextWindow ? { contextWindow: overrideContextWindow } : {}),
    },
  };
}
