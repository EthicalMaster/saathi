import type { AppConfig, ChainEntry, ChainKey } from '../../shared/schemas';
import type { AttemptLogEntry, ProviderId } from '../../shared/types';
import { CircuitBreaker } from './breaker';
import type { CostGuard } from './costGuard';
import { normalizeThrownError, ProviderError } from './errors';
import type { ModelRegistry } from './registry';
import type {
  AudioInput,
  AudioOutput,
  ChatRequest,
  ChatResponse,
  ProviderAdapter,
  SpeakOptions,
  TranscribeOptions,
  Transcript,
} from './types';

export interface AttemptLogBuffer {
  entries: AttemptLogEntry[];
  push(entry: AttemptLogEntry): void;
  list(): AttemptLogEntry[];
  clear(): void;
}

export function createAttemptLogBuffer(maxSize = 300): AttemptLogBuffer {
  const entries: AttemptLogEntry[] = [];
  return {
    entries,
    push(entry: AttemptLogEntry) {
      entries.push(entry);
      if (entries.length > maxSize) {
        entries.shift();
      }
    },
    list() {
      return [...entries];
    },
    clear() {
      entries.length = 0;
    },
  };
}

export interface RouterOptions {
  adapters: Map<ProviderId, ProviderAdapter>;
  registry: ModelRegistry;
  getConfig: () => AppConfig;
  attemptLog?: AttemptLogBuffer;
  breaker?: CircuitBreaker;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  onAuthFailure?: (providerId: ProviderId, message: string) => void;
  onDeprecatedModel?: (providerId: ProviderId, modelId: string) => void;
  /** Optional callback to persist a repaired chain after a 404/deprecated model is replaced. */
  onChainRepaired?: (chainKey: ChainKey, entries: ChainEntry[]) => void;
  /** Returns true when at least one non-mock provider has credentials configured. */
  hasRealProviderKey?: () => boolean;
  /** Optional CostGuard enforcing daily/monthly spend caps on paid providers. */
  costGuard?: CostGuard;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

let attemptCounter = 0;

export class ProviderRouter {
  readonly attemptLog: AttemptLogBuffer;
  readonly breaker: CircuitBreaker;
  private readonly adapters: Map<ProviderId, ProviderAdapter>;
  private readonly registry: ModelRegistry;
  private readonly getConfig: () => AppConfig;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly random: () => number;
  private readonly disabledProviders = new Set<ProviderId>();
  private readonly onAuthFailure?: (providerId: ProviderId, message: string) => void;
  private readonly onDeprecatedModel?: (providerId: ProviderId, modelId: string) => void;
  private readonly onChainRepaired?: (chainKey: ChainKey, entries: ChainEntry[]) => void;
  private readonly hasRealProviderKey?: () => boolean;
  private readonly costGuard?: CostGuard;
  private readonly rediscoveredProviders = new Set<ProviderId>();

  constructor(options: RouterOptions) {
    this.adapters = options.adapters;
    this.registry = options.registry;
    this.getConfig = options.getConfig;
    this.attemptLog = options.attemptLog ?? createAttemptLogBuffer();
    const budgets = options.getConfig().budgets;
    this.breaker =
      options.breaker ??
      new CircuitBreaker(budgets.circuitBreakerFailures, budgets.circuitBreakerCooldownMs);
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
    this.onAuthFailure = options.onAuthFailure;
    this.onDeprecatedModel = options.onDeprecatedModel;
    this.onChainRepaired = options.onChainRepaired;
    this.hasRealProviderKey = options.hasRealProviderKey;
    this.costGuard = options.costGuard;
  }

  reEnableProvider(providerId: ProviderId): void {
    this.disabledProviders.delete(providerId);
  }

  isProviderDisabled(providerId: ProviderId): boolean {
    return this.disabledProviders.has(providerId);
  }

  private getChain(chainKey: ChainKey): ChainEntry[] {
    const cfg = this.getConfig();
    const hasRealKey = this.hasRealProviderKey ? this.hasRealProviderKey() : false;
    const allowMock = Boolean(cfg.allowMockProvider) || !hasRealKey;

    const configured = cfg.chains[chainKey] ?? [];
    const filtered = configured.filter((entry) => {
      if (entry.providerId === 'mock' && !allowMock) return false;
      const pCfg = cfg.providers[entry.providerId];
      if (!pCfg?.enabled) return false;
      if (this.disabledProviders.has(entry.providerId)) return false;
      if (this.registry.isDeprecated(entry.providerId, entry.modelId)) return false;
      return this.adapters.has(entry.providerId);
    });

    // Only synthesize a mock fallback when NO real provider key exists or user explicitly allowed mock
    if (filtered.length === 0 && allowMock && this.adapters.has('mock')) {
      const mockModel =
        chainKey === 'stt'
          ? 'mock-stt-v1'
          : chainKey === 'tts'
            ? 'mock-tts-v1'
            : 'mock-vision-tools-v1';
      return [{ providerId: 'mock', modelId: mockModel }];
    }

    return filtered;
  }

  recordAttempt(entry: Omit<AttemptLogEntry, 'id' | 'timestamp'>): void {
    this.attemptLog.push({
      ...entry,
      id: `att_${++attemptCounter}`,
      timestamp: new Date().toISOString(),
    });
  }

  private computeBackoffMs(attempt: number, retryAfterMs?: number): number {
    if (retryAfterMs !== undefined && retryAfterMs >= 0) {
      return retryAfterMs;
    }
    const base = Math.min(250 * Math.pow(2, attempt), 8000);
    const jitter = Math.round(this.random() * 150);
    return base + jitter;
  }

  async chat(
    chainKey: ChainKey,
    req: Omit<ChatRequest, 'model'>,
  ): Promise<ChatResponse> {
    const cfg = this.getConfig();
    const chain = this.getChain(chainKey);
    const errors: string[] = [];

    if (chain.length === 0) {
      throw new ProviderError({
        kind: 'not_found',
        providerId: 'mock',
        message: `No enabled providers available in chain "${chainKey}"`,
        retryable: false,
      });
    }

    for (const entry of chain) {
      if (req.signal?.aborted) {
        throw new ProviderError({
          kind: 'aborted',
          providerId: entry.providerId,
          message: 'Request aborted',
          retryable: false,
        });
      }

      const adapter = this.adapters.get(entry.providerId);
      if (!adapter) continue;

      if (!this.breaker.canExecute(entry.providerId, entry.modelId)) {
        this.recordAttempt({
          capability: chainKey,
          providerId: entry.providerId,
          modelId: entry.modelId,
          latencyMs: 0,
          outcome: 'circuit_open',
          errorMessage: 'Circuit breaker open',
        });
        errors.push(`${entry.providerId}:${entry.modelId} (circuit open)`);
        continue;
      }

      const pCfg = cfg.providers[entry.providerId];
      if (pCfg?.paid && this.costGuard) {
        const est = this.costGuard.estimateCost(
          entry.providerId,
          entry.modelId,
          1000,
          500,
          cfg.spendCaps.priceTable,
        );
        const capCheck = this.costGuard.checkCanSpend(entry.providerId, est, cfg.spendCaps);
        if (!capCheck.ok) {
          this.recordAttempt({
            capability: chainKey,
            providerId: entry.providerId,
            modelId: entry.modelId,
            latencyMs: 0,
            outcome: 'error',
            errorMessage: capCheck.error?.message ?? 'Spend cap reached',
          });
          errors.push(`${entry.providerId}:${entry.modelId} (spend cap reached)`);
          continue;
        }
      }

      // Two-stage fallback: if chain is vision+tools and model lacks vision, describe screen first
      let effectiveMessages = req.messages;
      const hasImages = req.messages.some(
        (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image'),
      );
      if (
        chainKey === 'vision+tools' &&
        hasImages &&
        cfg.budgets.twoStageVisionPlanning &&
        !this.registry.hasCapabilities(entry.providerId, entry.modelId, ['vision'])
      ) {
        const visionDesc = await this.describeImagesForTwoStage(req);
        if (visionDesc) {
          effectiveMessages = req.messages.map((m) => {
            if (!Array.isArray(m.content)) return m;
            const texts = m.content.filter((p) => p.type === 'text').map((p) => p.text);
            return {
              ...m,
              content: `${texts.join('\n')}\n\n[Screen description from vision model]:\n${visionDesc}`,
            };
          });
        }
      }

      const maxRetries = entry.providerId === 'mock' ? 0 : cfg.budgets.maxRetriesPerModel;
      let repairedOnce = false;

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const started = Date.now();
        const deadlineMs = Math.max(1000, cfg.budgets.perCallTimeoutMs || 30000);
        const callAbort = new AbortController();
        const onCallerAbort = () => callAbort.abort();
        if (req.signal) {
          if (req.signal.aborted) callAbort.abort();
          else req.signal.addEventListener('abort', onCallerAbort, { once: true });
        }
        let deadlineHit = false;
        const deadlineTimer = setTimeout(() => {
          deadlineHit = true;
          callAbort.abort();
        }, deadlineMs);
        try {
          const response = await adapter.chat({
            ...req,
            messages: effectiveMessages,
            model: entry.modelId,
            signal: callAbort.signal,
          });
          if (!response.text.trim() && response.toolCalls.length === 0) {
            throw new ProviderError({
              kind: 'empty_output',
              providerId: entry.providerId,
              message: 'Empty output returned',
              retryable: false,
            });
          }
          this.breaker.recordSuccess(entry.providerId, entry.modelId);
          if (pCfg?.paid && this.costGuard) {
            this.costGuard.recordSpend(
              entry.providerId,
              entry.modelId,
              response.usage?.promptTokens ?? 0,
              response.usage?.completionTokens ?? 0,
              cfg.spendCaps.priceTable,
            );
          }
          this.recordAttempt({
            capability: chainKey,
            providerId: entry.providerId,
            modelId: entry.modelId,
            latencyMs: Date.now() - started,
            outcome: repairedOnce ? 'repaired' : 'success',
            promptTokens: response.usage?.promptTokens,
            completionTokens: response.usage?.completionTokens,
          });
          return response;
        } catch (rawErr) {
          let err = normalizeThrownError(entry.providerId, rawErr);
          const latencyMs = Date.now() - started;

          // CRITICAL: Distinguish real user/caller abort from adapter/deadline abort!
          // Adapter internal timeouts surface as AbortError ("gemini request aborted").
          // When req.signal is NOT aborted, convert to retryable timeout so failover continues seamlessly.
          if (err.kind === 'aborted') {
            if (req.signal?.aborted) {
              throw err;
            }
            err = new ProviderError({
              kind: 'timeout',
              providerId: entry.providerId,
              message: deadlineHit
                ? `${entry.providerId} call exceeded ${deadlineMs}ms deadline`
                : `${entry.providerId} internal request timeout/abort`,
              retryable: true,
              cause: rawErr,
            });
          }

          if (err.kind === 'auth') {
            this.disabledProviders.add(entry.providerId);
            this.onAuthFailure?.(entry.providerId, err.message);
            this.recordAttempt({
              capability: chainKey,
              providerId: entry.providerId,
              modelId: entry.modelId,
              latencyMs,
              outcome: 'auth_failed',
              statusCode: err.statusCode,
              errorMessage: err.message,
            });
            errors.push(`${entry.providerId}:${entry.modelId} (auth failed)`);
            break;
          }

          if (err.kind === 'not_found') {
            this.registry.markDeprecated(entry.providerId, entry.modelId);
            this.onDeprecatedModel?.(entry.providerId, entry.modelId);
            this.recordAttempt({
              capability: chainKey,
              providerId: entry.providerId,
              modelId: entry.modelId,
              latencyMs,
              outcome: 'deprecated',
              statusCode: err.statusCode,
              errorMessage: err.message,
            });
            // Re-discover once per provider and persist a repaired replacement if found
            if (!this.rediscoveredProviders.has(entry.providerId)) {
              this.rediscoveredProviders.add(entry.providerId);
              await this.registry.discoverForAdapter(adapter, true).catch(() => undefined);
              const reqCaps =
                chainKey === 'vision+tools'
                  ? (['vision', 'tools'] as const)
                  : chainKey === 'text+tools'
                    ? (['tools'] as const)
                    : chainKey === 'vision'
                      ? (['vision'] as const)
                      : (['text'] as const);
              const replacement = this.registry
                .findLiveModels([...reqCaps], entry.providerId)
                .find((m) => m.id !== entry.modelId);
              if (replacement && this.onChainRepaired) {
                const currentList = this.getConfig().chains[chainKey] ?? [];
                const repaired = currentList.map((item) =>
                  item.providerId === entry.providerId && item.modelId === entry.modelId
                    ? { providerId: entry.providerId, modelId: replacement.id }
                    : item,
                );
                this.onChainRepaired(chainKey, repaired);
              }
            }
            errors.push(`${entry.providerId}:${entry.modelId} (model 404/deprecated)`);
            break;
          }

          if (err.kind === 'malformed_tool_call' && !repairedOnce) {
            repairedOnce = true;
            effectiveMessages = [
              ...effectiveMessages,
              {
                role: 'user',
                content:
                  'Your previous tool call had invalid JSON arguments. Please re-emit a single valid tool call with strict JSON arguments matching the schema.',
              },
            ];
            attempt--; // give one dedicated repair retry without burning transient retry count
            continue;
          }

          const outcome: AttemptLogEntry['outcome'] =
            err.kind === 'rate_limit'
              ? 'rate_limited'
              : err.kind === 'timeout'
                ? 'timeout'
                : 'error';

          this.recordAttempt({
            capability: chainKey,
            providerId: entry.providerId,
            modelId: entry.modelId,
            latencyMs,
            outcome,
            statusCode: err.statusCode,
            errorMessage: err.message,
          });

          if (err.retryable && attempt < maxRetries) {
            const delay = this.computeBackoffMs(attempt, err.retryAfterMs);
            await this.sleep(delay, req.signal);
            continue;
          }

          this.breaker.recordFailure(entry.providerId, entry.modelId);
          errors.push(`${entry.providerId}:${entry.modelId} (${err.kind}: ${err.message})`);
          break;
        } finally {
          clearTimeout(deadlineTimer);
          if (req.signal) req.signal.removeEventListener('abort', onCallerAbort);
        }
      }
    }

    throw new ProviderError({
      kind: 'server',
      providerId: 'mock',
      message: `All providers in chain "${chainKey}" failed: ${errors.join(' | ')}. Suggested action: Open Connections -> Refresh Models -> Probe Top Models -> Auto-configure chains.`,
      retryable: false,
    });
  }

  private async describeImagesForTwoStage(
    req: Omit<ChatRequest, 'model'>,
  ): Promise<string | undefined> {
    const visionChain = this.getChain('vision');
    for (const entry of visionChain) {
      if (!this.registry.hasCapabilities(entry.providerId, entry.modelId, ['vision'])) continue;
      const adapter = this.adapters.get(entry.providerId);
      if (!adapter) continue;
      try {
        const res = await adapter.chat({
          model: entry.modelId,
          messages: [
            ...req.messages,
            {
              role: 'user',
              content:
                'Describe the visible UI elements, active window, text, and approximate coordinates (0-1000) concisely.',
            },
          ],
          signal: req.signal,
        });
        if (res.text.trim()) return res.text.trim();
      } catch {
        continue;
      }
    }
    return undefined;
  }

  async transcribe(audio: AudioInput, opts?: TranscribeOptions): Promise<Transcript> {
    const cfg = this.getConfig();
    const chain = this.getChain('stt');
    const errors: string[] = [];

    for (const entry of chain) {
      const adapter = this.adapters.get(entry.providerId);
      if (!adapter?.transcribe) continue;
      if (!this.breaker.canExecute(entry.providerId, entry.modelId)) {
        this.recordAttempt({
          capability: 'stt',
          providerId: entry.providerId,
          modelId: entry.modelId,
          latencyMs: 0,
          outcome: 'circuit_open',
          errorMessage: 'Circuit breaker open',
        });
        continue;
      }

      const maxRetries = entry.providerId === 'mock' ? 0 : cfg.budgets.maxRetriesPerModel;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const started = Date.now();
        const deadlineMs = Math.max(1000, cfg.budgets.perCallTimeoutMs || 30000);
        const callAbort = new AbortController();
        const onCallerAbort = () => callAbort.abort();
        if (opts?.signal) {
          if (opts.signal.aborted) callAbort.abort();
          else opts.signal.addEventListener('abort', onCallerAbort, { once: true });
        }
        let deadlineHit = false;
        const deadlineTimer = setTimeout(() => {
          deadlineHit = true;
          callAbort.abort();
        }, deadlineMs);
        try {
          const transcript = await adapter.transcribe(audio, {
            ...opts,
            model: entry.modelId,
            signal: callAbort.signal,
          });
          this.breaker.recordSuccess(entry.providerId, entry.modelId);
          this.recordAttempt({
            capability: 'stt',
            providerId: entry.providerId,
            modelId: entry.modelId,
            latencyMs: Date.now() - started,
            outcome: 'success',
          });
          return transcript;
        } catch (rawErr) {
          let err = normalizeThrownError(entry.providerId, rawErr);
          const latencyMs = Date.now() - started;
          if (err.kind === 'aborted') {
            if (opts?.signal?.aborted) throw err;
            err = new ProviderError({
              kind: 'timeout',
              providerId: entry.providerId,
              message: deadlineHit
                ? `${entry.providerId} STT exceeded ${deadlineMs}ms deadline`
                : `${entry.providerId} STT internal timeout/abort`,
              retryable: true,
              cause: rawErr,
            });
          }
          if (err.kind === 'auth') {
            this.disabledProviders.add(entry.providerId);
            this.onAuthFailure?.(entry.providerId, err.message);
          }
          if (err.kind === 'not_found') {
            this.registry.markDeprecated(entry.providerId, entry.modelId);
            this.onDeprecatedModel?.(entry.providerId, entry.modelId);
          }
          this.recordAttempt({
            capability: 'stt',
            providerId: entry.providerId,
            modelId: entry.modelId,
            latencyMs,
            outcome:
              err.kind === 'auth'
                ? 'auth_failed'
                : err.kind === 'rate_limit'
                  ? 'rate_limited'
                  : err.kind === 'not_found'
                    ? 'deprecated'
                    : err.kind === 'timeout'
                      ? 'timeout'
                      : 'error',
            statusCode: err.statusCode,
            errorMessage: err.message,
          });
          if (err.retryable && attempt < maxRetries) {
            await this.sleep(this.computeBackoffMs(attempt, err.retryAfterMs), opts?.signal);
            continue;
          }
          this.breaker.recordFailure(entry.providerId, entry.modelId);
          errors.push(`${entry.providerId}:${entry.modelId} (${err.kind})`);
          break;
        } finally {
          clearTimeout(deadlineTimer);
          if (opts?.signal) opts.signal.removeEventListener('abort', onCallerAbort);
        }
      }
    }

    throw new ProviderError({
      kind: 'server',
      providerId: 'mock',
      message: `All STT providers failed: ${errors.join(' | ')}`,
      retryable: false,
    });
  }

  async speak(text: string, opts?: SpeakOptions): Promise<AudioOutput> {
    const chain = this.getChain('tts');
    for (const entry of chain) {
      const adapter = this.adapters.get(entry.providerId);
      if (!adapter?.speak) continue;
      const started = Date.now();
      try {
        const out = await adapter.speak(text, { ...opts, model: entry.modelId });
        this.recordAttempt({
          capability: 'tts',
          providerId: entry.providerId,
          modelId: entry.modelId,
          latencyMs: Date.now() - started,
          outcome: 'success',
        });
        return out;
      } catch (rawErr) {
        const err = normalizeThrownError(entry.providerId, rawErr);
        this.recordAttempt({
          capability: 'tts',
          providerId: entry.providerId,
          modelId: entry.modelId,
          latencyMs: Date.now() - started,
          outcome: 'error',
          errorMessage: err.message,
        });
      }
    }
    throw new ProviderError({
      kind: 'not_found',
      providerId: 'mock',
      message: 'No provider TTS available; fall back to OS-native speech',
      retryable: false,
    });
  }
}
