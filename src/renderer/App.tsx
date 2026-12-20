import { useEffect, useMemo, useState } from 'react';
import type { AgentStatusEvent } from '@shared/types';
import { createBrowserFallbackApi } from './apiFallback';
import { Dashboard } from './components/Dashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingBar } from './components/FloatingBar';

export function App(): JSX.Element {
  const api = useMemo(() => window.saathi ?? createBrowserFallbackApi(), []);
  const [status, setStatus] = useState<AgentStatusEvent>({
    phase: 'idle',
    message: 'Ready. Press Ctrl+Space or type a command.',
  });
  const isFloating = typeof window !== 'undefined' && window.location.hash === '#floating';

  useEffect(() => {
    return api.onAgentStatus((evt) => setStatus(evt));
  }, [api]);

  return (
    <ErrorBoundary>
      {isFloating ? (
        <FloatingBar api={api} status={status} onStatusChange={setStatus} />
      ) : (
        <Dashboard api={api} status={status} onStatusChange={setStatus} />
      )}
    </ErrorBoundary>
  );
}
