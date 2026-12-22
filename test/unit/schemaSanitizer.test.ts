import { describe, expect, it } from 'vitest';
import { AGENT_TOOLS } from '../../src/main/agent/tools';
import {
  findForbiddenGeminiKeys,
  sanitizeSchemaForGemini,
  sanitizeSchemaForOpenAI,
} from '../../src/main/providers/schemaSanitizer';

describe('Tool schema sanitizers (V3)', () => {
  it('strips all forbidden Gemini keys from every tool in AGENT_TOOLS', () => {
    for (const tool of AGENT_TOOLS) {
      const sanitized = sanitizeSchemaForGemini(tool.parameters);
      const issues = findForbiddenGeminiKeys(sanitized);
      expect(issues, `Tool ${tool.name} had forbidden Gemini keys: ${issues.join(', ')}`).toEqual(
        [],
      );
      expect(sanitized['type']).toBe('OBJECT');
    }
  });

  it('inlines $ref/$defs, handles anyOf/oneOf/nullable, and strips unsupported formats', () => {
    const complex = {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      additionalProperties: false,
      $defs: {
        Coord: { type: 'number', minimum: 0, maximum: 1000, default: 500, examples: [100] },
      },
      type: 'object',
      properties: {
        x: { $ref: '#/$defs/Coord' },
        email: { type: 'string', format: 'email', patternProperties: { '^a': { type: 'string' } } },
        note: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Optional note' },
      },
      required: ['x'],
    };

    const out = sanitizeSchemaForGemini(complex);
    expect(findForbiddenGeminiKeys(out)).toEqual([]);
    const props = out['properties'] as Record<string, Record<string, unknown>>;
    expect(props['x']?.['type']).toBe('NUMBER');
    expect(props['x']?.['minimum']).toBe(0);
    expect(props['email']?.['format']).toBeUndefined();
    expect(props['note']?.['type']).toBe('STRING');
    expect(props['note']?.['nullable']).toBe(true);
  });

  it('sanitizes draft metadata for Groq/OpenRouter/OpenAI-compat', () => {
    const out = sanitizeSchemaForOpenAI({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $id: 'foo',
      properties: { name: { type: 'string' } },
    });
    expect(out['$schema']).toBeUndefined();
    expect(out['$id']).toBeUndefined();
    expect(out['type']).toBe('object');
  });
});
