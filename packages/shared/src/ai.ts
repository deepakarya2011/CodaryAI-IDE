import { z } from 'zod';

export const AI_PROVIDER_TYPES = [
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'groq',
  'deepseek',
  'ollama',
  'lmstudio',
  'custom',
] as const;

export type AIProviderType = (typeof AI_PROVIDER_TYPES)[number];

export interface ModelCapabilities {
  chat: boolean;
  streaming: boolean;
  toolCalling: boolean | null; // null = unknown / unverified
  vision: boolean | null;
  reasoning: boolean | null;
  contextWindow: number | null;
  verified: boolean;
}

export interface AIModelInfo {
  id: string;
  name: string;
  providerType: AIProviderType;
  capabilities: ModelCapabilities;
}

export interface AIProviderSummary {
  id: string;
  name: string;
  type: AIProviderType;
  baseUrl?: string;
  enabled: boolean;
  isDefault: boolean;
  hasApiKey: boolean;
  defaultModel?: string;
  models: string[];
  modelCatalog?: AIModelInfo[];
  lastTestedAt?: string;
  lastTestStatus: 'connected' | 'error' | 'untested';
  lastError?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ConversationDTO {
  id: string;
  projectId: string;
  title: string;
  providerId?: string | null;
  modelName?: string | null;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChatContextAttachment {
  path: string;
  label?: string;
  content?: string;
  language?: string;
}

export interface ChatMessageDTO {
  id: string;
  conversationId: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  providerId?: string | null;
  model?: string | null;
  attachments?: Array<{ path: string; label?: string }>;
  tokenUsage?: { promptTokens?: number; completionTokens?: number };
  createdAt: string;
}

export interface AIProviderDescriptor {
  type: AIProviderType;
  label: string;
  requiresApiKey: boolean;
  defaultBaseUrl?: string;
  supportsModelDiscovery: boolean;
  isLocal: boolean;
  description: string;
}

export const AI_PROVIDER_CATALOG: AIProviderDescriptor[] = [
  {
    type: 'openai',
    label: 'OpenAI',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.openai.com/v1',
    supportsModelDiscovery: true,
    isLocal: false,
    description: 'OpenAI Chat Completions API (GPT-4o, o3-mini, etc.).',
  },
  {
    type: 'anthropic',
    label: 'Anthropic Claude',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.anthropic.com',
    supportsModelDiscovery: true,
    isLocal: false,
    description: 'Anthropic Messages API (Claude 3.7/3.5 Sonnet, Haiku, Opus).',
  },
  {
    type: 'gemini',
    label: 'Google Gemini',
    requiresApiKey: true,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    supportsModelDiscovery: true,
    isLocal: false,
    description: 'Google Gemini Generative Language API.',
  },
  {
    type: 'openrouter',
    label: 'OpenRouter',
    requiresApiKey: true,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    supportsModelDiscovery: true,
    isLocal: false,
    description: 'Unified OpenAI-compatible router across many providers.',
  },
  {
    type: 'groq',
    label: 'Groq',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    supportsModelDiscovery: true,
    isLocal: false,
    description: 'Ultra-fast OpenAI-compatible inference on Groq LPU.',
  },
  {
    type: 'deepseek',
    label: 'DeepSeek',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    supportsModelDiscovery: true,
    isLocal: false,
    description: 'DeepSeek OpenAI-compatible API (Chat & Reasoner models).',
  },
  {
    type: 'ollama',
    label: 'Ollama (Local)',
    requiresApiKey: false,
    defaultBaseUrl: 'http://127.0.0.1:11434',
    supportsModelDiscovery: true,
    isLocal: true,
    description: 'Run open-source models locally via Ollama.',
  },
  {
    type: 'lmstudio',
    label: 'LM Studio (Local)',
    requiresApiKey: false,
    defaultBaseUrl: 'http://127.0.0.1:1234/v1',
    supportsModelDiscovery: true,
    isLocal: true,
    description: 'Local OpenAI-compatible server powered by LM Studio.',
  },
  {
    type: 'custom',
    label: 'Custom OpenAI-Compatible',
    requiresApiKey: false,
    supportsModelDiscovery: true,
    isLocal: false,
    description: 'Any OpenAI-compatible Chat Completions endpoint.',
  },
];

// ============================================================
// Zod Validation Schemas
// ============================================================

export const createAIProviderSchema = z.object({
  name: z.string().trim().min(1, 'Provider name is required').max(80),
  type: z.enum(AI_PROVIDER_TYPES),
  baseUrl: z.string().trim().url('Base URL must be a valid URL').optional().or(z.literal('')),
  apiKey: z.string().trim().max(512).optional(),
  enabled: z.boolean().default(true),
  isDefault: z.boolean().default(false),
  defaultModel: z.string().trim().max(160).optional(),
  models: z.array(z.string().trim().min(1).max(160)).max(200).optional(),
});

export const updateAIProviderSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  baseUrl: z.string().trim().url('Base URL must be a valid URL').optional().or(z.literal('')).nullable(),
  apiKey: z.string().trim().max(512).optional(),
  clearApiKey: z.boolean().optional(),
  enabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  defaultModel: z.string().trim().max(160).optional().nullable(),
  models: z.array(z.string().trim().min(1).max(160)).max(200).optional(),
});

export const createConversationSchema = z.object({
  projectId: z.string().min(1, 'Project ID is required').optional(),
  title: z.string().trim().min(1).max(160).default('New Conversation'),
  providerId: z.string().nullable().optional(),
  modelName: z.string().trim().max(160).nullable().optional(),
});

export const updateConversationSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  providerId: z.string().nullable().optional(),
  modelName: z.string().trim().max(160).nullable().optional(),
  archived: z.boolean().optional(),
});

export const chatStreamRequestSchema = z.object({
  conversationId: z.string().min(1, 'Conversation ID is required'),
  providerId: z.string().min(1, 'Provider ID is required'),
  model: z.string().trim().min(1, 'Model ID is required').max(160),
  message: z.string().min(1, 'Message cannot be empty').max(100_000),
  editMessageId: z.string().optional(),
  regenerate: z.boolean().optional(),
  attachments: z
    .array(
      z.object({
        path: z.string().min(1).max(512),
        label: z.string().max(160).optional(),
        content: z.string().max(80_000).optional(),
        language: z.string().max(60).optional(),
      }),
    )
    .max(12)
    .optional(),
});

export type CreateAIProviderInput = z.infer<typeof createAIProviderSchema>;
export type UpdateAIProviderInput = z.infer<typeof updateAIProviderSchema>;
export type CreateConversationInput = z.infer<typeof createConversationSchema>;
export type UpdateConversationInput = z.infer<typeof updateConversationSchema>;
export type ChatStreamRequestInput = z.infer<typeof chatStreamRequestSchema>;
