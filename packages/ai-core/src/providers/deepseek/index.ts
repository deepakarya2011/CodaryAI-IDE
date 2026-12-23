import { createOpenAICompatibleAdapter } from '../openaiCompatible.js';

export const deepseekAdapter = createOpenAICompatibleAdapter({
  type: 'deepseek',
  label: 'DeepSeek',
  defaultBaseUrl: 'https://api.deepseek.com/v1',
  requiresApiKey: true,
});
