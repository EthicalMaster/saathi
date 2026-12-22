import { useEffect } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { Command } from 'cmdk';
import { Check, Square, Sparkles } from 'lucide-react';
import type { AgentStatusEvent, TaskSummary } from '@shared/types';

export function AnimatedSwitch({
  checked,
  onCheckedChange,
  label,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  label: string;
}): JSX.Element {
  return (
    <Switch.Root
      className="radix-switch"
      checked={checked}
      onCheckedChange={onCheckedChange}
      aria-label={label}
    >
      <Switch.Thumb className="radix-switch-thumb" />
    </Switch.Root>
  );
}

export function StatusOrb({ phase }: { phase: AgentStatusEvent['phase'] }): JSX.Element {
  return (
    <div className={`orb-button orb-phase-${phase}`} style={{ width: 44, height: 44, cursor: 'default' }} aria-hidden="true">
      <span className="orb-ring" />
      {phase === 'listening' ? (
        <span className="orb-waveform">
          <span />
          <span />
          <span />
        </span>
      ) : phase === 'done' ? (
        <Check size={18} />
      ) : phase === 'error' || phase === 'aborted' ? (
        <Square size={14} />
      ) : (
        <Sparkles size={18} />
      )}
    </div>
  );
}

export function TaskTimeline({ tasks }: { tasks: TaskSummary[] }): JSX.Element {
  if (tasks.length === 0) {
    return (
      <p className="muted">
        No tasks run yet. Try &ldquo;idle mein tic tac toe banao&rdquo; or &ldquo;volume badhao&rdquo;.
      </p>
    );
  }
  return (
    <ul className="task-list">
      {tasks.map((task) => (
        <li key={task.id} className="task-item">
          <div>
            <strong>{task.command}</strong>
            <p className="muted">{task.summary}</p>
            <p className="muted small">
              Profile: <strong>{task.profileId ?? 'operator'}</strong> · Path:{' '}
              <strong>
                {task.executionPath === 'fast'
                  ? 'Fast'
                  : task.executionPath === 'plan'
                    ? 'Plan'
                    : 'Vision'}
              </strong>
              {task.continuity && (
                <>
                  {' '}
                  · Context: <strong>{task.continuity}</strong>
                </>
              )}
              {task.skillReused && (
                <>
                  {' '}
                  · <strong>Skill reused</strong>
                </>
              )}{' '}
              · Provider: <code>{task.providerId ?? 'none'}</code> /{' '}
              <code>{task.modelId ?? 'none'}</code> · Driver:{' '}
              <strong>{task.driverMode}</strong> · Steps: {task.steps}
              {task.latencyBreakdown && (
                <>
                  {' '}
                  · Latency: <strong>{task.latencyBreakdown.totalMs} ms</strong>
                </>
              )}
              {typeof task.estimatedCostUsd === 'number' && task.estimatedCostUsd > 0 && (
                <>
                  {' '}
                  · Est. cost: <strong>${task.estimatedCostUsd.toFixed(5)}</strong>
                </>
              )}
            </p>
            {task.latencyBreakdown && (
              <p className="muted small">
                Stages: STT {task.latencyBreakdown.sttMs ?? 0}ms · Understand{' '}
                {task.latencyBreakdown.understandMs ?? 0}ms · Plan{' '}
                {task.latencyBreakdown.planMs ?? 0}ms · Tool{' '}
                {task.latencyBreakdown.toolMs ?? 0}ms · Verify{' '}
                {task.latencyBreakdown.verifyMs ?? 0}ms
              </p>
            )}
            {task.tokensByLevel && (
              <p className="muted small">
                Perception tokens: L0={task.tokensByLevel.level0} L1={task.tokensByLevel.level1} L2={task.tokensByLevel.level2} L3={task.tokensByLevel.level3}
              </p>
            )}
            {task.assumptions && task.assumptions.length > 0 && (
              <p className="muted small">Assumptions: {task.assumptions.join(' · ')}</p>
            )}
            {task.report && (
              <p className="muted small">
                Report: {task.report.why} (done: {task.report.done.length}, not done: {task.report.notDone.length})
              </p>
            )}
          </div>
          <span className={`badge badge-${task.status}`}>{task.verdict}</span>
        </li>
      ))}
    </ul>
  );
}

export function CommandPalette({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: Array<{ id: string; label: string; group: string; onSelect: () => void }>;
}): JSX.Element | null {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === 'Escape' && open) {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  if (!open) return null;
  return (
    <div className="palette-backdrop" onClick={() => onOpenChange(false)}>
      <div className="palette-box" onClick={(e) => e.stopPropagation()}>
        <Command label="Saathi Command Palette">
          <Command.Input placeholder="Jump to page or run action…" autoFocus />
          <Command.List>
            <Command.Empty>No matching command.</Command.Empty>
            {items.map((item) => (
              <Command.Item
                key={item.id}
                value={`${item.group} ${item.label}`}
                onSelect={() => {
                  item.onSelect();
                  onOpenChange(false);
                }}
              >
                <span className="badge">{item.group}</span>
                <span>{item.label}</span>
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
