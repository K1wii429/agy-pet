import { contextBridge, ipcRenderer } from 'electron';
import type {
  InstalledPet,
  LiteSettings,
  PetdexCatalogItem,
  QuotaSnapshot,
  StatusSnapshot
} from '@core/types';

export interface ScreenBoundsInfo {
  winX: number;
  winY: number;
  workX: number;
  workW: number;
  visLeft: number;
  visRight: number;
}

export interface CatalogSearchResult {
  totalCatalog: number;
  filteredTotal: number;
  page: number;
  pageSize: number;
  items: PetdexCatalogItem[];
}

export interface PetLiteApi {
  getStatus: () => Promise<StatusSnapshot>;
  getQuota: () => Promise<QuotaSnapshot>;
  getSettings: () => Promise<LiteSettings>;
  setSettings: (patch: Partial<LiteSettings>) => Promise<LiteSettings>;
  focusAntigravity: (conversationId?: string) => Promise<{ ok: boolean }>;
  markRead: (conversationId: string) => Promise<StatusSnapshot>;
  getInstalledPets: () => Promise<InstalledPet[]>;
  refreshInstalledPets: () => Promise<InstalledPet[]>;
  searchCatalog: (params: {
    query?: string;
    kind?: string;
    page?: number;
    pageSize?: number;
    forceRefresh?: boolean;
  }) => Promise<CatalogSearchResult>;
  installPet: (item: PetdexCatalogItem) => Promise<{
    ok: boolean;
    pet: InstalledPet;
    installed: InstalledPet[];
  }>;
  deletePet: (slug: string) => Promise<{ ok: boolean; installed: InstalledPet[] }>;
  openPetsFolder: () => Promise<{ ok: boolean }>;
  openExternal: (url: string) => Promise<{ ok: boolean }>;
  openGallery: () => Promise<{ ok: boolean }>;
  getScreenBounds: () => Promise<ScreenBoundsInfo | null>;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  movePet: (dx: number, dy: number) => void;
  showContextMenu: () => void;
  quit: () => void;
  onStatusChanged: (callback: (snapshot: StatusSnapshot) => void) => () => void;
  onSettingsChanged: (callback: (settings: LiteSettings) => void) => () => void;
  onPetsChanged: (callback: (pets: InstalledPet[]) => void) => () => void;
  onTriggerWalk: (callback: (dir?: 'left' | 'right' | 'auto') => void) => () => void;
  onPreviewAction: (callback: (action: string) => void) => () => void;
}

const api: PetLiteApi = {
  getStatus: () => ipcRenderer.invoke('petlite:get-status'),
  getQuota: () => ipcRenderer.invoke('petlite:get-quota'),
  getSettings: () => ipcRenderer.invoke('petlite:get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('petlite:set-settings', patch),
  focusAntigravity: (conversationId) =>
    ipcRenderer.invoke('petlite:focus-antigravity', conversationId),
  markRead: (conversationId) => ipcRenderer.invoke('petlite:mark-read', conversationId),
  getInstalledPets: () => ipcRenderer.invoke('petlite:get-installed-pets'),
  refreshInstalledPets: () => ipcRenderer.invoke('petlite:refresh-installed-pets'),
  searchCatalog: (params) => ipcRenderer.invoke('petlite:search-catalog', params),
  installPet: (item) => ipcRenderer.invoke('petlite:install-pet', item),
  deletePet: (slug) => ipcRenderer.invoke('petlite:delete-pet', slug),
  openPetsFolder: () => ipcRenderer.invoke('petlite:open-pets-folder'),
  openExternal: (url) => ipcRenderer.invoke('petlite:open-external', url),
  openGallery: () => ipcRenderer.invoke('petlite:open-gallery'),
  getScreenBounds: () => ipcRenderer.invoke('petlite:get-screen-bounds'),
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('petlite:set-ignore-mouse', ignore),
  movePet: (dx, dy) => ipcRenderer.send('petlite:move-pet', dx, dy),
  showContextMenu: () => ipcRenderer.send('petlite:show-context-menu'),
  quit: () => ipcRenderer.send('petlite:quit'),
  onStatusChanged: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, snapshot: StatusSnapshot) =>
      callback(snapshot);
    ipcRenderer.on('petlite:status-changed', listener);
    return () => ipcRenderer.removeListener('petlite:status-changed', listener);
  },
  onSettingsChanged: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, settings: LiteSettings) =>
      callback(settings);
    ipcRenderer.on('petlite:settings-changed', listener);
    return () => ipcRenderer.removeListener('petlite:settings-changed', listener);
  },
  onPetsChanged: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, pets: InstalledPet[]) => callback(pets);
    ipcRenderer.on('petlite:pets-changed', listener);
    return () => ipcRenderer.removeListener('petlite:pets-changed', listener);
  },
  onTriggerWalk: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, dir?: 'left' | 'right' | 'auto') =>
      callback(dir);
    ipcRenderer.on('petlite:trigger-walk', listener);
    return () => ipcRenderer.removeListener('petlite:trigger-walk', listener);
  },
  onPreviewAction: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, action: string) => callback(action);
    ipcRenderer.on('petlite:preview-action', listener);
    return () => ipcRenderer.removeListener('petlite:preview-action', listener);
  }
};

contextBridge.exposeInMainWorld('petlite', api);
