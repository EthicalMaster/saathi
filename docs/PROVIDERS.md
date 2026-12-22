# Adding a New Provider Adapter (Under 50 Lines)

## Option A: OpenAI-Compatible Provider (Fastest)

If the provider exposes `/models` and `/chat/completions`, extend `OpenAICompatAdapter`:

```ts
import { OpenAICompatAdapter } from './openaiCompat';

export class MyProviderAdapter extends OpenAICompatAdapter {
  constructor(getApiKey: () => string | undefined) {
    super({
      id: 'openai-compat', // or add a new literal to ProviderIdSchema in src/shared/schemas.ts
      baseUrl: 'https://api.myprovider.example/v1',
      getApiKey,
      supportsTranscribe: false,
      requireApiKey: true,
    });
  }
}
```

## Option B: Custom API Shape

Implement `ProviderAdapter` from `src/main/providers/types.ts`:

```ts
import type { ChatRequest, ChatResponse, HealthStatus, ModelInfo, ProviderAdapter } from '../types';

export class CustomAdapter implements ProviderAdapter {
  readonly id = 'openai-compat' as const;

  async listModels(): Promise<ModelInfo[]> {
    return [{ id: 'my-model', providerId: this.id, name: 'My Model', capabilities: ['text', 'tools'], source: 'discovered' }];
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    return { text: 'hello', toolCalls: [], finishReason: 'stop', model: req.model, providerId: this.id };
  }

  async health(): Promise<HealthStatus> {
    return { ok: true, providerId: this.id, checkedAt: new Date().toISOString() };
  }
}
```

## Schema Sanitization & Live Model Discovery

- **Tool schemas (`src/main/providers/schemaSanitizer.ts`)**: Before sending tools to Gemini, `sanitizeSchemaForGemini()` strips forbidden keywords (`additionalProperties`, `$schema`, `$ref`/`$defs`, `default`, `examples`, `patternProperties`, unsupported formats) and handles `anyOf`/`oneOf`/`nullable`. OpenAI-compatible adapters sanitize via `sanitizeSchemaForOpenAI()`.
- **Pagination (`src/main/providers/pagination.ts`)**: All adapters paginate `listModels()` until exhausted (Gemini `pageSize=1000` + `nextPageToken`, OpenRouter `limit=1000` + `offset`). Unknown capabilities appear as `untagged` rather than being hidden.
- **Seeds are never live defaults**: Default chains are built from discovered, probe-verified models (`src/main/providers/probe.ts`, global cap 20, stops a provider on 429). On `404`/deprecated errors, `ProviderRouter` marks the model dead for the session, calls `ModelRegistry.findLiveModels()`, repairs the chain, and persists it via `onChainRepaired`.

## Phase 4 Built-in Providers & Billing Caveat

> **Important billing note:** API usage on Anthropic, DeepSeek, OpenAI, and paid OpenRouter models is **billed separately** from consumer chat subscriptions (Claude Pro, ChatGPT Plus, DeepSeek Web). Free providers stay first in auto-configured chains; paid providers serve as an **escalation tier** protected by daily/monthly spend caps (`CostGuard`).

| Provider | Key URL | Env Var | Notes |
| --- | --- | --- | --- |
| **Groq** | https://console.groq.com/keys | `GROQ_API_KEY` | Free tier, ultra-fast Whisper STT & Llama vision/tools |
| **Gemini** | https://aistudio.google.com/apikey | `GEMINI_API_KEY` | Multimodal Flash models + optional Gemini TTS |
| **OpenRouter** | https://openrouter.ai/keys | `OPENROUTER_API_KEY` | Unified gateway with `:free` & frontier models |
| **Anthropic (Paid)** | https://console.anthropic.com/settings/keys | `ANTHROPIC_API_KEY` | Messages API (`anthropic-version: 2023-06-01`), prompt caching (`cache_control`), `/v1/models` pagination, 429/529 `retry-after` |
| **DeepSeek (Paid)** | https://platform.deepseek.com/api_keys | `DEEPSEEK_API_KEY` | OpenAI-compatible preset (`https://api.deepseek.com`), strong Coder/planning escalation (text-only unless probed vision) |
| **OpenAI-Compatible** | Any compatible endpoint | `OPENAI_API_KEY` | Custom Base URL, headers, and presets in **Connections** |
| **Ollama (Local)** | https://ollama.com | — | Offline local fallback (`http://localhost:11434`) |

## Registering & Testing

1. Register the adapter instance in `src/main/index.ts`.
2. Add its default config & seed models (if any) in `config/providers.default.json` and `src/main/providers/registry.ts`.
3. Add it to the shared contract suite in `test/unit/adapters.contract.test.ts`.
4. Run `npm run verify`.
