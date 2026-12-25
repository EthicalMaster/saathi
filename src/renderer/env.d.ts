import type { ZypApi } from '@shared/ipc';

declare global {
  interface Window {
    zyp?: ZypApi;
  }
}

export {};
