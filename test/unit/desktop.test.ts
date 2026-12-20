import { describe, expect, it } from 'vitest';
import { resolveApp, validateSafeUrl } from '../../src/main/desktop/apps';
import {
  generateCurvedPath,
  normalizedToLogical,
  normalizedToPhysical,
} from '../../src/main/desktop/driver';
import { computeDownscaledSize, computeScreenHash } from '../../src/main/desktop/screenshot';

describe('Desktop coordinate mapping & helpers', () => {
  it.each([
    [1.0, 960, 540],
    [1.25, 1200, 675],
    [1.5, 1440, 810],
    [2.0, 1920, 1080],
  ])('maps center (500,500) accurately at %sx DPI', (scaleFactor, expectedX, expectedY) => {
    const pt = normalizedToPhysical(500, 500, {
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      scaleFactor,
    });
    expect(pt).toEqual({ x: expectedX, y: expectedY });
  });

  it('handles multi-monitor negative/offset origins', () => {
    const pt = normalizedToLogical(500, 500, {
      x: 1920,
      y: 0,
      width: 1280,
      height: 720,
      scaleFactor: 1,
    });
    expect(pt).toEqual({ x: 2560, y: 360 });
  });

  it('generates smooth curved path landing exactly at target', () => {
    const path = generateCurvedPath({ x: 0, y: 0 }, { x: 400, y: 300 }, 10);
    expect(path).toHaveLength(10);
    expect(path[path.length - 1]).toEqual({ x: 400, y: 300 });
  });

  it('downscales screenshots capping longest edge', () => {
    expect(computeDownscaledSize(3840, 2160, 1280)).toEqual({
      width: 1280,
      height: 720,
      scaled: true,
    });
    expect(computeDownscaledSize(800, 600, 1280)).toEqual({
      width: 800,
      height: 600,
      scaled: false,
    });
  });

  it('computes deterministic screen hashes', () => {
    expect(computeScreenHash('state-a')).toBe(computeScreenHash('state-a'));
    expect(computeScreenHash('state-a')).not.toBe(computeScreenHash('state-b'));
  });

  it('resolves app aliases across Windows and macOS', () => {
    expect(resolveApp('YouTube', 'win32')).toMatchObject({
      kind: 'url',
      target: 'https://www.youtube.com',
    });
    expect(resolveApp('notepad', 'win32').target).toBe('notepad.exe');
    expect(resolveApp('notepad', 'darwin').target).toBe('TextEdit');
  });

  it('blocks unsafe URL schemes', () => {
    expect(validateSafeUrl('youtube.com')).toBe('https://youtube.com/');
    expect(() => validateSafeUrl('javascript:alert(1)')).toThrow();
    expect(() => validateSafeUrl('file:///C:/Windows/System32')).toThrow();
  });
});
