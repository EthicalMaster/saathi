import { describe, expect, it } from 'vitest';
import {
  SessionContextStore,
  understandByRules,
} from '../../src/main/agent/understand';
import fixtures from '../fixtures/understand.json';

describe('Stage 3 Understanding & Eval Harness', () => {
  it('achieves >=90% accuracy on profile routing and target_app across 60+ multilingual fixtures', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(60);

    let profileCorrect = 0;
    let appCorrect = 0;
    const misses: string[] = [];

    for (const item of fixtures) {
      const ctx = new SessionContextStore();
      if (/ab usme score add karo/i.test(item.utterance)) {
        ctx.record({ command: 'open idle and write tic tac toe', targetApp: 'idle', profile: 'coder' });
      }
      const spec = understandByRules(item.utterance, ctx);
      if (spec.profile === item.expectedProfile) profileCorrect++;
      else misses.push(`profile: "${item.utterance}" got ${spec.profile} exp ${item.expectedProfile}`);
      if (spec.target_app === item.expectedApp) appCorrect++;
      else misses.push(`app: "${item.utterance}" got ${String(spec.target_app)} exp ${String(item.expectedApp)}`);
    }

    const pRate = profileCorrect / fixtures.length;
    const aRate = appCorrect / fixtures.length;
    expect(pRate, `Misses: ${misses.join(' | ')}`).toBeGreaterThanOrEqual(0.9);
    expect(aRate, `Misses: ${misses.join(' | ')}`).toBeGreaterThanOrEqual(0.9);
  });

  it('routes code write/fix/run in IDLE to coder (UI mode), resolves Hinglish follow-ups, and asks ONE question on high ambiguity', () => {
    const ctx = new SessionContextStore();
    const spec1 = understandByRules('Open IDLE, open a new file, write a tic tac toe game', ctx);
    expect(spec1.profile).toBe('coder');
    expect(spec1.target_app).toBe('idle');
    expect(spec1.code_ui_mode).toBe(true);
    expect(spec1.assumptions.length).toBeGreaterThan(0);

    ctx.record({ command: spec1.goal, targetApp: spec1.target_app, profile: spec1.profile, lastFile: 'tic_tac_toe.py' });
    const followSave = understandByRules('isko save kar do', ctx);
    expect(followSave.target_app).toBe('idle');
    expect(followSave.entities['file']).toBe('tic_tac_toe.py');

    const followMod = understandByRules('ab usme score add karo', ctx);
    expect(followMod.profile).toBe('coder');
    expect(followMod.target_app).toBe('idle');

    const vague = understandByRules('kuch karo', ctx);
    expect(vague.ambiguity).toBe('high');
    expect(vague.clarifying_question).toBeDefined();
    expect(vague.clarifying_question?.options.length).toBeGreaterThanOrEqual(2);
    expect(vague.clarifying_question?.options.length).toBeLessThanOrEqual(3);
  });
});
