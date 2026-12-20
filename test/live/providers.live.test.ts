import { describe, expect, it } from 'vitest';
import { GeminiAdapter } from '../../src/main/providers/adapters/gemini';
import { GroqAdapter } from '../../src/main/providers/adapters/groq';

const groqKey = process.env['GROQ_API_KEY'];
const geminiKey = process.env['GEMINI_API_KEY'];

describe('Live provider smoke tests (opt-in)', () => {
  it.skipIf(!groqKey)('Groq /models returns live models', async () => {
    const adapter = new GroqAdapter({ getApiKey: () => groqKey });
    const models = await adapter.listModels();
    expect(models.length).toBeGreaterThan(0);
  });

  it.skipIf(!geminiKey)('Gemini /models returns live models', async () => {
    const adapter = new GeminiAdapter({ getApiKey: () => geminiKey });
    const models = await adapter.listModels();
    expect(models.length).toBeGreaterThan(0);
  });
});
