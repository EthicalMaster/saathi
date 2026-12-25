export interface VoiceTestCommand {
  id: string;
  lang: 'en' | 'hi' | 'hinglish';
  text: string;
}

/**
 * 30 common commands (10 EN, 10 HI, 10 Hinglish) used by the Voice page recorder
 * and `npm run eval:voice` (stored locally only in `<userData>/voice-testset/`, gitignored).
 */
export const VOICE_TEST_COMMANDS: VoiceTestCommand[] = [
  // English (10)
  { id: 'en_01', lang: 'en', text: 'Open Notepad' },
  { id: 'en_02', lang: 'en', text: 'Close Notepad' },
  { id: 'en_03', lang: 'en', text: 'Open Calculator' },
  { id: 'en_04', lang: 'en', text: 'Scroll down' },
  { id: 'en_05', lang: 'en', text: 'Volume up' },
  { id: 'en_06', lang: 'en', text: 'Mute the sound' },
  { id: 'en_07', lang: 'en', text: 'Open a new tab' },
  { id: 'en_08', lang: 'en', text: 'Take a screenshot' },
  { id: 'en_09', lang: 'en', text: 'Open Dashboard' },
  { id: 'en_10', lang: 'en', text: 'Stop listening' },
  // Hindi (10)
  { id: 'hi_01', lang: 'hi', text: 'नोटपैड खोलो' },
  { id: 'hi_02', lang: 'hi', text: 'नोटपैड बंद करो' },
  { id: 'hi_03', lang: 'hi', text: 'यूट्यूब बंद करो' },
  { id: 'hi_04', lang: 'hi', text: 'नीचे स्क्रोल करो' },
  { id: 'hi_05', lang: 'hi', text: 'ऊपर स्क्रोल करो' },
  { id: 'hi_06', lang: 'hi', text: 'आवाज़ बढ़ाओ' },
  { id: 'hi_07', lang: 'hi', text: 'नया टैब खोलो' },
  { id: 'hi_08', lang: 'hi', text: 'स्क्रीनशॉट लो' },
  { id: 'hi_09', lang: 'hi', text: 'सेटिंग्स खोलो' },
  { id: 'hi_10', lang: 'hi', text: 'नमस्ते' },
  // Hinglish (10)
  { id: 'hg_01', lang: 'hinglish', text: 'Notepad kholo' },
  { id: 'hg_02', lang: 'hinglish', text: 'YouTube band karo' },
  { id: 'hg_03', lang: 'hinglish', text: 'Thoda neeche scroll karo' },
  { id: 'hg_04', lang: 'hinglish', text: 'Volume badhao' },
  { id: 'hg_05', lang: 'hinglish', text: 'Awaz kam karo' },
  { id: 'hg_06', lang: 'hinglish', text: 'Tab band karo' },
  { id: 'hg_07', lang: 'hinglish', text: 'Chrome kholo' },
  { id: 'hg_08', lang: 'hinglish', text: 'Dashboard kholo' },
  { id: 'hg_09', lang: 'hinglish', text: 'Ruko' },
  { id: 'hg_10', lang: 'hinglish', text: 'Bas so jao' },
];
