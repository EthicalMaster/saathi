import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createBrowserFallbackApi } from '../../src/renderer/apiFallback';
import { Dashboard } from '../../src/renderer/components/Dashboard';
import { FloatingBar } from '../../src/renderer/components/FloatingBar';

describe('Dashboard UI (Phase 5 Minimal 5-Item Layout)', () => {
  it('renders exactly 5 labeled navigation items and switches to Connections page', async () => {
    const api = createBrowserFallbackApi();
    const { container } = render(
      <Dashboard
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={vi.fn()}
      />,
    );
    expect(screen.getByText('Saathi')).toBeInTheDocument();
    const navItems = container.querySelectorAll('nav.nav-list .nav-item');
    expect(navItems.length).toBe(5);
    navItems.forEach((btn) => expect(btn.textContent?.trim().length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole('button', { name: 'Connections' }));
    await waitFor(() => {
      expect(screen.getByText('Groq')).toBeInTheDocument();
      expect(screen.getByText('Gemini')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Auto-configure' })).toBeInTheDocument();
    });
  });

  it('reveals model details under Show details and refreshes models', async () => {
    const api = createBrowserFallbackApi();
    vi.spyOn(api, 'listModels').mockResolvedValue([
      {
        id: 'mystery-model',
        providerId: 'gemini',
        name: 'Mystery Model',
        capabilities: ['untagged'],
        source: 'discovered',
      },
    ]);
    vi.spyOn(api, 'refreshModels').mockResolvedValue({
      models: [
        {
          id: 'mystery-model',
          providerId: 'gemini',
          name: 'Mystery Model',
          capabilities: ['untagged'],
          source: 'discovered',
        },
      ],
      results: [
        {
          providerId: 'gemini',
          ok: true,
          foundCount: 1,
          shownCount: 1,
          pagesFetched: 1,
          latencyMs: 25,
          cacheBypassed: true,
        },
      ],
    });

    render(
      <Dashboard
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Connections' }));
    fireEvent.click(await screen.findByRole('button', { name: /Show details/i }));
    await waitFor(() => {
      expect(screen.getByText('mystery-model')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh Models' }));
    await waitFor(() => {
      expect(screen.getByText(/Found 1, shown 1/)).toBeInTheDocument();
    });
  });

  it('FloatingBar orb double-clicks to expand, sends command, minimizes, and hides', async () => {
    const api = createBrowserFallbackApi();
    const runSpy = vi.spyOn(api, 'runCommand');
    const hideSpy = vi.spyOn(api, 'hideFloatingBar');
    render(
      <FloatingBar
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={vi.fn()}
      />,
    );
    const orb = screen.getByRole('button', { name: /Saathi orb/i });
    fireEvent.doubleClick(orb);
    const input = await screen.findByLabelText('Command input');
    fireEvent.change(input, { target: { value: 'YouTube kholo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send command' }));
    await waitFor(() => {
      expect(runSpy).toHaveBeenCalledWith('YouTube kholo');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close widget to tray' }));
    expect(hideSpy).toHaveBeenCalledTimes(1);
  });
});
