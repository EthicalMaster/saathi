import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createBrowserFallbackApi } from '../../src/renderer/apiFallback';
import { Dashboard } from '../../src/renderer/components/Dashboard';
import { FloatingBar } from '../../src/renderer/components/FloatingBar';

describe('Stage 5 UI/UX Overhaul', () => {
  it('Floating orb collapses to orb button, expands to compact command bar with voice modes & Stop button', async () => {
    const api = createBrowserFallbackApi();
    const stopSpy = vi.spyOn(api, 'stopVoice');
    const expandSpy = vi.spyOn(api, 'setWidgetExpanded');

    render(
      <FloatingBar
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={() => undefined}
      />,
    );

    const orb = screen.getByRole('button', { name: /floating orb/i });
    expect(orb).toBeInTheDocument();

    // Pointer click (without drag) expands widget
    fireEvent.pointerDown(orb, { pointerId: 1, screenX: 100, screenY: 100 });
    fireEvent.pointerUp(orb, { pointerId: 1, screenX: 100, screenY: 100 });

    await waitFor(() => {
      expect(expandSpy).toHaveBeenCalledWith(true);
    });
    expect(screen.getByRole('button', { name: 'Auto' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'PTT' })).toBeInTheDocument();

    const stopBtn = screen.getByRole('button', { name: /Stop voice and task/i });
    fireEvent.click(stopBtn);
    expect(stopSpy).toHaveBeenCalledTimes(1);
  });

  it('Dashboard applies data-reduce-motion="true" when reduceMotion config is enabled', async () => {
    const api = createBrowserFallbackApi();
    await api.updateConfig({ reduceMotion: true });

    const { container } = render(
      <Dashboard
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('[data-reduce-motion="true"]')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Collapse sidebar/i })).toBeInTheDocument();
  });
});
