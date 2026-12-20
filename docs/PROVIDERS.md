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

## Registering & Testing

1. Register the adapter instance in `src/main/index.ts`.
2. Add its default config & seed models (if any) in `config/providers.default.json` and `src/main/providers/registry.ts`.
3. Add it to the shared contract suite in `test/unit/adapters.contract.test.ts`.
4. Run `npm run verify`.
