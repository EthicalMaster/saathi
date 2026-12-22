import type { SaathiApi, SecretStatusMap } from '@shared/ipc';
import type { AppConfig } from '@shared/schemas';
import type { AgentStatusEvent, ModelInfo, ProviderRefreshProgressEvent, TaskSummary } from '@shared/types';
import defaultConfig from '../../config/providers.default.json';

export function createBrowserFallbackApi(): SaathiApi {
  let config = defaultConfig as AppConfig;
  const listeners = new Set<(evt: AgentStatusEvent) => void>();
  const refreshListeners = new Set<(evt: ProviderRefreshProgressEvent) => void>();
  const tasks: TaskSummary[] = [];
  let models: ModelInfo[] = [
    {
      id: 'mock-vision-tools-v1',
      providerId: 'mock',
      name: 'Mock Vision + Tools',
      capabilities: ['text', 'vision', 'tools', 'json'],
      source: 'seed',
    },
  ];
  const secrets: SecretStatusMap = {
    groq: { configured: false, masked: '' },
    gemini: { configured: false, masked: '' },
    openrouter: { configured: false, masked: '' },
    'openai-compat': { configured: false, masked: '' },
    ollama: { configured: true, masked: 'local' },
    mock: { configured: true, masked: 'built-in' },
  };

  return {
    ping: async () => ({
      ok: false,
      electronVersion: 'browser-preview',
      preloadLoaded: false,
      timestamp: new Date().toISOString(),
    }),
    runSelfCheck: async () => ({
      ok: false,
      driverMode: 'Mock',
      steps: [{ name: 'Bridge check', ok: false, detail: 'Browser preview — not connected' }],
    }),
    getConfig: async () => config,
    updateConfig: async (patch) => {
      config = { ...config, ...patch };
      return config;
    },
    exportConfig: async () => JSON.stringify(config, null, 2),
    importConfig: async (json) => {
      config = JSON.parse(json) as AppConfig;
      return config;
    },
    setSecret: async (id, key) => {
      secrets[id] = { configured: Boolean(key), masked: key ? '****' : '' };
      return { ...secrets };
    },
    getSecretStatus: async () => ({ ...secrets }),
    clearSecret: async (id) => {
      secrets[id] = { configured: false, masked: '' };
      return { ...secrets };
    },
    checkProviderHealth: async (providerId) => ({
      ok: providerId === 'mock',
      providerId,
      latencyMs: 1,
      message: providerId === 'mock' ? 'Mock ready' : 'Electron main process required',
      checkedAt: new Date().toISOString(),
    }),
    refreshModels: async (providerId) => {
      const targetIds = providerId ? [providerId] : (['mock'] as const);
      const results = targetIds.map((pid) => {
        const res = {
          providerId: pid,
          ok: pid === 'mock',
          foundCount: pid === 'mock' ? models.filter((m) => m.providerId === 'mock').length : 0,
          shownCount: models.filter((m) => m.providerId === pid).length,
          pagesFetched: pid === 'mock' ? 1 : 0,
          latencyMs: 1,
          cacheBypassed: true,
          error: pid === 'mock' ? undefined : 'Electron main process required',
        };
        refreshListeners.forEach((fn) =>
          fn({ providerId: pid, status: res.ok ? 'done' : 'error', result: res }),
        );
        return res;
      });
      return { models: [...models], results };
    },
    onRefreshProgress: (cb) => {
      refreshListeners.add(cb);
      return () => refreshListeners.delete(cb);
    },
    listModels: async () => [...models],
    addCustomModel: async (m) => {
      models = [
        ...models.filter((item) => !(item.providerId === m.providerId && item.id === m.id)),
        { ...m, source: 'user' },
      ];
      return [...models];
    },
    probeModels: async () => ({
      results: [],
      probeCallsUsed: 0,
      maxProbeCalls: 20,
      rateLimitedProviders: [],
    }),
    autoConfigureChains: async () => config,
    copyDiagnostics: async () => JSON.stringify({ app: 'Saathi', mode: 'browser-preview' }, null, 2),
    updateChain: async (key, entries) => {
      config = { ...config, chains: { ...config.chains, [key]: entries } };
      return config;
    },
    runCommand: async (command) => {
      const summary: TaskSummary = {
        id: `preview_${tasks.length + 1}`,
        command,
        status: 'completed',
        summary: `Preview mode completed: ${command}`,
        steps: 1,
        providerId: 'mock',
        modelId: 'mock-vision-tools-v1',
        driverMode: 'Mock',
        verdict: 'Done (Mock)',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      };
      tasks.unshift(summary);
      listeners.forEach((fn) => fn({ phase: 'done', message: summary.summary }));
      return summary;
    },
    stopAgent: async () => {
      listeners.forEach((fn) => fn({ phase: 'aborted', message: 'Stopped.' }));
    },
    respondConfirmation: async () => undefined,
    getAttemptLogs: async () => [],
    getAuditLogs: async () => [],
    getRecentTasks: async () => [...tasks],
    getVoiceStatus: async () => ({
      activeEngine: 'typed',
      availableEngines: ['typed'],
      micAvailable: false,
      reason: 'Browser preview mode',
    }),
    transcribeAudio: async () => ({ text: '', providerId: 'mock', latencyMs: 1 }),
    toggleFloatingBar: async () => undefined,
    hideFloatingBar: async () => undefined,
    openDashboard: async () => undefined,
    onAgentStatus: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
