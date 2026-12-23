import { describe, expect, it } from 'vitest';
import { DebugRigLog } from '../../src/main/testing/debugRig';
import {
  checkWidgetBoundsInvariant,
  computeWer,
  evaluateDensityRules,
} from '../../src/main/testing/wer';

describe('Phase 5 Stage 0: Human-style test rig helpers', () => {
  it('computes accurate Word Error Rate across EN, HI, and Hinglish', () => {
    expect(computeWer('open notepad and type hello', 'Open Notepad and type hello!').wer).toBe(0);
    expect(computeWer('volume badhao', 'volume kam').wer).toBe(0.5);
    expect(computeWer('नोटपैड खोलो', 'नोटपैड खोलो').wer).toBe(0);
  });

  it('catches widget DPI size drift and work-area clipping', () => {
    const good = checkWidgetBoundsInvariant(
      [
        { x: 100, y: 100, width: 48, height: 48, scaleFactor: 1.5, workArea: { x: 0, y: 0, width: 1280, height: 720 } },
        { x: 1220, y: 660, width: 48, height: 48, scaleFactor: 1.5, workArea: { x: 0, y: 0, width: 1280, height: 720 } },
      ],
      48,
      48,
    );
    expect(good.ok).toBe(true);

    const drifted = checkWidgetBoundsInvariant(
      [{ x: 100, y: 100, width: 62, height: 62, scaleFactor: 1.5, workArea: { x: 0, y: 0, width: 1280, height: 720 } }],
      48,
      48,
    );
    expect(drifted.ok).toBe(false);
    expect(drifted.errors[0]).toContain('DIP size drifted');
  });

  it('enforces Stage 0.4 density & size lint rules', () => {
    expect(
      evaluateDensityRules({
        simpleNavCount: 5,
        simpleNavUnlabeledCount: 0,
        homeAboveFoldCards: 3,
        baseFontPx: 14,
        minFontPx: 12,
        smallInteractiveTargets: [],
        horizontalOverflow: false,
        homeVerticalOverflow: false,
      }).ok,
    ).toBe(true);

    const bad = evaluateDensityRules({
      simpleNavCount: 17,
      simpleNavUnlabeledCount: 4,
      homeAboveFoldCards: 5,
      baseFontPx: 12,
      minFontPx: 10,
      smallInteractiveTargets: ['x:22px'],
      horizontalOverflow: true,
      homeVerticalOverflow: true,
    });
    expect(bad.ok).toBe(false);
    expect(bad.violations.length).toBeGreaterThanOrEqual(6);
  });

  it('records control and voiceUsed events cleanly in DebugRigLog', () => {
    const log = new DebugRigLog();
    log.recordEvent('orb:tap', { mode: 'tap' });
    log.recordVoiceUsed({ engine: 'gemini-tts', voice: 'Charon', lang: 'hinglish', persona: 'saathi-pro', rms: 0.14 });
    expect(log.getEvents()).toHaveLength(2);
    expect(log.getVoiceEvents()[0]?.voice).toBe('Charon');
  });
});
