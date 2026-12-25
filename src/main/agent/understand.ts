import { z } from 'zod';
import type { AgentProfileId } from '../../shared/types';
import type { ProviderRouter } from '../providers/router';

export const TaskSpecSchema = z.object({
  goal: z.string().min(1),
  deliverable: z.string().min(1),
  target_app: z.string().nullable(),
  language: z.enum(['en', 'hi', 'hinglish', 'mixed']),
  entities: z.record(z.string(), z.string()).default({}),
  constraints: z.array(z.string()).default([]),
  assumptions: z.array(z.string()).default([]),
  ambiguity: z.enum(['low', 'medium', 'high']),
  clarifying_question: z
    .object({
      question: z.string().min(1),
      options: z.array(z.string().min(1)).min(2).max(3),
    })
    .optional(),
  definition_of_done: z.array(z.string().min(1)).min(1),
  profile: z.enum(['operator', 'navigator', 'researcher', 'coder', 'writer', 'office']),
  needs_confirmation: z.boolean().default(false),
  code_ui_mode: z.boolean().default(false),
});

export type TaskSpec = z.infer<typeof TaskSpecSchema>;

export interface SessionTurn {
  command: string;
  targetApp?: string | null;
  lastFile?: string;
  lastResult?: string;
  profile?: AgentProfileId;
  timestamp: string;
}

/**
 * Short rolling session context (Stage 3.2) so Hinglish follow-ups like
 * "isko save kar do", "ab usme score add karo", "wapas pehle wala" resolve cleanly.
 */
export class SessionContextStore {
  private turns: SessionTurn[] = [];
  activeWindowTitle?: string;
  lastCreatedFile?: string;

  record(turn: Omit<SessionTurn, 'timestamp'>): void {
    this.turns.push({ ...turn, timestamp: new Date().toISOString() });
    if (turn.lastFile) this.lastCreatedFile = turn.lastFile;
    // Keep at least 16 turns for reliable 10+ turn context ("isme", "wahi wala", "phir se", corrections)
    if (this.turns.length > 16) this.turns.shift();
  }

  /**
   * Resolve Hinglish/English follow-ups ("phir se", "wahi wala", "isme", "nahi maine X kaha tha")
   * across 10+ turns so the user never has to repeat context.
   */
  resolveFollowUp(rawCommand: string): { resolved: string; kind: 'direct' | 'repeat' | 'correction' | 'reference'; targetApp?: string | null } {
    const trimmed = rawCommand.trim();
    const lower = trimmed.toLowerCase();
    const last = this.getLast();

    // Explicit correction: "nahi, maine X kaha tha" / "no, I meant X"
    const corr =
      trimmed.match(/^(?:nahi|nahin|no|nope)[, ]+(?:maine|i\s+meant|actually|i\s+said)\s+(.+?)(?:\s+kaha\s+tha|\s+bola\s+tha)?[.!।]*$/i);
    if (corr?.[1]) {
      return { resolved: corr[1].trim(), kind: 'correction', targetApp: last?.targetApp };
    }

    // Repeat last command: "phir se" / "dobara" / "do it again"
    if (/^(?:phir\s+se(?:\s+karo)?|dobara(?:\s+karo)?|again|do\s+(?:it|that)\s+again|repeat(?:\s+that)?|फिर\s+से(?:\s+करो)?|दोबारा(?:\s+करो)?)[.!।]*$/i.test(lower)) {
      if (last?.command) {
        return { resolved: last.command, kind: 'repeat', targetApp: last.targetApp };
      }
    }

    // Referential pronoun resolution ("isme", "usme", "wahi wala", "that one", "same one")
    const hasRef = /\b(isme|usme|isko|usko|ise|wahi\s+wala|wahi|same\s+one|that\s+one|in\s+it|to\s+it)\b/i.test(lower);
    if (hasRef) {
      const targetTurn = [...this.turns].reverse().find((t) => Boolean(t.targetApp));
      if (targetTurn?.targetApp) {
        return { resolved: trimmed, kind: 'reference', targetApp: targetTurn.targetApp };
      }
    }
    return { resolved: trimmed, kind: 'direct' };
  }

  getLast(): SessionTurn | undefined {
    return this.turns[this.turns.length - 1];
  }

  getPrevious(): SessionTurn | undefined {
    return this.turns[this.turns.length - 2];
  }

  getTurns(): SessionTurn[] {
    return [...this.turns];
  }

  clear(): void {
    this.turns = [];
    this.activeWindowTitle = undefined;
    this.lastCreatedFile = undefined;
  }
}

export function detectRequestLanguage(text: string): 'en' | 'hi' | 'hinglish' | 'mixed' {
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[A-Za-z]{2,}/.test(text);
  if (hasDevanagari && hasLatin) return 'mixed';
  if (hasDevanagari) return 'hi';
  if (
    /\b(kholo|band|karo|likho|banao|badhao|kam|chalao|dikhao|isko|usme|wapas|pehle|wala|mera|meri|mere|mein|aur|kya|hai|nahi|ruko|chup|seekho|ho gaya|samjhao|bhejo|padho|dhundo|karna|kar do|karne|batao|rakh do|hatao|hatana|awaz|gaana|baja|bajao|chalu)\b/i.test(
      text,
    )
  ) {
    return 'hinglish';
  }
  return 'en';
}

const APP_PATTERNS: Array<{ app: string; pattern: RegExp }> = [
  { app: 'idle', pattern: /\b(idle|python\s+idle|idlelib|pyhton\s+idle|idel)\b/i },
  { app: 'vscode', pattern: /\b(vs\s*code|vscode|visual studio code|v s code)\b/i },
  { app: 'notepadpp', pattern: /\bnotepad\+\+|notepad plus plus|\bnpp\b/i },
  { app: 'notepad', pattern: /\b(notepad|note\s*pad)\b(?!\+\+)/i },
  { app: 'calculator', pattern: /\b(calculator|calc|kalkulator|hisab)\b(?!\.(?:py|js|ts|java|cpp))/i },
  { app: 'chrome', pattern: /\b(chrome|google chrome|krome)\b/i },
  { app: 'edge', pattern: /\b(edge|microsoft edge)\b/i },
  { app: 'youtube', pattern: /\b(youtube|you\s*tube|yt)\b/i },
  { app: 'whatsapp', pattern: /\b(whatsapp|whats\s*app|wp)\b/i },
  { app: 'spotify', pattern: /\b(spotify|spotyfi)\b/i },
  { app: 'word', pattern: /\b(ms\s*word|microsoft word|\bword\b)\b/i },
  { app: 'explorer', pattern: /\b(explorer|file manager|downloads\s+folder|documents\s+folder|desktop\s+folder|open\s+downloads|open\s+documents)\b/i },
  { app: 'settings', pattern: /\b(settings|wifi|bluetooth|display settings|sound settings)\b/i },
  { app: 'terminal', pattern: /\b(terminal|powershell|cmd|command prompt)\b/i },
];

export function detectTargetApp(text: string): string | null {
  for (const rule of APP_PATTERNS) {
    if (rule.pattern.test(text)) return rule.app;
  }
  return null;
}

/**
 * Normalize common noisy speech-to-text Hinglish/English variants for routing.
 */
export function normalizeSttNoise(text: string): string {
  return text
    .replace(/\btik\s*tak\s*to[e]?\b/gi, 'tic tac toe')
    .replace(/\btic\s*tak\s*to[e]?\b/gi, 'tic tac toe')
    .replace(/\bpi\s*thon\b/gi, 'python')
    .replace(/\bpyhton\b/gi, 'python')
    .replace(/\bidel\b/gi, 'idle')
    .replace(/\bnot\s*pad\b/gi, 'notepad')
    .replace(/\bkrome\b/gi, 'chrome')
    .replace(/\byou\s*tube\b/gi, 'youtube')
    .replace(/\baad\s*har\b/gi, 'aadhaar')
    .replace(/\bpan\s*kard\b/gi, 'pan card')
    .replace(/\bslides?\s*dek\b/gi, 'slide deck')
    .replace(/\blof[iy]\b/gi, 'lofi')
    .replace(/\s+/g, ' ')
    .trim();
}

export function understandByRules(
  rawCommand: string,
  context?: SessionContextStore,
): TaskSpec {
  const withoutWake = rawCommand
    .trim()
    .replace(/^(?:(?:hey|ok|okay|hi|hello|yo)\s+)?(?:saathi|साथी)(?:[,:.\s-]+|$)|^(?:ओके|हे|हैलो)\s+साथी(?:[,:.\s-]+|$)/i, '')
    .trim();
  const normalized = normalizeSttNoise(withoutWake || rawCommand);
  const lower = normalized.toLowerCase();
  const language = detectRequestLanguage(normalized);
  let targetApp = detectTargetApp(normalized);
  const assumptions: string[] = [];
  const entities: Record<string, string> = {};
  const constraints: string[] = [];

  // Follow-up resolution (Stage 3.2 & Phase 6 Stage 4.4 across >=10 turns)
  const isFollowUpSave = /\b(isko|ise|is file ko|ye|save this|save it)\b/i.test(lower) && /\bsave\b/i.test(lower);
  const isFollowUpModify = /\b(usme|isme|wahi\s+wala|wahi|phir\s+se|add .* to it|update it|modify it|score add|undo last|wapas pehle wala|revert)\b/i.test(lower);
  const lastTurn = context?.getLast();
  const prevTurn = context?.getPrevious();
  const recentAppTurn = context?.getTurns().slice().reverse().find((t) => Boolean(t.targetApp));

  if (!targetApp && (isFollowUpSave || isFollowUpModify)) {
    if (lower.includes('wapas pehle wala') && prevTurn?.targetApp) {
      targetApp = prevTurn.targetApp;
      assumptions.push(`Restoring previous context (${prevTurn.command})`);
    } else if (lastTurn?.targetApp) {
      targetApp = lastTurn.targetApp;
      assumptions.push(`Continuing active target app "${targetApp}" from last turn`);
    } else if (recentAppTurn?.targetApp) {
      targetApp = recentAppTurn.targetApp;
      assumptions.push(`Continuing recent target app "${targetApp}" from earlier turn`);
    } else if (context?.activeWindowTitle) {
      targetApp = detectTargetApp(context.activeWindowTitle) ?? context.activeWindowTitle;
      assumptions.push(`Using active window "${context.activeWindowTitle}"`);
    }
  }

  // Detect coding intent (Stage 3.5: code write/fix/run in a named app -> coder w/ UI mode)
  const codeWriteIntent =
    /\b(tic tac toe|calculator program|to-?do app|hello world in python|program|script|function|code|game|class|bug|debug|unit test|error|traceback|failing test|syntax error|compile|refactor|patch|npm test|pytest|build)\b/i.test(
      lower,
    ) ||
    /(कोड|प्रोग्राम|बग|एरर|स्क्रिप्ट)/.test(normalized);

  const isCodeApp = targetApp === 'idle' || targetApp === 'vscode' || targetApp === 'notepadpp' || targetApp === 'terminal';
  const isCalculatorMathOnly =
    targetApp === 'calculator' && /\d+\s*([+\-*/x×]|guna|plus|minus|divide)\s*\d+/i.test(lower);
  const isResearchIntent =
    /\b(ppt|pptx|presentation|slides?|slide deck|research|citations?|sources?|report on|deck banao)\b/i.test(
      lower,
    ) || /(स्लाइड|प्रस्तुति)/.test(normalized);
  const isNavigatorIntent =
    /\b(\.gov\.in|\.nic\.in|passport|driving\s+licen[cs]e|pan\s+card|aadhaar|income\s+tax|gst\b|ration\s+card|scholarship|epfo|digilocker|gov(?:ernment)?\s+form|sarkari|govt)\b/i.test(
      lower,
    ) || /(सरकारी|आधार|पैन|पासपोर्ट|फॉर्म)/.test(normalized);
  const isWriterIntent =
    /\b(draft|rewrite|summarise|summarize|email\s+reply|reply\s+email|thank\s+you\s+note|leave\s+request|apology\s+note|follow\s*up\s+email|letter\s+likho)\b/i.test(
      lower,
    );
  const isOfficeIntent =
    /\b(excel|xlsx|spreadsheet|workbook|formula|docx|mail[- ]?merge|expense\s+table)\b/i.test(lower);

  // Vague/ambiguous single-phrase detection (Stage 3.3)
  const isHighAmbiguity =
    /^(do it|fix it|make it|kuch karo|help|change this|ye kar do|open something|code likho|write something)\??$/i.test(
      lower.trim(),
    );

  let profile: AgentProfileId = 'operator';
  let deliverable = 'action completed';
  let codeUiMode = false;
  let needsConfirmation = false;

  if (isNavigatorIntent) {
    profile = 'navigator';
    deliverable = 'portal guidance / form preview table';
    needsConfirmation = /\b(fill|submit|apply|फॉर्म भर)\b/i.test(lower);
    assumptions.push('Never auto-submit forms, solve CAPTCHAs, or handle OTP/payments');
  } else if (isOfficeIntent) {
    profile = 'office';
    deliverable = 'verified .xlsx/.docx office document';
  } else if (isWriterIntent) {
    profile = 'writer';
    deliverable = 'draft ready for user approval (never auto-sent)';
    assumptions.push('Draft-only: send_message is blocked until user sends manually');
  } else if (isResearchIntent) {
    profile = 'researcher';
    deliverable = 'cited notes.md, sources.md, and .pptx presentation';
    const slideMatch = lower.match(/\b(\d{1,2})\s*(?:slides?|स्लाइड)\b/);
    if (slideMatch?.[1]) entities['slides'] = slideMatch[1];
  } else if (isFollowUpModify && (lastTurn?.profile === 'coder' || /score|bug|code|wapas/.test(lower))) {
    profile = 'coder';
    codeUiMode = Boolean(isCodeApp);
    deliverable = 'updated code verified and saved';
  } else if (codeWriteIntent && !isCalculatorMathOnly) {
    profile = 'coder';
    codeUiMode = isCodeApp || /\b(open|kholo|mein|in)\b/i.test(lower);
    deliverable = targetApp ? `verified code written in ${targetApp}` : 'verified code patch/program';
    constraints.push('Never type multi-line code via keystrokes; use idempotent clipboard paste + read-back');
    if (targetApp === 'idle') {
      assumptions.push('Open a new IDLE Editor file (Ctrl+N), not interactive Shell, and run with F5');
    }
  } else if (isFollowUpSave) {
    profile = lastTurn?.profile ?? 'operator';
    deliverable = 'file saved inside approved folder';
    if (context?.lastCreatedFile) entities['file'] = context.lastCreatedFile;
  }

  if (/\b(delete|remove|force close|shutdown|restart|sleep|lock|format|overwrite|डिलीट|हटाओ|शटडाउन)\b/i.test(lower)) {
    needsConfirmation = true;
  }

  const definitionOfDone =
    profile === 'coder'
      ? ['Code compiles cleanly (py_compile / node --check / tsc)', 'Exact buffer verified by read-back', 'Output or smoke check captured']
      : profile === 'researcher'
        ? ['Sources collected with URLs', 'notes.md, sources.md, and presentation.pptx exist']
        : profile === 'navigator'
          ? ['Domain trust checked', 'Sensitive fields flagged for manual user entry', 'Preview shown before fill']
          : profile === 'office'
            ? ['Office file created inside approved folder', 'Read-back verified headers and formulas']
            : profile === 'writer'
              ? ['Draft matches requested language/tone', 'Never auto-sent']
              : ['Requested desktop/system action succeeded'];

  if (isHighAmbiguity) {
    return TaskSpecSchema.parse({
      goal: normalized,
      deliverable: 'clarification needed',
      target_app: targetApp,
      language,
      entities,
      constraints,
      assumptions,
      ambiguity: 'high',
      clarifying_question: {
        question:
          language === 'hinglish' || language === 'hi'
            ? 'Aap kya karna chahte hain? Ek option chunein:'
            : 'Which action would you like me to take?',
        options: ['Open an app or site', 'Write/fix code', 'Create research slides'],
      },
      definition_of_done: ['User clarifies target task'],
      profile,
      needs_confirmation: needsConfirmation,
      code_ui_mode: codeUiMode,
    });
  }

  return TaskSpecSchema.parse({
    goal: normalized,
    deliverable,
    target_app: targetApp,
    language,
    entities,
    constraints,
    assumptions,
    ambiguity: targetApp ? 'low' : 'medium',
    definition_of_done: definitionOfDone,
    profile,
    needs_confirmation: needsConfirmation,
    code_ui_mode: codeUiMode,
  });
}

/**
 * Full Understand stage: runs fast local rules first; falls back to a schema-validated
 * LLM call only when requested or when ambiguity is medium/high and a real model is available.
 */
export async function understandRequest(
  rawCommand: string,
  options: {
    router?: ProviderRouter;
    context?: SessionContextStore;
    useLlmFallback?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<TaskSpec> {
  const ruleSpec = understandByRules(rawCommand, options.context);
  if (!options.useLlmFallback || !options.router || ruleSpec.ambiguity === 'low') {
    return ruleSpec;
  }

  try {
    const res = await options.router.chat('text', {
      messages: [
        {
          role: 'system',
          content:
            'Extract a JSON TaskSpec with keys: goal, deliverable, target_app, language (en|hi|hinglish|mixed), entities, constraints, assumptions, ambiguity (low|medium|high), definition_of_done, profile (operator|navigator|researcher|coder), needs_confirmation, code_ui_mode. Reply JSON only.',
        },
        {
          role: 'user',
          content: `Command: "${rawCommand}"\nActiveWindow: "${options.context?.activeWindowTitle ?? ''}"`,
        },
      ],
      responseFormat: 'json',
      temperature: 0,
      signal: options.signal,
    });
    const parsed = JSON.parse(res.text || '{}') as unknown;
    const valid = TaskSpecSchema.safeParse(parsed);
    if (valid.success) {
      return valid.data;
    }
  } catch {
    // Fall back safely to rule-based TaskSpec
  }
  return ruleSpec;
}
