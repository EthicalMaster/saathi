export const PROVIDER_CONNECT_ORIGINS = [
  'https://api.groq.com',
  'https://generativelanguage.googleapis.com',
  'https://openrouter.ai',
  'https://api.openai.com',
  'https://api.anthropic.com',
  'https://api.deepseek.com',
  'http://localhost:11434',
  'http://127.0.0.1:11434',
] as const;

export function buildContentSecurityPolicy(extraConnectOrigins: string[] = []): string {
  const connectSources = ["'self'", ...PROVIDER_CONNECT_ORIGINS, ...extraConnectOrigins];
  const uniqueConnect = [...new Set(connectSources)];
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src ${uniqueConnect.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
