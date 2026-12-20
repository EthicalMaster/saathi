import type { SaathiApi } from '@shared/ipc';

declare global {
  interface Window {
    saathi?: SaathiApi;
  }
}

export {};
