// Outbound HTTP for provider integrations: a timeout on every call, and errors that say whether a
// retry can help. Provider response bodies are never logged (they can echo phone numbers).
export class ProviderError extends Error {
  override name = 'ProviderError';
  readonly provider: string;
  /** Network failures, timeouts, 429 and 5xx: a later attempt may succeed. */
  readonly retryable: boolean;
  readonly status: number | undefined;

  constructor(provider: string, message: string, retryable: boolean, status?: number) {
    super(`${provider}: ${message}`);
    this.provider = provider;
    this.retryable = retryable;
    this.status = status;
  }
}

export type Fetch = typeof fetch;

export async function callProvider(
  provider: string,
  fetchImpl: Fetch,
  url: string,
  init: RequestInit,
  timeoutMs = 8_000,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (cause) {
    const reason = cause instanceof Error && cause.name === 'TimeoutError' ? 'timeout' : 'network';
    throw new ProviderError(provider, reason, true);
  }
  if (!response.ok) {
    await response.body?.cancel();
    const retryable = response.status === 429 || response.status >= 500;
    throw new ProviderError(provider, `HTTP ${response.status}`, retryable, response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new ProviderError(provider, 'response was not JSON', true, response.status);
  }
}
