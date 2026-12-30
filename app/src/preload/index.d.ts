import type { PetLiteApi } from './index';

declare global {
  interface Window {
    petlite: PetLiteApi;
  }
}

export {};
