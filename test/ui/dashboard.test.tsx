import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createBrowserFallbackApi } from '../../src/renderer/apiFallback';
import { Dashboard } from '../../src/renderer/components/Dashboard';
import { FloatingBar } from '../../src/renderer/components/FloatingBar';

describe('Dashboard UI', () => {
  it('renders navigation tabs and switches to Connections page', async () => {
    const api = createBrowserFallbackApi();
    render(
      <Dashboard
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={vi.fn()}
      />,
    );
    expect(screen.getByText('Saathi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Connections' }));
    await waitFor(() => {
      expect(screen.getByText('Groq')).toBeInTheDocument();
      expect(screen.getByText('Gemini')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Refresh Models' })).toBeInTheDocument();
    });
  });

  it('Refresh Models shows per-provider found/shown/error rows and Show all toggles untagged models', async () => {
    const api = createBrowserFallbackApi();
    vi.spyOn(api, 'listModels').mockResolvedValue([
      {
        id: 'known-model',
        providerId: 'groq',
        name: 'Known Model',
        capabilities: ['text'],
        source: 'discovered',
      },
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
          id: 'known-model',
          providerId: 'groq',
          name: 'Known Model',
          capabilities: ['text'],
          source: 'discovered',
        },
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
          providerId: 'groq',
          ok: true,
          foundCount: 1,
          shownCount: 1,
          pagesFetched: 2,
          latencyMs: 42,
          cacheBypassed: true,
        },
        {
          providerId: 'gemini',
          ok: false,
          foundCount: 0,
          shownCount: 1,
          pagesFetched: 0,
          latencyMs: 12,
          cacheBypassed: true,
          error: 'HTTP 403 Invalid API key',
        },
      ],
    });
    vi.spyOn(api, 'getAttemptLogs').mockResolvedValue([
      {
        id: 'att_1',
        timestamp: new Date().toISOString(),
        capability: 'list_models',
        providerId: 'gemini',
        modelId: 'models',
        latencyMs: 12,
        outcome: 'auth_failed',
        errorMessage: 'HTTP 403 Invalid API key',
      },
    ]);

    render(
      <Dashboard
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Connections' }));
    await waitFor(() => {
      expect(screen.getByText('mystery-model')).toBeInTheDocument();
      expect(screen.getByText('untagged', { selector: '.cap-untagged' })).toBeInTheDocument();
    });

    // Toggle Show all off -> untagged model hidden
    fireEvent.click(screen.getByLabelText('Show all'));
    expect(screen.queryByText('mystery-model')).not.toBeInTheDocument();
    // Toggle Show all back on -> untagged model visible
    fireEvent.click(screen.getByLabelText('Show all'));
    expect(screen.getByText('mystery-model')).toBeInTheDocument();

    // Click Refresh Models -> per-provider rows show found/shown and exact error
    fireEvent.click(screen.getByRole('button', { name: 'Refresh Models' }));
    await waitFor(() => {
      expect(screen.getByText(/Found 1, shown 1 \(2p\)/)).toBeInTheDocument();
      expect(screen.getByText(/HTTP 403 Invalid API key/)).toBeInTheDocument();
    });

    // Custom model stays preserved
    fireEvent.change(screen.getByLabelText('Custom model ID'), {
      target: { value: 'my-manual-model' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Custom Model' }));
    await waitFor(() => {
      expect(screen.getByText('my-manual-model')).toBeInTheDocument();
    });

    // Logs page shows list_models attempt error
    fireEvent.click(screen.getByRole('button', { name: 'Logs' }));
    await waitFor(() => {
      expect(screen.getByText('list_models')).toBeInTheDocument();
      expect(screen.getByText('HTTP 403 Invalid API key')).toBeInTheDocument();
    });
  });

  it('FloatingBar submits command and displays status', async () => {
    const api = createBrowserFallbackApi();
    const runSpy = vi.spyOn(api, 'runCommand');
    render(
      <FloatingBar
        api={api}
        status={{ phase: 'idle', message: 'Ready' }}
        onStatusChange={vi.fn()}
      />,
    );
    const orb = screen.getByRole('button', { name: /floating orb/i });
    fireEvent.pointerDown(orb, { pointerId: 1, screenX: 100, screenY: 100 });
    fireEvent.pointerUp(orb, { pointerId: 1, screenX: 100, screenY: 100 });
    const input = await screen.findByLabelText('Command input');
    fireEvent.change(input, { target: { value: 'YouTube kholo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(runSpy).toHaveBeenCalledWith('YouTube kholo');
    });
  });
});
