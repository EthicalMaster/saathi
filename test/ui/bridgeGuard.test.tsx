import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../../src/renderer/App';
import { createBrowserFallbackApi } from '../../src/renderer/apiFallback';

const originalUA = navigator.userAgent;

function setUserAgent(value: string): void {
  Object.defineProperty(navigator, 'userAgent', {
    value,
    configurable: true,
  });
}

afterEach(() => {
  setUserAgent(originalUA);
  delete window.saathi;
});

describe('Preload bridge guard', () => {
  it('shows blocking red error banner when inside Electron and window.saathi is missing', () => {
    delete window.saathi;
    setUserAgent('Mozilla/5.0 Electron/35.0.0 Safari/537.36');
    render(<App />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Electron Preload Bridge Missing/i)).toBeInTheDocument();
    expect(screen.queryByText(/BROWSER PREVIEW/i)).not.toBeInTheDocument();
  });

  it('labels browser fallback as "BROWSER PREVIEW - NOT CONNECTED" when outside Electron', () => {
    delete window.saathi;
    setUserAgent('Mozilla/5.0 Chrome/134.0.0.0 Safari/537.36');
    render(<App />);
    expect(screen.getByText('BROWSER PREVIEW - NOT CONNECTED')).toBeInTheDocument();
    expect(screen.queryByText(/Electron Preload Bridge Missing/i)).not.toBeInTheDocument();
  });

  it('renders normally without banners when window.saathi bridge is present', () => {
    window.saathi = createBrowserFallbackApi();
    setUserAgent('Mozilla/5.0 Electron/35.0.0 Safari/537.36');
    render(<App />);
    expect(screen.queryByText(/Electron Preload Bridge Missing/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/BROWSER PREVIEW/i)).not.toBeInTheDocument();
  });
});
