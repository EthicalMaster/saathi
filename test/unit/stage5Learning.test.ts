import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FeedbackStore } from '../../src/main/learning/feedback';
import { HabitStore } from '../../src/main/learning/habitStore';
import { LocalIntentClassifier, shouldPromoteClassifier } from '../../src/main/learning/intentClassifier';
import { buildDraftSiteCardFromPage, SiteCardStore } from '../../src/main/learning/siteCards';

describe('Stage 5: Site cards, draft learning, feedback, classifier gate & decaying habits', () => {
  it('loads all 13 starter site cards (excluding college site, IRCTC booking disabled)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zyp-sites-'));
    try {
      const store = new SiteCardStore({ dataDir: tmp });
      store.load();
      const cards = store.list();
      expect(cards).toHaveLength(13);
      expect(cards.some((c) => /iitm|iitmadras|college/i.test(c.id))).toBe(false);
      const irctc = cards.find((c) => c.id === 'irctc');
      expect(irctc?.allowAutomation).toBe(false);
      const gmail = cards.find((c) => c.id === 'gmail');
      expect(gmail?.requiresLogin).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('builds draft cards with structure only (never personal values), promotes on success, demotes on failure', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zyp-learn-'));
    try {
      const draft = buildDraftSiteCardFromPage({
        url: 'https://example.org/docs/guide',
        title: 'Example Docs',
        landmarks: [
          { role: 'searchbox', label: 'Search docs', value: 'PRIVATE_SECRET_QUERY' },
          { role: 'button', label: 'Sign In' },
        ],
      });
      expect(JSON.stringify(draft)).not.toContain('PRIVATE_SECRET_QUERY');
      expect(draft.trust).toBe('draft');
      expect(draft.requiresLogin).toBe(true);

      const store = new SiteCardStore({ dataDir: tmp });
      store.load();
      store.upsertDraft(draft);
      expect(store.findByUrl('https://example.org/other')?.trust).toBe('draft');

      const promoted = store.recordOutcome(draft.id, true);
      expect(promoted?.trust).toBe('trusted');

      store.recordOutcome(draft.id, false);
      const demoted = store.recordOutcome(draft.id, false);
      expect(demoted?.trust).toBe('demoted');

      store.resetLearned();
      expect(store.findByUrl('https://example.org/')).toBeUndefined();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('stores thumbs up/down + voice corrections and enforces habit evidence, decay, and held-out gate', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zyp-habit-'));
    try {
      const fb = new FeedbackStore(tmp);
      fb.record({ taskId: 't1', command: 'open note', rating: 'down', correction: 'open notepad', source: 'voice' });
      expect(fb.list()).toHaveLength(1);
      expect(fb.list()[0]?.correction).toBe('open notepad');

      const habits = new HabitStore(tmp, { minEvidence: 3, halfLifeDays: 30 });
      const baseMs = Date.UTC(2026, 0, 1);
      expect(habits.observe('music lagao', 'open spotify', { beforeAcc: 0.9, afterAcc: 0.8 }, baseMs)).toBeNull();
      expect(habits.observe('music lagao', 'open spotify', { beforeAcc: 0.9, afterAcc: 0.9 }, baseMs)?.status).toBe('candidate');
      expect(habits.observe('music lagao', 'open spotify', undefined, baseMs)?.status).toBe('candidate');
      expect(habits.observe('music lagao', 'open spotify', undefined, baseMs)?.status).toBe('active');

      // 120 days later without use -> decays below 0.2 and gets pruned
      const decayed = habits.decayUnused(baseMs + 120 * 86_400_000);
      expect(decayed.removed).toBe(1);
      expect(habits.list()).toHaveLength(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('gates local intent classifier promotion strictly on beating baseline', () => {
    const clf = new LocalIntentClassifier();
    clf.train([
      { text: 'open notepad', label: 'tool' },
      { text: 'hello there', label: 'chat' },
      { text: 'click submit button on page', label: 'vision' },
    ]);
    expect(clf.predict('open chrome').label).toBe('tool');
    expect(shouldPromoteClassifier(0.95, 0.95)).toBe(false);
    expect(shouldPromoteClassifier(0.85, 0.93)).toBe(true);
  });
});
