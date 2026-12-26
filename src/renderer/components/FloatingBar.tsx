import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Mic,
  MicOff,
  Minimize2,
  Send,
  Square,
  X,
} from 'lucide-react';
import { BRAND } from '@shared/brand';
import type { ZypApi } from '@shared/ipc';
import type { AgentStatusEvent } from '@shared/types';

interface FloatingBarProps {
  api: ZypApi;
  status: AgentStatusEvent;
  onStatusChange: (evt: AgentStatusEvent) => void;
}

/**
 * Rebuilt floating widget (Phase 5 Stage 1):
 * - Collapsed orb: exact 48x48 DIP, SVG concentric audio-reactive rings
 * - Expanded bar: exact 380x56 DIP single row, explicit no-drag on every button
 * - Optional drawer: on-demand only (never clutters idle state)
 * - Dragging uses explicit screen pointer coords -> rAF-throttled `widget:moveTo(x,y)`
 *   so DPI scaling never drifts window size.
 */
export function FloatingBar({ api, status, onStatusChange }: FloatingBarProps): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [awarenessOn, setAwarenessOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [ttsLevel, setTtsLevel] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [transientTip, setTransientTip] = useState<string | null>(null);
  const [heardSpeech, setHeardSpeech] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const commandRef = useRef('');
  const voiceOwnedRef = useRef(false);
  const typeTimerRef = useRef<number | null>(null);
  const reduceMotionRef = useRef(false);
  const clearVoiceTimerRef = useRef<number | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const doneResetTimerRef = useRef<number | null>(null);
  const [showDoneBadge, setShowDoneBadge] = useState(false);

  useEffect(() => {
    commandRef.current = command;
  }, [command]);

  useEffect(() => {
    reduceMotionRef.current = reduceMotion;
  }, [reduceMotion]);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    offsetX: number;
    offsetY: number;
    rafId: number | null;
    nextX: number;
    nextY: number;
    holdTimer: number | null;
    holdTriggered: boolean;
  }>({
    active: false,
    moved: false,
    offsetX: 0,
    offsetY: 0,
    rafId: null,
    nextX: 0,
    nextY: 0,
    holdTimer: null,
    holdTriggered: false,
  });

  useEffect(() => {
    void api.getConfig().then((cfg) => {
      setMuted(cfg.voice.muted);
      setReduceMotion(cfg.reduceMotion);
      setAwarenessOn(Boolean(cfg.awareness?.enabled));
    });
    const unsubCfg = api.onConfigUpdated((cfg) => {
      setMuted(cfg.voice.muted);
      setReduceMotion(cfg.reduceMotion);
      setAwarenessOn(Boolean(cfg.awareness?.enabled));
    });
    const unsubExp = api.onWidgetExpandedSync((next) => {
      setExpanded(next);
      if (!next) setDrawerOpen(false);
    });
    const unsubLevel = api.onVoiceAudioLevel((lvl, source) => {
      if (source === 'mic') {
        setMicLevel(lvl);
        if (lvl > 0.08) setHeardSpeech(true);
      } else {
        setTtsLevel(lvl);
      }
    });
    const scrollInputToEnd = () => {
      const el = inputRef.current;
      if (el) el.scrollLeft = el.scrollWidth;
    };
    const clearTypeTimer = () => {
      if (typeTimerRef.current !== null) {
        window.clearInterval(typeTimerRef.current);
        typeTimerRef.current = null;
      }
    };
    const unsubPartial = api.onVoicePartialText(({ text, isFinal }) => {
      clearTypeTimer();
      if (clearVoiceTimerRef.current !== null) {
        window.clearTimeout(clearVoiceTimerRef.current);
        clearVoiceTimerRef.current = null;
      }
      if (!text) {
        if (isFinal && voiceOwnedRef.current) {
          voiceOwnedRef.current = false;
          setCommand('');
        }
        return;
      }
      voiceOwnedRef.current = true;
      setHeardSpeech(true);
      setVoiceHint(null);
      const current = commandRef.current;
      if (isFinal || reduceMotionRef.current || !text.startsWith(current) || text.length <= current.length) {
        setCommand(text);
        window.requestAnimationFrame(scrollInputToEnd);
        return;
      }
      // Smooth live typewriter catch-up as new spoken words arrive
      let idx = current.length;
      const step = Math.max(1, Math.ceil((text.length - idx) / 14));
      typeTimerRef.current = window.setInterval(() => {
        idx = Math.min(text.length, idx + step);
        setCommand(text.slice(0, idx));
        scrollInputToEnd();
        if (idx >= text.length) clearTypeTimer();
      }, 18);
    });
    const unsubLiveTx = api.onLiveTranscript(({ role, text, isFinal }) => {
      if (role === 'user') {
        clearTypeTimer();
        if (clearVoiceTimerRef.current !== null) {
          window.clearTimeout(clearVoiceTimerRef.current);
          clearVoiceTimerRef.current = null;
        }
        if (text) {
          voiceOwnedRef.current = true;
          setHeardSpeech(true);
          setVoiceHint(null);
          setCommand(text);
          window.requestAnimationFrame(scrollInputToEnd);
        }
        if (isFinal && voiceOwnedRef.current) {
          clearVoiceTimerRef.current = window.setTimeout(() => {
            if (voiceOwnedRef.current) {
              voiceOwnedRef.current = false;
              setCommand('');
            }
          }, 2200);
        }
      } else if (text) {
        setVoiceHint(text);
        if (isFinal) {
          if (clearVoiceTimerRef.current !== null) window.clearTimeout(clearVoiceTimerRef.current);
          clearVoiceTimerRef.current = window.setTimeout(() => setVoiceHint(null), 4500);
        }
      }
    });
    return () => {
      unsubCfg();
      unsubExp();
      unsubLevel();
      unsubPartial();
      unsubLiveTx();
      clearTypeTimer();
      if (clearVoiceTimerRef.current !== null) window.clearTimeout(clearVoiceTimerRef.current);
      if (clickTimerRef.current !== null) window.clearTimeout(clickTimerRef.current);
      if (doneResetTimerRef.current !== null) window.clearTimeout(doneResetTimerRef.current);
    };
  }, [api]);

  useEffect(() => {
    if (
      status.phase === 'done' ||
      status.phase === 'error' ||
      status.phase === 'aborted' ||
      status.phase === 'transcribing' ||
      status.phase === 'thinking' ||
      status.phase === 'observing' ||
      status.phase === 'acting' ||
      status.phase === 'verifying' ||
      status.phase === 'idle'
    ) {
      setListening(false);
    }
    if (status.phase === 'done') {
      setShowDoneBadge(true);
      if (doneResetTimerRef.current !== null) window.clearTimeout(doneResetTimerRef.current);
      doneResetTimerRef.current = window.setTimeout(() => {
        setShowDoneBadge(false);
      }, 1800);
      if (voiceOwnedRef.current) {
        if (clearVoiceTimerRef.current !== null) window.clearTimeout(clearVoiceTimerRef.current);
        clearVoiceTimerRef.current = window.setTimeout(() => {
          if (voiceOwnedRef.current) {
            voiceOwnedRef.current = false;
            setCommand('');
          }
        }, 1600);
      }
    } else if (status.phase !== 'idle') {
      setShowDoneBadge(false);
    }
    if (
      (status.phase === 'error' || (status.phase === 'idle' && status.message && !/^ready/i.test(status.message))) &&
      status.message
    ) {
      setVoiceHint(status.message);
      const hintTimer = window.setTimeout(() => setVoiceHint(null), 3500);
      setTransientTip(status.phase);
      const t = window.setTimeout(() => setTransientTip(null), 2500);
      return () => {
        window.clearTimeout(hintTimer);
        window.clearTimeout(t);
      };
    }
    if (status.phase === 'idle') return;
    setTransientTip(status.phase);
    const t = window.setTimeout(() => setTransientTip(null), 2500);
    return () => window.clearTimeout(t);
  }, [status.phase, status.message]);

  const setExp = async (next: boolean) => {
    setExpanded(next);
    if (!next) setDrawerOpen(false);
    api.debugRecordEvent(next ? 'widget:expand' : 'widget:minimize');
    await api.setWidgetExpanded(next);
  };

  const toggleListen = async (force?: boolean) => {
    const next = force ?? !listening;
    if (muted && next) {
      setVoiceHint('Mic muted — click mic icon to unmute');
      onStatusChange({ phase: 'idle', message: 'Mic muted' });
      return;
    }
    setListening(next);
    if (next) {
      if (typeTimerRef.current !== null) {
        window.clearInterval(typeTimerRef.current);
        typeTimerRef.current = null;
      }
      if (clearVoiceTimerRef.current !== null) {
        window.clearTimeout(clearVoiceTimerRef.current);
        clearVoiceTimerRef.current = null;
      }
      voiceOwnedRef.current = true;
      setCommand('');
      setHeardSpeech(false);
      setVoiceHint(null);
      api.debugRecordEvent('orb:tap', { action: 'start' });
      onStatusChange({ phase: 'listening', message: 'Listening...' });
      await api.startVoiceCapture('tap');
    } else {
      api.debugRecordEvent('orb:tap', { action: 'stop' });
      onStatusChange({ phase: 'transcribing', message: 'Processing...' });
      await api.stopVoiceCapture();
    }
  };

  const onOrbPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== undefined) return;
    const d = dragRef.current;
    d.active = true;
    d.moved = false;
    d.holdTriggered = false;
    d.offsetX = e.screenX - window.screenX;
    d.offsetY = e.screenY - window.screenY;
    d.holdTimer = window.setTimeout(() => {
      if (!d.moved && d.active) {
        d.holdTriggered = true;
        api.debugRecordEvent('orb:holdStart');
        void toggleListen(true);
      }
    }, 340);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const onOrbPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d.active) return;
    const tx = Math.round(e.screenX - d.offsetX);
    const ty = Math.round(e.screenY - d.offsetY);
    if (Math.abs(tx - window.screenX) > 4 || Math.abs(ty - window.screenY) > 4) {
      d.moved = true;
      if (d.holdTimer !== null) {
        window.clearTimeout(d.holdTimer);
        d.holdTimer = null;
      }
    }
    if (!d.moved) return;
    d.nextX = tx;
    d.nextY = ty;
    if (d.rafId === null) {
      d.rafId = requestAnimationFrame(() => {
        d.rafId = null;
        void api.moveWidgetTo(d.nextX, d.nextY);
      });
    }
  };

  const onOrbPointerUp = () => {
    const d = dragRef.current;
    if (!d.active) return;
    d.active = false;
    if (d.holdTimer !== null) {
      window.clearTimeout(d.holdTimer);
      d.holdTimer = null;
    }
    if (d.rafId !== null) {
      cancelAnimationFrame(d.rafId);
      d.rafId = null;
    }
    if (d.moved) {
      api.debugRecordEvent('widget:dragEnd');
      void api.snapWidget();
    } else if (d.holdTriggered) {
      api.debugRecordEvent('orb:holdEnd');
      void toggleListen(false);
    } else {
      // Delay single-tap slightly so double-click to expand never triggers an accidental mic toggle
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
        return;
      }
      clickTimerRef.current = window.setTimeout(() => {
        clickTimerRef.current = null;
        void toggleListen();
      }, 220);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = command.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    api.debugRecordEvent('widget:submit', { len: trimmed.length });
    try {
      onStatusChange({ phase: 'thinking', message: trimmed });
      const liveRes = await api.sendLiveText(trimmed);
      if (liveRes.mode === 'live') {
        setCommand('');
        return;
      }
      const res = await api.runCommand(trimmed);
      onStatusChange({
        phase: res.status === 'completed' ? 'done' : res.status === 'aborted' ? 'aborted' : 'error',
        message: res.summary,
      });
      setCommand('');
    } finally {
      setBusy(false);
    }
  };

  const handleMinimize = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await setExp(false);
  };

  const handleClose = async (e: React.MouseEvent) => {
    e.stopPropagation();
    api.debugRecordEvent('widget:close');
    await api.hideFloatingBar();
  };

  const handleStop = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setListening(false);
    setBusy(false);
    api.debugRecordEvent('widget:stop');
    await api.stopVoice();
    onStatusChange({ phase: 'aborted', message: 'Stopped' });
  };

  const handleMute = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !muted;
    setMuted(next);
    api.debugRecordEvent('widget:mute', { muted: next });
    const cfg = await api.getConfig();
    await api.updateConfig({ voice: { ...cfg.voice, muted: next } });
  };

  const handleToggleAwareness = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !awarenessOn;
    setAwarenessOn(next);
    api.debugRecordEvent('widget:awareness', { enabled: next });
    await api.setAwarenessEnabled(next);
  };

  const reactiveLevel = status.phase === 'speaking' ? ttsLevel : listening || status.phase === 'listening' ? micLevel : 0;
  const ringR1 = 19 + reactiveLevel * 3.5;
  const ringR2 = 21 + reactiveLevel * 2.5;
  const isWorkingNow =
    !listening &&
    (status.phase === 'transcribing' ||
      status.phase === 'thinking' ||
      status.phase === 'observing' ||
      status.phase === 'acting' ||
      status.phase === 'verifying');
  const orbState =
    listening || status.phase === 'listening'
      ? 'listening'
      : status.phase === 'speaking'
        ? 'speaking'
        : isWorkingNow
          ? 'thinking'
          : showDoneBadge
            ? 'done'
            : status.phase === 'error'
              ? 'error'
              : 'idle';

  if (!expanded) {
    return (
      <div
        className="w-orb-root"
        data-reduce-motion={reduceMotion ? 'true' : 'false'}
        title={`${BRAND.name} (${transientTip ?? (isWorkingNow ? status.message || 'Working…' : 'Tap to speak · Double-click to expand · Drag to move')})`}
      >
        <button
          type="button"
          className={`w-orb-btn w-orb-${orbState}`}
          aria-label={`${BRAND.name} orb (${orbState})`}
          onPointerDown={onOrbPointerDown}
          onPointerMove={onOrbPointerMove}
          onPointerUp={onOrbPointerUp}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (clickTimerRef.current !== null) {
              window.clearTimeout(clickTimerRef.current);
              clickTimerRef.current = null;
            }
            api.debugRecordEvent('orb:doubleClick');
            void setExp(true);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            api.debugRecordEvent('widget:menu');
            void api.showWidgetMenu();
          }}
        >
          <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
            <defs>
              <radialGradient id="zypOrbGrad" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#818cf8" />
                <stop offset="55%" stopColor="#5b6cf9" />
                <stop offset="100%" stopColor="#312e81" />
              </radialGradient>
            </defs>
            {orbState === 'listening' && (
              <circle
                className="w-orb-sonar"
                cx="24"
                cy="24"
                r="19"
                fill="none"
                stroke="#2fbf71"
                strokeWidth="1.6"
              />
            )}
            {orbState === 'thinking' && (
              <circle
                className="w-orb-work-halo"
                cx="24"
                cy="24"
                r="19"
                fill="none"
                stroke="#818cf8"
                strokeWidth="1.6"
              />
            )}
            <circle
              className="w-orb-ring"
              cx="24"
              cy="24"
              r={ringR2}
              fill="none"
              stroke={
                orbState === 'error'
                  ? '#d97706'
                  : orbState === 'listening' || orbState === 'done'
                    ? '#2fbf71'
                    : orbState === 'speaking'
                      ? '#a78bfa'
                      : '#818cf8'
              }
              strokeWidth={orbState === 'thinking' || orbState === 'speaking' ? '1.8' : '1.2'}
              strokeOpacity={orbState === 'idle' ? 0.32 : 0.85}
            />
            {orbState === 'thinking' && (
              <circle
                className="w-orb-arc"
                cx="24"
                cy="24"
                r="21"
                fill="none"
                stroke="#e0e7ff"
                strokeWidth="2.4"
                strokeDasharray="34 98"
                strokeLinecap="round"
              />
            )}
            <circle cx="24" cy="24" r={Math.min(18, ringR1 * 0.88)} fill="url(#zypOrbGrad)" />
          </svg>
          <span className="w-orb-icon" aria-hidden="true">
            {muted ? (
              <MicOff size={16} />
            ) : orbState === 'thinking' ? (
              <Loader2 size={16} className="w-spin" />
            ) : orbState === 'speaking' ? (
              <AudioLines size={16} />
            ) : orbState === 'done' ? (
              <Check size={16} />
            ) : (
              <Mic size={16} />
            )}
          </span>
          {awarenessOn && <span className="w-orb-eye-dot" aria-label="Screen observation active" />}
        </button>
      </div>
    );
  }

  const isListeningNow = listening || status.phase === 'listening';
  const eqGain = Number((1 + reactiveLevel * 1.45).toFixed(2));
  const inputPlaceholder = isListeningNow
    ? heardSpeech
      ? 'Hearing you…'
      : 'Listening…'
    : status.phase === 'transcribing'
      ? 'Processing…'
      : status.phase === 'thinking'
        ? 'Thinking…'
        : status.phase === 'observing'
          ? 'Looking…'
          : status.phase === 'acting'
            ? 'Working…'
            : status.phase === 'verifying'
              ? 'Checking…'
              : status.phase === 'speaking'
                ? 'Speaking…'
                : showDoneBadge
                  ? 'Done ✓'
                  : voiceHint ?? 'Ask Zyp...';

  return (
    <div
      className={`w-bar-root ${
        isListeningNow
          ? 'w-bar-listening'
          : isWorkingNow
            ? 'w-bar-working'
            : status.phase === 'speaking'
              ? 'w-bar-speaking'
              : ''
      }`}
      data-reduce-motion={reduceMotion ? 'true' : 'false'}
      data-listening={isListeningNow ? 'true' : 'false'}
      data-working={isWorkingNow ? 'true' : 'false'}
      role="region"
      aria-label={`${BRAND.name} quick bar`}
    >
      <div className="w-bar-row">
        <button
          type="button"
          className={`w-icon-btn w-no-drag w-mic-pill w-orb-${orbState}`}
          style={{
            ['--w-level' as string]: `${Math.round(micLevel * 10)}px`,
            ['--w-eq-gain' as string]: String(eqGain),
          }}
          aria-label={isListeningNow ? 'Stop listening' : isWorkingNow ? 'Working on request' : 'Start listening'}
          title={isListeningNow ? 'Listening — click to stop' : isWorkingNow ? status.message || 'Working…' : 'Tap to speak'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => void toggleListen()}
        >
          {muted ? (
            <MicOff size={15} />
          ) : isListeningNow ? (
            <span className="w-eq" aria-hidden="true">
              <span className="w-eq-bar" />
              <span className="w-eq-bar" />
              <span className="w-eq-bar" />
            </span>
          ) : isWorkingNow ? (
            <Loader2 size={15} className="w-spin" />
          ) : (
            <AudioLines size={15} />
          )}
        </button>

        <form className="w-bar-form w-no-drag" onSubmit={(e) => void handleSubmit(e)}>
          <input
            ref={inputRef}
            type="text"
            className={isListeningNow ? 'w-input-listening' : undefined}
            value={command}
            onChange={(e) => {
              if (typeTimerRef.current !== null) {
                window.clearInterval(typeTimerRef.current);
                typeTimerRef.current = null;
              }
              voiceOwnedRef.current = false;
              setVoiceHint(null);
              setCommand(e.target.value);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            placeholder={inputPlaceholder}
            aria-label="Command input"
          />
          <button
            type="submit"
            className="w-icon-btn w-no-drag"
            disabled={!command.trim() || busy}
            aria-label="Send command"
            title="Send"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Send size={14} />
          </button>
        </form>

        <button
          type="button"
          className="w-icon-btn w-no-drag"
          aria-label="Stop voice and task"
          title="Stop (Esc)"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => void handleStop(e)}
        >
          <Square size={12} />
        </button>

        <button
          type="button"
          className="w-icon-btn w-no-drag"
          aria-label={muted ? 'Unmute mic' : 'Mute mic'}
          title={muted ? 'Unmute' : 'Mute'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => void handleMute(e)}
        >
          {muted ? <MicOff size={14} /> : <Mic size={14} />}
        </button>

        <button
          type="button"
          className={`w-icon-btn w-no-drag ${awarenessOn ? 'w-eye-active' : ''}`}
          aria-label={awarenessOn ? 'Turn off screen observation' : 'Turn on screen observation'}
          title={awarenessOn ? 'Observing screen (click to pause)' : 'Screen observation off'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => void handleToggleAwareness(e)}
        >
          {awarenessOn ? <Eye size={14} /> : <EyeOff size={14} />}
        </button>

        <button
          type="button"
          className="w-icon-btn w-no-drag"
          aria-label="Minimize to orb"
          title="Minimize to orb"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => void handleMinimize(e)}
        >
          <Minimize2 size={14} />
        </button>

        <button
          type="button"
          className="w-icon-btn w-no-drag"
          aria-label="Close widget to tray"
          title="Hide to tray (Ctrl+Space restores)"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => void handleClose(e)}
        >
          <X size={14} />
        </button>
      </div>

      {(isListeningNow || status.phase === 'speaking') && (
        <div className="w-level-strip" aria-hidden="true">
          <div
            className="w-level-strip-fill"
            style={{ width: `${Math.max(12, Math.round(reactiveLevel * 100))}%` }}
          />
        </div>
      )}
      {isWorkingNow && (
        <div className="w-work-strip" aria-hidden="true">
          <div className="w-work-strip-sweep" />
        </div>
      )}

      {drawerOpen && (
        <div className="w-drawer">
          <span>{status.message}</span>
          <button
            type="button"
            className="w-link-btn w-no-drag"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => void api.openDashboard()}
          >
            Why didn&apos;t it respond?
          </button>
        </div>
      )}
    </div>
  );
}
