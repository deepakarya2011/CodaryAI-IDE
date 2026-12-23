import { createOpenAICompatibleAdapter } from '../openaiCompatible.js';

export const openaiAdapter = createOpenAICompatibleAdapter({
  type: 'openai',
  label: 'OpenAI',
  defaultBaseUrl: 'https://api.openai.com/v1',
  requiresApiKey: true,
});
