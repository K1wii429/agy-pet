#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');

const PETDEX_MANIFEST_URL = 'https://petdex.dev/api/manifest';

function getDataDir() {
  if (process.env.AGY_PET_DATA_DIR) return process.env.AGY_PET_DATA_DIR;
  if (process.env.AGPET_LITE_DATA_DIR) return process.env.AGPET_LITE_DATA_DIR;
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'agy-pet');
  }
  return path.join(os.homedir(), '.local', 'share', 'agy-pet');
}

function readInstallMeta() {
  const candidates = [
    path.join(__dirname, '..', 'install.json'),
    path.join(getDataDir(), 'install.json')
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const raw = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
        if (raw && typeof raw === 'object') return raw;
      }
    } catch {
      // ignore
    }
  }
  return {};
}

function getAppDir() {
  const meta = readInstallMeta();
  return (
    process.env.AGY_PET_APP_DIR ||
    process.env.AGPET_LITE_APP_DIR ||
    meta.appDir ||
    path.resolve(__dirname, '..', '..', 'app')
  );
}

function getRepoDir() {
  const meta = readInstallMeta();
  return (
    process.env.AGY_PET_REPO_DIR ||
    meta.repoDir ||
    path.dirname(getAppDir())
  );
}

function getTaskName() {
  const meta = readInstallMeta();
  return process.env.AGY_PET_TASK_NAME || meta.taskName || 'AgyPetWatcher';
}

function getPetsDir() {
  const dir = path.join(os.homedir(), '.petdex', 'pets');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sanitizeSlug(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || `pet-${Date.now()}`;
}

function readBridge() {
  try {
    const p = path.join(getDataDir(), 'bridge.json');
    if (!fs.existsSync(p)) return null;
    const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    return raw && raw.port && raw.token ? raw : null;
  } catch {
    return null;
  }
}

function bridgeRequest(method, urlPath, payload) {
  const bridge = readBridge();
  if (!bridge) return Promise.resolve({ ok: false, error: 'bridge_not_running' });

  return new Promise((resolve) => {
    const body = payload !== undefined ? Buffer.from(JSON.stringify(payload), 'utf8') : null;
    const headers = { 'X-Agpet-Token': String(bridge.token) };
    if (body) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = body.length;
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(bridge.port),
        path: urlPath,
        method,
        timeout: 2500,
        headers
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: JSON.parse(text) });
          } catch {
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: text });
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'timeout' });
    });
    req.on('error', (err) => resolve({ ok: false, error: err.message }));
    if (body) req.end(body);
    else req.end();
  });
}

async function ensureRunning() {
  const health = await bridgeRequest('GET', '/v1/health');
  if (health.ok) return { alreadyRunning: true, health: health.data };

  try {
    execFileSync('schtasks.exe', ['/run', '/tn', getTaskName()], {
      windowsHide: true,
      stdio: 'ignore'
    });
  } catch {
    const appDir = getAppDir();
    const electronExe = path.join(appDir, 'node_modules', 'electron', 'dist', 'electron.exe');
    if (!fs.existsSync(electronExe)) {
      throw new Error(`Desktop pet binary not found at ${electronExe}`);
    }
    const child = spawn(electronExe, ['.'], {
      cwd: appDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
  }

  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 350));
    const probe = await bridgeRequest('GET', '/v1/health');
    if (probe.ok) return { alreadyRunning: false, launched: true, health: probe.data };
  }
  return { alreadyRunning: false, launched: true, warning: 'bridge_wait_timeout' };
}

function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[k] = next;
        i += 1;
      } else {
        flags[k] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}

async function importFromPetdexSlug(slugOrUrl, customName) {
  let slug = slugOrUrl.trim();
  const urlMatch = slug.match(/petdex\.dev\/(?:[a-z]{2}\/)?pets\/([a-z0-9_-]+)/i);
  if (urlMatch) slug = urlMatch[1];
  slug = sanitizeSlug(slug);

  const res = await fetch(PETDEX_MANIFEST_URL, {
    headers: { 'User-Agent': 'agy-pet-plugin/1.0' },
    signal: AbortSignal.timeout(20_000)
  });
  if (!res.ok) throw new Error(`Failed to fetch Petdex manifest: HTTP ${res.status}`);
  const manifest = await res.json();
  const pets = Array.isArray(manifest.pets) ? manifest.pets : [];
  const item =
    pets.find((p) => p.slug.toLowerCase() === slug) ||
    pets.find((p) => p.displayName.toLowerCase() === slugOrUrl.trim().toLowerCase());
  if (!item) {
    throw new Error(`Pet "${slugOrUrl}" not found in Petdex manifest (${pets.length} pets)`);
  }

  const targetSlug = sanitizeSlug(item.slug);
  const targetDir = path.join(getPetsDir(), targetSlug);
  fs.mkdirSync(targetDir, { recursive: true });

  const extMatch = item.spritesheetUrl.match(/\.(webp|png)(?:\?|$)/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'webp';
  const spriteFile = `spritesheet.${ext}`;

  const [spriteRes, jsonRes] = await Promise.all([
    fetch(item.spritesheetUrl, { signal: AbortSignal.timeout(25_000) }),
    fetch(item.petJsonUrl, { signal: AbortSignal.timeout(15_000) }).catch(() => null)
  ]);
  if (!spriteRes.ok) throw new Error(`Sprite download failed: HTTP ${spriteRes.status}`);
  fs.writeFileSync(path.join(targetDir, spriteFile), Buffer.from(await spriteRes.arrayBuffer()));

  let meta = {};
  if (jsonRes && jsonRes.ok) {
    try {
      meta = await jsonRes.json();
    } catch {
      meta = {};
    }
  }
  const merged = {
    ...meta,
    id: targetSlug,
    displayName: customName || meta.displayName || item.displayName || targetSlug,
    submittedBy: meta.submittedBy || item.submittedBy || 'Petdex',
    kind: meta.kind || item.kind || 'creature',
    spriteVersionNumber: meta.spriteVersionNumber || item.spriteVersionNumber,
    spritesheetPath: spriteFile
  };
  fs.writeFileSync(path.join(targetDir, 'pet.json'), JSON.stringify(merged, null, 2), 'utf8');
  return { slug: targetSlug, dir: targetDir, meta: merged };
}

function importFromLocalFile(filePath, flags) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Source file not found: ${abs}`);
  }
  const ext = path.extname(abs).toLowerCase();
  const baseName = path.basename(abs, ext);
  const slug = sanitizeSlug(flags.slug || baseName);
  const displayName = flags.name || baseName;
  const targetDir = path.join(getPetsDir(), slug);
  fs.mkdirSync(targetDir, { recursive: true });

  if (ext === '.zip') {
    const tmpDir = path.join(os.tmpdir(), `agypet-zip-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Expand-Archive -LiteralPath '${abs.replace(/'/g, "''")}' -DestinationPath '${tmpDir.replace(/'/g, "''")}' -Force`
      ],
      { windowsHide: true }
    );
    const findFirst = (dir, regex) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          const hit = findFirst(full, regex);
          if (hit) return hit;
        } else if (regex.test(entry.name)) {
          return full;
        }
      }
      return null;
    };
    const spriteSrc = findFirst(tmpDir, /^(spritesheet|sprite)\.(webp|png)$/i) || findFirst(tmpDir, /\.(webp|png)$/i);
    if (!spriteSrc) throw new Error('ZIP does not contain a .webp or .png spritesheet');
    const jsonSrc = findFirst(tmpDir, /^(pet|petjson)\.json$/i);

    const spriteExt = path.extname(spriteSrc).toLowerCase();
    const spriteFile = `spritesheet${spriteExt}`;
    fs.copyFileSync(spriteSrc, path.join(targetDir, spriteFile));

    let meta = {};
    if (jsonSrc) {
      try {
        meta = JSON.parse(fs.readFileSync(jsonSrc, 'utf8'));
      } catch {
        meta = {};
      }
    }
    const merged = {
      ...meta,
      id: slug,
      displayName: flags.name || meta.displayName || displayName,
      submittedBy: flags.author || meta.submittedBy || 'custom',
      kind: flags.kind || meta.kind || 'character',
      spritesheetPath: spriteFile
    };
    fs.writeFileSync(path.join(targetDir, 'pet.json'), JSON.stringify(merged, null, 2), 'utf8');
    fs.rmSync(tmpDir, { recursive: true, force: true });
    return { slug, dir: targetDir, meta: merged };
  }

  if (!['.webp', '.png', '.jpg', '.jpeg'].includes(ext)) {
    throw new Error(`Unsupported file extension: ${ext}`);
  }
  const spriteFile = `spritesheet${ext}`;
  fs.copyFileSync(abs, path.join(targetDir, spriteFile));

  const meta = {
    id: slug,
    displayName,
    description: flags.description || `Custom pet imported from ${path.basename(abs)}`,
    submittedBy: flags.author || 'custom',
    kind: flags.kind || 'character',
    spritesheetPath: spriteFile
  };
  fs.writeFileSync(path.join(targetDir, 'pet.json'), JSON.stringify(meta, null, 2), 'utf8');
  return { slug, dir: targetDir, meta };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { flags, positional } = parseFlags(rest);

  if (!cmd || cmd === 'status') {
    const health = await bridgeRequest('GET', '/v1/health');
    const petsDir = getPetsDir();
    const localFolders = fs
      .readdirSync(petsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    console.log(JSON.stringify({ running: health.ok, health: health.data ?? null, localPetsDir: petsDir, localFolders }, null, 2));
    return;
  }

  if (cmd === 'launch') {
    const res = await ensureRunning();
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'select') {
    const slug = sanitizeSlug(positional[0] || flags.slug);
    await ensureRunning();
    const res = await bridgeRequest('POST', '/v1/pet/select', { slug });
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exit(1);
    return;
  }

  if (cmd === 'reload') {
    await ensureRunning();
    const res = await bridgeRequest('POST', '/v1/pet/reload', {});
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'gallery') {
    await ensureRunning();
    const res = await bridgeRequest('POST', '/v1/pet/open-gallery', {});
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'show' || cmd === 'hide' || cmd === 'toggle') {
    if (cmd === 'show') {
      await ensureRunning();
    }
    const res = await bridgeRequest('POST', '/v1/pet/visibility', { mode: cmd });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'check-update' || cmd === 'update') {
    const repoDir = getRepoDir();
    const updateScript = path.join(repoDir, 'scripts', 'update.ps1');
    if (!fs.existsSync(updateScript)) {
      throw new Error(`Update script not found at ${updateScript}`);
    }
    const psArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', updateScript];
    if (cmd === 'check-update') {
      psArgs.push('-CheckOnly');
    } else if (flags.force) {
      psArgs.push('-Force');
    }
    const out = execFileSync('powershell.exe', psArgs, {
      cwd: repoDir,
      encoding: 'utf8',
      windowsHide: true
    });
    process.stdout.write(out);
    return;
  }

  if (cmd === 'import') {
    const source = flags.source || positional[0];
    if (!source) {
      throw new Error('Usage: petlite-ctl.cjs import --source <file|zip|petdex-slug|url> [--slug <slug>] [--name <displayName>]');
    }

    let imported;
    if (fs.existsSync(source)) {
      imported = importFromLocalFile(source, flags);
    } else if (/^https?:\/\//i.test(source) && /\.(webp|png|jpg|jpeg)(\?|$)/i.test(source)) {
      const slug = sanitizeSlug(flags.slug || path.basename(new URL(source).pathname).replace(/\.\w+$/, ''));
      const extMatch = source.match(/\.(webp|png|jpg|jpeg)(?:\?|$)/i);
      const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '.webp';
      const tmpFile = path.join(os.tmpdir(), `${slug}${ext}`);
      const res = await fetch(source, { signal: AbortSignal.timeout(25_000) });
      if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
      fs.writeFileSync(tmpFile, Buffer.from(await res.arrayBuffer()));
      imported = importFromLocalFile(tmpFile, { ...flags, slug });
      fs.rmSync(tmpFile, { force: true });
    } else {
      imported = await importFromPetdexSlug(source, flags.name);
    }

    await ensureRunning();
    const selectRes = await bridgeRequest('POST', '/v1/pet/select', { slug: imported.slug });
    console.log(JSON.stringify({ imported, switched: selectRes }, null, 2));
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err.message || String(err) }));
  process.exit(1);
});
