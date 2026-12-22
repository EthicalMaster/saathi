import fs from 'node:fs';
import path from 'node:path';
import { ModelInfoSchema } from '../../shared/schemas';
import type { Capability, ModelInfo, ProviderAdapter, ProviderId } from './types';

interface CacheEntry {
  fetchedAt: number;
  models: ModelInfo[];
}

export const SEED_MODELS: ModelInfo[] = [
  {
    id: 'meta-llama/llama-4-scout-17b-16e-instruct',
    providerId: 'groq',
    name: 'Llama 4 Scout 17B (Groq)',
    capabilities: ['text', 'vision', 'tools', 'json'],
    contextWindow: 131072,
    latencyTier: 'fast',
    priceTier: 'low',
    source: 'seed',
  },
  {
    id: 'qwen/qwen3.8-27b',
    providerId: 'groq',
    name: 'Qwen 3.8 27B Vision (Groq)',
    capabilities: ['text', 'vision', 'tools', 'json'],
    latencyTier: 'fast',
    priceTier: 'low',
    source: 'seed',
  },
  {
    id: 'llama-3.3-70b-versatile',
    providerId: 'groq',
    name: 'Llama 3.3 70B Versatile (Groq)',
    capabilities: ['text', 'tools', 'json'],
    contextWindow: 131072,
    latencyTier: 'fast',
    priceTier: 'low',
    source: 'seed',
  },
  {
    id: 'llama-3.1-8b-instant',
    providerId: 'groq',
    name: 'Llama 3.1 8B Instant (Groq)',
    capabilities: ['text', 'tools', 'json'],
    contextWindow: 131072,
    latencyTier: 'fast',
    priceTier: 'free',
    source: 'seed',
  },
  {
    id: 'whisper-large-v3-turbo',
    providerId: 'groq',
    name: 'Whisper Large v3 Turbo (Groq)',
    capabilities: ['stt'],
    latencyTier: 'fast',
    priceTier: 'low',
    source: 'seed',
  },
  {
    id: 'whisper-large-v3',
    providerId: 'groq',
    name: 'Whisper Large v3 (Groq)',
    capabilities: ['stt'],
    latencyTier: 'medium',
    priceTier: 'low',
    source: 'seed',
  },
  {
    id: 'gemini-3.1-flash-lite',
    providerId: 'gemini',
    name: 'Gemini 3.1 Flash-Lite',
    capabilities: ['text', 'vision', 'tools', 'json', 'stt'],
    latencyTier: 'fast',
    priceTier: 'low',
    source: 'seed',
  },
  {
    id: 'gemini-2.5-flash-lite',
    providerId: 'gemini',
    name: 'Gemini 2.5 Flash-Lite',
    capabilities: ['text', 'vision', 'tools', 'json', 'stt'],
    latencyTier: 'fast',
    priceTier: 'low',
    source: 'seed',
  },
  {
    id: 'gemini-3.6-flash',
    providerId: 'gemini',
    name: 'Gemini 3.6 Flash',
    capabilities: ['text', 'vision', 'tools', 'json', 'stt'],
    latencyTier: 'fast',
    priceTier: 'medium',
    source: 'seed',
  },
  {
    id: 'meta-llama/llama-4-scout:free',
    providerId: 'openrouter',
    name: 'Llama 4 Scout (OpenRouter Free)',
    capabilities: ['text', 'vision', 'tools', 'json'],
    priceTier: 'free',
    source: 'seed',
  },
  {
    id: 'qwen2.5vl:7b',
    providerId: 'ollama',
    name: 'Qwen 2.5 VL 7B (Ollama Local)',
    capabilities: ['text', 'vision', 'tools'],
    priceTier: 'free',
    latencyTier: 'slow',
    source: 'seed',
  },
  {
    id: 'mock-vision-tools-v1',
    providerId: 'mock',
    name: 'Mock Vision + Tools',
    capabilities: ['text', 'vision', 'tools', 'json'],
    priceTier: 'free',
    latencyTier: 'fast',
    source: 'seed',
  },
  {
    id: 'mock-stt-v1',
    providerId: 'mock',
    name: 'Mock STT',
    capabilities: ['stt'],
    priceTier: 'free',
    latencyTier: 'fast',
    source: 'seed',
  },
  {
    id: 'mock-tts-v1',
    providerId: 'mock',
    name: 'Mock TTS',
    capabilities: ['tts'],
    priceTier: 'free',
    latencyTier: 'fast',
    source: 'seed',
  },
];

export class ModelRegistry {
  private readonly cachePath?: string;
  private readonly userModelsPath?: string;
  private readonly cache = new Map<ProviderId, CacheEntry>();
  private userModels: ModelInfo[] = [];
  private readonly deprecatedKeys = new Set<string>();

  constructor(
    options: {
      cacheDir?: string;
      ttlMs?: number;
      now?: () => number;
    } = {},
  ) {
    this.ttlMs = options.ttlMs ?? 6 * 60 * 60 * 1000;
    this.now = options.now ?? (() => Date.now());
    if (options.cacheDir) {
      this.cachePath = path.join(options.cacheDir, 'models.cache.json');
      this.userModelsPath = path.join(options.cacheDir, 'models.user.json');
      this.loadDiskCache();
      this.loadUserModels();
    }
  }

  private readonly ttlMs: number;
  private readonly now: () => number;

  private loadDiskCache(): void {
    if (!this.cachePath || !fs.existsSync(this.cachePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.cachePath, 'utf8')) as Record<string, CacheEntry>;
      for (const [providerId, entry] of Object.entries(raw)) {
        if (!entry || typeof entry.fetchedAt !== 'number' || !Array.isArray(entry.models)) continue;
        const validModels = entry.models
          .map((m) => ModelInfoSchema.safeParse(m))
          .filter((r) => r.success)
          .map((r) => r.data);
        this.cache.set(providerId as ProviderId, { fetchedAt: entry.fetchedAt, models: validModels });
      }
    } catch {
      // Corrupt cache is safely ignored and rebuilt on next discovery
    }
  }

  private saveDiskCache(): void {
    if (!this.cachePath) return;
    const dir = path.dirname(this.cachePath);
    fs.mkdirSync(dir, { recursive: true });
    const obj: Record<string, CacheEntry> = {};
    for (const [pid, entry] of this.cache.entries()) {
      obj[pid] = entry;
    }
    const tmp = `${this.cachePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmp, this.cachePath);
  }

  private loadUserModels(): void {
    if (!this.userModelsPath || !fs.existsSync(this.userModelsPath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.userModelsPath, 'utf8')) as unknown[];
      this.userModels = raw
        .map((m) => ModelInfoSchema.safeParse(m))
        .filter((r) => r.success)
        .map((r) => ({ ...r.data, source: 'user' as const }));
    } catch {
      this.userModels = [];
    }
  }

  private saveUserModels(): void {
    if (!this.userModelsPath) return;
    fs.mkdirSync(path.dirname(this.userModelsPath), { recursive: true });
    const tmp = `${this.userModelsPath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(this.userModels, null, 2), 'utf8');
    fs.renameSync(tmp, this.userModelsPath);
  }

  async discoverForAdapter(adapter: ProviderAdapter, force = false): Promise<ModelInfo[]> {
    const detailed = await this.discoverDetailed(adapter, force);
    return detailed.models;
  }

  async discoverDetailed(
    adapter: ProviderAdapter,
    force = false,
  ): Promise<{ models: ModelInfo[]; pagesFetched: number; cacheBypassed: boolean }> {
    const cached = this.cache.get(adapter.id);
    if (!force && cached && this.now() - cached.fetchedAt < this.ttlMs) {
      return { models: cached.models, pagesFetched: 0, cacheBypassed: false };
    }
    let pagesFetched = 1;
    const models = await adapter.listModels(undefined, {
      onPage: (page) => {
        pagesFetched = Math.max(pagesFetched, page);
      },
    });
    this.cache.set(adapter.id, { fetchedAt: this.now(), models });
    this.saveDiskCache();
    return { models, pagesFetched, cacheBypassed: true };
  }

  setUserModels(models: ModelInfo[]): void {
    this.userModels = models.map((m) => ({ ...m, source: 'user' }));
    this.saveUserModels();
  }

  addUserModel(model: ModelInfo): ModelInfo[] {
    const parsed = ModelInfoSchema.parse({ ...model, source: 'user' });
    this.userModels = [
      ...this.userModels.filter((m) => !(m.providerId === parsed.providerId && m.id === parsed.id)),
      parsed,
    ];
    this.saveUserModels();
    return this.listAll();
  }

  markDeprecated(providerId: ProviderId, modelId: string): void {
    this.deprecatedKeys.add(`${providerId}:${modelId}`);
  }

  isDeprecated(providerId: ProviderId, modelId: string): boolean {
    return this.deprecatedKeys.has(`${providerId}:${modelId}`);
  }

  clearDeprecated(): void {
    this.deprecatedKeys.clear();
  }

  listAll(providerId?: ProviderId): ModelInfo[] {
    const merged = new Map<string, ModelInfo>();
    for (const seed of SEED_MODELS) {
      merged.set(`${seed.providerId}:${seed.id}`, seed);
    }
    for (const entry of this.cache.values()) {
      for (const m of entry.models) {
        merged.set(`${m.providerId}:${m.id}`, m);
      }
    }
    for (const u of this.userModels) {
      merged.set(`${u.providerId}:${u.id}`, u);
    }
    return [...merged.values()]
      .filter((m) => (!providerId || m.providerId === providerId))
      .map((m) => ({
        ...m,
        deprecated: this.deprecatedKeys.has(`${m.providerId}:${m.id}`) || m.deprecated,
      }));
  }

  findByCapabilities(required: Capability[], providerId?: ProviderId): ModelInfo[] {
    return this.listAll(providerId).filter(
      (m) => !m.deprecated && required.every((cap) => m.capabilities.includes(cap)),
    );
  }

  /**
   * Return only live-discovered or user-added models (never static seeds).
   */
  findLiveModels(required: Capability[], providerId?: ProviderId): ModelInfo[] {
    return this.findByCapabilities(required, providerId).filter((m) => m.source !== 'seed');
  }

  hasCapabilities(providerId: ProviderId, modelId: string, required: Capability[]): boolean {
    const found = this.listAll(providerId).find((m) => m.id === modelId);
    if (!found) return false;
    return required.every((c) => found.capabilities.includes(c));
  }
}
