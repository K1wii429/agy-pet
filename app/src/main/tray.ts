import { Menu, Tray } from 'electron';
import { getAppIcon } from './platform/app-icon';

export interface TrayHandlers {
  focusAntigravity: () => void;
  openGallery: () => void;
  checkForUpdates: () => void;
  toggleVisible: () => boolean;
  toggleFollowAntigravity: () => boolean;
  toggleAlwaysOnTop: () => boolean;
  resetPosition: () => void;
  quit: () => void;
}

export interface TrayController {
  tray: Tray;
  setVisibleState: (visible: boolean) => void;
  setFollowAntigravity: (val: boolean) => void;
  setAlwaysOnTop: (val: boolean) => void;
  setUpdateAvailable: (hasUpdate: boolean, latestCommit?: string) => void;
}

export function createAppTray(
  handlers: TrayHandlers,
  initial: { visible: boolean; followAntigravity: boolean; alwaysOnTop: boolean }
): TrayController {
  const tray = new Tray(getAppIcon());
  tray.setToolTip('agy-pet · Antigravity 极简桌宠');

  let visible = initial.visible;
  let followAntigravity = initial.followAntigravity;
  let alwaysOnTop = initial.alwaysOnTop;
  let updateAvailable = false;
  let latestCommit: string | undefined;

  const rebuildMenu = () => {
    const updateLabel = updateAvailable
      ? `发现新版本 (${latestCommit ?? 'new'}) · 点击更新...`
      : '检查更新...';

    const menu = Menu.buildFromTemplate([
      {
        label: visible ? '隐藏桌宠' : '开启显示桌宠',
        click: () => {
          visible = handlers.toggleVisible();
          rebuildMenu();
        }
      },
      {
        label: followAntigravity ? '✓ 随 Antigravity 自动启停' : '随 Antigravity 自动启停',
        click: () => {
          followAntigravity = handlers.toggleFollowAntigravity();
          rebuildMenu();
        }
      },
      { type: 'separator' },
      {
        label: '回到 Antigravity 当前任务',
        click: () => handlers.focusAntigravity()
      },
      {
        label: '挑选 Petdex 外观...',
        click: () => handlers.openGallery()
      },
      {
        label: updateLabel,
        click: () => handlers.checkForUpdates()
      },
      { type: 'separator' },
      {
        label: alwaysOnTop ? '✓ 窗口置顶' : '窗口置顶',
        click: () => {
          alwaysOnTop = handlers.toggleAlwaysOnTop();
          rebuildMenu();
        }
      },
      {
        label: '回到屏幕右下角',
        click: () => handlers.resetPosition()
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => handlers.quit()
      }
    ]);
    tray.setContextMenu(menu);
  };

  rebuildMenu();
  tray.on('click', () => {
    visible = handlers.toggleVisible();
    rebuildMenu();
  });

  return {
    tray,
    setVisibleState: (val: boolean) => {
      if (visible === val) return;
      visible = val;
      rebuildMenu();
    },
    setFollowAntigravity: (val: boolean) => {
      if (followAntigravity === val) return;
      followAntigravity = val;
      rebuildMenu();
    },
    setAlwaysOnTop: (val: boolean) => {
      if (alwaysOnTop === val) return;
      alwaysOnTop = val;
      rebuildMenu();
    },
    setUpdateAvailable: (hasUpdate: boolean, commit?: string) => {
      if (updateAvailable === hasUpdate && latestCommit === commit) return;
      updateAvailable = hasUpdate;
      latestCommit = commit;
      tray.setToolTip(
        hasUpdate
          ? `agy-pet · 发现新版本 (${commit ?? 'new'})`
          : 'agy-pet · Antigravity 极简桌宠'
      );
      rebuildMenu();
    }
  };
}
