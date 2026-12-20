import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelRegistry } from '../../src/main/providers/registry';
import { MockAdapter } from '../../src/main/providers/adapters/mock';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('ModelRegistry', () => {
  it('caches discovered models to disk with TTL', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-reg-'));
    dirs.push(dir);
    let now = 1000;
    const registry = new ModelRegistry({ cacheDir: dir, ttlMs: 5000, now: () => now });
    const adapter = new MockAdapter();
    const spy = vi.spyOn(adapter, 'listModels');

    await registry.discoverForAdapter(adapter);
    expect(spy).toHaveBeenCalledTimes(1);

    now += 2000;
    await registry.discoverForAdapter(adapter);
    expect(spy).toHaveBeenCalledTimes(1);

    now += 6000;
    await registry.discoverForAdapter(adapter);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('supports user-added custom models and deprecation marks', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-reg-'));
    dirs.push(dir);
    const registry = new ModelRegistry({ cacheDir: dir });
    registry.addUserModel({
      id: 'my-custom-vision-model',
      providerId: 'openai-compat',
      name: 'Custom Vision',
      capabilities: ['text', 'vision', 'tools'],
      source: 'user',
    });

    expect(registry.findByCapabilities(['vision', 'tools']).some((m) => m.id === 'my-custom-vision-model')).toBe(
      true,
    );
    registry.markDeprecated('openai-compat', 'my-custom-vision-model');
    expect(registry.findByCapabilities(['vision', 'tools']).some((m) => m.id === 'my-custom-vision-model')).toBe(
      false,
    );
  });
});
