import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { redactIndianPii } from '../navigator/safety';

export type MemoryEventType = 'page_loaded' | 'document_opened' | 'task_completed';

export interface MemoryEntry {
  id: string;
  eventType: MemoryEventType;
  title: string;
  source: string;
  app?: string;
  url?: string;
  snippet: string;
  tokens: string[];
  createdAt: string;
  expiresAt: string;
}

export interface MemoryConfig {
  enabled: boolean;
  retentionDays: number;
  maxBytes: number;
  maxSnippetChars: number;
  excludedDomains: string[];
  excludedApps: string[];
}

export const DEFAULT_EXCLUDED_DOMAINS = [
  'bank',
  'netbanking',
  'hdfcbank',
  'icicibank',
  'onlinesbi',
  'axisbank',
  'kotak',
  'paytm',
  'phonepe',
  'razorpay',
  'stripe.com',
  'paypal.com',
  'uidai.gov.in',
  'incometax.gov.in',
  'epfindia.gov.in',
  'digilocker.gov.in',
  'passportindia.gov.in',
  'parivahan.gov.in',
  'login.gov.in',
  'accounts.google.com',
  '1password.com',
  'bitwarden.com',
  'lastpass.com',
];

export const DEFAULT_EXCLUDED_APPS = [
  '1password',
  'bitwarden',
  'keepass',
  'lastpass',
  'dashlane',
  'incognito',
  'inprivate',
  'private browsing',
];

export const DEFAULT_MEMORY_CONFIG: MemoryConfig = {
  enabled: false,
  retentionDays: 90,
  maxBytes: 5 * 1024 * 1024,
  maxSnippetChars: 800,
  excludedDomains: [...DEFAULT_EXCLUDED_DOMAINS],
  excludedApps: [...DEFAULT_EXCLUDED_APPS],
};

const SECRET_PATTERNS = [
  /\bgsk_[A-Za-z0-9_-]{12,}\b/g,
  /\bAIza[A-Za-z0-9_-]{16,}\b/g,
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{12,}\b/gi,
];

function sanitizeText(raw: string, maxChars: number): string {
  let text = redactIndianPii(raw);
  for (const re of SECRET_PATTERNS) {
    text = text.replace(re, '[REDACTED_SECRET]');
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, maxChars);
}

/**
 * Lightweight local tokenization for zero-API-cost offline retrieval.
 * Callers can optionally supply a provider embedding hook later without changing the store format.
 */
function tokenize(text: string): string[] {
  const stop = new Set([
    'the',
    'and',
    'for',
    'was',
    'that',
    'with',
    'from',
    'this',
    'have',
    'kya',
    'tha',
    'thi',
    'hai',
    'ka',
    'ki',
    'ke',
    'ko',
    'me',
    'mein',
    'se',
    'par',
    'aur',
    'jo',
    'kal',
    'aaj',
  ]);
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter((w) => w.length >= 2 && !stop.has(w));
  return [...new Set(words)].slice(0, 128);
}

export interface MemorySearchResult {
  entry: MemoryEntry;
  score: number;
  source: string;
}

export interface MemoryRecordInput {
  eventType: MemoryEventType;
  title: string;
  source: string;
  text: string;
  app?: string;
  url?: string;
  isIncognito?: boolean;
  isPasswordOrLogin?: boolean;
  now?: Date;
}

/**
 * Local-first, text-only, event-driven memory (Phase F).
 * Disabled by default; never stores raw screenshots, secrets, or sensitive PII.
 */
export class LocalMemoryService {
  private entries: MemoryEntry[] = [];
  private config: MemoryConfig;

  constructor(
    private readonly filePath?: string,
    config: Partial<MemoryConfig> = {},
  ) {
    this.config = {
      ...DEFAULT_MEMORY_CONFIG,
      ...config,
      excludedDomains: config.excludedDomains ?? [...DEFAULT_EXCLUDED_DOMAINS],
      excludedApps: config.excludedApps ?? [...DEFAULT_EXCLUDED_APPS],
    };
  }

  getConfig(): MemoryConfig {
    return {
      ...this.config,
      excludedDomains: [...this.config.excludedDomains],
      excludedApps: [...this.config.excludedApps],
    };
  }

  updateConfig(patch: Partial<MemoryConfig>): void {
    this.config = {
      ...this.config,
      ...patch,
      excludedDomains: patch.excludedDomains ?? this.config.excludedDomains,
      excludedApps: patch.excludedApps ?? this.config.excludedApps,
    };
  }

  isExcluded(input: Pick<MemoryRecordInput, 'url' | 'app' | 'title' | 'isIncognito' | 'isPasswordOrLogin'>): string | null {
    if (input.isIncognito) return 'private/incognito window';
    if (input.isPasswordOrLogin) return 'login/password page';

    const urlLower = (input.url ?? '').toLowerCase();
    const appLower = `${input.app ?? ''} ${input.title ?? ''}`.toLowerCase();

    if (/incognito|inprivate|private browsing/.test(appLower)) {
      return 'private/incognito window';
    }

    // Any government login/auth URL is excluded even if not on the exact host list
    if (/(\.gov\.in|\.nic\.in)/.test(urlLower) && /(login|signin|auth|otp|sso|password)/.test(urlLower)) {
      return 'government login page';
    }

    for (const domain of this.config.excludedDomains) {
      const needle = domain.toLowerCase().trim();
      if (needle && urlLower.includes(needle)) {
        return `excluded domain (${needle})`;
      }
    }

    for (const app of this.config.excludedApps) {
      const needle = app.toLowerCase().trim();
      if (needle && appLower.includes(needle)) {
        return `excluded app (${needle})`;
      }
    }

    return null;
  }

  async load(): Promise<void> {
    if (!this.filePath) return;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as { entries?: MemoryEntry[] };
      this.entries = Array.isArray(parsed.entries) ? parsed.entries : [];
      this.prune(new Date());
    } catch {
      this.entries = [];
    }
  }

  async save(): Promise<void> {
    if (!this.filePath) return;
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ version: 1, entries: this.entries }, null, 2), 'utf8');
    await fs.rename(tmp, this.filePath);
  }

  recordEvent(input: MemoryRecordInput): { stored: boolean; reason?: string; entry?: MemoryEntry } {
    if (!this.config.enabled) {
      return { stored: false, reason: 'memory disabled (off by default)' };
    }

    const excludedReason = this.isExcluded(input);
    if (excludedReason) {
      return { stored: false, reason: excludedReason };
    }

    const snippet = sanitizeText(input.text, this.config.maxSnippetChars);
    if (!snippet) {
      return { stored: false, reason: 'empty snippet' };
    }

    const now = input.now ?? new Date();
    const expiresAt = new Date(now.getTime() + this.config.retentionDays * 24 * 60 * 60 * 1000);
    const title = sanitizeText(input.title, 160);
    const source = sanitizeText(input.source, 240);
    const entry: MemoryEntry = {
      id: `mem-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
      eventType: input.eventType,
      title,
      source,
      app: input.app ? sanitizeText(input.app, 80) : undefined,
      url: input.url ? sanitizeText(input.url, 320) : undefined,
      snippet,
      tokens: tokenize(`${title} ${source} ${snippet}`),
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };

    this.entries.push(entry);
    this.prune(now);
    return { stored: true, entry };
  }

  prune(now = new Date()): number {
    const before = this.entries.length;
    const nowMs = now.getTime();
    this.entries = this.entries.filter((e) => new Date(e.expiresAt).getTime() > nowMs);

    // Enforce hard byte cap by evicting oldest entries first
    while (
      this.entries.length > 0 &&
      Buffer.byteLength(JSON.stringify(this.entries), 'utf8') > this.config.maxBytes
    ) {
      this.entries.shift();
    }
    return before - this.entries.length;
  }

  search(query: string, limit = 5, now = new Date()): MemorySearchResult[] {
    this.prune(now);
    const qTokens = tokenize(query);
    if (qTokens.length === 0) return [];
    const qSet = new Set(qTokens);

    const results: MemorySearchResult[] = [];
    for (const entry of this.entries) {
      const overlap = entry.tokens.filter((t) => qSet.has(t)).length;
      if (overlap === 0) continue;
      const score = overlap / Math.sqrt(qTokens.length * Math.max(1, entry.tokens.length));
      results.push({ entry, score, source: entry.source });
    }

    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  listEntries(): MemoryEntry[] {
    return [...this.entries];
  }

  async deleteAll(): Promise<void> {
    this.entries = [];
    if (this.filePath) {
      await fs.rm(this.filePath, { force: true });
    }
  }

  /**
   * Produces an AES-256-GCM encrypted JSON blob suitable for backup to the user's
   * own Google Drive app-data folder. No Saathi server exists.
   */
  exportEncryptedBackup(passphrase: string): string {
    if (!passphrase || passphrase.length < 8) {
      throw new Error('Passphrase must be at least 8 characters.');
    }
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = scryptSync(passphrase, salt, 32);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const payload = JSON.stringify({ version: 1, entries: this.entries });
    const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return JSON.stringify({
      format: 'saathi-memory-backup-v1',
      kdf: 'scrypt',
      cipher: 'aes-256-gcm',
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: encrypted.toString('base64'),
    });
  }

  importEncryptedBackup(blobJson: string, passphrase: string): number {
    const parsed = JSON.parse(blobJson) as {
      format: string;
      salt: string;
      iv: string;
      tag: string;
      ciphertext: string;
    };
    if (parsed.format !== 'saathi-memory-backup-v1') {
      throw new Error('Unsupported memory backup format.');
    }
    const key = scryptSync(passphrase, Buffer.from(parsed.salt, 'base64'), 32);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(parsed.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const data = JSON.parse(plain) as { entries?: MemoryEntry[] };
    this.entries = Array.isArray(data.entries) ? data.entries : [];
    this.prune(new Date());
    return this.entries.length;
  }
}

/**
 * Optional Google Drive app-data backup stub.
 * Requires a user-supplied OAuth client ID and access token (scope: https://www.googleapis.com/auth/drive.appdata).
 * Not invoked automatically — documented for manual setup in docs/ARCHITECTURE.md.
 */
export async function uploadEncryptedBackupToGoogleDriveStub(params: {
  encryptedBlob: string;
  oauthClientId?: string;
  accessToken?: string;
}): Promise<{ ok: boolean; status: string }> {
  if (!params.oauthClientId || !params.accessToken) {
    return {
      ok: false,
      status:
        'Google Drive backup requires a user-supplied OAuth client ID and drive.appdata access token (stub only).',
    };
  }
  return {
    ok: false,
    status: `Stub ready (${params.encryptedBlob.length} bytes encrypted); wire multipart upload to drive/v3/files?spaces=appDataFolder when OAuth client is configured.`,
  };
}
