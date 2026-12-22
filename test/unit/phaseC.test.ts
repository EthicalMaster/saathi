import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildFormPreviewTable,
  checkOfficialDomainTrust,
  detectSimpleLanguage,
  extractFormFieldsFromHtml,
  redactIndianPii,
} from '../../src/main/navigator/safety';
import {
  buildResearchArtifacts,
  deduplicatePoints,
  searchWikimediaImages,
} from '../../src/main/researcher/deckBuilder';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('Phase C Navigator & Researcher', () => {
  it('verifies official .gov.in/.nic.in domains and warns loudly on look-alike agent sites', () => {
    expect(checkOfficialDomainTrust('https://passportindia.gov.in').official).toBe(true);
    expect(checkOfficialDomainTrust('https://www.incometax.gov.in/iec/foportal/').level).toBe('official');
    expect(checkOfficialDomainTrust('https://aadhaar-apply-online-fast.com').level).toBe('danger');
    expect(checkOfficialDomainTrust('https://passport-agent-service.in').official).toBe(false);
  });

  it('redacts Aadhaar, PAN, passport, bank/card numbers, and OTPs', () => {
    const raw = 'Aadhaar 1234 5678 9012 PAN ABCDE1234F Passport A1234567 OTP: 482910 Card 4111222233334444';
    const clean = redactIndianPii(raw);
    expect(clean).not.toContain('1234 5678 9012');
    expect(clean).not.toContain('ABCDE1234F');
    expect(clean).not.toContain('A1234567');
    expect(clean).not.toContain('482910');
    expect(clean).not.toContain('4111222233334444');
    expect(clean).toContain('[REDACTED_AADHAAR]');
    expect(clean).toContain('[REDACTED_PAN]');
    expect(clean).toContain('[REDACTED_PASSPORT]');
    expect(clean).toContain('[REDACTED_OTP]');
  });

  it('parses mixed Hindi/English gov form fixture, flags sensitive fields, and builds preview table', () => {
    const html = fs.readFileSync(
      path.resolve(process.cwd(), 'test/fixtures/gov-form-mixed.html'),
      'utf8',
    );
    expect(detectSimpleLanguage(html)).toBe('mixed');
    const fields = extractFormFieldsFromHtml(html);
    const byId = new Map(fields.map((f) => [f.id, f]));

    expect(byId.get('applicant_name')?.sensitive).toBe(false);
    expect(byId.get('aadhaar_no')?.sensitive).toBe(true);
    expect(byId.get('pan_card')?.sensitive).toBe(true);
    expect(byId.get('otp_code')?.blockedReason).toMatch(/OTP/i);
    expect(byId.get('captcha_text')?.blockedReason).toMatch(/CAPTCHA/i);
    expect(byId.get('pwd')?.blockedReason).toMatch(/Password/i);

    const preview = buildFormPreviewTable(fields, {
      applicant_name: 'Aarav Sharma',
      email: 'aarav@example.com',
      aadhaar_no: '1234 5678 9012',
    });
    expect(preview.find((r) => r.label.includes('Applicant'))?.proposedValue).toBe('Aarav Sharma');
    expect(preview.find((r) => r.label.includes('Aadhaar'))?.action).toBe('user_must_enter');
    expect(JSON.stringify(preview)).not.toContain('1234 5678 9012');
  });

  it('Researcher deduplicates points, flags uncited stats, writes notes.md, sources.md, and real .pptx', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-res-'));
    dirs.push(outDir);

    const dedup = deduplicatePoints([
      { text: 'India solar capacity grew rapidly', sourceUrl: 'https://mnre.gov.in' },
      { text: 'India  solar capacity grew rapidly', sourceUrl: 'https://mnre.gov.in' },
    ]);
    expect(dedup).toHaveLength(1);

    const output = await buildResearchArtifacts({
      topic: 'Solar Energy in India',
      audience: 'Students',
      language: 'English',
      slideCount: 5,
      outputDir: outDir,
      points: [
        {
          text: 'Solar capacity crossed 90 GW in 2024',
          sourceUrl: 'https://mnre.gov.in',
          date: '2024',
          isStatistic: true,
        },
        {
          text: 'Uncited 99% growth claim',
          sourceUrl: '',
          isStatistic: true,
        },
      ],
      images: [
        {
          url: 'https://commons.wikimedia.org/wiki/File:Solar.jpg',
          title: 'Solar Panels',
          license: 'CC BY-SA 4.0',
          attribution: 'Wikimedia Author',
        },
      ],
    });

    expect(fs.existsSync(output.notesPath)).toBe(true);
    expect(fs.existsSync(output.sourcesPath)).toBe(true);
    expect(fs.existsSync(output.pptxPath)).toBe(true);
    expect(fs.statSync(output.pptxPath).size).toBeGreaterThan(5000);
    expect(output.slidesWritten).toBeGreaterThanOrEqual(4);
    expect(output.warnings.some((w) => w.includes('missing citation'))).toBe(true);
  });

  it('searchWikimediaImages records license and attribution metadata', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          query: {
            pages: {
              '1': {
                title: 'File:Solar_array.jpg',
                imageinfo: [
                  {
                    url: 'https://upload.wikimedia.org/solar.jpg',
                    extmetadata: {
                      LicenseShortName: { value: 'CC BY 4.0' },
                      Artist: { value: '<span>Jane Doe</span>' },
                    },
                  },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const imgs = await searchWikimediaImages('solar', 3, mockFetch);
    expect(imgs).toHaveLength(1);
    expect(imgs[0]?.license).toBe('CC BY 4.0');
    expect(imgs[0]?.attribution).toBe('Jane Doe');
  });
});
