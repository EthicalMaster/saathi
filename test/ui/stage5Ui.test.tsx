import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

    const orb = screen.getByRole('button', { name: /Zyp orb/i });
    // Single click starts tap-to-talk via single hidden audio host
    fireEvent.pointerDown(orb, { button: 0, pointerId: 1, screenX: 100, screenY: 100 });
    fireEvent.pointerUp(orb, { button: 0, pointerId: 1, screenX: 100, screenY: 100 });
    await waitFor(() => {
      expect(startCapSpy).toHaveBeenCalledWith('tap');
    });

    // Double-click expands to 380x56 single-row bar while carrying active listening state
    fireEvent.doubleClick(orb);
    await waitFor(() => {
      expect(expandSpy).toHaveBeenCalledWith(true);
    });
    expect(screen.getByRole('button', { name: 'Stop listening' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Listening/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Stop voice and task' }));
    expect(stopSpy).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start listening' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Minimize to orb' }));
    await waitFor(() => {
      expect(expandSpy).toHaveBeenCalledWith(false);
    });
  });

  it('Double-clicking collapsed orb expands WITHOUT accidentally triggering voice capture', async () => {
    const api = createBrowserFallbackApi();
    const startCapSpy = vi.spyOn(api, 'startVoiceCapture');
    const expandSpy = vi.spyOn(api, 'setWidgetExpanded');

    render(
      <FloatingBar
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={() => undefined}
      />,
    );

    const orb = screen.getByRole('button', { name: /Zyp orb/i });
    fireEvent.pointerDown(orb, { button: 0, pointerId: 1, screenX: 100, screenY: 100 });
    fireEvent.pointerUp(orb, { button: 0, pointerId: 1, screenX: 100, screenY: 100 });
    fireEvent.pointerDown(orb, { button: 0, pointerId: 1, screenX: 100, screenY: 100 });
    fireEvent.pointerUp(orb, { button: 0, pointerId: 1, screenX: 100, screenY: 100 });
    fireEvent.doubleClick(orb);

    await waitFor(() => {
      expect(expandSpy).toHaveBeenCalledWith(true);
    });
    await new Promise((r) => setTimeout(r, 280));
    expect(startCapSpy).not.toHaveBeenCalled();
  });

  it('Shows unmistakable working animation on BOTH expanded bar and minimized orb across processing/thinking/verifying', async () => {
    const api = createBrowserFallbackApi();
    let syncExpanded: ((exp: boolean) => void) | null = null;
    vi.spyOn(api, 'onWidgetExpandedSync').mockImplementation((cb) => {
      syncExpanded = cb;
      return () => {
        syncExpanded = null;
      };
    });

    const { container, rerender } = render(
      <FloatingBar
        api={api}
        status={{ phase: 'transcribing', message: 'Processing speech…' }}
        onStatusChange={() => undefined}
      />,
    );

    // Collapsed orb shows spinning working arc, halo, and spinner
    expect(container.querySelector('.w-orb-btn.w-orb-thinking')).toBeInTheDocument();
    expect(container.querySelector('.w-orb-arc')).toBeInTheDocument();
    expect(container.querySelector('.w-orb-work-halo')).toBeInTheDocument();
    expect(container.querySelector('.w-spin')).toBeInTheDocument();

    // Expanding keeps live working shimmer + spinner on the bar
    act(() => {
      syncExpanded?.(true);
    });
    expect(container.querySelector('.w-bar-root.w-bar-working')).toBeInTheDocument();
    expect(container.querySelector('.w-work-strip-sweep')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Processing…')).toBeInTheDocument();

    rerender(
      <FloatingBar
        api={api}
        status={{ phase: 'verifying', message: 'Checking result…' }}
        onStatusChange={() => undefined}
      />,
    );
    expect(container.querySelector('.w-bar-root.w-bar-working')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Checking…')).toBeInTheDocument();

    // Minimizing back to orb keeps working animation alive
    fireEvent.click(screen.getByRole('button', { name: 'Minimize to orb' }));
    await waitFor(() => {
      expect(container.querySelector('.w-orb-btn.w-orb-thinking')).toBeInTheDocument();
    });
    expect(container.querySelector('.w-orb-arc')).toBeInTheDocument();
    expect(container.querySelector('.w-spin')).toBeInTheDocument();
  });

  it('FloatingBar shows live listening equalizer animation and types partial transcript live', async () => {
    const api = createBrowserFallbackApi();
    let emitPartial: ((p: { text: string; isFinal: boolean; sessionId?: number }) => void) | null = null;
    let emitLevel: ((lvl: number, src: 'mic' | 'tts') => void) | null = null;
    let syncExpanded: ((exp: boolean) => void) | null = null;

    vi.spyOn(api, 'onVoicePartialText').mockImplementation((cb) => {
      emitPartial = cb;
      return () => {
        emitPartial = null;
      };
    });
    vi.spyOn(api, 'onVoiceAudioLevel').mockImplementation((cb) => {
      emitLevel = cb;
      return () => {
        emitLevel = null;
      };
    });
    vi.spyOn(api, 'onWidgetExpandedSync').mockImplementation((cb) => {
      syncExpanded = cb;
      return () => {
        syncExpanded = null;
      };
    });

    const { container } = render(
      <FloatingBar
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={() => undefined}
      />,
    );

    act(() => {
      syncExpanded?.(true);
    });

    const speakBtn = screen.getByRole('button', { name: 'Start listening' });
    fireEvent.click(speakBtn);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Stop listening' })).toHaveClass('w-orb-listening');
    });
    expect(container.querySelector('.w-bar-root.w-bar-listening')).toBeInTheDocument();
    expect(container.querySelectorAll('.w-eq-bar')).toHaveLength(3);
    expect(container.querySelector('.w-level-strip-fill')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Listening…')).toBeInTheDocument();

    act(() => {
      emitLevel?.(0.55, 'mic');
    });
    expect(screen.getByPlaceholderText('Hearing you…')).toBeInTheDocument();

    act(() => {
      emitPartial?.({ text: 'open notepad', isFinal: true, sessionId: 1 });
    });
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Command input' })).toHaveValue('open notepad');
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
