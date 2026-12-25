import { describe, expect, it, vi } from 'vitest';
import {
  AutoSleepController,
  isAddressedToAssistant,
  isSleepPhrase,
  isWakePhrase,
  pickPreferredAudioDevice,
  shouldPauseForUserInput,
} from '../../src/main/voice/conversation';

describe('Stage 3: Continuous conversation, wake/sleep, background guard, input pause & devices', () => {
  it('recognizes sleep phrases and wake phrases including zip/jip mishearings', () => {
    for (const p of ['bas', 'bas karo', 'Zyp so jao', 'stop listening', 'बस', 'ज़िप सो जाओ']) {
      expect(isSleepPhrase(p)).toBe(true);
    }
    expect(isSleepPhrase('open notepad')).toBe(false);

    for (const w of ['Hey Zyp', 'hey zip', 'okay jip', 'hello zyp', 'hey syp', 'ज़िप']) {
      expect(isWakePhrase(w)).toBe(true);
    }
    expect(isWakePhrase('what time is the train')).toBe(false);
  });

  it('filters background/TV chatter not addressed to the assistant', () => {
    expect(
      isAddressedToAssistant('and then the match went into extra time yesterday', {
        inFollowUpWindow: false,
      }).addressed,
    ).toBe(false);

    expect(
      isAddressedToAssistant('open notepad', { inFollowUpWindow: false }).addressed,
    ).toBe(true);

    expect(
      isAddressedToAssistant('haan woh wala', { inFollowUpWindow: true }).addressed,
    ).toBe(true);

    expect(
      isAddressedToAssistant('open chrome', {
        inFollowUpWindow: false,
        avgLogProb: -0.95,
      }).addressed,
    ).toBe(false);
  });

  it('auto-sleeps after configured idle window (default 2 minutes)', () => {
    const onSleep = vi.fn();
    const ctrl = new AutoSleepController(120_000, onSleep);
    ctrl.start(1000);
    expect(ctrl.checkExpired(60_000)).toBe(false);
    ctrl.touch(100_000);
    expect(ctrl.checkExpired(180_000)).toBe(false); // Reset by touch!
    expect(ctrl.checkExpired(221_000)).toBe(true);
    expect(onSleep).toHaveBeenCalledTimes(1);
    expect(ctrl.isActive()).toBe(false);
    ctrl.stop();
  });

  it('prefers headphones/external mic and falls back gracefully when unplugged', () => {
    const withHeadset = [
      { deviceId: 'int-1', label: 'Realtek Microphone Array (Internal)', kind: 'audioinput' as const },
      { deviceId: 'bt-1', label: 'Sony WH-1000XM5 Bluetooth Headset', kind: 'audioinput' as const },
    ];
    const picked = pickPreferredAudioDevice(withHeadset, 'audioinput');
    expect(picked.deviceId).toBe('bt-1');
    expect(picked.isHeadphone).toBe(true);

    // Unplugged -> falls back automatically to laptop internal mic
    const laptopOnly = [
      { deviceId: 'int-1', label: 'Realtek Microphone Array (Internal)', kind: 'audioinput' as const },
    ];
    const fallback = pickPreferredAudioDevice(laptopOnly, 'audioinput', 'bt-1');
    expect(fallback.deviceId).toBe('int-1');
    expect(fallback.isHeadphone).toBe(false);
  });

  it('pauses only on real external input after a driver action, never on Zyp own UI', () => {
    const now = 10_000;
    // Never pause before Zyp has performed a real driver action in the task
    expect(
      shouldPauseForUserInput({ lastDriverActionAt: 0, cursorDistancePx: 900, systemIdleSec: 0, nowMs: now }),
    ).toBe(false);
    // Ignore cursor motion right after our own driver action
    expect(
      shouldPauseForUserInput({ lastDriverActionAt: 9_000, cursorDistancePx: 200, systemIdleSec: 0, nowMs: now }),
    ).toBe(false);
    // Ignore hovering/clicking Zyp's own floating toggle, bar, or Dashboard (e.g. clicking Minimize)
    expect(
      shouldPauseForUserInput({
        lastDriverActionAt: 7_000,
        cursorDistancePx: 200,
        systemIdleSec: 0,
        cursorOverSelfWindow: true,
        nowMs: now,
      }),
    ).toBe(false);
    // Ignore right after clicking Minimize/Expand on Zyp's own toggle
    expect(
      shouldPauseForUserInput({
        lastDriverActionAt: 7_000,
        cursorDistancePx: 200,
        systemIdleSec: 0,
        lastSelfUiInteractionAt: 8_500,
        nowMs: now,
      }),
    ).toBe(false);
    // Pause when user moves cursor meaningfully outside Zyp's UI after driver acted
    expect(
      shouldPauseForUserInput({
        lastDriverActionAt: 7_000,
        cursorDistancePx: 140,
        systemIdleSec: 0,
        cursorOverSelfWindow: false,
        lastSelfUiInteractionAt: 2_000,
        nowMs: now,
      }),
    ).toBe(true);
  });
});
