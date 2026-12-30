import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { app, dialog, shell } from 'electron';
import { getAppDataDir } from './paths';

const DEFAULT_REPO_URL = 'https://github.com/K1wii429/agy-pet';

export interface UpdateCheckResult {
  ok: boolean;
  supported: boolean;
  hasUpdate: boolean;
  currentCommit?: string;
  latestCommit?: string;
  behindCount?: number;
  commits: string[];
  branch: string;
  repoDir?: string;
  repoUrl: string;
  error?: string;
}

function readInstallMeta(): { repoDir?: string; appDir?: string } {
  try {
    const p = path.join(getAppDataDir(), 'install.json');
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')) as {
        repoDir?: string;
        appDir?: string;
      };
      if (raw && typeof raw === 'object') return raw;
    }
  } catch {
    // ignore
  }
  return {};
}

export function resolveRepoDir(): string | undefined {
  const meta = readInstallMeta();
  const candidates = [
    process.env.AGY_PET_REPO_DIR,
    meta.repoDir,
    meta.appDir ? path.dirname(meta.appDir) : undefined,
    path.resolve(app.getAppPath(), '..'),
    app.getAppPath()
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, '.git')) &&
      fs.existsSync(path.join(dir, 'scripts', 'update.ps1'))
    ) {
      return dir;
    }
  }
  return undefined;
}

function runGit(cwd: string, args: string[], timeoutMs = 12_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        timeout: timeoutMs,
        windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || err.message || '').trim()));
          return;
        }
        resolve(stdout.trim());
      }
    );
  });
}

async function resolveRepoUrl(repoDir?: string): Promise<string> {
  if (!repoDir) return DEFAULT_REPO_URL;
  try {
    const remote = await runGit(repoDir, ['remote', 'get-url', 'origin'], 4_000);
    if (remote.startsWith('http://') || remote.startsWith('https://')) {
      return remote.replace(/\.git$/i, '');
    }
    const ssh = remote.match(/^git@github\.com:([^/]+\/[^/]+?)(?:\.git)?$/i);
    if (ssh) {
      return `https://github.com/${ssh[1]}`;
    }
  } catch {
    // fallback
  }
  return DEFAULT_REPO_URL;
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const repoDir = resolveRepoDir();
  const repoUrl = await resolveRepoUrl(repoDir);

  if (!repoDir) {
    return {
      ok: false,
      supported: false,
      hasUpdate: false,
      commits: [],
      branch: 'main',
      repoUrl,
      error: '未找到本地 Git 仓库目录，请前往 GitHub 仓库手动拉取更新。'
    };
  }

  try {
    const branch = (await runGit(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD'], 4_000)) || 'main';
    const localSha = await runGit(repoDir, ['rev-parse', 'HEAD'], 4_000);
    const localShort = localSha.slice(0, 7);

    const lsRemote = await runGit(
      repoDir,
      ['ls-remote', 'origin', `refs/heads/${branch}`],
      12_000
    );
    const remoteSha = lsRemote.split(/\s+/)[0]?.trim();
    if (!remoteSha) {
      return {
        ok: false,
        supported: true,
        hasUpdate: false,
        currentCommit: localShort,
        commits: [],
        branch,
        repoDir,
        repoUrl,
        error: `未能读取远端分支 ${branch} 的最新提交。`
      };
    }

    const remoteShort = remoteSha.slice(0, 7);
    if (localSha === remoteSha) {
      return {
        ok: true,
        supported: true,
        hasUpdate: false,
        currentCommit: localShort,
        latestCommit: remoteShort,
        behindCount: 0,
        commits: [],
        branch,
        repoDir,
        repoUrl
      };
    }

    let commits: string[] = [];
    let behindCount = 1;
    try {
      await runGit(repoDir, ['fetch', '--quiet', 'origin', branch], 15_000);
      const countStr = await runGit(
        repoDir,
        ['rev-list', '--count', `HEAD..origin/${branch}`],
        4_000
      );
      behindCount = Math.max(0, Number.parseInt(countStr, 10) || 0);
      if (behindCount === 0) {
        return {
          ok: true,
          supported: true,
          hasUpdate: false,
          currentCommit: localShort,
          latestCommit: remoteShort,
          behindCount: 0,
          commits: [],
          branch,
          repoDir,
          repoUrl
        };
      }
      const logOut = await runGit(
        repoDir,
        ['log', '--pretty=format:%h %s', `HEAD..origin/${branch}`, '-n', '5'],
        4_000
      );
      commits = logOut ? logOut.split(/\r?\n/).filter(Boolean) : [];
    } catch {
      // Keep hasUpdate true even if fetch/log fails
    }

    return {
      ok: true,
      supported: true,
      hasUpdate: true,
      currentCommit: localShort,
      latestCommit: remoteShort,
      behindCount,
      commits,
      branch,
      repoDir,
      repoUrl
    };
  } catch (err) {
    return {
      ok: false,
      supported: true,
      hasUpdate: false,
      commits: [],
      branch: 'main',
      repoDir,
      repoUrl,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

export function launchUpdateScript(repoDir: string): boolean {
  const scriptPath = path.join(repoDir, 'scripts', 'update.ps1');
  if (!fs.existsSync(scriptPath)) return false;

  const child = spawn(
    'cmd.exe',
    [
      '/c',
      'start',
      '""',
      'powershell.exe',
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      scriptPath,
      '-PauseOnError'
    ],
    {
      cwd: repoDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    }
  );
  child.unref();
  return true;
}

export async function runInteractiveUpdateCheck(
  onUpdateAvailabilityChange?: (hasUpdate: boolean, latestCommit?: string) => void
): Promise<void> {
  const result = await checkForUpdates();
  onUpdateAvailabilityChange?.(result.hasUpdate, result.latestCommit);

  if (!result.ok) {
    const choice = await dialog.showMessageBox({
      type: 'warning',
      title: 'agy-pet 检查更新',
      message: '暂时无法完成更新检查',
      detail: result.error || '请检查网络连接或 Git 配置后重试。',
      buttons: ['打开 GitHub 仓库', '关闭'],
      defaultId: 1,
      cancelId: 1
    });
    if (choice.response === 0) {
      void shell.openExternal(result.repoUrl);
    }
    return;
  }

  if (!result.hasUpdate) {
    const choice = await dialog.showMessageBox({
      type: 'info',
      title: 'agy-pet 检查更新',
      message: '当前已是最新版本',
      detail: `分支：${result.branch}\n当前提交：${result.currentCommit ?? 'unknown'}`,
      buttons: ['好', '打开 GitHub 仓库'],
      defaultId: 0,
      cancelId: 0
    });
    if (choice.response === 1) {
      void shell.openExternal(result.repoUrl);
    }
    return;
  }

  const lines = [
    `当前版本：${result.currentCommit ?? 'unknown'}`,
    `最新版本：${result.latestCommit ?? 'unknown'}（落后 ${result.behindCount ?? 1} 个提交）`
  ];
  if (result.commits.length > 0) {
    lines.push('', '最新更新内容：', ...result.commits.map((c) => `• ${c}`));
  }
  lines.push('', '点击「立即更新」会自动拉取代码、重新构建、同步插件并重启桌宠。你的设置与已下载的 Petdex 外观会完整保留。');

  const choice = await dialog.showMessageBox({
    type: 'info',
    title: 'agy-pet 发现新版本',
    message: '仓库有新版本可更新',
    detail: lines.join('\n'),
    buttons: ['立即更新', '打开 GitHub 仓库', '稍后'],
    defaultId: 0,
    cancelId: 2
  });

  if (choice.response === 0 && result.repoDir) {
    launchUpdateScript(result.repoDir);
  } else if (choice.response === 1) {
    void shell.openExternal(result.repoUrl);
  }
}
