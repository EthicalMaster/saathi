import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, Square, Volume2 } from 'lucide-react';
import type { SaathiApi } from '@shared/ipc';
import type { AppConfig } from '@shared/schemas';
import type { WakeStatus } from '@shared/types';

export type MicVisualState =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'muted'
  | 'unavailable';

interface VoiceOption {
  name: string;
  lang: string;
  isNatural: boolean;
}

const SAMPLE_PHRASES = {
  hi: 'नमस्ते, मैं साथी हूँ। आज मैं आपकी क्या मदद करूँ?',
  hinglish: 'Theek hai, main Saathi hoon. Bataiye aaj kya karna hai?',
  en: 'Hello, I am Saathi. How can I help you today?',
} as const;

function pickBestVoice(lang: 'hi' | 'en' | 'hinglish', voices: VoiceOption[]): {
  voice: VoiceOption | null;
  usedIndian: boolean;
  hint?: string;
} {
  const rank = (v: VoiceOption, target: 'hi-IN' | 'en-IN'): number => {
    const l = v.lang.toLowerCase();
    const isNeural = v.isNatural ? 20 : 0;
    if (l === target.toLowerCase()) return 100 + isNeural;
    if (l.startsWith('hi-in') || l.startsWith('en-in')) return 75 + isNeural;
    if (l.startsWith('hi')) return 50 + isNeural;
    if (l.startsWith('en-gb') || l.startsWith('en-us')) return 5 + isNeural;
    return 1;
  };
  const preferred = lang === 'hi' ? 'hi-IN' : 'en-IN';
  const sorted = [...voices].sort((a, b) => rank(b, preferred) - rank(a, preferred));
  const top = sorted[0] ?? null;
  const usedIndian = Boolean(top && (top.lang.toLowerCase().includes('in') || top.lang.toLowerCase().startsWith('hi')));
  return {
    voice: top,
    usedIndian,
    hint: usedIndian
      ? undefined
      : 'No Indian (hi-IN / en-IN) voice installed yet. Open Windows Settings -> Time & language -> Speech -> Add voices -> English (India) / Hindi.',
  };
}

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
  const [micState, setMicState] = useState<MicVisualState>(config.voice.muted ? 'muted' : 'idle');
  const [level, setLevel] = useState(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [micResult, setMicResult] = useState('');
  const [selectedLangVoices, setSelectedLangVoices] = useState<Record<'hi' | 'hinglish' | 'en', string>>({
    hi: '',
    hinglish: '',
    en: '',
  });
  const [pitch, setPitch] = useState(1.0);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    if (config.voice.muted) setMicState('muted');
    else if (micState === 'muted') setMicState('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.voice.muted]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      setMicState('unavailable');
      return;
    }
    void navigator.mediaDevices
      .enumerateDevices()
      .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput')))
      .catch(() => setDevices([]));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const load = () => {
      const list = window.speechSynthesis.getVoices().map((v) => ({
        name: v.name,
        lang: v.lang,
        isNatural: /natural|neural|online/i.test(v.name),
      }));
      setVoices(list);
      setSelectedLangVoices((prev) => ({
        hi: prev.hi || pickBestVoice('hi', list).voice?.name || '',
        hinglish: prev.hinglish || pickBestVoice('hinglish', list).voice?.name || '',
        en: prev.en || pickBestVoice('en', list).voice?.name || '',
      }));
    };
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', load);
    };
  }, []);

  const stopCapture = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void audioCtxRef.current?.close();
    audioCtxRef.current = null;
    setLevel(0);
  };

  useEffect(() => () => stopCapture(), []);

  const startMicCapture = async (durationMs?: number) => {
    if (config.voice.muted) {
      onNotify('Microphone is muted. Unmute first to talk.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicState('unavailable');
      setMicResult('Microphone is unavailable on this device. You can keep typing anytime.');
      return;
    }
    try {
      setMicState('listening');
      setMicResult('Listening… speak clearly in Hindi, English, or Hinglish.');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true,
      });
      streamRef.current = stream;

      if (typeof AudioContext !== 'undefined') {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        const src = ctx.createMediaStreamSource(stream);
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / Math.max(1, data.length);
          setLevel(Math.min(1, avg / 90));
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        void (async () => {
          setMicState('processing');
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const buf = new Uint8Array(await blob.arrayBuffer());
          let bin = '';
          for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i] ?? 0);
          const res = await api.transcribeAudio(btoa(bin), blob.type || 'audio/webm');
          setMicResult(
            res.text
              ? `Heard (${res.language ?? 'auto'}, ${res.latencyMs ?? 0}ms): "${res.text}"`
              : 'Didn’t catch speech — try moving closer to the mic.',
          );
          setMicState('idle');
        })();
      };
      recorder.start();
      if (durationMs) {
        window.setTimeout(() => stopCapture(), durationMs);
      }
    } catch {
      setMicState('unavailable');
      setMicResult('Mic permission was blocked or no microphone found. Check Windows Privacy settings.');
    }
  };

  const handleToggleMic = () => {
    if (micState === 'listening') {
      stopCapture();
    } else if (micState === 'idle') {
      void startMicCapture();
    }
  };

  const handleAudition = (lang: 'hi' | 'hinglish' | 'en') => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onNotify('Browser speech synthesis unavailable.');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(SAMPLE_PHRASES[lang]);
    utter.rate = config.voice.ttsRate;
    utter.pitch = pitch;
    const chosenName = selectedLangVoices[lang];
    const matched = window.speechSynthesis.getVoices().find((v) => v.name === chosenName);
    if (matched) utter.voice = matched;
    utter.lang = matched?.lang ?? (lang === 'hi' ? 'hi-IN' : 'en-IN');
    utter.onstart = () => setMicState('speaking');
    utter.onend = () => setMicState(config.voice.muted ? 'muted' : 'idle');
    utter.onerror = () => setMicState(config.voice.muted ? 'muted' : 'idle');
    window.speechSynthesis.speak(utter);
  };

  const handleAutoPickNatural = () => {
    const hi = pickBestVoice('hi', voices);
    const hinglish = pickBestVoice('hinglish', voices);
    const en = pickBestVoice('en', voices);
    setSelectedLangVoices({
      hi: hi.voice?.name ?? '',
      hinglish: hinglish.voice?.name ?? '',
      en: en.voice?.name ?? '',
    });
    if (hinglish.voice?.name) {
      void api
        .updateConfig({ voice: { ...config.voice, ttsVoiceName: hinglish.voice.name } })
        .then(onConfigUpdate);
    }
    onNotify(
      hinglish.usedIndian
        ? `Picked Indian voice: ${hinglish.voice?.name}`
        : 'No Indian voice found — see the Windows Speech hint below.',
    );
  };

  const indianCheck = pickBestVoice('hinglish', voices);

  return (
    <section className="page-stack">
      <div className="card">
        <div className="card-header">
          <div>
            <h3>Microphone &amp; Voice Controls</h3>
            <p className="muted">
              Active wake engine: <strong>{wakeStatus?.activeEngine ?? 'typed'}</strong>
              {wakeStatus?.reason ? ` — ${wakeStatus.reason}` : ''}
            </p>
          </div>
          <span className={`badge badge-${micState === 'listening' ? 'completed' : micState === 'unavailable' ? 'paused_quota' : 'normal'}`}>
            State: {micState}
          </span>
        </div>

        <div className="mic-hero">
          <button
            type="button"
            className={`mic-orb-btn mic-state-${micState}`}
            style={{ ['--mic-level' as string]: `${Math.round(level * 22)}px` }}
            aria-label={`Microphone (${micState}). Click to ${micState === 'listening' ? 'stop' : 'listen'}.`}
            onClick={handleToggleMic}
          >
            <span className="mic-level-ring" aria-hidden="true" />
            {micState === 'muted' || micState === 'unavailable' ? (
              <MicOff size={32} />
            ) : (
              <Mic size={32} />
            )}
          </button>
          <div className="mic-hero-info">
            <div className="btn-group">
              <button
                type="button"
                className="btn-secondary"
                disabled={micState === 'listening' || micState === 'processing'}
                onClick={() => void startMicCapture(3000)}
              >
                Test 3s Waveform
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
                {config.voice.muted ? 'Unmute Mic' : 'Mute Mic'}
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  stopCapture();
                  window.speechSynthesis?.cancel();
                  void api.stopVoice();
                  setMicState(config.voice.muted ? 'muted' : 'idle');
                  onNotify('Stopped voice, TTS, and active task.');
                }}
              >
                <Square size={14} /> Stop
              </button>
            </div>
            <p className="muted small">
              {micResult || 'Tap the orb to listen (say "ruko" / "stop" / "chup" anytime to interrupt).'}
            </p>
            {devices.length > 0 && (
              <label className="small muted">
                Input device:{' '}
                <select
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  aria-label="Microphone device"
                >
                  <option value="">System default</option>
                  {devices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        <label className="field-row">
          <span>Voice mode</span>
          <select
            value={config.voice.mode}
            onChange={(e) => {
              void api
                .updateConfig({
                  voice: { ...config.voice, mode: e.target.value as AppConfig['voice']['mode'] },
                })
                .then(onConfigUpdate);
            }}
          >
            <option value="ptt">Push-to-talk ({config.hotkeys.pushToTalk})</option>
            <option value="wake">Wake word (&ldquo;Hey Saathi&rdquo;)</option>
            <option value="auto">Auto (continuous w/ echo gate &amp; hallucination filter)</option>
          </select>
        </label>
        <label className="field-row">
          <span>Preferred language</span>
          <select
            value={config.voice.preferredLanguage}
            onChange={(e) => {
              void api
                .updateConfig({
                  voice: {
                    ...config.voice,
                    preferredLanguage: e.target.value as AppConfig['voice']['preferredLanguage'],
                  },
                })
                .then(onConfigUpdate);
            }}
          >
            <option value="auto">Auto (Hindi / English / Hinglish)</option>
            <option value="hinglish">Hinglish (Roman)</option>
            <option value="hi">Hindi (Devanagari)</option>
            <option value="en">English (India default)</option>
          </select>
        </label>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3>Voice Lab (Natural Indian Voices)</h3>
            <p className="muted small">
              Never silently defaults to British voices. Prefers Gemini TTS / neural hi-IN &amp; en-IN voices.
            </p>
          </div>
          <button type="button" className="btn-primary" onClick={handleAutoPickNatural}>
            <Sparkles size={15} /> Make it sound natural
          </button>
        </div>

        {!indianCheck.usedIndian && indianCheck.hint && (
          <div className="calm-banner" role="note">
            <span>{indianCheck.hint}</span>
          </div>
        )}

        <div className="voice-lab-grid">
          {(['hi', 'hinglish', 'en'] as const).map((lang) => (
            <div key={lang} className="card-subtle stack">
              <div className="row-between">
                <strong>
                  {lang === 'hi' ? 'Hindi' : lang === 'hinglish' ? 'Hinglish' : 'English'}
                </strong>
                <button type="button" className="btn-secondary" onClick={() => handleAudition(lang)}>
                  <Volume2 size={14} /> Audition
                </button>
              </div>
              <p className="muted small">&ldquo;{SAMPLE_PHRASES[lang]}&rdquo;</p>
              <select
                value={selectedLangVoices[lang]}
                aria-label={`Voice for ${lang}`}
                onChange={(e) => {
                  const name = e.target.value;
                  setSelectedLangVoices((prev) => ({ ...prev, [lang]: name }));
                  if (lang === 'hinglish') {
                    void api
                      .updateConfig({ voice: { ...config.voice, ttsVoiceName: name } })
                      .then(onConfigUpdate);
                  }
                }}
              >
                <option value="">Auto (best Indian voice)</option>
                {voices.map((v) => (
                  <option key={`${v.name}-${v.lang}`} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <label className="field-row">
          <span>Speech speed ({config.voice.ttsRate.toFixed(1)}x)</span>
          <input
            type="range"
            min={0.6}
            max={1.8}
            step={0.1}
            value={config.voice.ttsRate}
            onChange={(e) => {
              void api
                .updateConfig({ voice: { ...config.voice, ttsRate: Number(e.target.value) } })
                .then(onConfigUpdate);
            }}
          />
        </label>
        <label className="field-row">
          <span>Speech pitch ({pitch.toFixed(1)})</span>
          <input
            type="range"
            min={0.7}
            max={1.4}
            step={0.1}
            value={pitch}
            onChange={(e) => setPitch(Number(e.target.value))}
          />
        </label>
        <label className="field-row">
          <span>Spoken replies (TTS, max 2 sentences)</span>
          <input
            type="checkbox"
            checked={config.voice.ttsEnabled}
            onChange={(e) => {
              void api
                .updateConfig({ voice: { ...config.voice, ttsEnabled: e.target.checked } })
                .then(onConfigUpdate);
            }}
          />
        </label>
      </div>
    </section>
  );
}
