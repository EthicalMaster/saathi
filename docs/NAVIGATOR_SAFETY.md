# Navigator Safety Guide (Indian Government & Multilingual Portals)

Saathi's **Navigator** profile is built with hard-coded safety guardrails (`src/main/navigator/safety.ts`):

1. **Domain Trust Check**:
   - `.gov.in`, `.nic.in`, and verified Indian portals (`digilocker.gov.in`, `uidai.gov.in`, `incometax.gov.in`, `gst.gov.in`, `passportindia.gov.in`, `parivahan.gov.in`, `epfindia.gov.in`, `scholarships.gov.in`, etc.) are marked **official**.
   - Look-alike domains (e.g., `aadhaar-apply-online.com`, `passport-fast-agent.in`) trigger a **loud DANGER warning** advising you NOT to enter personal data.
2. **Never Solved / Never Automated**:
   - **CAPTCHAs** (reCAPTCHA, hCaptcha, Turnstile, image/text CAPTCHAs, `सुरक्षा कोड`) — Saathi stops immediately and asks you to complete it yourself.
   - **OTPs** — Saathi never reads, extracts, or types OTPs.
   - **Payments** — Saathi never initiates or completes UPI/card/netbanking payments.
   - **Form Submission** — Saathi shows a **field-by-field preview table** before filling and **never submits** a form without explicit confirmation.
3. **Zero PII Retention**:
   - Aadhaar, PAN, passport, card/bank numbers, OTPs, and passwords are **automatically redacted** (`[REDACTED_AADHAAR]`, `[REDACTED_PAN]`, `[REDACTED_PASSPORT]`, `[REDACTED_CARD_OR_BANK]`, `[REDACTED_OTP]`) from memory, logs, journals, and diagnostics.
