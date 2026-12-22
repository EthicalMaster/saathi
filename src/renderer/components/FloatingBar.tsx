import { useEffect, useRef, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import { Check, LayoutDashboard, Mic, MicOff, Minimize2, Square, Sparkles, X } from 'lucide-react';
import { BRAND } from '@shared/brand';
import type { SaathiApi } from '@shared/ipc';
import type { AgentStatusEvent } from '@shared/types';

interface FloatingBarProps {
  api: SaathiApi;
  status: AgentStatusEvent;
  onStatusChange: (evt: AgentStatusEvent) => void;
}

const PHASE_LABEL: Record<AgentStatusEvent['phase'], string> = {
  idle: 'Ready',
  listening: 'Listening',
  transcribing: 'Transcribing',
  observing: 'Observing',
  thinking: 'Thinking',
  acting: 'Acting',
  verifying: 'Verifying',
  awaiting_confirmation: 'Confirm',
  speaking: 'Speaking',
  done: 'Done',
  error: 'Error',
  aborted: 'Stopped',
};

export function FloatingBar({ api, status, onStatusChange }: FloatingBarProps): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [driverMode, setDriverMode] = useState<'Real' | 'Mock'>('Mock');
  const [voiceMode, setVoiceMode] = useState<'ptt' | 'wake' | 'auto'>('ptt');
  const [muted, setMuted] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  const dragRef = useRef<{ active: boolean; moved: boolean; x: number; y: number }>({
    active: false,
    moved: false,
    x: 0,
    y: 0,
  });

  useEffect(() => {
    void api.getConfig().then((cfg) => {
      setDriverMode(cfg.useMockDesktop ? 'Mock' : 'Real');
      setVoiceMode(cfg.voice.mode);
      setMuted(cfg.voice.muted);
      setReduceMotion(cfg.reduceMotion);
    });
    const unsubCfg = api.onConfigUpdated((cfg) => {
      setDriverMode(cfg.useMockDesktop ? 'Mock' : 'Real');
      setVoiceMode(cfg.voice.mode);
      setMuted(cfg.voice.muted);
      setReduceMotion(cfg.reduceMotion);
    });
    const unsubExp = api.onWidgetExpandedSync((next) => {
      setExpanded(next);
    });
    return () => {
      unsubCfg();
      unsubExp();
    };
  }, [api]);

  const toggleExpand = async (next: boolean) => {
    setExpanded(next);
    await api.setWidgetExpanded(next);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    dragRef.current = { active: true, moved: false, x: e.screenX, y: e.screenY };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const dx = e.screenX - dragRef.current.x;
    const dy = e.screenY - dragRef.current.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragRef.current.moved = true;
    dragRef.current.x = e.screenX;
    dragRef.current.y = e.screenY;
    if (dx !== 0 || dy !== 0) {
      void api.moveWidgetBy(dx, dy);
    }
  };

  const onPointerUp = () => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved) {
      void api.snapWidget();
    } else if (!expanded) {
      void toggleExpand(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = command.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      onStatusChange({ phase: 'thinking', message: `Running: ${trimmed}`, driverMode });
      const summary = await api.runCommand(trimmed);
      onStatusChange({
        phase: summary.status === 'completed' ? 'done' : summary.status === 'aborted' ? 'aborted' : 'error',
        message: `${summary.verdict}: ${summary.summary}`,
        detail: `${summary.profileId ?? 'operator'} · ${summary.providerId ?? 'none'} / ${summary.modelId ?? 'none'} · ${summary.executionPath === 'fast' ? 'Fast' : summary.executionPath === 'plan' ? 'Plan' : 'Vision'} · ${summary.steps} step(s)`,
        driverMode: summary.driverMode,
        executionPath: summary.executionPath,
        profileId: summary.profileId,
        providerId: summary.providerId,
        modelId: summary.modelId,
      });
      setCommand('');
    } finally {
      setBusy(false);
    }
  };

  const handleStopAll = async () => {
    await api.stopVoice();
    onStatusChange({ phase: 'aborted', message: 'Stopped voice, TTS, and active task.' });
    setBusy(false);
  };

  const handleModeChange = async (next: 'ptt' | 'wake' | 'auto') => {
    setVoiceMode(next);
    const cfg = await api.getConfig();
    await api.updateConfig({ voice: { ...cfg.voice, mode: next } });
  };

  const handleToggleMute = async () => {
    const next = !muted;
    setMuted(next);
    const cfg = await api.getConfig();
    await api.updateConfig({ voice: { ...cfg.voice, muted: next } });
  };

  if (!expanded) {
    return (
      <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
        <div className="orb-root" data-reduce-motion={reduceMotion ? 'true' : 'false'}>
          <motion.button
            type="button"
            className={`orb-button orb-phase-${status.phase}`}
            aria-label={`${BRAND.name} floating orb (${PHASE_LABEL[status.phase]}). Drag to move, click to open, right-click for menu.`}
            title={`${BRAND.name} · ${PHASE_LABEL[status.phase]} · Drag to move · Right-click for menu`}
            whileHover={{ scale: 1.07 }}
            whileTap={{ scale: 0.94 }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onContextMenu={(e) => {
              e.preventDefault();
              void api.showWidgetMenu();
            }}
          >
            <span className="orb-ring" aria-hidden="true" />
            {status.phase === 'listening' ? (
              <span className="orb-waveform" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            ) : status.phase === 'done' ? (
              <Check size={22} />
            ) : status.phase === 'error' || status.phase === 'aborted' ? (
              <Square size={18} />
            ) : (
              <Sparkles size={22} />
            )}
          </motion.button>
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      <motion.div
        className="floating-bar"
        data-reduce-motion={reduceMotion ? 'true' : 'false'}
        role="region"
        aria-label={`${BRAND.name} quick command bar`}
        initial={{ opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
      >
        <div
          className="floating-header"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onContextMenu={(e) => {
            e.preventDefault();
            void api.showWidgetMenu();
          }}
        >
          <span className="brand-dot" aria-hidden="true" />
          <strong>{BRAND.name}</strong>
          <span className={`badge ${driverMode === 'Real' ? 'badge-completed' : ''}`}>
            {status.driverMode ?? driverMode}
          </span>
          <span className={`status-pill status-${status.phase}`}>
            {PHASE_LABEL[status.phase]}
          </span>
          <div className="floating-actions">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => void api.openDashboard()}
              title="Open dashboard"
              aria-label="Open dashboard"
            >
              <LayoutDashboard size={15} />
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => void toggleExpand(false)}
              title="Collapse to orb"
              aria-label="Collapse to orb"
            >
              <Minimize2 size={15} />
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => void api.hideFloatingBar()}
              aria-label="Hide floating bar"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="row-between">
          <div className="segmented" role="group" aria-label="Voice mode">
            {(['ptt', 'wake', 'auto'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={voiceMode === m ? 'active' : ''}
                onClick={() => void handleModeChange(m)}
              >
                {m === 'ptt' ? 'PTT' : m === 'wake' ? 'Wake' : 'Auto'}
              </button>
            ))}
          </div>
          <div className="btn-group">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleToggleMute()}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              title={muted ? 'Unmute mic' : 'Mute mic'}
            >
              {muted ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() => void handleStopAll()}
              aria-label="Stop voice and task"
              title="Stop voice, TTS, and active task (Esc)"
            >
              <Square size={14} /> Stop
            </button>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="floating-form">
          <input
            type="text"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="Ask Saathi (EN / HI / Hinglish)..."
            aria-label="Command input"
            autoFocus
          />
          <button type="submit" className="btn-primary" disabled={!command.trim() || busy}>
            Run
          </button>
        </form>

        <div className="floating-status-card" aria-live="polite">
          <p className="status-message">{status.message}</p>
          {status.detail && <code className="status-detail">{status.detail}</code>}
          {status.phase === 'error' && (
            <div className="confirm-row">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void api.copyDiagnostics()}
              >
                Report problem
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => void api.openDashboard()}
              >
                Open Dashboard
              </button>
            </div>
          )}
          {status.phase === 'awaiting_confirmation' && status.confirmationId && (
            <div className="confirm-row">
              <button
                type="button"
                className="btn-primary"
                onClick={() => void api.respondConfirmation(status.confirmationId!, true)}
              >
                Approve
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => void api.respondConfirmation(status.confirmationId!, false)}
              >
                Deny
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </MotionConfig>
  );
}
