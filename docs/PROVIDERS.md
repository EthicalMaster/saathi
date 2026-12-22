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

## Registering & Testing

1. Register the adapter instance in `src/main/index.ts`.
2. Add its default config & seed models (if any) in `config/providers.default.json` and `src/main/providers/registry.ts`.
3. Add it to the shared contract suite in `test/unit/adapters.contract.test.ts`.
4. Run `npm run verify`.
