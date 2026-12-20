export const BRAND = {
  name: 'Saathi',
  appId: 'com.saathi.desktop',
  productName: 'Saathi',
  description: 'Hands-free voice desktop assistant for Windows and macOS',
  wakePhrases: ['hey saathi', 'hello saathi', 'okay saathi', 'ok saathi'] as const,
  defaultHotkeys: {
    floatingBar: 'CommandOrControl+Space',
    pushToTalk: 'CommandOrControl+Alt+Space',
    killSwitch: 'Escape',
  },
} as const;
