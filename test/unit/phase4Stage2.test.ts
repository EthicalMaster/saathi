import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  matchMemoryVoiceCommand,
  MemoryTierStore,
  type ContinuityKind,
} from '../../src/main/memory/tiers';

const dirs: string[] = [];
function makeTmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-p4s2-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('Phase 4 Stage 2: 4-Tier Memory, Continuity & Skills', () => {
  it('classifies 40 multilingual multi-turn requests (continue / related / new / interruptions)', () => {
    const store = new MemoryTierStore();
    store.updateWorking({
      activeApp: 'notepad',
      activeFile: 'Desktop/meeting.txt',
      activeWindow: 'meeting.txt - Notepad',
    });
    store.recordEpisodic({
      goal: 'open notepad and write kal meeting 10 baje hai',
      summary: 'Created Desktop/meeting.txt',
      profileId: 'operator',
      result: 'completed',
      artifacts: ['Desktop/meeting.txt'],
      entities: { app: 'notepad', file: 'Desktop/meeting.txt' },
    });
    store.pushGoal({
      goal: 'edit meeting.txt',
      profileId: 'operator',
      entities: { activeApp: 'notepad', activeFile: 'Desktop/meeting.txt' },
      pausedAt: new Date().toISOString(),
    });

    const scripts: Array<[string, ContinuityKind]> = [
      // Continue / follow-up (Hinglish, Hindi, English)
      ['isme score add karo', 'continue'],
      ['isko save kar do', 'continue'],
      ['ab ise band karo', 'continue'],
      ['wahi file dobara kholo', 'continue'],
      ['pehle wali file mein aur ek line add karo', 'continue'],
      ['uska output dikhao', 'continue'],
      ['ye wapas hata do', 'continue'],
      ['phir se chalao', 'continue'],
      ['ab pehle wala continue karo', 'continue'],
      ['resume previous task', 'continue'],
      ['run it again', 'continue'],
      ['save it to desktop', 'continue'],
      ['add a line to that file', 'continue'],
      ['revert that change', 'continue'],
      ['open the same file', 'continue'],
      ['इसमें और एक लाइन जोड़ो', 'continue'],
      ['उसमें स्कोर जोड़ो', 'continue'],
      ['इसको सेव करो', 'continue'],
      ['उसे बंद करो', 'continue'],
      ['वही फाइल दोबारा खोलो', 'continue'],
      // Related
      ['notepad meeting notes update', 'related'],
      ['meeting file summary', 'related'],
      ['open notepad meeting', 'related'],
      ['check meeting.txt', 'related'],
      ['read kal meeting text', 'related'],
      // New / unrelated
      ['volume badhao', 'new'],
      ['youtube pe lofi chalao', 'new'],
      ['open calculator', 'new'],
      ['weather in delhi', 'new'],
      ['lock screen', 'new'],
      ['show desktop', 'new'],
      ['open wifi settings', 'new'],
      ['research solar energy ppt', 'new'],
      ['passportindia.gov.in guide', 'new'],
      ['mute audio', 'new'],
      ['pause music', 'new'],
      ['next song', 'new'],
      ['brightness 50 percent', 'new'],
      ['open downloads folder', 'new'],
      ['set timer 5 minutes', 'new'],
    ];

    expect(scripts).toHaveLength(40);
    let ok = 0;
    for (const [cmd, expected] of scripts) {
      const dec = store.detectContinuity(cmd);
      if (dec.kind === expected) ok++;
      if (expected === 'continue') {
        expect(dec.resolvedEntities.activeFile, `cmd="${cmd}" kind=${dec.kind}`).toBe('Desktop/meeting.txt');
      }
    }
    expect(ok).toBeGreaterThanOrEqual(38);
  });

  it('persists episodic, semantic, and skill tiers across restarts and compresses older entries', () => {
    const dir = makeTmp();
    const s1 = new MemoryTierStore(dir);
    for (let i = 0; i < 55; i++) {
      s1.recordEpisodic({
        goal: `Task ${i}`,
        summary: 'x'.repeat(160),
        profileId: 'operator',
        result: 'completed',
        artifacts: [],
        entities: { app: 'notepad' },
      });
    }
    expect(s1.addSemanticFact('name', 'Aarav').stored).toBe(true);
    // Sensitive facts NEVER stored
    expect(s1.addSemanticFact('aadhaar', '1234 5678 9012').stored).toBe(false);
    expect(s1.addSemanticFact('password', 'hunter2').stored).toBe(false);

    s1.saveSkill('open notepad and write hello', {
      goal: 'Open notepad and write hello',
      maxWallTimeMs: 30000,
      steps: [{ op: 'tool', tool: 'open_app', args: { name: 'notepad' }, onFailure: 'patch' }],
    });

    // Restart with fresh instance
    const s2 = new MemoryTierStore(dir);
    expect(s2.getEpisodic()).toHaveLength(50);
    expect(s2.getEpisodic()[25]?.compressed).toBe(true);
    expect(s2.getSemantic().find((f) => f.key === 'name')?.value).toBe('Aarav');

    // Skill reuse hits reliably with zero planning calls
    const hit = s2.findSkill('open notepad and write hello');
    expect(hit).not.toBeNull();
    expect(hit?.plan.steps).toHaveLength(1);

    // Demote failing skills
    s2.recordSkillOutcome(hit!.id, false);
    s2.recordSkillOutcome(hit!.id, false);
    expect(s2.findSkill('open notepad and write hello')).toBeNull();

    // Context pack stays compact (~800 tokens)
    const pack = s2.buildContextPack('open notepad', 'Notepad', ['Notepad', 'Chrome']);
    expect(pack.length).toBeLessThanOrEqual(3200);
    expect(pack).toContain('Aarav');
  });

  it('handles voice memory commands ("yaad rakho", "bhool jao", "pichla kaam kya tha?")', () => {
    const store = new MemoryTierStore();
    store.recordEpisodic({
      goal: 'open calculator',
      summary: 'Opened Calculator',
      profileId: 'operator',
      result: 'completed',
      artifacts: [],
      entities: { app: 'calculator' },
    });

    expect(matchMemoryVoiceCommand('yaad rakho mera favorite browser edge hai', store).reply).toContain('yaad rakh liya');
    expect(matchMemoryVoiceCommand('yaad rakho mera password 1234 hai', store).reply).toContain('nahi rakhta');
    expect(matchMemoryVoiceCommand('pichla kaam kya tha?', store).reply).toContain('open calculator');
    expect(matchMemoryVoiceCommand('bhool jao edge', store).reply).toContain('hata di');
  });
});
