import { createOpenAICompatibleAdapter } from '../openaiCompatible.js';

export const customAdapter = createOpenAICompatibleAdapter({
  type: 'custom',
  label: 'Custom OpenAI-Compatible Endpoint',
  requiresApiKey: false,
});
