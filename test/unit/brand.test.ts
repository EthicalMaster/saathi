import { describe, expect, it } from 'vitest';
import { BRAND } from '../../src/shared/brand';

describe('BRAND', () => {
  it('defines Saathi constants', () => {
    expect(BRAND.name).toBe('Saathi');
    expect(BRAND.wakePhrases).toContain('hey saathi');
    expect(BRAND.defaultHotkeys.killSwitch).toBe('Escape');
  });
});
