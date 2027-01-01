import {
  BrowserWindow,
  Menu,
  app,
  ipcMain,
  protocol,
  screen,
  shell,
  type MenuItemConstructorOptions
} from 'electron';
import { StatusAggregator } from '@core/status-aggregator';
import type {
  HookEvent,
  InstalledPet,
  LiteSettings,
  PetdexCatalogItem,
  StatusSnapshot
} from '@core/types';
import { BridgeServer } from './bridge/server';
import { AntigravityTaskCollector } from './ingest/task-collector';
import { PetdexManager } from './petdex/manager';
import { focusAntigravityWindow } from './platform/focus';
import { FullscreenMonitor } from './platform/fullscreen';
import { applyHiddenFromTaskbar } from './platform/taskbar';
import { createLocalQuotaReader } from './quota/local';
import { SettingsStore } from './settings';
import { createAppTray, type TrayController } from './tray';
import { checkForUpdates, runInteractiveUpdateCheck } from './updater';
import {
  clampPetWindowPosition,
  createGalleryWindow,
  createPetWindow,
  ensureWindowOnScreen,
  getDefaultPetPosition,
  getWindowDisplayBounds,
  setPetWindowPosition
} from './windows';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'petdex-local',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
]);

let petWindow: BrowserWindow | null = null;
let galleryWindow: BrowserWindow | null = null;
let bridgeServer: BridgeServer | null = null;
let fullscreenMonitor: FullscreenMonitor | null = null;
let appTrayController: TrayController | null = null;

const settingsStore = new SettingsStore();
const aggregator = new StatusAggregator();
const collector = new AntigravityTaskCollector();
const petdexManager = new PetdexManager();
const getQuota = createLocalQuotaReader();

let broadcastTimer: NodeJS.Timeout | null = null;
let posSaveTimer: NodeJS.Timeout | null = null;
let ingestRunning = false;
let userHiddenViaTray = settingsStore.get().petHidden;
let hiddenByFullscreen = false;
let updateAvailable = false;
let latestRemoteCommit: string | undefined;

function handleUpdateAvailability(hasUpdate: boolean, commit?: string): void {
  updateAvailable = hasUpdate;
  latestRemoteCommit = commit;
  appTrayController?.setUpdateAvailable(hasUpdate, commit);
}

function sendToAllWindows(channel: string, payload: unknown): void {
  for (const w of [petWindow, galleryWindow]) {
    if (w && !w.isDestroyed()) {
      w.webContents.send(channel, payload);
    }
  }
}

function broadcastStatus(snapshot?: StatusSnapshot): void {
  sendToAllWindows('petlite:status-changed', snapshot ?? aggregator.getSnapshot());
}

function broadcastSettings(settings: LiteSettings): void {
  sendToAllWindows('petlite:settings-changed', settings);
}

function broadcastInstalledPets(pets?: InstalledPet[]): void {
  sendToAllWindows('petlite:pets-changed', pets ?? petdexManager.listInstalled());
}

function scheduleBroadcast(): void {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    broadcastStatus();
  }, 60);
}

function schedulePositionSave(): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  if (posSaveTimer) clearTimeout(posSaveTimer);
  posSaveTimer = setTimeout(() => {
    posSaveTimer = null;
    if (!petWindow || petWindow.isDestroyed()) return;
    const [x, y] = petWindow.getPosition();
    settingsStore.update({ petPosition: { x, y } });
  }, 300);
}

function setPetVisibility(visible: boolean): boolean {
  userHiddenViaTray = !visible;
  settingsStore.update({ petHidden: userHiddenViaTray });
  if (petWindow && !petWindow.isDestroyed()) {
    if (visible) {
      hiddenByFullscreen = false;
      petWindow.showInactive();
    } else {
      petWindow.hide();
    }
  }
  appTrayController?.setVisibleState(visible);
  broadcastSettings(settingsStore.get());
  return visible;
}

function handleIncomingHook(event: HookEvent): void {
  aggregator.ingestHook(event);
  scheduleBroadcast();
  if (event.kind === 'PostInvocation' || event.kind === 'Stop') {
    void refreshIngest();
  }
}

async function refreshIngest(includeDb = true): Promise<void> {
  if (ingestRunning) return;
  ingestRunning = true;
  try {
    const { metas, tails, isInitialScan } = await collector.refresh(includeDb);
    let statusChanged = false;
    if (metas.length > 0) {
      statusChanged = aggregator.syncDbSessions(metas) || statusChanged;
    }
    for (const tail of tails) {
      statusChanged = aggregator.ingestTranscriptTail(tail, isInitialScan) || statusChanged;
    }
    if (statusChanged) {
      broadcastStatus();
    }
  } finally {
    ingestRunning = false;
  }
}

function openGalleryWindow(): void {
  if (galleryWindow && !galleryWindow.isDestroyed()) {
    void applyHiddenFromTaskbar(galleryWindow).finally(() => {
      if (galleryWindow && !galleryWindow.isDestroyed()) {
        galleryWindow.show();
        galleryWindow.focus();
      }
    });
    return;
  }
  const win = createGalleryWindow();
  galleryWindow = win;
  let galleryShown = false;
  const revealGallery = () => {
    if (galleryShown || win.isDestroyed()) return;
    galleryShown = true;
    void applyHiddenFromTaskbar(win).finally(() => {
      if (!win.isDestroyed()) {
        win.setSkipTaskbar(true);
        win.show();
        win.focus();
      }
    });
  };
  win.once('ready-to-show', revealGallery);
  win.webContents.once('did-finish-load', () => {
    setTimeout(revealGallery, 400);
  });
  win.on('show', () => {
    if (!win.isDestroyed()) {
      void applyHiddenFromTaskbar(win);
    }
  });
  win.on('closed', () => {
    if (galleryWindow === win) {
      galleryWindow = null;
    }
  });
}

function syncFullscreenMonitor(): void {
  if (settingsStore.get().fullscreenYield === 'hide') {
    fullscreenMonitor?.start();
  } else {
    fullscreenMonitor?.stop();
  }
}

function applySettingsPatch(patch: Partial<LiteSettings>): LiteSettings {
  const updated = settingsStore.update(patch);
  if (typeof patch.alwaysOnTop === 'boolean') {
    if (petWindow && !petWindow.isDestroyed()) {
      petWindow.setAlwaysOnTop(patch.alwaysOnTop);
    }
    appTrayController?.setAlwaysOnTop(patch.alwaysOnTop);
  }
  if (typeof patch.followAntigravity === 'boolean') {
    appTrayController?.setFollowAntigravity(patch.followAntigravity);
  }
  if (typeof patch.petHidden === 'boolean') {
    userHiddenViaTray = patch.petHidden;
    appTrayController?.setVisibleState(!patch.petHidden);
    if (petWindow && !petWindow.isDestroyed()) {
      if (patch.petHidden) petWindow.hide();
      else petWindow.showInactive();
    }
  }
  if (patch.fullscreenYield !== undefined) {
    syncFullscreenMonitor();
  }
  if (patch.petScale !== undefined && petWindow && !petWindow.isDestroyed()) {
    ensureWindowOnScreen(petWindow, updated);
  }
  broadcastSettings(updated);
  return updated;
}

async function focusConversation(conversationId?: string): Promise<boolean> {
  const target = aggregator.getConversationToFocus(conversationId);
  if (!target) return focusAntigravityWindow();
  const meta = collector.getConversationMeta(target.conversationId);
  const ok = await focusAntigravityWindow({
    ...target,
    title: meta?.title || target.title,
    workspace: meta?.workspace ?? target.workspace
  });
  if (ok) {
    const snap = aggregator.markRead(target.conversationId);
    broadcastStatus(snap);
  }
  return ok;
}

function showPetContextMenu(): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  const s = settingsStore.get();
  const installed = petdexManager.listInstalled();
  const scales = [0.6, 0.75, 0.9, 1.05, 1.2, 1.35];

  const installedSubmenu: MenuItemConstructorOptions[] =
    installed.length > 0
      ? installed.map((pet) => ({
          label: pet.displayName,
          type: 'radio',
          checked: s.activePetSlug === pet.slug,
          click: () => applySettingsPatch({ activePetSlug: pet.slug })
        }))
      : [{ label: '暂无本地外观', enabled: false }];

  const template: MenuItemConstructorOptions[] = [
    {
      label: '回到 Antigravity 当前任务',
      click: () => {
        menu.closePopup(petWindow ?? undefined);
        void focusConversation();
      }
    },
    { type: 'separator' },
    {
      label: '挑选 Petdex 外观...',
      click: () => openGalleryWindow()
    },
    {
      label: '切换已下载外观',
      submenu: installedSubmenu
    },
    { type: 'separator' },
    {
      label: '缩放大小',
      submenu: scales.map((sc) => ({
        label: `${Math.round(sc * 100)}%`,
        type: 'radio',
        checked: Math.abs(s.petScale - sc) < 0.02,
        click: () => applySettingsPatch({ petScale: sc })
      }))
    },
    {
      label: '显示底部状态标签',
      type: 'checkbox',
      checked: s.showStatusPill,
      click: () => applySettingsPatch({ showStatusPill: !s.showStatusPill })
    },
    {
      label: '动作预览',
      submenu: [
        {
          label: '待机呼吸',
          click: () => petWindow?.webContents.send('petlite:preview-action', 'idle')
        },
        {
          label: '思考 / 查资料',
          click: () => petWindow?.webContents.send('petlite:preview-action', 'think')
        },
        {
          label: '写代码 / 跑终端',
          click: () => petWindow?.webContents.send('petlite:preview-action', 'typing')
        },
        {
          label: '开心欢呼',
          click: () => petWindow?.webContents.send('petlite:preview-action', 'cheer')
        },
        {
          label: '招手打招呼',
          click: () => petWindow?.webContents.send('petlite:preview-action', 'wave')
        },
        {
          label: '打盹 / 等待',
          click: () => petWindow?.webContents.send('petlite:preview-action', 'sleep')
        },
        {
          label: '出错慌张',
          click: () => petWindow?.webContents.send('petlite:preview-action', 'panic')
        },
        { type: 'separator' },
        {
          label: '向左散步',
          click: () => petWindow?.webContents.send('petlite:trigger-walk', 'left')
        },
        {
          label: '向右散步',
          click: () => petWindow?.webContents.send('petlite:trigger-walk', 'right')
        },
        {
          label: '随机散步一圈',
          click: () => petWindow?.webContents.send('petlite:trigger-walk', 'auto')
        },
        { type: 'separator' },
        {
          label: '恢复自动监听',
          click: () => petWindow?.webContents.send('petlite:preview-action', '__clear__')
        }
      ]
    },
    {
      label: '闲置自主散步',
      type: 'checkbox',
      checked: s.petWalkEnabled,
      click: () => applySettingsPatch({ petWalkEnabled: !s.petWalkEnabled })
    },
    {
      label: '随 Antigravity 自动启停',
      type: 'checkbox',
      checked: s.followAntigravity,
      click: () => applySettingsPatch({ followAntigravity: !s.followAntigravity })
    },
    {
      label: '窗口置顶',
      type: 'checkbox',
      checked: s.alwaysOnTop,
      click: () => applySettingsPatch({ alwaysOnTop: !s.alwaysOnTop })
    },
    {
      label: '全屏自动隐藏',
      type: 'checkbox',
      checked: s.fullscreenYield === 'hide',
      click: () =>
        applySettingsPatch({
          fullscreenYield: s.fullscreenYield === 'hide' ? 'off' : 'hide'
        })
    },
    {
      label: '回到屏幕右下角',
      click: () => {
        if (!petWindow || petWindow.isDestroyed()) return;
        const pos = getDefaultPetPosition(settingsStore.get());
        setPetWindowPosition(petWindow, pos.x, pos.y);
        settingsStore.update({ petPosition: pos });
      }
    },
    { type: 'separator' },
    {
      label: updateAvailable
        ? `发现新版本 (${latestRemoteCommit ?? 'new'}) · 点击更新...`
        : '检查更新...',
      click: () => {
        void runInteractiveUpdateCheck(handleUpdateAvailability);
      }
    },
    {
      label: '隐藏桌宠（保留托盘）',
      click: () => {
        setPetVisibility(false);
      }
    },
    {
      label: '退出桌宠',
      click: () => app.quit()
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  menu.popup({
    window: petWindow,
    callback: () => {
      if (petWindow && !petWindow.isDestroyed() && petWindow.isVisible()) {
        petWindow.setIgnoreMouseEvents(true, { forward: true });
      }
    }
  });
}

function registerIpc(): void {
  ipcMain.handle('petlite:get-status', () => aggregator.getSnapshot());
  ipcMain.handle('petlite:get-quota', () => getQuota());
  ipcMain.handle('petlite:get-settings', () => settingsStore.get());
  ipcMain.handle('petlite:set-settings', (_e, patch: Partial<LiteSettings>) =>
    applySettingsPatch(patch)
  );

  ipcMain.handle('petlite:focus-antigravity', async (_e, conversationId?: string) => {
    const ok = await focusConversation(conversationId);
    return { ok };
  });

  ipcMain.handle('petlite:mark-read', (_e, conversationId: string) => {
    const snap = aggregator.markRead(conversationId);
    broadcastStatus(snap);
    return snap;
  });

  ipcMain.handle('petlite:get-installed-pets', () => petdexManager.listInstalled());
  ipcMain.handle('petlite:refresh-installed-pets', () => {
    const list = petdexManager.refreshInstalled();
    broadcastInstalledPets(list);
    return list;
  });

  ipcMain.handle(
    'petlite:search-catalog',
    async (
      _e,
      params: {
        query?: string;
        kind?: string;
        page?: number;
        pageSize?: number;
        forceRefresh?: boolean;
      }
    ) => petdexManager.searchCatalog(params)
  );

  ipcMain.handle('petlite:install-pet', async (_e, item: PetdexCatalogItem) => {
    const installed = await petdexManager.installPet(item);
    const list = petdexManager.listInstalled();
    broadcastInstalledPets(list);
    applySettingsPatch({ activePetSlug: installed.slug });
    return { ok: true, pet: installed, installed: list };
  });

  ipcMain.handle('petlite:delete-pet', (_e, slug: string) => {
    const ok = petdexManager.deletePet(slug);
    const list = petdexManager.listInstalled();
    if (ok && settingsStore.get().activePetSlug === slug && list.length > 0) {
      applySettingsPatch({ activePetSlug: list[0].slug });
    }
    broadcastInstalledPets(list);
    return { ok, installed: list };
  });

  ipcMain.handle('petlite:open-pets-folder', () => {
    petdexManager.openPetsFolder();
    return { ok: true };
  });

  ipcMain.handle('petlite:open-external', async (_e, rawUrl: string) => {
    try {
      const parsed = new URL(String(rawUrl));
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('petlite:open-gallery', () => {
    openGalleryWindow();
    return { ok: true };
  });

  ipcMain.handle('petlite:get-screen-bounds', () => {
    if (!petWindow || petWindow.isDestroyed()) return null;
    return getWindowDisplayBounds(petWindow, settingsStore.get());
  });

  ipcMain.on('petlite:set-ignore-mouse', (_e, ignore: boolean) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    if (ignore) {
      petWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      petWindow.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('petlite:move-pet', (_e, dx: number, dy: number) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    const bounds = petWindow.getBounds();
    const next = clampPetWindowPosition(bounds.x + dx, bounds.y + dy, settingsStore.get());
    if (next.x !== bounds.x || next.y !== bounds.y) {
      setPetWindowPosition(petWindow, next.x, next.y);
      schedulePositionSave();
    }
  });

  ipcMain.on('petlite:show-context-menu', () => {
    showPetContextMenu();
  });

  ipcMain.on('petlite:quit', () => {
    app.quit();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock || process.argv.includes('--antigravity-auto-quit')) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--antigravity-auto-quit')) {
      app.quit();
      return;
    }
    if (argv.includes('--antigravity-auto-launch')) {
      return;
    }
    setPetVisibility(true);
  });

  app.whenReady().then(async () => {
    petdexManager.refreshInstalled();
    petdexManager.registerProtocol();

    bridgeServer = new BridgeServer(handleIncomingHook, {
      onSelectPet: (slug) => {
        const list = petdexManager.refreshInstalled();
        const found = list.find((p) => p.slug === slug);
        if (!found) {
          return { ok: false, error: `Pet not found: ${slug}` };
        }
        broadcastInstalledPets(list);
        applySettingsPatch({ activePetSlug: found.slug });
        return { ok: true, activePetSlug: found.slug };
      },
      onReloadPets: () => {
        const list = petdexManager.refreshInstalled();
        broadcastInstalledPets(list);
        return {
          ok: true,
          count: list.length,
          activePetSlug: settingsStore.get().activePetSlug
        };
      },
      onOpenGallery: () => {
        openGalleryWindow();
      },
      onSetVisibility: (mode) => {
        const currentVisible = !userHiddenViaTray && Boolean(petWindow?.isVisible());
        const next = mode === 'show' ? true : mode === 'hide' ? false : !currentVisible;
        const visible = setPetVisibility(next);
        return { ok: true, visible };
      },
      onFollowQuit: () => {
        app.quit();
      },
      onGetPetStatus: () => ({
        activePetSlug: settingsStore.get().activePetSlug,
        installedSlugs: petdexManager.listInstalled().map((p) => p.slug),
        visible: !userHiddenViaTray,
        followAntigravity: settingsStore.get().followAntigravity
      })
    });
    await bridgeServer.start();

    registerIpc();
    const initialSettings = settingsStore.get();
    userHiddenViaTray = initialSettings.petHidden;
    const window = createPetWindow(initialSettings);
    petWindow = window;

    let petReadyToShow = false;
    let petRevealTriggered = false;
    const showPetWhenReady = () => {
      if (
        petReadyToShow &&
        !userHiddenViaTray &&
        !hiddenByFullscreen &&
        !window.isDestroyed() &&
        !window.isVisible()
      ) {
        window.setSkipTaskbar(true);
        window.showInactive();
      }
    };
    const revealPet = () => {
      if (petRevealTriggered || window.isDestroyed()) return;
      petRevealTriggered = true;
      petReadyToShow = true;
      void applyHiddenFromTaskbar(window).finally(() => {
        showPetWhenReady();
      });
    };
    window.on('show', () => {
      if (!window.isDestroyed()) {
        void applyHiddenFromTaskbar(window);
      }
    });
    window.once('ready-to-show', revealPet);
    window.webContents.once('did-finish-load', () => {
      setTimeout(revealPet, 500);
    });

    const handleDisplayChange = () => {
      if (!petWindow || petWindow.isDestroyed()) return;
      const safe = ensureWindowOnScreen(petWindow, settingsStore.get());
      settingsStore.update({ petPosition: safe });
    };
    screen.on('display-removed', handleDisplayChange);
    screen.on('display-metrics-changed', handleDisplayChange);

    fullscreenMonitor = new FullscreenMonitor((isFs) => {
      if (window.isDestroyed()) return;
      if (isFs) {
        hiddenByFullscreen = !userHiddenViaTray;
        if (window.isVisible()) window.hide();
      } else if (hiddenByFullscreen) {
        hiddenByFullscreen = false;
        showPetWhenReady();
      }
    });
    syncFullscreenMonitor();

    void petdexManager.ensureStarterPet(initialSettings.activePetSlug).then((starter) => {
      if (starter) {
        broadcastInstalledPets();
        if (settingsStore.get().activePetSlug !== starter.slug) {
          applySettingsPatch({ activePetSlug: starter.slug });
        }
      }
    });

    void refreshIngest().then(() => {
      bridgeServer?.replaySpool();
    });

    appTrayController = createAppTray(
      {
        focusAntigravity: () => void focusConversation(),
        openGallery: () => openGalleryWindow(),
        checkForUpdates: () => void runInteractiveUpdateCheck(handleUpdateAvailability),
        toggleVisible: () => setPetVisibility(userHiddenViaTray),
        toggleFollowAntigravity: () => {
          const next = !settingsStore.get().followAntigravity;
          applySettingsPatch({ followAntigravity: next });
          return next;
        },
        toggleAlwaysOnTop: () => {
          const next = !settingsStore.get().alwaysOnTop;
          applySettingsPatch({ alwaysOnTop: next });
          return next;
        },
        resetPosition: () => {
          if (!petWindow) return;
          const pos = getDefaultPetPosition(settingsStore.get());
          setPetWindowPosition(petWindow, pos.x, pos.y);
          settingsStore.update({ petPosition: pos });
          setPetVisibility(true);
        },
        quit: () => app.quit()
      },
      {
        visible: !initialSettings.petHidden,
        followAntigravity: initialSettings.followAntigravity,
        alwaysOnTop: initialSettings.alwaysOnTop
      }
    );

    const ingestTimer = setInterval(() => {
      void refreshIngest(true);
    }, 750);

    const sweepTimer = setInterval(() => {
      if (aggregator.sweepStale()) {
        broadcastStatus();
      }
    }, 5_000);

    const runSilentUpdateCheck = () => {
      void checkForUpdates().then((res) => {
        if (res.ok) {
          handleUpdateAvailability(res.hasUpdate, res.latestCommit);
        }
      });
    };
    const initialUpdateTimer = setTimeout(runSilentUpdateCheck, 15_000);
    const periodicUpdateTimer = setInterval(runSilentUpdateCheck, 6 * 60 * 60 * 1000);

    app.once('before-quit', () => {
      clearInterval(ingestTimer);
      clearInterval(sweepTimer);
      clearTimeout(initialUpdateTimer);
      clearInterval(periodicUpdateTimer);
      if (broadcastTimer) clearTimeout(broadcastTimer);
      if (posSaveTimer) clearTimeout(posSaveTimer);
    });
  });

  app.on('before-quit', () => {
    hiddenByFullscreen = false;
    fullscreenMonitor?.stop();
    bridgeServer?.stop();
    if (appTrayController && !appTrayController.tray.isDestroyed()) {
      appTrayController.tray.destroy();
    }
    if (galleryWindow && !galleryWindow.isDestroyed()) {
      galleryWindow.destroy();
    }
    if (petWindow && !petWindow.isDestroyed()) {
      petWindow.destroy();
    }
    const forceExit = setTimeout(() => app.exit(0), 150);
    forceExit.unref();
  });

  app.on('window-all-closed', () => {
    // Keep alive in system tray
  });
}
