export class SessionAbortController {
  private controller = new AbortController();
  private listeners = new Set<() => void>();

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get aborted(): boolean {
    return this.controller.signal.aborted;
  }

  abort(): void {
    if (!this.controller.signal.aborted) {
      this.controller.abort();
      for (const fn of this.listeners) {
        try {
          fn();
        } catch {
          // Best-effort abort listener
        }
      }
      this.listeners.clear();
    }
  }

  onAbort(fn: () => void): () => void {
    if (this.aborted) {
      fn();
      return () => undefined;
    }
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  reset(): void {
    this.controller = new AbortController();
    this.listeners.clear();
  }
}
