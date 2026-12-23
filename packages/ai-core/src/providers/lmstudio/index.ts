import { createOpenAICompatibleAdapter } from '../openaiCompatible.js';

export const lmstudioAdapter = createOpenAICompatibleAdapter({
  type: 'lmstudio',
  label: 'LM Studio',
  defaultBaseUrl: 'http://127.0.0.1:1234/v1',
  requiresApiKey: false,
});
