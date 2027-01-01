import path from 'node:path';
import { BrowserWindow, screen } from 'electron';
import type { LiteSettings } from '@core/types';
import { getAppIcon } from './platform/app-icon';

export const PET_WINDOW_WIDTH = 280;
export const PET_WINDOW_HEIGHT = 360;

export interface VisibleContentBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function getVisiblePetBox(settings?: Pick<LiteSettings, 'petScale'>): VisibleContentBox {
  const scale = settings?.petScale ?? 0.9;
  const spriteW = Math.round(140 * scale);
  const spriteH = Math.round(152 * scale);
  const halfW = Math.max(66, Math.round(spriteW / 2) + 12);
  const centerX = PET_WINDOW_WIDTH / 2;

  const left = Math.max(4, Math.round(centerX - halfW));
  const right = Math.min(PET_WINDOW_WIDTH - 4, Math.round(centerX + halfW));
  const bottom = PET_WINDOW_HEIGHT - 6;
  const top = Math.max(4, bottom - spriteH - 42);
  return { left, top, right, bottom };
}

export function clampPetWindowPosition(
  x: number,
  y: number,
  settings?: Pick<LiteSettings, 'petScale'>
): { x: number; y: number } {
  const box = getVisiblePetBox(settings);
  const centerX = Math.round(x + (box.left + box.right) / 2);
  const centerY = Math.round(y + (box.top + box.bottom) / 2);

  const displays = screen.getAllDisplays();
  const display = screen.getDisplayNearestPoint({ x: centerX, y: centerY });
  const wa = display.workArea;

  const hasLeftNeighbor = displays.some(
    (d) =>
      d.id !== display.id &&
      d.workArea.x + d.workArea.width <= wa.x + 4 &&
      d.workArea.x + d.workArea.width >= wa.x - 40 &&
      d.workArea.y < wa.y + wa.height &&
      d.workArea.y + d.workArea.height > wa.y
  );
  const hasRightNeighbor = displays.some(
    (d) =>
      d.id !== display.id &&
      d.workArea.x >= wa.x + wa.width - 4 &&
      d.workArea.x <= wa.x + wa.width + 40 &&
      d.workArea.y < wa.y + wa.height &&
      d.workArea.y + d.workArea.height > wa.y
  );
  const hasTopNeighbor = displays.some(
    (d) =>
      d.id !== display.id &&
      d.workArea.y + d.workArea.height <= wa.y + 4 &&
      d.workArea.y + d.workArea.height >= wa.y - 40 &&
      d.workArea.x < wa.x + wa.width &&
      d.workArea.x + d.workArea.width > wa.x
  );
  const hasBottomNeighbor = displays.some(
    (d) =>
      d.id !== display.id &&
      d.workArea.y >= wa.y + wa.height - 4 &&
      d.workArea.y <= wa.y + wa.height + 40 &&
      d.workArea.x < wa.x + wa.width &&
      d.workArea.x + d.workArea.width > wa.x
  );

  const minX = wa.x - box.left;
  const maxX = wa.x + wa.width - box.right;
  const minY = wa.y - box.top;
  const maxY = wa.y + wa.height - box.bottom;

  let clampedX = x;
  if (!hasLeftNeighbor && clampedX < minX) clampedX = minX;
  if (!hasRightNeighbor && clampedX > maxX) clampedX = maxX;

  let clampedY = y;
  if (!hasTopNeighbor && clampedY < minY) clampedY = minY;
  if (!hasBottomNeighbor && clampedY > maxY) clampedY = maxY;

  return { x: Math.round(clampedX), y: Math.round(clampedY) };
}

export function getDefaultPetPosition(
  settings?: Pick<LiteSettings, 'petScale'>
): { x: number; y: number } {
  const { workArea } = screen.getPrimaryDisplay();
  const box = getVisiblePetBox(settings);
  return clampPetWindowPosition(
    workArea.x + workArea.width - box.right - 20,
    workArea.y + workArea.height - box.bottom - 6,
    settings
  );
}

export function resolveSafePetPosition(
  saved?: { x: number; y: number },
  settings?: Pick<LiteSettings, 'petScale'>
): { x: number; y: number } {
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) {
    return getDefaultPetPosition(settings);
  }
  return clampPetWindowPosition(saved.x, saved.y, settings);
}

export function setPetWindowPosition(win: BrowserWindow, x: number, y: number): void {
  win.setBounds(
    {
      x: Math.round(x),
      y: Math.round(y),
      width: PET_WINDOW_WIDTH,
      height: PET_WINDOW_HEIGHT
    },
    false
  );
}

export function ensureWindowOnScreen(
  win: BrowserWindow,
  settings?: Pick<LiteSettings, 'petScale'>
): { x: number; y: number } {
  const bounds = win.getBounds();
  const safe = clampPetWindowPosition(bounds.x, bounds.y, settings);
  if (
    safe.x !== bounds.x ||
    safe.y !== bounds.y ||
    bounds.width !== PET_WINDOW_WIDTH ||
    bounds.height !== PET_WINDOW_HEIGHT
  ) {
    setPetWindowPosition(win, safe.x, safe.y);
  }
  return safe;
}

export function getWindowDisplayBounds(
  win: BrowserWindow,
  settings?: Pick<LiteSettings, 'petScale'>
): {
  winX: number;
  winY: number;
  workX: number;
  workW: number;
  visLeft: number;
  visRight: number;
} {
  const [winX, winY] = win.getPosition();
  const box = getVisiblePetBox(settings);
  const display = screen.getDisplayNearestPoint({
    x: Math.round(winX + (box.left + box.right) / 2),
    y: Math.round(winY + (box.top + box.bottom) / 2)
  });
  const wa = display.workArea;
  return {
    winX,
    winY,
    workX: wa.x,
    workW: wa.width,
    visLeft: winX + box.left,
    visRight: winX + box.right
  };
}

function loadRendererRoute(win: BrowserWindow, hash: string): void {
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#/${hash}`);
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'), { hash: `/${hash}` });
  }
}

export function createPetWindow(settings: LiteSettings): BrowserWindow {
  const pos = resolveSafePetPosition(settings.petPosition, settings);

  const win = new BrowserWindow({
    width: PET_WINDOW_WIDTH,
    height: PET_WINDOW_HEIGHT,
    icon: getAppIcon(),
    x: pos.x,
    y: pos.y,
    show: false,
    transparent: true,
    frame: false,
    alwaysOnTop: settings.alwaysOnTop,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.setIgnoreMouseEvents(true, { forward: true });
  win.setSkipTaskbar(true);
  loadRendererRoute(win, 'pet');
  return win;
}

export function createGalleryWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 900,
    height: 660,
    minWidth: 700,
    minHeight: 500,
    icon: getAppIcon(),
    title: 'Petdex 外观图库 · Antigravity 极简桌宠',
    show: false,
    autoHideMenuBar: true,
    skipTaskbar: true,
    backgroundColor: '#0F1117',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.setSkipTaskbar(true);
  loadRendererRoute(win, 'gallery');
  return win;
}
