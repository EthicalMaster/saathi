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
    const input = screen.getByLabelText('Command input');
    fireEvent.change(input, { target: { value: 'YouTube kholo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(runSpy).toHaveBeenCalledWith('YouTube kholo');
    });
  });
});
