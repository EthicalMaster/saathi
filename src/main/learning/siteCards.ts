import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const SiteControlSchema = z.object({
  role: z.string().min(1),
  label: z.string().min(1),
  note: z.string().optional(),
});

export const SiteCardSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  domains: z.array(z.string().min(1)).min(1),
  purpose: z.string().min(1),
  keyPages: z.array(
    z.object({
      name: z.string().min(1),
      path: z.string().min(1),
      verifiedPublic: z.boolean().default(false),
    }),
  ),
  commonTasks: z.array(z.string()).default([]),
  controls: z.array(SiteControlSchema).default([]),
  requiresLogin: z.boolean().default(false),
  riskyActions: z.array(z.string()).default([]),
  allowAutomation: z.boolean().default(true),
  trust: z.enum(['starter', 'draft', 'trusted', 'demoted']).default('draft'),
  successCount: z.number().int().min(0).default(0),
  failureCount: z.number().int().min(0).default(0),
  verifiedPublic: z.boolean().default(false),
  verifiedAt: z.string().optional(),
  lastCheckStatus: z.string().optional(),
  notes: z.string().optional(),
});

export type SiteCard = z.infer<typeof SiteCardSchema>;

export interface PageLandmarkInput {
  role: string;
  label: string;
  /** Any field/message value is strictly ignored so personal content is NEVER stored. */
  value?: string;
}

/**
 * First-visit read-only learning: builds a draft site card containing ONLY structure
 * (domain, title, roles, labels). Never stores mail, message, doc, or form input content.
 */
export function buildDraftSiteCardFromPage(input: {
  url: string;
  title: string;
  landmarks: PageLandmarkInput[];
}): SiteCard {
  const parsed = new URL(input.url);
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const id = host.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'site';

  const seen = new Set<string>();
  const controls = input.landmarks
    .filter((l) => l.role.trim() && l.label.trim())
    .map((l) => ({
      role: l.role.trim().toLowerCase().slice(0, 24),
      label: l.label.trim().slice(0, 60),
    }))
    .filter((c) => {
      const k = `${c.role}:${c.label.toLowerCase()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 20);

  return SiteCardSchema.parse({
    id,
    name: input.title.trim().slice(0, 60) || host,
    domains: [host],
    purpose: `Learned structure for ${host} (draft, read-only).`,
    keyPages: [{ name: 'Visited Page', path: parsed.pathname || '/', verifiedPublic: true }],
    commonTasks: [],
    controls,
    requiresLogin: controls.some((c) => /\b(sign\s*in|log\s*in)\b/i.test(c.label)),
    riskyActions: ['Submit form', 'Payment', 'Delete', 'Send message'],
    allowAutomation: true,
    trust: 'draft',
    successCount: 0,
    failureCount: 0,
    verifiedPublic: true,
    verifiedAt: new Date().toISOString(),
  });
}

export class SiteCardStore {
  private readonly starterDir: string;
  private readonly learnedFile: string;
  private cards = new Map<string, SiteCard>();

  constructor(opts: { starterDir?: string; dataDir: string }) {
    this.starterDir = opts.starterDir ?? path.join(process.cwd(), 'config', 'sites');
    this.learnedFile = path.join(opts.dataDir, 'learned_sites.json');
  }

  load(): void {
    this.cards.clear();
    if (fs.existsSync(this.starterDir)) {
      for (const file of fs.readdirSync(this.starterDir)) {
        if (!file.endsWith('.json')) continue;
        try {
          const parsed = SiteCardSchema.parse(
            JSON.parse(fs.readFileSync(path.join(this.starterDir, file), 'utf8')),
          );
          this.cards.set(parsed.id, parsed);
        } catch {
          // Skip invalid starter file safely
        }
      }
    }
    if (fs.existsSync(this.learnedFile)) {
      try {
        const list = z.array(SiteCardSchema).parse(JSON.parse(fs.readFileSync(this.learnedFile, 'utf8')));
        for (const c of list) this.cards.set(c.id, c);
      } catch {
        // Ignore corrupt learned file
      }
    }
  }

  private saveLearned(): void {
    const learned = [...this.cards.values()].filter((c) => c.trust !== 'starter');
    fs.mkdirSync(path.dirname(this.learnedFile), { recursive: true });
    fs.writeFileSync(this.learnedFile, JSON.stringify(learned, null, 2), 'utf8');
  }

  list(): SiteCard[] {
    return [...this.cards.values()];
  }

  findByUrl(url: string): SiteCard | undefined {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return [...this.cards.values()].find((c) =>
        c.domains.some((d) => host === d.toLowerCase() || host.endsWith(`.${d.toLowerCase()}`)),
      );
    } catch {
      return undefined;
    }
  }

  upsertDraft(card: SiteCard): SiteCard {
    const existing = this.cards.get(card.id);
    if (existing?.trust === 'starter' || existing?.trust === 'trusted') return existing;
    this.cards.set(card.id, { ...card, trust: 'draft' });
    this.saveLearned();
    return this.cards.get(card.id)!;
  }

  recordOutcome(cardId: string, ok: boolean): SiteCard | undefined {
    const card = this.cards.get(cardId);
    if (!card) return undefined;
    const next: SiteCard = {
      ...card,
      successCount: card.successCount + (ok ? 1 : 0),
      failureCount: card.failureCount + (ok ? 0 : 1),
    };
    if (ok && next.trust === 'draft') {
      next.trust = 'trusted';
    } else if (!ok && next.trust !== 'starter' && next.failureCount >= 2 && next.failureCount > next.successCount) {
      next.trust = 'demoted';
    }
    this.cards.set(cardId, next);
    if (next.trust !== 'starter') this.saveLearned();
    return next;
  }

  resetLearned(): void {
    if (fs.existsSync(this.learnedFile)) fs.unlinkSync(this.learnedFile);
    this.load();
  }
}
