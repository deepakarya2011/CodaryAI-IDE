export type AIErrorCode =
  | 'MISSING_API_KEY'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'INVALID_RESPONSE'
  | 'PROVIDER_ERROR';

export class AIProviderError extends Error {
  constructor(
    public readonly code: AIErrorCode,
    message: string,
    public readonly statusCode = 502,
  ) {
    super(scrubSecrets(message));
    this.name = 'AIProviderError';
  }
}

/**
 * Strips common secret patterns (Bearer tokens, sk-* keys, AIza* keys)
 * so API keys can never leak in error messages or logs.
 */
export function scrubSecrets(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/sk-[A-Za-z0-9\-_]{12,}/g, '[REDACTED_KEY]')
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
    .replace(/gsk_[0-9A-Za-z\-_]{16,}/g, '[REDACTED_KEY]');
}

export function mapHttpStatusToError(status: number, bodyText: string, providerLabel: string): AIProviderError {
  const safeSnippet = scrubSecrets(bodyText).slice(0, 300);
  if (status === 401 || status === 403) {
    return new AIProviderError(
      'UNAUTHORIZED',
      `${providerLabel} rejected credentials (${status}). Check your API key.`,
      401,
    );
  }
  if (status === 429) {
    return new AIProviderError(
      'RATE_LIMITED',
      `${providerLabel} rate limit exceeded (429). Please retry shortly.`,
      429,
    );
  }
  if (status === 404) {
    return new AIProviderError(
      'NOT_FOUND',
      `${providerLabel} endpoint or model not found (404). ${safeSnippet}`,
      404,
    );
  }
  return new AIProviderError(
    'PROVIDER_ERROR',
    `${providerLabel} error (${status}): ${safeSnippet || 'Request failed.'}`,
    status >= 400 && status < 600 ? status : 502,
  );
}
