import { createOpenAICompatibleAdapter } from '../openaiCompatible.js';

export const groqAdapter = createOpenAICompatibleAdapter({
  type: 'groq',
  label: 'Groq',
  defaultBaseUrl: 'https://api.groq.com/openai/v1',
  requiresApiKey: true,
});
