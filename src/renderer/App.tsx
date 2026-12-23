import { useEffect, useMemo, useState } from 'react';
import { BRAND } from '@shared/brand';
import type { AgentStatusEvent } from '@shared/types';
import { createBrowserFallbackApi } from './apiFallback';
import { AudioHost } from './components/AudioHost';
import { Dashboard } from './components/Dashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingBar } from './components/FloatingBar';

export function isRunningInElectron(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent.includes('Electron/');
}

export function App(): JSX.Element {
  const hasBridge = typeof window !== 'undefined' && Boolean(window.saathi);
  const inElectron = isRunningInElectron();

  const api = useMemo(() => {
    if (typeof window !== 'undefined' && window.saathi) {
      return window.saathi;
    }
    if (inElectron) {
      return null;
    }
    return createBrowserFallbackApi();
  }, [inElectron]);

  const [status, setStatus] = useState<AgentStatusEvent>({
    phase: 'idle',
    message: 'Ready. Press Ctrl+Space or type a command.',
  });
  const isFloating = typeof window !== 'undefined' && window.location.hash === '#floating';
  const isAudioHost = typeof window !== 'undefined' && window.location.hash === '#audio-host';

  useEffect(() => {
    if (!api) return undefined;
    return api.onAgentStatus((evt) => setStatus(evt));
  }, [api]);

  if (!api) {
    return (
      <main className="bridge-error-screen" role="alert">
        <h1>{BRAND.name}: Electron Preload Bridge Missing</h1>
        <p>
          The app is running inside Electron, but <code>window.saathi</code> was not exposed by the
          preload script. Refusing to fall back to preview mode.
        </p>
        <p>
          Check the Electron main-process logs and DevTools console for <code>PRELOAD-ERROR</code> or{' '}
          <code>[SELF-TEST] FAIL</code>, and verify <code>dist-electron/preload/index.js</code> is
          built as a self-contained bundle.
        </p>
      </main>
    );
  }

  return (
    <ErrorBoundary>
      {!hasBridge && !inElectron && (
        <div className="preview-banner" role="status">
          BROWSER PREVIEW - NOT CONNECTED
        </div>
      )}
      {isAudioHost ? (
        <AudioHost api={api} />
      ) : isFloating ? (
        <FloatingBar api={api} status={status} onStatusChange={setStatus} />
      ) : (
        <Dashboard api={api} status={status} onStatusChange={setStatus} />
      )}
    </ErrorBoundary>
  );
}
