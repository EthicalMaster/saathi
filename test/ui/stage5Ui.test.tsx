import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createBrowserFallbackApi } from '../../src/renderer/apiFallback';
import { Dashboard } from '../../src/renderer/components/Dashboard';
import { FloatingBar } from '../../src/renderer/components/FloatingBar';

describe('Phase 5 Orb & Minimal Dashboard UI', () => {
  it('Orb click starts voice capture, double-click expands bar with Stop/Mute/Minimize/Close', async () => {
    const api = createBrowserFallbackApi();
    const startCapSpy = vi.spyOn(api, 'startVoiceCapture');
    const stopSpy = vi.spyOn(api, 'stopVoice');
    const expandSpy = vi.spyOn(api, 'setWidgetExpanded');

    render(
      <FloatingBar
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={() => undefined}
      />,
    );

    const orb = screen.getByRole('button', { name: /Saathi orb/i });
    // Single click starts tap-to-talk via single hidden audio host
    fireEvent.pointerDown(orb, { button: 0, pointerId: 1, screenX: 100, screenY: 100 });
    fireEvent.pointerUp(orb, { button: 0, pointerId: 1, screenX: 100, screenY: 100 });
    await waitFor(() => {
      expect(startCapSpy).toHaveBeenCalledWith('tap');
    });

    // Double-click expands to 380x56 single-row bar
    fireEvent.doubleClick(orb);
    await waitFor(() => {
      expect(expandSpy).toHaveBeenCalledWith(true);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Stop voice and task' }));
    expect(stopSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Minimize to orb' }));
    await waitFor(() => {
      expect(expandSpy).toHaveBeenCalledWith(false);
    });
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
  });
});
