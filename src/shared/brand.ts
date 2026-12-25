export const BRAND = {
  name: 'Zyp',
  slug: 'zyp',
  appId: 'com.zyp.desktop',
  productName: 'Zyp',
  windowBridge: 'zyp',
  description: 'Hands-free voice desktop assistant for Windows and macOS',
  wakePhrases: ['hey zyp', 'hello zyp', 'okay zyp', 'ok zyp'] as const,
  defaultHotkeys: {
    floatingBar: 'CommandOrControl+Space',
    pushToTalk: 'CommandOrControl+Alt+Space',
    killSwitch: 'Escape',
  },
} as const;
