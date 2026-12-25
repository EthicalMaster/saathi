import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, Square, Volume2 } from 'lucide-react';
import type { SaathiApi } from '@shared/ipc';
import type { AppConfig } from '@shared/schemas';
import type { AudioSegmentDiagnostic, VoiceUsedInfo, WakeStatus } from '@shared/types';
import { VOICE_TEST_COMMANDS } from '@shared/voiceTestSet';

const PERSONAS = [
  { id: 'saathi-pro', label: 'Saathi Pro', desc: 'Calm, composed, confident (male)' },
  { id: 'saathi-warm', label: 'Saathi Warm', desc: 'Warm, approachable, natural (female)' },
  { id: 'saathi-crisp', label: 'Saathi Crisp', desc: 'Brisk, clear, concise' },
] as const;

const SAMPLES = {
  hi: 'नमस्ते, मैं साथी हूँ। आज मैं आपकी क्या मदद करूँ?',
  hinglish: 'Theek hai, main Saathi hoon. Bataiye aaj kya karna hai?',
  en: 'Good evening, I am Saathi. How can I help you today?',
} as const;

export function VoiceLab({
  api,
  config,
  wakeStatus,
  onConfigUpdate,
  onNotify,
}: {
  api: SaathiApi;
  config: AppConfig;
  wakeStatus: WakeStatus | null;
  onConfigUpdate: (cfg: AppConfig) => void;
  onNotify: (msg: string) => void;
}): JSX.Element {
  const [micLevel, setMicLevel] = useState(0);
  const [listening, setListening] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [diagnostics, setDiagnostics] = useState<AudioSegmentDiagnostic[]>([]);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [lastSpoken, setLastSpoken] = useState<Partial<Record<'hi' | 'hinglish' | 'en', VoiceUsedInfo>>>({});
  const [testingLang, setTestingLang] = useState<string | null>(null);
  const [recordedIds, setRecordedIds] = useState<string[]>([]);
  const [recordingClipId, setRecordingClipId] = useState<string | null>(null);
  const clipRecRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    const unsubLvl = api.onVoiceAudioLevel((lvl, src) => {
      if (src === 'mic') setMicLevel(lvl);
    });
    const unsubUsed = api.onVoiceUsed((info) => {
      setLastSpoken((prev) => ({ ...prev, [info.lang]: info }));
    });
    void api.getVoiceDiagnostics().then(setDiagnostics);
    void api.listVoiceTestClips().then(setRecordedIds);
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
      void navigator.mediaDevices
        .enumerateDevices()
        .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput')))
        .catch(() => setDevices([]));
    }
    return () => {
      unsubLvl();
      unsubUsed();
    };
  }, [api]);

  const setInteractionMode = (next: 'tap' | 'hold' | 'handsfree') => {
    const legacyMode = next === 'handsfree' ? 'auto' : 'ptt';
    void api
      .updateConfig({
        voice: { ...config.voice, interactionMode: next, mode: legacyMode },
      })
      .then(onConfigUpdate);
  };

  const handleToggleMic = async () => {
    if (config.voice.muted) {
      onNotify('Microphone is muted.');
      return;
    }
    const next = !listening;
    setListening(next);
    if (next) await api.startVoiceCapture(config.voice.interactionMode);
    else {
      await api.stopVoiceCapture();
      window.setTimeout(() => void api.getVoiceDiagnostics().then(setDiagnostics), 600);
    }
  };

  const handleToggleClipRecord = async (clipId: string) => {
    if (recordingClipId === clipId && clipRecRef.current) {
      clipRecRef.current.stop();
      setRecordingClipId(null);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      onNotify('Microphone unavailable.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      clipRecRef.current = rec;
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        void (async () => {
          const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let bin = '';
          for (let i = 0; i < bytes.length; i += 8192) {
            bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
          }
          const saved = await api.saveVoiceTestClip({
            id: clipId,
            audioBase64: btoa(bin),
            mimeType: blob.type || 'audio/webm',
          });
          setRecordedIds(saved.recordedIds);
          onNotify(`Saved ${clipId} (${saved.recordedIds.length}/30 local only).`);
        })();
      };
      setRecordingClipId(clipId);
      rec.start();
    } catch {
      onNotify('Microphone permission denied.');
    }
  };

  const handleAudition = async (lang: 'hi' | 'hinglish' | 'en') => {
    setTestingLang(lang);
    try {
      const res = await api.speakSample({
        text: SAMPLES[lang],
        lang,
        persona: config.voice.persona,
        ttsEngine: config.voice.ttsEngine,
      });
      setLastSpoken((prev) => ({ ...prev, [lang]: res.voiceUsed }));
      onNotify(
        res.ok
          ? `Spoken by ${res.voiceUsed.engine} (${res.voiceUsed.voice})`
          : 'Could not synthesize sample right now.',
      );
    } finally {
      setTestingLang(null);
    }
  };

  const handleMakeNatural = () => {
    void api
      .updateConfig({
        voice: {
          ...config.voice,
          persona: 'saathi-pro',
          ttsEngine: 'auto',
          ttsModel: 'gemini-3.8-flash-lite-tts',
        },
      })
      .then((next) => {
        onConfigUpdate(next);
        onNotify('Auto-selected Gemini 3.8 Flash Lite TTS with Indian voice fallback.');
      });
  };

  return (
    <section className="page-stack">
      <div className="card stack">
        <div className="card-header">
          <div>
            <h3>Voice</h3>
            <p className="muted">
              Mode: <strong>{config.voice.interactionMode === 'handsfree' ? 'Hands-free' : config.voice.interactionMode === 'hold' ? 'Hold' : 'Tap'}</strong> · Persona:{' '}
              <strong>{PERSONAS.find((p) => p.id === config.voice.persona)?.label ?? 'Saathi Pro'}</strong>
              {wakeStatus?.activeEngine !== 'vosk' ? ' · Hands-free wake model optional' : ''}
            </p>
          </div>
          <button type="button" className="btn-primary" onClick={handleMakeNatural}>
            <Sparkles size={14} /> Make it sound natural
          </button>
        </div>

        <div className="row-between">
          <div className="segmented" role="group" aria-label="Voice mode">
            {(
              [
                ['tap', 'Tap'],
                ['hold', 'Hold'],
                ['handsfree', 'Hands-free'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={config.voice.interactionMode === id ? 'active' : ''}
                onClick={() => setInteractionMode(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="btn-group">
            <button
              type="button"
              className={listening ? 'btn-primary' : 'btn-secondary'}
              onClick={() => void handleToggleMic()}
            >
              {config.voice.muted ? <MicOff size={14} /> : <Mic size={14} />}
              {listening ? 'Stop mic' : 'Test mic'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                void api
                  .updateConfig({ voice: { ...config.voice, muted: !config.voice.muted } })
                  .then(onConfigUpdate);
              }}
            >
              {config.voice.muted ? 'Unmute' : 'Mute'}
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                setListening(false);
                void api.stopVoice();
              }}
            >
              <Square size={12} /> Stop
            </button>
          </div>
        </div>

        <div className="mic-meter" aria-label="Microphone level">
          <div className="mic-meter-fill" style={{ width: `${Math.round(micLevel * 100)}%` }} />
        </div>

        <div className="field-row">
          <label htmlFor="persona-select">Persona</label>
          <select
            id="persona-select"
            value={config.voice.persona}
            onChange={(e) => {
              void api
                .updateConfig({
                  voice: {
                    ...config.voice,
                    persona: e.target.value as AppConfig['voice']['persona'],
                  },
                })
                .then(onConfigUpdate);
            }}
          >
            {PERSONAS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} — {p.desc}
              </option>
            ))}
          </select>
        </div>

        <div className="voice-sample-grid">
          {(['hi', 'hinglish', 'en'] as const).map((lang) => {
            const used = lastSpoken[lang];
            return (
              <div key={lang} className="card-subtle stack">
                <div className="row-between">
                  <strong>{lang === 'hi' ? 'Hindi' : lang === 'hinglish' ? 'Hinglish' : 'English'}</strong>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={testingLang !== null}
                    onClick={() => void handleAudition(lang)}
                  >
                    <Volume2 size={14} /> {testingLang === lang ? 'Playing…' : 'Hear'}
                  </button>
                </div>
                <p className="muted small">&ldquo;{SAMPLES[lang]}&rdquo;</p>
                {used && (
                  <p className="muted small">
                    Spoken by: <strong>{used.engine}</strong> / {used.voice}
                    {used.latencyMs ? ` · ${used.latencyMs}ms` : ''}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="row-between">
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              const next = !showDetails;
              setShowDetails(next);
              if (next) void api.getVoiceDiagnostics().then(setDiagnostics);
            }}
          >
            {showDetails ? 'Hide details' : 'Show details — Why didn’t it respond?'}
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              void api.calibrateMic().then((r) => onNotify(r.advice));
            }}
          >
            Calibrate noise (3s)
          </button>
        </div>

        {showDetails && (
          <div className="stack card-subtle">
            <div className="field-row">
              <label htmlFor="continuous-conv-select">Auto-reopen mic after reply</label>
              <select
                id="continuous-conv-select"
                value={config.voice.continuousConversation ? 'on' : 'off'}
                onChange={(e) => {
                  void api
                    .updateConfig({
                      voice: { ...config.voice, continuousConversation: e.target.value === 'on' },
                    })
                    .then(onConfigUpdate);
                }}
              >
                <option value="on">On (until &ldquo;bas&rdquo; or idle timeout)</option>
                <option value="off">Off (manual tap each turn)</option>
              </select>
            </div>
            <div className="field-row">
              <label htmlFor="autosleep-input">Auto-sleep idle timeout (sec)</label>
              <input
                id="autosleep-input"
                type="number"
                min={15}
                max={900}
                value={config.voice.autoSleepSec}
                onChange={(e) => {
                  const sec = Math.max(15, Math.min(900, Number(e.target.value) || 120));
                  void api
                    .updateConfig({ voice: { ...config.voice, autoSleepSec: sec } })
                    .then(onConfigUpdate);
                }}
              />
            </div>
            <div className="field-row">
              <label htmlFor="tts-engine-select">Speech engine</label>
              <select
                id="tts-engine-select"
                value={config.voice.ttsEngine}
                onChange={(e) => {
                  void api
                    .updateConfig({
                      voice: {
                        ...config.voice,
                        ttsEngine: e.target.value as AppConfig['voice']['ttsEngine'],
                      },
                    })
                    .then(onConfigUpdate);
                }}
              >
                <option value="auto">Auto (Gemini 3.8 TTS → Windows Indian voices)</option>
                <option value="gemini">Gemini TTS only</option>
                <option value="os">Windows Indian voices only (offline)</option>
              </select>
            </div>
            {devices.length > 0 && (
              <div className="field-row">
                <label htmlFor="mic-device-select">Input device</label>
                <select
                  id="mic-device-select"
                  value={config.voice.micDeviceId ?? ''}
                  onChange={(e) => {
                    void api
                      .updateConfig({
                        voice: { ...config.voice, micDeviceId: e.target.value || undefined },
                      })
                      .then(onConfigUpdate);
                  }}
                >
                  <option value="">System default</option>
                  {devices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <h4>Why didn&apos;t it respond? (last {diagnostics.length} segments)</h4>
            {diagnostics.length === 0 ? (
              <p className="muted small">
                No audio segments captured yet. Tap the orb or &ldquo;Test mic&rdquo; to inspect VAD, level, and STT results.
              </p>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Dur / RMS</th>
                    <th>Speech?</th>
                    <th>Text / Filter reason</th>
                  </tr>
                </thead>
                <tbody>
                  {diagnostics.map((d) => (
                    <tr key={d.id}>
                      <td>{new Date(d.timestamp).toLocaleTimeString()}</td>
                      <td>
                        {d.durationMs}ms / {d.rmsLevel.toFixed(3)}
                      </td>
                      <td>{d.speechDetected ? 'Yes' : 'No'}</td>
                      <td>{d.filteredReason || d.sttText || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <h4>My voice test set ({recordedIds.length}/30 recorded locally, gitignored)</h4>
            <p className="muted small">
              Read these 30 commands in your own voice so <code>npm run eval:voice</code> can benchmark STT accuracy on your mic.
            </p>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Command</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {VOICE_TEST_COMMANDS.map((c) => {
                    const done = recordedIds.includes(c.id);
                    const active = recordingClipId === c.id;
                    return (
                      <tr key={c.id}>
                        <td><code>{c.id}</code></td>
                        <td>{c.text}</td>
                        <td>
                          <button
                            type="button"
                            className={active ? 'btn-danger' : 'btn-secondary'}
                            onClick={() => void handleToggleClipRecord(c.id)}
                          >
                            {active ? 'Stop' : done ? 'Re-record' : 'Record'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
