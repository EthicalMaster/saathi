import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LocalMemoryService,
  uploadEncryptedBackupToGoogleDriveStub,
} from '../../src/main/services/memory';

describe('Phase F Local-first Memory', () => {
  it('is off by default and stores nothing until explicitly enabled', () => {
    const mem = new LocalMemoryService();
    expect(mem.getConfig().enabled).toBe(false);
    const res = mem.recordEvent({
      eventType: 'document_opened',
      title: 'Invoice 104',
      source: 'invoice-104.pdf',
      text: 'Total payable is Rs 4,500 due Friday.',
    });
    expect(res.stored).toBe(false);
    expect(mem.listEntries()).toHaveLength(0);
  });

  it('enforces exclusions for banking, password managers, incognito, and gov logins', () => {
    const mem = new LocalMemoryService(undefined, { enabled: true });

    expect(
      mem.recordEvent({
        eventType: 'page_loaded',
        title: 'HDFC NetBanking',
        source: 'hdfc',
        url: 'https://netbanking.hdfcbank.com/home',
        text: 'Balance Rs 50000',
      }).stored,
    ).toBe(false);

    expect(
      mem.recordEvent({
        eventType: 'page_loaded',
        title: 'Bitwarden Vault',
        source: 'vault',
        app: 'Bitwarden',
        text: 'Saved logins',
      }).stored,
    ).toBe(false);

    expect(
      mem.recordEvent({
        eventType: 'page_loaded',
        title: 'Secret Tab - Incognito',
        source: 'chrome',
        isIncognito: true,
        text: 'Private note',
      }).stored,
    ).toBe(false);

    expect(
      mem.recordEvent({
        eventType: 'page_loaded',
        title: 'Portal Login',
        source: 'gov',
        url: 'https://example.gov.in/auth/login',
        text: 'Enter credentials',
      }).stored,
    ).toBe(false);

    expect(mem.listEntries()).toHaveLength(0);
  });

  it('redacts Indian PII and secrets, searches with snippet source, and enforces 90d expiry + byte cap', () => {
    const mem = new LocalMemoryService(undefined, {
      enabled: true,
      retentionDays: 90,
      maxBytes: 1200,
    });
    const t0 = new Date('2026-01-01T00:00:00.000Z');

    const fakeKey = 'gsk_' + 'TESTFAKEKEYVALUE123456';
    const stored = mem.recordEvent({
      eventType: 'document_opened',
      title: 'Electricity Invoice',
      source: 'Documents/invoice-jan.pdf',
      text: `Total Rs 2350 Aadhaar 1234 5678 9012 PAN ABCDE1234F key ${fakeKey}`,
      now: t0,
    });
    expect(stored.stored).toBe(true);
    expect(stored.entry?.snippet).not.toContain('1234 5678 9012');
    expect(stored.entry?.snippet).not.toContain('ABCDE1234F');
    expect(stored.entry?.snippet).not.toContain(fakeKey);
    expect(stored.entry?.snippet).toContain('[REDACTED_AADHAAR]');
    expect(stored.entry?.snippet).toContain('[REDACTED_PAN]');
    expect(stored.entry?.snippet).toContain('[REDACTED_SECRET]');

    // Hinglish query finds the invoice snippet and reports source
    const hits = mem.search('kal jo invoice dekha tha uska total kya tha', 5, t0);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]?.source).toBe('Documents/invoice-jan.pdf');
    expect(hits[0]?.entry.snippet).toContain('Total Rs 2350');

    // After 91 days, entry expires automatically
    const after91 = new Date('2026-04-02T00:00:00.000Z');
    expect(mem.search('invoice', 5, after91)).toHaveLength(0);

    // Byte cap evicts older entries
    for (let i = 0; i < 10; i += 1) {
      mem.recordEvent({
        eventType: 'task_completed',
        title: `Note ${i}`,
        source: `note-${i}`,
        text: 'x'.repeat(180),
        now: t0,
      });
    }
    expect(Buffer.byteLength(JSON.stringify(mem.listEntries()), 'utf8')).toBeLessThanOrEqual(1200);
  });

  it('persists encrypted backup, supports roundtrip restore, deleteAll, and Drive stub', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'saathi-mem-'));
    const fp = path.join(dir, 'memory.json');
    try {
      const mem = new LocalMemoryService(fp, { enabled: true });
      mem.recordEvent({
        eventType: 'task_completed',
        title: 'Project invoice',
        source: 'invoices/acme.pdf',
        text: 'Acme invoice total 9999 INR',
      });
      await mem.save();

      const blob = mem.exportEncryptedBackup('strong-passphrase-123');
      expect(blob).not.toContain('9999');

      const stubRes = await uploadEncryptedBackupToGoogleDriveStub({ encryptedBlob: blob });
      expect(stubRes.ok).toBe(false);
      expect(stubRes.status).toContain('OAuth client ID');

      await mem.deleteAll();
      expect(mem.listEntries()).toHaveLength(0);
      await expect(fs.access(fp)).rejects.toThrow();

      const count = mem.importEncryptedBackup(blob, 'strong-passphrase-123');
      expect(count).toBe(1);
      expect(mem.search('acme invoice')[0]?.entry.snippet).toContain('9999');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
