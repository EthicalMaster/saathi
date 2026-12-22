import { useEffect, useState } from 'react';
import { BRAND } from '@shared/brand';
import type { AgentStatusEvent } from '@shared/types';
import type { SaathiApi } from '@shared/ipc';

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
  awaiting_confirmation: 'Needs Confirmation',
  speaking: 'Speaking',
  done: 'Done',
  error: 'Error',
  aborted: 'Stopped',
};

export function FloatingBar({ api, status, onStatusChange }: FloatingBarProps): JSX.Element {
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [driverMode, setDriverMode] = useState<'Real' | 'Mock'>('Mock');

  useEffect(() => {
    void api.getConfig().then((cfg) => {
      setDriverMode(cfg.useMockDesktop ? 'Mock' : 'Real');
    });
  }, [api]);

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
        providerId: summary.providerId,
        modelId: summary.modelId,
      });
      setCommand('');
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    await api.stopAgent();
    onStatusChange({ phase: 'aborted', message: 'Stopped by user.' });
    setBusy(false);
  };

  const handleConfirm = async (approved: boolean) => {
    if (!status.confirmationId) return;
    await api.respondConfirmation(status.confirmationId, approved);
  };

  return (
    <div className="floating-bar" role="region" aria-label={`${BRAND.name} quick command bar`}>
      <div className="floating-header">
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
          >
            Dashboard
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => void api.hideFloatingBar()}
            aria-label="Hide floating bar"
          >
            ✕
          </button>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="floating-form">
        <input
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder="Type a command (English / Hindi / Hinglish)..."
          aria-label="Command input"
          autoFocus
        />
        {busy ? (
          <button type="button" className="btn-danger" onClick={() => void handleStop()}>
            Stop (Esc)
          </button>
        ) : (
          <button type="submit" className="btn-primary" disabled={!command.trim()}>
            Run
          </button>
        )}
      </form>

      <div className="floating-status-card" aria-live="polite">
        <p className="status-message">{status.message}</p>
        {status.detail && <code className="status-detail">{status.detail}</code>}
        {status.phase === 'awaiting_confirmation' && status.confirmationId && (
          <div className="confirm-row">
            <button
              type="button"
              className="btn-primary"
              onClick={() => void handleConfirm(true)}
            >
              Approve
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() => void handleConfirm(false)}
            >
              Deny
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
