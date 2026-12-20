import pino, { type DestinationStream, type Logger } from 'pino';

export interface LogRecord {
  level: number;
  time: number;
  msg: string;
  [key: string]: unknown;
}

const SECRET_PATTERNS: RegExp[] = [
  /gsk_[A-Za-z0-9_-]{12,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /sk-[A-Za-z0-9_-]{16,}/g,
  /sk-or-v1-[A-Za-z0-9_-]{16,}/g,
  /Bearer\s+[A-Za-z0-9._-]{16,}/gi,
  /(api[_-]?key|secret|token|password)["']?\s*[:=]\s*["']?([^\s"',}]{6,})/gi,
];

export function redactString(input: string): string {
  let out = input;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, (match) => {
      if (/^bearer\s+/i.test(match)) return 'Bearer [REDACTED]';
      if (/[:=]/.test(match)) {
        const idx = match.search(/[:=]/);
        return `${match.slice(0, idx + 1)}[REDACTED]`;
      }
      return '[REDACTED]';
    });
  }
  return out;
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[MAX_DEPTH]';
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/^(apiKey|api_key|authorization|password|secret|rawAudio|audioBase64|typedPassword)$/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export class RingBufferStream implements DestinationStream {
  private readonly buffer: LogRecord[] = [];
  constructor(private readonly maxEntries = 500) {}

  write(chunk: string): void {
    try {
      const parsed = JSON.parse(chunk) as LogRecord;
      const sanitized = redactValue(parsed) as LogRecord;
      this.buffer.push(sanitized);
      if (this.buffer.length > this.maxEntries) {
        this.buffer.shift();
      }
    } catch {
      this.buffer.push({
        level: 30,
        time: Date.now(),
        msg: redactString(chunk.trim()),
      });
      if (this.buffer.length > this.maxEntries) {
        this.buffer.shift();
      }
    }
  }

  getEntries(): LogRecord[] {
    return [...this.buffer];
  }

  clear(): void {
    this.buffer.length = 0;
  }
}

export interface AppLogger {
  logger: Logger;
  ringBuffer: RingBufferStream;
}

export function createLogger(level: string = process.env['LOG_LEVEL'] ?? 'info'): AppLogger {
  const ringBuffer = new RingBufferStream(500);
  const logger = pino(
    {
      level,
      redact: {
        paths: [
          'apiKey',
          'api_key',
          '*.apiKey',
          '*.api_key',
          'headers.authorization',
          'headers.Authorization',
          'password',
          '*.password',
          'rawAudio',
          'audioBase64',
        ],
        censor: '[REDACTED]',
      },
      hooks: {
        logMethod(inputArgs, method) {
          const sanitized = inputArgs.map((arg) => redactValue(arg)) as Parameters<typeof method>;
          method.apply(this, sanitized);
        },
      },
    },
    ringBuffer,
  );

  return { logger, ringBuffer };
}

export const defaultAppLogger = createLogger();
