import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type SaathiApi } from '../shared/ipc';
import type { AgentStatusEvent, ProviderRefreshProgressEvent } from '../shared/types';

const api: SaathiApi = {
  ping: () => ipcRenderer.invoke(IPC_CHANNELS.APP_PING),
  runSelfCheck: () => ipcRenderer.invoke(IPC_CHANNELS.APP_SELF_CHECK),
  getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_GET),
  updateConfig: (patch) => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_UPDATE, patch),
  exportConfig: () => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_EXPORT),
  importConfig: (json) => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_IMPORT, json),
  setSecret: (providerId, key) => ipcRenderer.invoke(IPC_CHANNELS.SECRET_SET, providerId, key),
  getSecretStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SECRET_STATUS),
  clearSecret: (providerId) => ipcRenderer.invoke(IPC_CHANNELS.SECRET_CLEAR, providerId),
  checkProviderHealth: (providerId) => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_HEALTH, providerId),
  refreshModels: (providerId) => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_REFRESH_MODELS, providerId),
  onRefreshProgress: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: ProviderRefreshProgressEvent) => {
      cb(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.PROVIDER_REFRESH_PROGRESS, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.PROVIDER_REFRESH_PROGRESS, listener);
    };
  },
  listModels: () => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_LIST_MODELS),
  addCustomModel: (model) => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_ADD_CUSTOM_MODEL, model),
  probeModels: () => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_PROBE),
  autoConfigureChains: () => ipcRenderer.invoke(IPC_CHANNELS.CHAIN_AUTO_CONFIGURE),
  copyDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.DIAGNOSTICS_COPY),
  updateChain: (key, entries) => ipcRenderer.invoke(IPC_CHANNELS.CHAIN_UPDATE, key, entries),
  runCommand: (command) => ipcRenderer.invoke(IPC_CHANNELS.AGENT_RUN, command),
  stopAgent: () => ipcRenderer.invoke(IPC_CHANNELS.AGENT_STOP),
  respondConfirmation: (id, approved) => ipcRenderer.invoke(IPC_CHANNELS.AGENT_CONFIRM, id, approved),
  getAttemptLogs: () => ipcRenderer.invoke(IPC_CHANNELS.LOGS_GET),
  getAuditLogs: () => ipcRenderer.invoke(IPC_CHANNELS.AUDIT_GET),
  getRecentTasks: () => ipcRenderer.invoke(IPC_CHANNELS.TASKS_GET),
  getVoiceStatus: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_STATUS),
  transcribeAudio: (audioBase64, mimeType) =>
    ipcRenderer.invoke(IPC_CHANNELS.VOICE_TRANSCRIBE, audioBase64, mimeType),
  toggleFloatingBar: () => ipcRenderer.invoke(IPC_CHANNELS.FLOATING_TOGGLE),
  hideFloatingBar: () => ipcRenderer.invoke(IPC_CHANNELS.FLOATING_HIDE),
  openDashboard: () => ipcRenderer.invoke(IPC_CHANNELS.DASHBOARD_OPEN),
  onAgentStatus: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: AgentStatusEvent) => {
      cb(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.AGENT_STATUS, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.AGENT_STATUS, listener);
    };
  },
};

contextBridge.exposeInMainWorld('saathi', api);
