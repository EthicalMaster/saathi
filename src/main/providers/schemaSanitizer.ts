/**
 * JSON-Schema sanitizers for LLM provider tool calling.
 * - Gemini `functionDeclarations.parameters` rejects keys like `additionalProperties`, `$schema`,
 *   `$ref`/`$defs`, `default`, `examples`, `patternProperties`, and unsupported `format` values.
 * - Groq / OpenRouter / OpenAI-compatible endpoints expect clean `type: "object"` schemas without
 *   draft metadata (`$schema`, `$id`, `$defs`).
 */

const GEMINI_FORBIDDEN_KEYS = new Set([
  'additionalProperties',
  '$schema',
  '$id',
  '$defs',
  'definitions',
  '$ref',
  'default',
  'examples',
  'patternProperties',
  'unevaluatedProperties',
  'const',
  'not',
]);

const GEMINI_ALLOWED_FORMATS = new Set(['enum', 'date-time', 'int32', 'int64', 'float', 'double']);

function resolveRef(ref: string, defs: Record<string, unknown>): Record<string, unknown> | undefined {
  const cleaned = ref.replace(/^#\/(?:\$defs|definitions)\//, '');
  const target = defs[cleaned];
  if (target && typeof target === 'object' && !Array.isArray(target)) {
    return target as Record<string, unknown>;
  }
  return undefined;
}

function sanitizeGeminiNode(
  node: unknown,
  defs: Record<string, unknown>,
  depth = 0,
): Record<string, unknown> {
  if (depth > 12 || !node || typeof node !== 'object' || Array.isArray(node)) {
    return { type: 'OBJECT', properties: {} };
  }
  const src = node as Record<string, unknown>;

  // Inline $ref if present
  if (typeof src['$ref'] === 'string') {
    const resolved = resolveRef(src['$ref'], defs);
    if (resolved) {
      return sanitizeGeminiNode({ ...resolved, ...src, $ref: undefined }, defs, depth + 1);
    }
  }

  // Handle anyOf / oneOf / nullable unions
  const unionKey = Array.isArray(src['anyOf'])
    ? 'anyOf'
    : Array.isArray(src['oneOf'])
      ? 'oneOf'
      : undefined;
  if (unionKey) {
    const branches = src[unionKey] as unknown[];
    let isNullable = Boolean(src['nullable']);
    const nonNullBranches: Record<string, unknown>[] = [];
    for (const branch of branches) {
      if (branch && typeof branch === 'object' && (branch as Record<string, unknown>)['type'] === 'null') {
        isNullable = true;
      } else if (branch && typeof branch === 'object') {
        nonNullBranches.push(branch as Record<string, unknown>);
      }
    }
    const chosen = nonNullBranches[0] ?? { type: 'string' };
    const sanitized = sanitizeGeminiNode(chosen, defs, depth + 1);
    if (typeof src['description'] === 'string' && !sanitized['description']) {
      sanitized['description'] = src['description'];
    }
    if (isNullable) {
      sanitized['nullable'] = true;
    }
    return sanitized;
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(src)) {
    if (GEMINI_FORBIDDEN_KEYS.has(key) || val === undefined) continue;
    if (key === 'anyOf' || key === 'oneOf') continue;

    if (key === 'format') {
      if (typeof val === 'string' && GEMINI_ALLOWED_FORMATS.has(val)) {
        out[key] = val;
      }
      continue;
    }

    if (key === 'type') {
      if (Array.isArray(val)) {
        const nonNull = val.find((t) => t !== 'null');
        out['type'] = String(nonNull ?? 'string').toUpperCase();
        if (val.includes('null')) out['nullable'] = true;
      } else if (typeof val === 'string') {
        out['type'] = val.toUpperCase();
      }
      continue;
    }

    if (key === 'properties' && val && typeof val === 'object' && !Array.isArray(val)) {
      const propsOut: Record<string, unknown> = {};
      for (const [pName, pSchema] of Object.entries(val as Record<string, unknown>)) {
        propsOut[pName] = sanitizeGeminiNode(pSchema, defs, depth + 1);
      }
      out['properties'] = propsOut;
      continue;
    }

    if (key === 'items') {
      out['items'] = sanitizeGeminiNode(val, defs, depth + 1);
      continue;
    }

    if (key === 'required' && Array.isArray(val)) {
      out['required'] = val.filter((item) => typeof item === 'string');
      continue;
    }

    if (key === 'enum' && Array.isArray(val)) {
      out['enum'] = val.map((item) => String(item));
      continue;
    }

    if (
      key === 'description' ||
      key === 'minimum' ||
      key === 'maximum' ||
      key === 'minItems' ||
      key === 'maxItems' ||
      key === 'nullable'
    ) {
      out[key] = val;
    }
  }

  if (!out['type']) {
    out['type'] = out['properties'] ? 'OBJECT' : 'STRING';
  }
  if (out['type'] === 'OBJECT' && !out['properties']) {
    out['properties'] = {};
  }
  return out;
}

export function sanitizeSchemaForGemini(schema: Record<string, unknown>): Record<string, unknown> {
  const defs: Record<string, unknown> = {
    ...(schema['$defs'] && typeof schema['$defs'] === 'object'
      ? (schema['$defs'] as Record<string, unknown>)
      : {}),
    ...(schema['definitions'] && typeof schema['definitions'] === 'object'
      ? (schema['definitions'] as Record<string, unknown>)
      : {}),
  };
  return sanitizeGeminiNode(schema, defs, 0);
}

/**
 * Find any forbidden Gemini keys anywhere inside a sanitized schema (for contract tests).
 */
export function findForbiddenGeminiKeys(node: unknown, path = '$'): string[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) {
    return node.flatMap((item, i) => findForbiddenGeminiKeys(item, `${path}[${i}]`));
  }
  const issues: string[] = [];
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (GEMINI_FORBIDDEN_KEYS.has(k) || k === 'anyOf' || k === 'oneOf') {
      issues.push(`${path}.${k}`);
    }
    if (k === 'format' && (typeof v !== 'string' || !GEMINI_ALLOWED_FORMATS.has(v))) {
      issues.push(`${path}.format(${String(v)})`);
    }
    issues.push(...findForbiddenGeminiKeys(v, `${path}.${k}`));
  }
  return issues;
}

/**
 * Normalize tool parameter schema for Groq / OpenRouter / OpenAI-compatible strict endpoints.
 */
export function sanitizeSchemaForOpenAI(schema: Record<string, unknown>): Record<string, unknown> {
  const clone: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === '$schema' || k === '$id' || k === '$defs' || k === 'definitions') continue;
    if (k === 'properties' && v && typeof v === 'object' && !Array.isArray(v)) {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        props[pk] =
          pv && typeof pv === 'object' && !Array.isArray(pv)
            ? sanitizeSchemaForOpenAI(pv as Record<string, unknown>)
            : pv;
      }
      clone['properties'] = props;
    } else if (k === 'items' && v && typeof v === 'object' && !Array.isArray(v)) {
      clone['items'] = sanitizeSchemaForOpenAI(v as Record<string, unknown>);
    } else {
      clone[k] = v;
    }
  }
  if (!clone['type']) {
    clone['type'] = 'object';
  }
  if (clone['type'] === 'object' && !clone['properties']) {
    clone['properties'] = {};
  }
  return clone;
}

/**
 * Sanitize tool `input_schema` for Anthropic Messages API:
 * preserves clean JSON Schema draft-2020-12 object subset, strips `$schema`/`$id`/`$defs`/`definitions`,
 * guarantees `type: 'object'` and `properties`.
 */
export function sanitizeSchemaForAnthropic(schema: Record<string, unknown>): Record<string, unknown> {
  const out = sanitizeSchemaForOpenAI(schema);
  delete out['$ref'];
  delete out['examples'];
  out['type'] = 'object';
  if (!out['properties'] || typeof out['properties'] !== 'object' || Array.isArray(out['properties'])) {
    out['properties'] = {};
  }
  return out;
}
