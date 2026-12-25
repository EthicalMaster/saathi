/**
 * Benchmarks LocalIntentClassifier (zero-dep Multinomial Naive Bayes) against
 * the current rule-based router (`matchRuleIntent`) on a strict held-out split.
 * Promotion rule: ONLY enable local classifier if held-out accuracy strictly beats baseline.
 */
import { matchRuleIntent } from '../src/main/agent/intentRouter';
import {
  LocalIntentClassifier,
  shouldPromoteClassifier,
  type LabeledUtterance,
  type RouteLabel,
} from '../src/main/learning/intentClassifier';

const TRAIN: LabeledUtterance[] = [
  { text: 'open notepad', label: 'tool' },
  { text: 'close chrome', label: 'tool' },
  { text: 'youtube band karo', label: 'tool' },
  { text: 'scroll down', label: 'tool' },
  { text: 'स्क्रोल करो', label: 'tool' },
  { text: 'volume up', label: 'tool' },
  { text: 'awaz kam karo', label: 'tool' },
  { text: 'mute', label: 'tool' },
  { text: 'new tab', label: 'tool' },
  { text: 'close tab', label: 'tool' },
  { text: 'open dashboard', label: 'tool' },
  { text: 'take a screenshot', label: 'tool' },
  { text: 'open wifi settings', label: 'tool' },
  { text: 'open downloads folder', label: 'tool' },
  { text: 'hello', label: 'chat' },
  { text: 'namaste', label: 'chat' },
  { text: 'good evening', label: 'chat' },
  { text: 'thanks', label: 'chat' },
  { text: 'shukriya', label: 'chat' },
  { text: 'amazing', label: 'chat' },
  { text: 'how are you', label: 'chat' },
  { text: 'who are you', label: 'chat' },
  { text: 'bahut badhiya', label: 'chat' },
  { text: 'tell me something fun', label: 'chat' },
  { text: 'open notepad and type hello from zyp', label: 'vision' },
  { text: 'calculator kholo aur 25 guna 4 karo', label: 'vision' },
  { text: 'google me jakar official website click karo aur login open karo', label: 'vision' },
  { text: 'install spotify for windows', label: 'vision' },
  { text: 'click the blue submit button and check result', label: 'vision' },
  { text: 'fill the form on screen and scroll down', label: 'vision' },
];

const HELD_OUT: LabeledUtterance[] = [
  { text: 'notepad kholo', label: 'tool' },
  { text: 'youtube बन करो', label: 'tool' },
  { text: 'scroll up', label: 'tool' },
  { text: 'ऊपर स्क्रोल करो', label: 'tool' },
  { text: 'dashboard kholo', label: 'tool' },
  { text: 'tab band karo', label: 'tool' },
  { text: 'volume badhao', label: 'tool' },
  { text: 'awesome', label: 'chat' },
  { text: 'thank you', label: 'chat' },
  { text: 'नमस्ते', label: 'chat' },
  { text: 'kaise ho', label: 'chat' },
  { text: 'open notepad and write meeting notes', label: 'vision' },
  { text: 'chrome kholo aur button click karo', label: 'vision' },
  { text: 'install discord', label: 'vision' },
  { text: 'click login on the page', label: 'vision' },
];

function ruleLabel(text: string): RouteLabel {
  const m = matchRuleIntent(text);
  if (!m) return 'vision';
  return m.kind === 'chat' ? 'chat' : 'tool';
}

const clf = new LocalIntentClassifier();
clf.train(TRAIN);

let baseOk = 0;
let clfOk = 0;
for (const item of HELD_OUT) {
  const b = ruleLabel(item.text);
  const c = clf.predict(item.text).label;
  if (b === item.label) baseOk += 1;
  if (c === item.label) clfOk += 1;
}

const baseAcc = baseOk / HELD_OUT.length;
const clfAcc = clfOk / HELD_OUT.length;
const promote = shouldPromoteClassifier(baseAcc, clfAcc);

console.log(`=== eval:classifier (held-out n=${HELD_OUT.length}) ===`);
console.log(`  Current rule router : ${baseOk}/${HELD_OUT.length} (${(baseAcc * 100).toFixed(1)}%)`);
console.log(`  Local Naive Bayes   : ${clfOk}/${HELD_OUT.length} (${(clfAcc * 100).toFixed(1)}%)`);
console.log(`  Decision            : ${promote ? 'PROMOTE local classifier' : 'KEEP current router (classifier did not beat baseline)'}`);
