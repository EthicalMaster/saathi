import { describe, expect, it } from 'vitest';
import { BRAND } from '../../src/shared/brand';

describe('BRAND', () => {
  it('defines Zyp constants', () => {
    expect(BRAND.name).toBe('Zyp');
    expect(BRAND.wakePhrases).toContain('hey zyp');
    expect(BRAND.defaultHotkeys.killSwitch).toBe('Escape');
  });
});
