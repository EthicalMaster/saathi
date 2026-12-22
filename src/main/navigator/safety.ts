/**
 * Navigator safety engine for Indian government & multilingual portals (Phase C3).
 * Hard rules enforced in code:
 * - Official domain trust verification (.gov.in / .nic.in / known portals)
 * - Warn loudly on look-alike / paid "agent" domains
 * - Never solve CAPTCHAs, never read/type OTPs, never perform payments
 * - Never store Aadhaar, PAN, passport, bank numbers, or passwords in memory/logs/journals
 */

const OFFICIAL_PORTALS = new Set([
  'gov.in',
  'nic.in',
  'digilocker.gov.in',
  'uidai.gov.in',
  'incometax.gov.in',
  'gst.gov.in',
  'passportindia.gov.in',
  'parivahan.gov.in',
  'epfindia.gov.in',
  'scholarships.gov.in',
  'umang.gov.in',
  'mygov.in',
  'india.gov.in',
  'onlineservices.nsdl.com',
  'utiitsl.com',
]);

const SENSITIVE_PII_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'AADHAAR', regex: /\b\d{4}\s?\d{4}\s?\d{4}\b/g },
  { label: 'PAN', regex: /\b[A-Z]{5}\d{4}[A-Z]\b/g },
  { label: 'PASSPORT', regex: /\b[A-PR-WYa-pr-wy][1-9]\d\s?\d{4}[1-9]\b/g },
  { label: 'CARD_OR_BANK', regex: /\b\d{13,19}\b/g },
  { label: 'OTP', regex: /\b(?:otp|one[- ]time[- ]password)\s*[:=-]?\s*\d{4,8}\b/gi },
];

export interface DomainTrustResult {
  official: boolean;
  level: 'official' | 'warning' | 'danger';
  hostname: string;
  message: string;
}

export function checkOfficialDomainTrust(rawUrl: string): DomainTrustResult {
  let hostname = '';
  try {
    hostname = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return {
      official: false,
      level: 'danger',
      hostname: rawUrl,
      message: 'Invalid URL — do not enter personal data.',
    };
  }

  const isGovSuffix = hostname.endsWith('.gov.in') || hostname.endsWith('.nic.in');
  const isKnownPortal = [...OFFICIAL_PORTALS].some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
  );

  if (isGovSuffix || isKnownPortal) {
    return {
      official: true,
      level: 'official',
      hostname,
      message: `Official portal verified (${hostname}).`,
    };
  }

  const looksLikeImpersonator =
    /aadhaar|aadhar|pan-?card|passport|parivahan|epfo|digilocker|incometax|gst-?portal|sarkari|govt|gov-in|nic-in/i.test(
      hostname,
    ) || /apply-?online|fast-?service|agent|consult/i.test(hostname);

  if (looksLikeImpersonator) {
    return {
      official: false,
      level: 'danger',
      hostname,
      message: `WARNING: "${hostname}" looks like a look-alike or third-party agent site (NOT .gov.in/.nic.in). Do NOT enter Aadhaar, PAN, passport, OTP, or payment details here!`,
    };
  }

  return {
    official: false,
    level: 'warning',
    hostname,
    message: `Unverified non-government domain "${hostname}". Confirm authenticity before sharing personal details.`,
  };
}

export function redactIndianPii(text: string): string {
  let out = text;
  for (const p of SENSITIVE_PII_PATTERNS) {
    out = out.replace(p.regex, `[REDACTED_${p.label}]`);
  }
  return out;
}

export interface FormFieldDescriptor {
  id: string;
  name: string;
  label: string;
  type: string;
  required: boolean;
  sensitive: boolean;
  blockedReason?: string;
}

export function classifyFormFieldSafety(field: {
  id?: string;
  name?: string;
  label?: string;
  type?: string;
}): { sensitive: boolean; blockedReason?: string } {
  const type = (field.type ?? 'text').toLowerCase();
  const combined = `${field.id ?? ''} ${field.name ?? ''} ${field.label ?? ''}`.toLowerCase();

  if (type === 'password' || /password|passcode|pin|cvv/.test(combined)) {
    return { sensitive: true, blockedReason: 'Password/PIN/CVV field — user must enter manually.' };
  }
  if (/captcha|recaptcha|hcaptcha|turnstile|सुरक्षा कोड/.test(combined)) {
    return { sensitive: true, blockedReason: 'CAPTCHA — Saathi never solves CAPTCHAs.' };
  }
  if (/\botp\b|one[- ]time|ओटीपी/.test(combined)) {
    return { sensitive: true, blockedReason: 'OTP — Saathi never reads or types OTPs.' };
  }
  if (/aadhaar|aadhar|आधार|pan\s*no|\bpan\b|पैन|passport|पासपोर्ट|bank\s*account|ifsc|card\s*number/.test(combined)) {
    return {
      sensitive: true,
      blockedReason: 'Sensitive ID/financial number — confirm explicitly before typing; never stored.',
    };
  }
  return { sensitive: false };
}

/**
 * Extract cleaned form fields, headings, and links from an HTML string
 * (works on live DOM text or saved local HTML fixtures in tests).
 */
export function extractFormFieldsFromHtml(html: string): FormFieldDescriptor[] {
  const fields: FormFieldDescriptor[] = [];
  const labelMap = new Map<string, string>();
  const labelRegex = /<label[^>]*for=["']([^"']+)["'][^>]*>([\s\S]*?)<\/label>/gi;
  let lMatch: RegExpExecArray | null;
  while ((lMatch = labelRegex.exec(html)) !== null) {
    const id = lMatch[1]?.trim() ?? '';
    const text = (lMatch[2] ?? '').replace(/<[^>]+>/g, '').trim();
    if (id && text) labelMap.set(id, text);
  }

  const inputRegex = /<(input|select|textarea)\b([^>]*)>/gi;
  let iMatch: RegExpExecArray | null;
  let idx = 0;
  while ((iMatch = inputRegex.exec(html)) !== null) {
    const tag = (iMatch[1] ?? 'input').toLowerCase();
    const attrs = iMatch[2] ?? '';
    const getAttr = (name: string) => {
      const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
      return m?.[1] ?? '';
    };
    const type = tag === 'input' ? getAttr('type') || 'text' : tag;
    if (type === 'hidden' || type === 'submit' || type === 'button') continue;
    const id = getAttr('id') || `field_${++idx}`;
    const name = getAttr('name') || id;
    const label = labelMap.get(id) || getAttr('placeholder') || getAttr('aria-label') || name;
    const required = /\brequired\b/i.test(attrs);
    const safety = classifyFormFieldSafety({ id, name, label, type });
    fields.push({ id, name, label, type, required, ...safety });
  }
  return fields;
}

export interface FieldPreviewRow {
  label: string;
  proposedValue: string;
  sensitive: boolean;
  action: 'fill_after_confirm' | 'user_must_enter';
  note?: string;
}

export function buildFormPreviewTable(
  fields: FormFieldDescriptor[],
  proposedValues: Record<string, string>,
): FieldPreviewRow[] {
  return fields.map((f) => {
    if (f.sensitive) {
      return {
        label: f.label,
        proposedValue: '[USER ENTERS MANUALLY]',
        sensitive: true,
        action: 'user_must_enter',
        note: f.blockedReason,
      };
    }
    const rawVal = proposedValues[f.name] ?? proposedValues[f.id] ?? '';
    return {
      label: f.label,
      proposedValue: redactIndianPii(rawVal),
      sensitive: false,
      action: 'fill_after_confirm',
    };
  });
}

export function detectSimpleLanguage(text: string): 'hi' | 'en' | 'mixed' {
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[A-Za-z]{3,}/.test(text);
  if (hasDevanagari && hasLatin) return 'mixed';
  if (hasDevanagari) return 'hi';
  return 'en';
}
