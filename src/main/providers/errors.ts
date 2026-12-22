import type { ProviderId } from '../../shared/types';

export type ProviderErrorKind =
  | 'auth'
  | 'rate_limit'
  | 'not_found'
  | 'timeout'
  | 'server'
  | 'network'
  | 'malformed_tool_call'
  | 'empty_output'
  | 'aborted'
  | 'bad_request';

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly providerId: ProviderId;
  readonly statusCode?: number;
  readonly retryAfterMs?: number;
  readonly retryable: boolean;

  constructor(params: {
    kind: ProviderErrorKind;
    message: string;
    providerId: ProviderId;
    statusCode?: number;
    retryAfterMs?: number;
    retryable?: boolean;
    cause?: unknown;
  }) {
    super(params.message, { cause: params.cause });
    this.name = 'ProviderError';
    this.kind = params.kind;
    this.providerId = params.providerId;
    this.statusCode = params.statusCode;
    this.retryAfterMs = params.retryAfterMs;
    this.retryable =
      params.retryable ??
      (params.kind === 'rate_limit' ||
        params.kind === 'timeout' ||
        params.kind === 'server' ||
        params.kind === 'network');
  }
}

export function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), 60000);
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const delta = dateMs - Date.now();
    return delta > 0 ? Math.min(delta, 60000) : 0;
  }
  return undefined;
}

export function classifyHttpError(
  providerId: ProviderId,
  status: number,
  bodyText: string,
  retryAfterHeader: string | null,
): ProviderError {
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
  const snippet = bodyText.slice(0, 240);
  if (status === 401 || status === 403) {
    return new ProviderError({
      kind: 'auth',
      providerId,
      statusCode: status,
      message: `${providerId} authentication failed (HTTP ${status}): ${snippet}`,
      retryable: false,
    });
  }
  if (status === 404) {
    return new ProviderError({
      kind: 'not_found',
      providerId,
      statusCode: status,
      message: `${providerId} model or endpoint not found (HTTP 404): ${snippet}`,
      retryable: false,
    });
  }
  if (status === 429 || status === 529) {
    return new ProviderError({
      kind: 'rate_limit',
      providerId,
      statusCode: status,
      retryAfterMs,
      message: `${providerId} ${status === 529 ? 'overloaded' : 'rate limited'} (HTTP ${status}): ${snippet}`,
      retryable: true,
    });
  }
  if (status >= 500) {
    return new ProviderError({
      kind: 'server',
      providerId,
      statusCode: status,
      message: `${providerId} server error (HTTP ${status}): ${snippet}`,
      retryable: true,
    });
  }
  return new ProviderError({
    kind: 'bad_request',
    providerId,
    statusCode: status,
    message: `${providerId} request failed (HTTP ${status}): ${snippet}`,
    retryable: false,
  });
}

export function normalizeThrownError(providerId: ProviderId, err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof Error && err.name === 'AbortError') {
    return new ProviderError({
      kind: 'aborted',
      providerId,
      message: `${providerId} request aborted`,
      retryable: false,
      cause: err,
    });
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (/timeout|timed out/i.test(msg)) {
    return new ProviderError({
      kind: 'timeout',
      providerId,
      message: `${providerId} request timed out: ${msg}`,
      retryable: true,
      cause: err,
    });
  }
  return new ProviderError({
    kind: 'network',
    providerId,
    message: `${providerId} network error: ${msg}`,
    retryable: true,
    cause: err,
  });
}
