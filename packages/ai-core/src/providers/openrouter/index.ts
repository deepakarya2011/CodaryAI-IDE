import { createOpenAICompatibleAdapter } from '../openaiCompatible.js';

export const openrouterAdapter = createOpenAICompatibleAdapter({
  type: 'openrouter',
  label: 'OpenRouter',
  defaultBaseUrl: 'https://openrouter.ai/api/v1',
  requiresApiKey: true,
  extraHeaders: {
    'X-Title': 'Project Nexus IDE',
  },
});
