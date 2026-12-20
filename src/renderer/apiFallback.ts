import type { SaathiApi, SecretStatusMap } from '@shared/ipc';
import type { AppConfig } from '@shared/schemas';
import type { AgentStatusEvent, TaskSummary } from '@shared/types';
import defaultConfig from '../../config/providers.default.json';

export function createBrowserFallbackApi(): SaathiApi {
  let config = defaultConfig as AppConfig;
  const listeners = new Set<(evt: AgentStatusEvent) => void>();
  const tasks: TaskSummary[] = [];
  const secrets: SecretStatusMap = {
    groq: { configured: false, masked: '' },
    gemini: { configured: false, masked: '' },
    openrouter: { configured: false, masked: '' },
    'openai-compat': { configured: false, masked: '' },
    ollama: { configured: true, masked: 'local' },
    mock: { configured: true, masked: 'built-in' },
  };

  return {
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
    refreshModels: async () => [],
    listModels: async () => [
      {
        id: 'mock-vision-tools-v1',
        providerId: 'mock',
        name: 'Mock Vision + Tools',
        capabilities: ['text', 'vision', 'tools', 'json'],
        source: 'seed',
      },
    ],
    addCustomModel: async (m) => [m],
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
    transcribeAudio: async () => ({ text: '', providerId: 'mock' }),
    toggleFloatingBar: async () => undefined,
    hideFloatingBar: async () => undefined,
    openDashboard: async () => undefined,
    onAgentStatus: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
