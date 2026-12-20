import type {
  ProviderRefreshProgressEvent,
  ProviderRefreshResult,
  RefreshModelsResponse,
} from '../../shared/types';
import type { ModelRegistry } from './registry';
import type { ProviderRouter } from './router';
import type { ProviderAdapter } from './types';

export interface RefreshModelsParams {
  adapters: ProviderAdapter[];
  registry: ModelRegistry;
  router: ProviderRouter;
  onProgress?: (event: ProviderRefreshProgressEvent) => void;
  onError?: (providerId: string, errorMessage: string) => void;
}

/**
 * Refresh models for the supplied adapters, always bypassing cache TTL,
 * logging every list_models attempt (success or failure) to router.attemptLog,
 * and reporting per-provider foundCount, shownCount, pagesFetched, and error.
 */
export async function refreshProviderModels(
  params: RefreshModelsParams,
): Promise<RefreshModelsResponse> {
  const { adapters, registry, router, onProgress, onError } = params;

  for (const adapter of adapters) {
    onProgress?.({ providerId: adapter.id, status: 'pending' });
  }

  const results: ProviderRefreshResult[] = [];
  for (const adapter of adapters) {
    const started = Date.now();
    onProgress?.({ providerId: adapter.id, status: 'loading' });
    try {
      const discovered = await registry.discoverDetailed(adapter, true);
      const latencyMs = Date.now() - started;
      const shownCount = registry.listAll(adapter.id).length;
      const res: ProviderRefreshResult = {
        providerId: adapter.id,
        ok: true,
        foundCount: discovered.models.length,
        shownCount,
        pagesFetched: discovered.pagesFetched,
        latencyMs,
        cacheBypassed: discovered.cacheBypassed,
      };
      results.push(res);
      router.recordAttempt({
        capability: 'list_models',
        providerId: adapter.id,
        modelId: `${discovered.models.length} models (${discovered.pagesFetched}p)`,
        latencyMs,
        outcome: 'success',
      });
      onProgress?.({ providerId: adapter.id, status: 'done', result: res });
    } catch (err) {
      const latencyMs = Date.now() - started;
      const errorMessage = err instanceof Error ? err.message : String(err);
      const shownCount = registry.listAll(adapter.id).length;
      const statusCode =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as { statusCode?: number }).statusCode)
          : undefined;
      const kind =
        typeof err === 'object' && err !== null && 'kind' in err
          ? String((err as { kind?: string }).kind)
          : 'error';
      const res: ProviderRefreshResult = {
        providerId: adapter.id,
        ok: false,
        foundCount: 0,
        shownCount,
        pagesFetched: 0,
        latencyMs,
        cacheBypassed: true,
        error: errorMessage,
      };
      results.push(res);
      router.recordAttempt({
        capability: 'list_models',
        providerId: adapter.id,
        modelId: 'models',
        latencyMs,
        outcome:
          kind === 'auth'
            ? 'auth_failed'
            : kind === 'rate_limit'
              ? 'rate_limited'
              : kind === 'timeout'
                ? 'timeout'
                : 'error',
        statusCode: Number.isFinite(statusCode) ? statusCode : undefined,
        errorMessage,
      });
      onError?.(adapter.id, errorMessage);
      onProgress?.({ providerId: adapter.id, status: 'error', result: res });
    }
  }

  return {
    models: registry.listAll(),
    results,
  };
}
