import { describe, expect, it } from 'vitest';
import { createLogger, redactString, redactValue } from '../../src/main/logging/logger';

describe('Logger & redaction', () => {
  it('redacts known API key patterns', () => {
    expect(redactString('error with gsk_1234567890abcdefghij')).not.toContain('gsk_1234567890');
    expect(redactString('AIzaSyA1234567890123456789012345')).toBe('[REDACTED]');
    expect(redactString('Bearer eyJhbGciOiJIUzI1NiJ9.abcdef')).toBe('Bearer [REDACTED]');
  });

  it('redacts sensitive object keys recursively', () => {
    const sanitized = redactValue({
      provider: 'groq',
      apiKey: 'secret-value-123',
      nested: { password: 'my-password', rawAudio: 'base64audio' },
    }) as Record<string, unknown>;
    expect(sanitized['apiKey']).toBe('[REDACTED]');
    const nested = sanitized['nested'] as Record<string, unknown>;
    expect(nested['password']).toBe('[REDACTED]');
    expect(nested['rawAudio']).toBe('[REDACTED]');
  });

  it('writes redacted entries to ring buffer', () => {
    const { logger, ringBuffer } = createLogger('info');
    logger.info({ apiKey: 'gsk_secretsecretsecret1234', provider: 'groq' }, 'Connecting');
    const entries = ringBuffer.getEntries();
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries[0])).not.toContain('gsk_secretsecretsecret1234');
  });
});
