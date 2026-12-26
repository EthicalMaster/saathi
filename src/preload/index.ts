import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type ZypApi } from '../shared/ipc';
import type { AppConfig } from '../shared/schemas';
import type {
  AgentStatusEvent,
  AudioSegmentDiagnostic,
  ProactiveRemarkView,
  ProviderRefreshProgressEvent,
  VoiceUsedInfo,
} from '../shared/types';

const api: ZypApi = {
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
  listAgents: () => ipcRenderer.invoke(IPC_CHANNELS.AGENTS_LIST),
  listCapabilities: () => ipcRenderer.invoke(IPC_CHANNELS.CAPABILITIES_LIST),
  toggleCapability: (name, enabled) => ipcRenderer.invoke(IPC_CHANNELS.CAPABILITIES_TOGGLE, name, enabled),
  getQuotaSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.QUOTA_GET),
  getSpendSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.SPEND_GET),
  getLatencyStats: () => ipcRenderer.invoke(IPC_CHANNELS.LATENCY_STATS_GET),
  onConfigUpdated: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: AppConfig) => {
      cb(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.CONFIG_UPDATED, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.CONFIG_UPDATED, listener);
    };
  },
  getMemoryTiers: () => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_TIERS_GET),
  addMemoryFact: (key, value) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_TIERS_ADD_FACT, key, value),
  forgetMemoryFact: (needle) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_TIERS_FORGET_FACT, needle),
  forgetAllMemoryTiers: () => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_TIERS_FORGET_ALL),
  exportMemoryTiers: () => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_TIERS_EXPORT),
  createOfficeTable: (req) => ipcRenderer.invoke(IPC_CHANNELS.OFFICE_CREATE_TABLE, req),
  createWriterDraft: (req) => ipcRenderer.invoke(IPC_CHANNELS.WRITER_DRAFT, req),
  listRoutines: () => ipcRenderer.invoke(IPC_CHANNELS.ROUTINES_LIST),
  saveRoutine: (name, triggerPhrase, goal, commands) =>
    ipcRenderer.invoke(IPC_CHANNELS.ROUTINES_SAVE, name, triggerPhrase, goal, commands),
  deleteRoutine: (id) => ipcRenderer.invoke(IPC_CHANNELS.ROUTINES_DELETE, id),
  runRoutine: (id) => ipcRenderer.invoke(IPC_CHANNELS.ROUTINES_RUN, id),
  getWorkspaces: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACES_GET),
  setWorkspaces: (folders) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACES_SET, folders),
  getMemoryState: () => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_STATE),
  setMemoryEnabled: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_SET_ENABLED, enabled),
  searchMemory: (query) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_SEARCH, query),
  deleteAllMemory: () => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_DELETE_ALL),
  getAttemptLogs: () => ipcRenderer.invoke(IPC_CHANNELS.LOGS_GET),
  getAuditLogs: () => ipcRenderer.invoke(IPC_CHANNELS.AUDIT_GET),
  getRecentTasks: () => ipcRenderer.invoke(IPC_CHANNELS.TASKS_GET),
  getTaskJournals: () => ipcRenderer.invoke(IPC_CHANNELS.TASKS_JOURNALS_GET),
  resumeTaskJournal: (id) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_RESUME, id),
  getSikhaoStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SIKHAO_STATUS),
  startSikhao: () => ipcRenderer.invoke(IPC_CHANNELS.SIKHAO_START),
  stopSikhao: (goal, triggerPhrase) => ipcRenderer.invoke(IPC_CHANNELS.SIKHAO_STOP, goal, triggerPhrase),
  runResearch: (req) => ipcRenderer.invoke(IPC_CHANNELS.RESEARCH_RUN, req),
  analyzeGovPage: (url, html) => ipcRenderer.invoke(IPC_CHANNELS.NAVIGATOR_ANALYZE, url, html),
  runCoderTask: (req) => ipcRenderer.invoke(IPC_CHANNELS.CODER_RUN, req),
  revertCoderCheckpoint: (workspaceDir, checkpointRef) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODER_REVERT, workspaceDir, checkpointRef),
  getBrowserStatus: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_STATUS),
  getVoiceStatus: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_STATUS),
  transcribeAudio: (audioBase64, mimeType) =>
    ipcRenderer.invoke(IPC_CHANNELS.VOICE_TRANSCRIBE, audioBase64, mimeType),
  runDictation: (audioBase64, mimeType, style) =>
    ipcRenderer.invoke(IPC_CHANNELS.VOICE_DICTATE, audioBase64, mimeType, style),
  stopVoice: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_STOP),
  startVoiceCapture: (mode) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_START_CAPTURE, mode),
  stopVoiceCapture: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_STOP_CAPTURE),
  onVoiceAudioLevel: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, level: number, source: 'mic' | 'tts') => {
      cb(level, source);
    };
    ipcRenderer.on(IPC_CHANNELS.VOICE_AUDIO_LEVEL, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.VOICE_AUDIO_LEVEL, listener);
    };
  },
  getVoiceDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_DIAGNOSTICS_GET),
  calibrateMic: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_CALIBRATE_MIC),
  speakSample: (req) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_SPEAK_SAMPLE, req),
  submitAudioSegment: (req) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_AUDIO_SUBMIT, req),
  transcribePartialAudio: (req) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_PARTIAL_TRANSCRIBE, req),
  onVoicePartialText: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { text: string; isFinal: boolean; sessionId?: number },
    ) => {
      cb(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.VOICE_PARTIAL_TEXT, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.VOICE_PARTIAL_TEXT, listener);
    };
  },
  reportAudioPlaybackDone: (requestId, rms) => {
    ipcRenderer.send(IPC_CHANNELS.VOICE_AUDIO_PLAYBACK_DONE, requestId, rms);
  },
  onPlayAudio: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      req: { requestId: string; wavBase64: string; meta: VoiceUsedInfo },
    ) => {
      cb(req);
    };
    ipcRenderer.on(IPC_CHANNELS.VOICE_PLAY_AUDIO, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.VOICE_PLAY_AUDIO, listener);
    };
  },
  onCaptureControl: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      action: 'start' | 'stop' | 'cancel' | 'calibrate' | 'chime',
      mode?: string,
    ) => {
      cb(action, mode);
    };
    ipcRenderer.on(IPC_CHANNELS.VOICE_START_CAPTURE, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.VOICE_START_CAPTURE, listener);
    };
  },
  emitAudioLevel: (level, source) => {
    ipcRenderer.send(IPC_CHANNELS.VOICE_AUDIO_LEVEL, level, source);
  },
  notifyVoiceProcessing: () => {
    ipcRenderer.send(IPC_CHANNELS.VOICE_CAPTURE_PROCESSING);
  },
  recordAudioSegmentDiagnostic: (seg: Omit<AudioSegmentDiagnostic, 'id' | 'timestamp'>) => {
    ipcRenderer.send(IPC_CHANNELS.VOICE_SEGMENT_RECORD, seg);
  },
  onVoiceUsed: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, info: VoiceUsedInfo) => {
      cb(info);
    };
    ipcRenderer.on(IPC_CHANNELS.VOICE_USED_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.VOICE_USED_EVENT, listener);
    };
  },
  saveVoiceTestClip: (req) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_TESTSET_SAVE, req),
  listVoiceTestClips: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_TESTSET_LIST),
  startLiveSession: () => ipcRenderer.invoke(IPC_CHANNELS.LIVE_START),
  stopLiveSession: () => ipcRenderer.invoke(IPC_CHANNELS.LIVE_STOP),
  sendLiveAudioChunk: (base64Pcm16k) => {
    ipcRenderer.send(IPC_CHANNELS.LIVE_AUDIO_IN, base64Pcm16k);
  },
  sendLiveSpeechEnd: () => {
    ipcRenderer.send(IPC_CHANNELS.LIVE_SPEECH_END);
  },
  sendLiveText: (text) => ipcRenderer.invoke(IPC_CHANNELS.LIVE_TEXT_SEND, text),
  onLiveAudioOut: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, base64Pcm24k: string) => {
      cb(base64Pcm24k);
    };
    ipcRenderer.on(IPC_CHANNELS.LIVE_AUDIO_OUT, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.LIVE_AUDIO_OUT, listener);
    };
  },
  onLiveInterrupt: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, reason: string) => {
      cb(reason);
    };
    ipcRenderer.on(IPC_CHANNELS.LIVE_INTERRUPT, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.LIVE_INTERRUPT, listener);
    };
  },
  onLiveStatus: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      status: { state: string; model: string; detail?: string },
    ) => {
      cb(status);
    };
    ipcRenderer.on(IPC_CHANNELS.LIVE_STATUS, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.LIVE_STATUS, listener);
    };
  },
  onLiveTranscript: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { role: 'user' | 'assistant'; text: string; isFinal: boolean },
    ) => {
      cb(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.LIVE_TRANSCRIPT, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.LIVE_TRANSCRIPT, listener);
    };
  },
  recordTaskFeedback: (req) => ipcRenderer.invoke(IPC_CHANNELS.FEEDBACK_RECORD, req),
  getLearningSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.LEARNING_GET),
  updateHabit: (req) => ipcRenderer.invoke(IPC_CHANNELS.LEARNING_HABIT_UPDATE, req),
  deleteHabit: (id) => ipcRenderer.invoke(IPC_CHANNELS.LEARNING_HABIT_DELETE, id),
  resetLearning: () => ipcRenderer.invoke(IPC_CHANNELS.LEARNING_RESET),
  getAwarenessStatus: () => ipcRenderer.invoke(IPC_CHANNELS.AWARENESS_GET),
  setAwarenessEnabled: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.AWARENESS_SET_ENABLED, enabled),
  clearAwarenessSentLog: () => ipcRenderer.invoke(IPC_CHANNELS.AWARENESS_CLEAR_SENT),
  cancelWatcher: (id) => ipcRenderer.invoke(IPC_CHANNELS.WATCHER_CANCEL, id),
  snoozeProactive: () => ipcRenderer.invoke(IPC_CHANNELS.PROACTIVE_SNOOZE),
  onProactiveRemark: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, remark: ProactiveRemarkView) => {
      cb(remark);
    };
    ipcRenderer.on(IPC_CHANNELS.PROACTIVE_REMARK, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.PROACTIVE_REMARK, listener);
    };
  },
  toggleFloatingBar: () => ipcRenderer.invoke(IPC_CHANNELS.FLOATING_TOGGLE),
  showFloatingBar: () => ipcRenderer.invoke(IPC_CHANNELS.FLOATING_SHOW),
  hideFloatingBar: () => ipcRenderer.invoke(IPC_CHANNELS.FLOATING_HIDE),
  openDashboard: () => ipcRenderer.invoke(IPC_CHANNELS.DASHBOARD_OPEN),
  moveWidgetBy: (dx, dy) => ipcRenderer.invoke(IPC_CHANNELS.WIDGET_MOVE_BY, dx, dy),
  moveWidgetTo: (x, y) => ipcRenderer.invoke(IPC_CHANNELS.WIDGET_MOVE_TO, x, y),
  snapWidget: () => ipcRenderer.invoke(IPC_CHANNELS.WIDGET_SNAP),
  setWidgetExpanded: (expanded) => ipcRenderer.invoke(IPC_CHANNELS.WIDGET_SET_EXPANDED, expanded),
  setWidgetDrawer: (open) => ipcRenderer.invoke(IPC_CHANNELS.WIDGET_SET_DRAWER, open),
  onWidgetExpandedSync: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: boolean) => {
      cb(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.WIDGET_EXPANDED_SYNC, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.WIDGET_EXPANDED_SYNC, listener);
    };
  },
  showWidgetMenu: () => ipcRenderer.invoke(IPC_CHANNELS.WIDGET_SHOW_MENU),
  debugGetWidgetState: () => ipcRenderer.invoke(IPC_CHANNELS.DEBUG_WIDGET_STATE),
  debugGetEvents: () => ipcRenderer.invoke(IPC_CHANNELS.DEBUG_EVENTS_GET),
  debugRecordEvent: (name, detail) => {
    ipcRenderer.send(IPC_CHANNELS.DEBUG_RECORD_EVENT, name, detail);
  },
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

contextBridge.exposeInMainWorld('zyp', api);
