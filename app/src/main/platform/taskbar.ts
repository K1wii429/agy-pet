import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { app, type BrowserWindow } from 'electron';

const exec = promisify(execFile);

function resolveWatcherExe(): string | null {
  const candidates = [
    path.join(app.getAppPath(), 'AgyPetWatcher.exe'),
    path.resolve(__dirname, '../../AgyPetWatcher.exe'),
    path.resolve(process.cwd(), 'AgyPetWatcher.exe')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function readNativeHandleValue(win: BrowserWindow): string | null {
  try {
    const buf = win.getNativeWindowHandle();
    if (buf.length >= 8) return buf.readBigInt64LE(0).toString();
    if (buf.length >= 4) return String(buf.readUInt32LE(0));
    return null;
  } catch {
    return null;
  }
}

/**
 * Ensures the window is strictly omitted from the Windows taskbar and Alt+Tab
 * by combining Electron's skipTaskbar with Win32 WS_EX_TOOLWINDOW (clearing WS_EX_APPWINDOW)
 * via the lightweight precompiled AgyPetWatcher.exe helper.
 */
export async function applyHiddenFromTaskbar(win: BrowserWindow): Promise<void> {
  if (win.isDestroyed()) return;
  try {
    win.setSkipTaskbar(true);
  } catch {
    // ignore
  }
  if (process.platform !== 'win32') return;
  const hwnd = readNativeHandleValue(win);
  const watcherExe = resolveWatcherExe();
  if (!hwnd || hwnd === '0' || !watcherExe) return;
  try {
    await exec(watcherExe, ['--hide-taskbar', hwnd], {
      windowsHide: true,
      timeout: 3_000
    });
  } catch {
    // Fall back to Electron's skipTaskbar if helper execution fails
  }
}
