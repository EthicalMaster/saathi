# Adding a Capability (Tool Plugin)

Tools live as plugins registered in `src/main/tools/registry.ts` (or as standalone modules under `src/main/tools/<name>.ts`).

## Plugin Contract

```ts
import type { ToolPlugin } from './registry';

export const myTool: ToolPlugin = {
  name: 'my_tool',
  description: 'Short description shown to planner and Capabilities page.',
  jsonSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
  riskLevel: 'low', // 'low' | 'medium' | 'high' | 'blocked'
  examples: ['do my thing', 'mera kaam karo'],
  platforms: ['all'],
  enabled: true,
  async run(args, ctx) {
    // Enforce ctx.approvedFolders for any filesystem access and check ctx.signal.aborted
    return { ok: true, message: `Done: ${String(args['value'])}` };
  },
};
```

## Wiring Steps
1. Register the plugin in `ToolRegistry`.
2. Add its name to `allowedTools` in the appropriate profile(s) under `config/agents/*.json`.
3. If it maps to a single fast user phrase, add an EN/HI/Hinglish rule in `src/main/agent/intentRouter.ts`.
4. Add unit tests covering happy path, risk gating, and profile allowlist enforcement.
5. Run `npm run verify`.
