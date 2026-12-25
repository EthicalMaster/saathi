import { z } from 'zod';
import { BRAND } from './brand';

export const CapabilitySchema = z.enum([
  'text',
  'vision',
  'tools',
  'json',
  'stt',
  'tts',
  'embedding',
  'realtime',
  'untagged',
]);

export const ProviderIdSchema = z.enum([
  'groq',
  'gemini',
  'openai-compat',
  'openrouter',
  'anthropic',
  'deepseek',
  'ollama',
  'mock',
]);

export const ModelSourceSchema = z.enum(['discovered', 'user', 'seed']);

export const ModelInfoSchema = z.object({
  id: z.string().min(1),
  providerId: ProviderIdSchema,
  name: z.string().min(1),
  capabilities: z.array(CapabilitySchema).min(1),
  contextWindow: z.number().int().positive().optional(),
  latencyTier: z.enum(['fast', 'medium', 'slow']).optional(),
  priceTier: z.enum(['free', 'low', 'medium', 'high']).optional(),
  source: ModelSourceSchema,
  deprecated: z.boolean().optional(),
});

export const ChainEntrySchema = z.object({
  providerId: ProviderIdSchema,
  modelId: z.string().min(1),
});

export const ChainKeySchema = z.enum(['vision+tools', 'vision', 'text+tools', 'text', 'stt', 'tts']);

export const ProviderConfigSchema = z.object({
  enabled: z.boolean(),
  baseUrl: z.string().url().optional(),
  defaultModel: z.string().optional(),
  timeoutMs: z.number().int().min(1000).max(120000).default(30000),
  paid: z.boolean().default(false),
  headers: z.record(z.string(), z.string()).default({}),
});

export const CustomProviderPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  baseUrl: z.string().url(),
  paid: z.boolean().default(false),
  headers: z.record(z.string(), z.string()).default({}),
});

export const PriceEntrySchema = z.object({
  inputUsdPer1M: z.number().min(0),
  outputUsdPer1M: z.number().min(0),
});

export const SpendCapConfigSchema = z.object({
  currency: z.enum(['USD', 'INR']).default('USD'),
  dailyCapUsd: z.record(z.string(), z.number().min(0)).default({ anthropic: 1, deepseek: 1 }),
  monthlyCapUsd: z.record(z.string(), z.number().min(0)).default({ anthropic: 10, deepseek: 10 }),
  priceTable: z.record(z.string(), PriceEntrySchema).default({}),
});

export const RiskActionClassSchema = z.enum([
  'delete_files',
  'send_message',
  'payment',
  'password_entry',
  'close_unsaved',
  'force_close',
  'shell_command',
  'system_setting',
]);

export const SafetyConfigSchema = z.object({
  mode: z.enum(['hands-free', 'ask-for-risky', 'ask-always']).default('ask-for-risky'),
  whitelistedClasses: z.array(RiskActionClassSchema).default([]),
  allowShellTool: z.boolean().default(false),
  shellAllowlist: z.array(z.string()).default([]),
  debugCaptureScreenshots: z.boolean().default(false),
});

export const VoiceConfigSchema = z.object({
  mode: z.enum(['ptt', 'wake', 'auto']).default('ptt'),
  interactionMode: z.enum(['tap', 'hold', 'handsfree']).default('tap'),
  persona: z.enum(['zyp-pro', 'zyp-warm', 'zyp-crisp']).default('zyp-pro'),
  ttsEngine: z.enum(['auto', 'gemini', 'os']).default('auto'),
  ttsModel: z.string().default('gemini-3.8-flash-lite-tts'),
  perLanguageVoices: z
    .object({
      hi: z.string().optional(),
      hinglish: z.string().optional(),
      en: z.string().optional(),
    })
    .default({}),
  wakeEnabled: z.boolean().default(true),
  wakePhrases: z.array(z.string()).default([...BRAND.wakePhrases]),
  preferredLanguage: z.enum(['auto', 'en', 'hi', 'hinglish']).default('auto'),
  micDeviceId: z.string().optional(),
  muted: z.boolean().default(false),
  ttsEnabled: z.boolean().default(true),
  ttsVoiceName: z.string().optional(),
  ttsRate: z.number().min(0.5).max(2.0).default(1.0),
  vadThreshold: z.number().min(0.001).max(0.5).default(0.015),
  vadSilenceMs: z.number().int().min(200).max(4000).default(900),
  noiseFloor: z.number().min(0).max(0.2).default(0.006),
  continuousConversation: z.boolean().default(true),
  autoSleepSec: z.number().int().min(15).max(900).default(120),
});

export const BudgetConfigSchema = z.object({
  maxSteps: z.number().int().min(1).max(50).default(25),
  maxWallTimeMs: z.number().int().min(5000).max(600000).default(120000),
  maxTotalTokens: z.number().int().min(1000).max(500000).default(100000),
  perCallTimeoutMs: z.number().int().min(1000).max(120000).default(30000),
  maxRetriesPerModel: z.number().int().min(0).max(5).default(2),
  circuitBreakerFailures: z.number().int().min(1).max(20).default(3),
  circuitBreakerCooldownMs: z.number().int().min(5000).max(600000).default(60000),
  twoStageVisionPlanning: z.boolean().default(true),
});

export const HotkeysConfigSchema = z.object({
  floatingBar: z.string().default(BRAND.defaultHotkeys.floatingBar),
  pushToTalk: z.string().default(BRAND.defaultHotkeys.pushToTalk),
  killSwitch: z.string().default(BRAND.defaultHotkeys.killSwitch),
});

export const AwarenessConfigSchema = z.object({
  enabled: z.boolean().default(false),
  speakUpLevel: z.enum(['off', 'important', 'helpful']).default('important'),
  watchClipboard: z.boolean().default(false),
  watchDownloads: z.boolean().default(true),
  dailyProactiveTokenCap: z.number().int().min(0).max(500000).default(50000),
  excludedApps: z.array(z.string()).default([]),
  excludedDomains: z.array(z.string()).default([]),
  enabledErrorApps: z.array(z.string()).default(['vscode', 'terminal', 'powershell', 'cmd', 'idle']),
});

export const AppConfigSchema = z.object({
  schemaVersion: z.number().int().positive().default(1),
  theme: z.enum(['aurora', 'paper', 'midnight', 'dark', 'light', 'auto']).default('auto'),
  advancedMode: z.boolean().default(false),
  reduceMotion: z.boolean().default(false),
  onboardingCompleted: z.boolean().default(false),
  language: z.enum(['auto', 'en', 'hi', 'hinglish']).default('auto'),
  useMockDesktop: z.boolean().default(true),
  realDesktopConfirmed: z.boolean().default(false),
  allowMockProvider: z.boolean().default(false),
  setOfMarksOverlay: z.boolean().default(false),
  chainsAutoConfigured: z.boolean().default(false),
  approvedFolders: z.array(z.string()).default([]),
  memoryEnabled: z.boolean().default(false),
  hedgedRequests: z.boolean().default(false),
  customProviders: z.array(CustomProviderPresetSchema).default([]),
  spendCaps: SpendCapConfigSchema.default({}),
  widgetPosition: z
    .record(z.string(), z.object({ x: z.number(), y: z.number() }))
    .default({}),
  providers: z.record(ProviderIdSchema, ProviderConfigSchema),
  chains: z.record(ChainKeySchema, z.array(ChainEntrySchema)),
  userModels: z.array(ModelInfoSchema).default([]),
  safety: SafetyConfigSchema.default({}),
  voice: VoiceConfigSchema.default({}),
  budgets: BudgetConfigSchema.default({}),
  hotkeys: HotkeysConfigSchema.default({}),
  awareness: AwarenessConfigSchema.default({}),
});

export type AwarenessConfig = z.infer<typeof AwarenessConfigSchema>;

export type AppConfig = z.infer<typeof AppConfigSchema>;
export type ChainEntry = z.infer<typeof ChainEntrySchema>;
export type ChainKey = z.infer<typeof ChainKeySchema>;
export type SafetyConfig = z.infer<typeof SafetyConfigSchema>;
export type VoiceConfig = z.infer<typeof VoiceConfigSchema>;
export type BudgetConfig = z.infer<typeof BudgetConfigSchema>;

export const ToolCallInputSchema = z.discriminatedUnion('name', [
  z.object({ name: z.literal('screenshot'), args: z.object({}).default({}) }),
  z.object({
    name: z.literal('click'),
    args: z.object({
      x: z.number().min(0).max(1000).optional(),
      y: z.number().min(0).max(1000).optional(),
      target: z.string().optional(),
      button: z.enum(['left', 'right', 'middle']).default('left'),
      double: z.boolean().default(false),
    }),
  }),
  z.object({
    name: z.literal('move'),
    args: z.object({
      x: z.number().min(0).max(1000),
      y: z.number().min(0).max(1000),
    }),
  }),
  z.object({
    name: z.literal('drag'),
    args: z.object({
      fromX: z.number().min(0).max(1000),
      fromY: z.number().min(0).max(1000),
      toX: z.number().min(0).max(1000),
      toY: z.number().min(0).max(1000),
    }),
  }),
  z.object({
    name: z.literal('type'),
    args: z.object({
      text: z.string(),
      pressEnter: z.boolean().default(false),
    }),
  }),
  z.object({
    name: z.literal('key'),
    args: z.object({
      combo: z.string().min(1),
    }),
  }),
  z.object({
    name: z.literal('scroll'),
    args: z.object({
      direction: z.enum(['up', 'down', 'left', 'right']),
      amount: z.number().int().min(1).max(20).default(4),
    }),
  }),
  z.object({
    name: z.literal('open_app'),
    args: z.object({
      name: z.string().min(1),
    }),
  }),
  z.object({
    name: z.literal('focus_window'),
    args: z.object({
      title: z.string().min(1),
    }),
  }),
  z.object({
    name: z.literal('close_window'),
    args: z.object({
      title: z.string().optional(),
    }),
  }),
  z.object({
    name: z.literal('close_app'),
    args: z.object({
      name: z.string().min(1),
    }),
  }),
  z.object({
    name: z.literal('force_close'),
    args: z.object({
      name: z.string().min(1),
    }),
  }),
  z.object({
    name: z.literal('minimize_window'),
    args: z.object({
      title: z.string().optional(),
    }),
  }),
  z.object({
    name: z.literal('maximize_window'),
    args: z.object({
      title: z.string().optional(),
    }),
  }),
  z.object({
    name: z.literal('restore_window'),
    args: z.object({
      title: z.string().optional(),
    }),
  }),
  z.object({
    name: z.literal('snap_window'),
    args: z.object({
      side: z.enum(['left', 'right']),
      title: z.string().optional(),
    }),
  }),
  z.object({ name: z.literal('show_desktop'), args: z.object({}).default({}) }),
  z.object({
    name: z.literal('switch_window'),
    args: z.object({
      direction: z.enum(['next', 'prev']).default('next'),
      title: z.string().optional(),
    }),
  }),
  z.object({ name: z.literal('list_running_apps'), args: z.object({}).default({}) }),
  z.object({
    name: z.literal('wait'),
    args: z.object({
      ms: z.number().int().min(50).max(10000).default(500),
    }),
  }),
  z.object({ name: z.literal('read_clipboard'), args: z.object({}).default({}) }),
  z.object({
    name: z.literal('write_clipboard'),
    args: z.object({ text: z.string() }),
  }),
  z.object({ name: z.literal('list_windows'), args: z.object({}).default({}) }),
  z.object({
    name: z.literal('open_url'),
    args: z.object({ url: z.string().min(1) }),
  }),
  z.object({ name: z.literal('new_tab'), args: z.object({}).default({}) }),
  z.object({ name: z.literal('close_tab'), args: z.object({}).default({}) }),
  z.object({ name: z.literal('next_tab'), args: z.object({}).default({}) }),
  z.object({ name: z.literal('prev_tab'), args: z.object({}).default({}) }),
  z.object({ name: z.literal('reload_tab'), args: z.object({}).default({}) }),
  z.object({ name: z.literal('browser_back'), args: z.object({}).default({}) }),
  z.object({ name: z.literal('browser_forward'), args: z.object({}).default({}) }),
  z.object({ name: z.literal('focus_address_bar'), args: z.object({}).default({}) }),
  z.object({
    name: z.literal('web_search'),
    args: z.object({
      query: z.string().min(1),
      engine: z.enum(['google', 'bing', 'duckduckgo']).default('google'),
    }),
  }),
  z.object({
    name: z.literal('youtube_search_play'),
    args: z.object({
      query: z.string().min(1),
    }),
  }),
  z.object({
    name: z.literal('volume_up'),
    args: z.object({ steps: z.number().int().min(1).max(20).default(3) }),
  }),
  z.object({
    name: z.literal('volume_down'),
    args: z.object({ steps: z.number().int().min(1).max(20).default(3) }),
  }),
  z.object({
    name: z.literal('volume_set'),
    args: z.object({ level: z.number().min(0).max(100) }),
  }),
  z.object({ name: z.literal('volume_mute'), args: z.object({}).default({}) }),
  z.object({
    name: z.literal('media_control'),
    args: z.object({ action: z.enum(['play_pause', 'next', 'prev', 'stop']) }),
  }),
  z.object({
    name: z.literal('brightness_set'),
    args: z.object({ level: z.number().min(0).max(100) }),
  }),
  z.object({
    name: z.literal('open_settings'),
    args: z.object({ page: z.string().min(1) }),
  }),
  z.object({
    name: z.literal('open_folder'),
    args: z.object({ target: z.string().min(1) }),
  }),
  z.object({
    name: z.literal('set_timer'),
    args: z.object({
      durationSec: z.number().int().min(1).max(86400),
      label: z.string().optional(),
    }),
  }),
  z.object({
    name: z.literal('list_files'),
    args: z.object({ dir: z.string().min(1) }),
  }),
  z.object({
    name: z.literal('read_text_file'),
    args: z.object({
      filePath: z.string().min(1),
      maxChars: z.number().int().min(100).max(20000).default(6000),
    }),
  }),
  z.object({
    name: z.literal('write_text_file'),
    args: z.object({
      filePath: z.string().min(1),
      content: z.string(),
    }),
  }),
  z.object({
    name: z.literal('search_files'),
    args: z.object({
      dir: z.string().min(1),
      query: z.string().min(1),
    }),
  }),
  z.object({
    name: z.literal('need_vision'),
    args: z.object({ reason: z.string().default('Visual layout needed') }),
  }),
  z.object({
    name: z.literal('think'),
    args: z.object({
      goal: z.string().min(1),
      observedFacts: z.string().min(1),
      conditionCheck: z.string().min(1),
      chosenPath: z.string().min(1),
      fallbackIfFalse: z.string().default('Stop honestly and explain why.'),
    }),
  }),
  z.object({
    name: z.literal('browser_attach_or_open'),
    args: z.object({
      mode: z.enum(['cdp_or_profile', 'cdp', 'profile']).default('cdp_or_profile'),
      cdpUrl: z.string().default('http://127.0.0.1:9222'),
    }),
  }),
  z.object({ name: z.literal('browser_list_tabs'), args: z.object({}).default({}) }),
  z.object({
    name: z.literal('browser_switch_tab'),
    args: z.object({ index: z.number().int().min(0) }),
  }),
  z.object({
    name: z.literal('browser_read_dom'),
    args: z.object({ maxElements: z.number().int().min(5).max(60).default(35) }),
  }),
  z.object({
    name: z.literal('browser_click_dom'),
    args: z.object({
      text: z.string().optional(),
      role: z.string().optional(),
      index: z.number().int().min(0).optional(),
    }),
  }),
  z.object({
    name: z.literal('browser_type_dom'),
    args: z.object({
      target: z.string().min(1),
      text: z.string(),
      pressEnter: z.boolean().default(false),
    }),
  }),
  z.object({ name: z.literal('lock_screen'), args: z.object({}).default({}) }),
  z.object({ name: z.literal('sleep_pc'), args: z.object({}).default({}) }),
  z.object({
    name: z.literal('finish'),
    args: z.object({
      summary: z.string().min(1),
      success: z.boolean(),
    }),
  }),
]);

export type ToolCallInput = z.infer<typeof ToolCallInputSchema>;
export type ToolName = ToolCallInput['name'];
