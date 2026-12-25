import type { ChainEntry, ChainKey } from '../../shared/schemas';
import type { ProbeResponse, ProbeResult, ProviderId } from '../../shared/types';
import { normalizeThrownError } from './errors';
import type { ModelRegistry } from './registry';
import type { ProviderRouter } from './router';
import type { ProviderAdapter } from './types';

// Minimal valid 1x1 PNG pixel (67 bytes)
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

// Minimal valid 16kHz mono PCM WAV silence (0.05s)
function makeTinyWav(): Uint8Array {
  const sampleCount = 800;
  const dataSize = sampleCount * 2;
  const buf = new Uint8Array(44 + dataSize);
  const view = new DataView(buf.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  return buf;
}

const PROVIDER_PRIORITY: ProviderId[] = [
  'groq',
  'gemini',
  'openrouter',
  'openai-compat',
  'deepseek',
  'anthropic',
  'ollama',
];

export interface ProbeOptions {
  adapters: Map<ProviderId, ProviderAdapter>;
  registry: ModelRegistry;
  router?: ProviderRouter;
  hasKey: (providerId: ProviderId) => boolean;
  maxPerProviderPerCap?: number;
  maxTotalCalls?: number;
  timeoutMs?: number;
}

export async function probeProviderCapabilities(options: ProbeOptions): Promise<ProbeResponse> {
  const maxPer = options.maxPerProviderPerCap ?? 3;
  const maxTotal = options.maxTotalCalls ?? 20;
  const timeoutMs = options.timeoutMs ?? 12000;

  const results: ProbeResult[] = [];
  const rateLimited = new Set<ProviderId>();
  let probeCallsUsed = 0;
  const tinyWav = makeTinyWav();

  const capabilities: Array<'vision+tools' | 'vision' | 'tools' | 'stt'> = [
    'vision+tools',
    'vision',
    'tools',
    'stt',
  ];

  for (const pid of PROVIDER_PRIORITY) {
    if (probeCallsUsed >= maxTotal) break;
    if (!options.hasKey(pid) && pid !== 'ollama') continue;
    const adapter = options.adapters.get(pid);
    if (!adapter) continue;

    for (const cap of capabilities) {
      if (probeCallsUsed >= maxTotal || rateLimited.has(pid)) break;
      if (cap === 'stt' && !adapter.transcribe) continue;

      const requiredCaps: Array<'vision' | 'tools' | 'stt'> =
        cap === 'vision+tools' ? ['vision', 'tools'] : [cap];

      // Prefer discovered/user models over static seeds!
      const liveCandidates = options.registry.findLiveModels(requiredCaps, pid);
      const candidates = (
        liveCandidates.length > 0
          ? liveCandidates
          : options.registry.findByCapabilities(requiredCaps, pid)
      )
        .filter((m) => !m.deprecated)
        .slice(0, maxPer);

      for (const model of candidates) {
        if (probeCallsUsed >= maxTotal || rateLimited.has(pid)) break;
        probeCallsUsed++;
        const started = Date.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
          if (cap === 'vision+tools') {
            const res = await adapter.chat({
              model: model.id,
              messages: [
                {
                  role: 'user',
                  content: [
                    {
                      type: 'text',
                      text: 'Look at this image and call the ping tool once.',
                    },
                    { type: 'image', mimeType: 'image/png', base64: TINY_PNG_BASE64 },
                  ],
                },
              ],
              tools: [
                {
                  name: 'ping',
                  description: 'No-op probe tool.',
                  parameters: { type: 'object', properties: {} },
                },
              ],
              toolChoice: 'auto',
              maxTokens: 48,
              signal: controller.signal,
            });
            if (res.toolCalls.length === 0 && !res.text.trim()) {
              throw new Error('Empty vision+tools probe response');
            }
          } else if (cap === 'vision') {
            const res = await adapter.chat({
              model: model.id,
              messages: [
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: 'Reply with the single word ok.' },
                    { type: 'image', mimeType: 'image/png', base64: TINY_PNG_BASE64 },
                  ],
                },
              ],
              maxTokens: 12,
              signal: controller.signal,
            });
            if (!res.text.trim() && res.toolCalls.length === 0) {
              throw new Error('Empty vision probe response');
            }
          } else if (cap === 'tools') {
            const res = await adapter.chat({
              model: model.id,
              messages: [{ role: 'user', content: 'Call the ping tool now.' }],
              tools: [
                {
                  name: 'ping',
                  description: 'No-op probe tool.',
                  parameters: { type: 'object', properties: {} },
                },
              ],
              toolChoice: 'auto',
              maxTokens: 40,
              signal: controller.signal,
            });
            if (res.toolCalls.length === 0 && !res.text.trim()) {
              throw new Error('Empty tools probe response');
            }
          } else if (cap === 'stt' && adapter.transcribe) {
            await adapter.transcribe(
              { data: tinyWav, mimeType: 'audio/wav', filename: 'probe.wav' },
              { model: model.id, signal: controller.signal },
            );
          }

          const latencyMs = Date.now() - started;
          const entry: ProbeResult = {
            providerId: pid,
            modelId: model.id,
            capability: cap,
            ok: true,
            latencyMs,
            probedAt: new Date().toISOString(),
          };
          results.push(entry);
          options.router?.recordAttempt({
            capability: `probe_${cap}`,
            providerId: pid,
            modelId: model.id,
            latencyMs,
            outcome: 'success',
          });
        } catch (rawErr) {
          const err = normalizeThrownError(pid, rawErr);
          const latencyMs = Date.now() - started;
          const is429 = err.kind === 'rate_limit' || err.statusCode === 429;
          if (is429) {
            rateLimited.add(pid);
          }
          const entry: ProbeResult = {
            providerId: pid,
            modelId: model.id,
            capability: cap,
            ok: false,
            latencyMs,
            rateLimited: is429,
            error: err.message,
            probedAt: new Date().toISOString(),
          };
          results.push(entry);
          options.router?.recordAttempt({
            capability: `probe_${cap}`,
            providerId: pid,
            modelId: model.id,
            latencyMs,
            outcome: is429 ? 'rate_limited' : err.kind === 'auth' ? 'auth_failed' : 'error',
            statusCode: err.statusCode,
            errorMessage: err.message,
          });
        } finally {
          clearTimeout(timer);
        }
      }
    }
  }

  return {
    results,
    probeCallsUsed,
    maxProbeCalls: maxTotal,
    rateLimitedProviders: [...rateLimited],
  };
}

/**
 * Build recommended ordered fallback chains from probe results:
 * Groq first (if working), then Gemini, OpenRouter, OpenAI-compat, Ollama last.
 * Never injects mock into real chains.
 */
export function buildAutoChains(
  probeResults: ProbeResult[],
  existingChains: Partial<Record<ChainKey, ChainEntry[]>>,
): Record<ChainKey, ChainEntry[]> {
  const rank = (pid: ProviderId) => {
    const idx = PROVIDER_PRIORITY.indexOf(pid);
    return idx === -1 ? 99 : idx;
  };

  const sortWorking = (list: ProbeResult[]) =>
    [...list].sort((a, b) => rank(a.providerId) - rank(b.providerId) || a.latencyMs - b.latencyMs);

  const workingVisionToolsCombined = sortWorking(
    probeResults.filter((r) => r.ok && r.capability === 'vision+tools'),
  );
  const workingVision = sortWorking(probeResults.filter((r) => r.ok && r.capability === 'vision'));
  const workingTools = sortWorking(probeResults.filter((r) => r.ok && r.capability === 'tools'));
  const workingStt = sortWorking(probeResults.filter((r) => r.ok && r.capability === 'stt'));

  const toolSet = new Set(workingTools.map((r) => `${r.providerId}:${r.modelId}`));
  const workingVisionAndTools =
    workingVisionToolsCombined.length > 0
      ? workingVisionToolsCombined
      : workingVision.filter((r) => toolSet.has(`${r.providerId}:${r.modelId}`));

  const toEntries = (list: ProbeResult[]): ChainEntry[] => {
    const seen = new Set<string>();
    const out: ChainEntry[] = [];
    for (const r of list) {
      const k = `${r.providerId}:${r.modelId}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ providerId: r.providerId, modelId: r.modelId });
    }
    return out;
  };

  const visionToolsChain = toEntries(workingVisionAndTools);
  const visionChain = toEntries(workingVision);
  const textToolsChain = toEntries(workingTools);
  const sttChain = toEntries(workingStt);

  return {
    'vision+tools':
      visionToolsChain.length > 0
        ? visionToolsChain
        : textToolsChain.length > 0
          ? textToolsChain
          : (existingChains['vision+tools'] ?? []).filter((e) => e.providerId !== 'mock'),
    vision:
      visionChain.length > 0
        ? visionChain
        : (existingChains.vision ?? []).filter((e) => e.providerId !== 'mock'),
    'text+tools':
      textToolsChain.length > 0
        ? textToolsChain
        : (existingChains['text+tools'] ?? []).filter((e) => e.providerId !== 'mock'),
    text:
      textToolsChain.length > 0
        ? textToolsChain
        : (existingChains.text ?? []).filter((e) => e.providerId !== 'mock'),
    stt:
      sttChain.length > 0
        ? sttChain
        : (existingChains.stt ?? []).filter((e) => e.providerId !== 'mock'),
    tts: (existingChains.tts ?? []).filter((e) => e.providerId !== 'mock'),
  };
}
