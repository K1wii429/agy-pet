import fs from 'node:fs';
import path from 'node:path';
import { net, protocol, shell } from 'electron';
import { pathToFileURL } from 'node:url';
import {
  BUILTIN_DEFAULT_PET_SLUG,
  BUILTIN_DEFAULT_PET_URL,
  type InstalledPet,
  type PetdexCatalogItem
} from '@core/types';
import { getAppDataDir, getPetdexPetsDir } from '../paths';

const PETDEX_MANIFEST_URL = 'https://petdex.dev/api/manifest';
const MANIFEST_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

interface RawPetJson {
  id?: string;
  slug?: string;
  displayName?: string;
  name?: string;
  description?: string;
  author?: string;
  submittedBy?: string;
  kind?: string;
  spritesheetPath?: string;
  spriteVersionNumber?: 1 | 2;
}

interface ManifestCacheFile {
  fetchedAt: number;
  total: number;
  pets: PetdexCatalogItem[];
}

function getManifestCachePath(): string {
  return path.join(getAppDataDir(), 'petdex-manifest-cache.json');
}

function sanitizeSlug(slug: string): string {
  return slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
}

function findSpritesheetFile(dir: string, declared?: string): string | null {
  const candidates = [
    declared,
    'spritesheet.webp',
    'sprite.webp',
    'spritesheet.png',
    'sprite.png'
  ].filter((x): x is string => Boolean(x && x.trim()));

  for (const rel of candidates) {
    const clean = rel.replace(/\\/g, '/').replace(/^\/+/, '');
    const full = path.resolve(dir, clean);
    if (full.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(full)) {
      return clean;
    }
  }
  return null;
}

const BUILTIN_CHIBI_PET: InstalledPet = {
  slug: BUILTIN_DEFAULT_PET_SLUG,
  displayName: '星辉小龙娘（内置默认）',
  description: '标准 8×9（1536×1872）9 行完整动作 Petdex 精灵图：待机眨眼、左右侧身跑、招手、欢呼跳、出错慌张、闭眼打盹、全息工作、星光思考。',
  author: 'Antigravity',
  kind: 'character',
  dirPath: '',
  spritesheetUrl: BUILTIN_DEFAULT_PET_URL,
  spriteVersionNumber: 1,
  builtin: true
};

export class PetdexManager {
  private installed = new Map<string, InstalledPet>();
  private catalogCache: ManifestCacheFile | null = null;

  registerProtocol(): void {
    protocol.handle('petdex-local', (request) => {
      try {
        const parsed = new URL(request.url);
        const slug = decodeURIComponent(parsed.hostname);
        const relPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
        let pet = this.installed.get(slug);
        if (!pet) {
          this.refreshInstalled();
          pet = this.installed.get(slug);
        }
        if (!pet) {
          return new Response('Pet not found', { status: 404 });
        }
        const root = path.resolve(pet.dirPath);
        const full = path.resolve(root, relPath);
        if (!full.startsWith(root + path.sep) && full !== root) {
          return new Response('Forbidden', { status: 403 });
        }
        if (!fs.existsSync(full)) {
          return new Response('Not found', { status: 404 });
        }
        const ext = path.extname(full).toLowerCase();
        const mime =
          ext === '.webp'
            ? 'image/webp'
            : ext === '.png'
              ? 'image/png'
              : ext === '.jpg' || ext === '.jpeg'
                ? 'image/jpeg'
                : 'application/octet-stream';
        const data = fs.readFileSync(full);
        return new Response(data, {
          status: 200,
          headers: {
            'Content-Type': mime,
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store'
          }
        });
      } catch {
        return new Response('Bad request', { status: 400 });
      }
    });
  }

  refreshInstalled(): InstalledPet[] {
    this.installed.clear();
    this.installed.set(BUILTIN_CHIBI_PET.slug, BUILTIN_CHIBI_PET);
    const petsDir = getPetdexPetsDir();
    if (!fs.existsSync(petsDir)) return [BUILTIN_CHIBI_PET];

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(petsDir, { withFileTypes: true });
    } catch {
      return [];
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const petDir = path.join(petsDir, entry.name);
      const petJsonPath = fs.existsSync(path.join(petDir, 'pet.json'))
        ? path.join(petDir, 'pet.json')
        : fs.existsSync(path.join(petDir, 'petjson.json'))
          ? path.join(petDir, 'petjson.json')
          : null;

      let meta: RawPetJson = {};
      if (petJsonPath) {
        try {
          meta = JSON.parse(fs.readFileSync(petJsonPath, 'utf8')) as RawPetJson;
        } catch {
          meta = {};
        }
      }

      const spriteRel = findSpritesheetFile(petDir, meta.spritesheetPath);
      if (!spriteRel) continue;

      const slug = sanitizeSlug(meta.id || meta.slug || entry.name);
      if (!slug) continue;

      let mtime = 0;
      try {
        mtime = Math.floor(fs.statSync(path.join(petDir, spriteRel)).mtimeMs);
      } catch {
        mtime = Date.now();
      }

      this.installed.set(slug, {
        slug,
        displayName: meta.displayName || meta.name || slug,
        description: meta.description || '',
        author: meta.submittedBy || meta.author || 'Petdex',
        kind: meta.kind || 'creature',
        dirPath: petDir,
        spritesheetUrl: `petdex-local://${encodeURIComponent(slug)}/${spriteRel}?v=${mtime}`,
        spriteVersionNumber: meta.spriteVersionNumber
      });
    }

    return Array.from(this.installed.values()).sort((a, b) => {
      if (a.builtin && !b.builtin) return -1;
      if (!a.builtin && b.builtin) return 1;
      return a.displayName.localeCompare(b.displayName);
    });
  }

  listInstalled(): InstalledPet[] {
    if (this.installed.size === 0) {
      return this.refreshInstalled();
    }
    return Array.from(this.installed.values()).sort((a, b) => {
      if (a.builtin && !b.builtin) return -1;
      if (!a.builtin && b.builtin) return 1;
      return a.displayName.localeCompare(b.displayName);
    });
  }

  async fetchCatalog(forceRefresh = false): Promise<{ total: number; pets: PetdexCatalogItem[] }> {
    const now = Date.now();
    if (!forceRefresh && this.catalogCache && now - this.catalogCache.fetchedAt < MANIFEST_CACHE_TTL_MS) {
      return { total: this.catalogCache.total, pets: this.catalogCache.pets };
    }

    const cachePath = getManifestCachePath();
    if (!forceRefresh && fs.existsSync(cachePath)) {
      try {
        const disk = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as ManifestCacheFile;
        if (disk && Array.isArray(disk.pets) && now - disk.fetchedAt < MANIFEST_CACHE_TTL_MS) {
          this.catalogCache = disk;
          return { total: disk.total, pets: disk.pets };
        }
      } catch {
        // ignore corrupted cache
      }
    }

    const res = await fetch(PETDEX_MANIFEST_URL, {
      headers: { 'User-Agent': 'agy-pet/1.0' },
      signal: AbortSignal.timeout(20_000)
    });
    if (!res.ok) {
      throw new Error(`Petdex manifest HTTP ${res.status}`);
    }
    const raw = (await res.json()) as { total?: number; pets?: PetdexCatalogItem[] };
    const pets = Array.isArray(raw.pets) ? raw.pets : [];
    const payload: ManifestCacheFile = {
      fetchedAt: now,
      total: raw.total ?? pets.length,
      pets
    };
    this.catalogCache = payload;
    try {
      fs.mkdirSync(getAppDataDir(), { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(payload), 'utf8');
    } catch {
      // ignore disk cache write failure
    }
    return { total: payload.total, pets: payload.pets };
  }

  async searchCatalog(params: {
    query?: string;
    kind?: string;
    page?: number;
    pageSize?: number;
    forceRefresh?: boolean;
  }): Promise<{
    totalCatalog: number;
    filteredTotal: number;
    page: number;
    pageSize: number;
    items: PetdexCatalogItem[];
  }> {
    const { total, pets } = await this.fetchCatalog(Boolean(params.forceRefresh));
    const q = (params.query || '').trim().toLowerCase();
    const kind = (params.kind || 'all').trim().toLowerCase();
    const pageSize = Math.min(48, Math.max(12, params.pageSize ?? 24));

    const filtered = pets.filter((p) => {
      if (kind !== 'all' && (p.kind || '').toLowerCase() !== kind) {
        return false;
      }
      if (!q) return true;
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.submittedBy || '').toLowerCase().includes(q)
      );
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const page = Math.min(totalPages, Math.max(1, params.page ?? 1));
    const start = (page - 1) * pageSize;

    return {
      totalCatalog: total,
      filteredTotal: filtered.length,
      page,
      pageSize,
      items: filtered.slice(start, start + pageSize)
    };
  }

  async installPet(item: PetdexCatalogItem): Promise<InstalledPet> {
    const slug = sanitizeSlug(item.slug);
    if (!slug) {
      throw new Error('无效的宠物标识');
    }
    const targetDir = path.join(getPetdexPetsDir(), slug);
    fs.mkdirSync(targetDir, { recursive: true });

    const extMatch = item.spritesheetUrl.match(/\.(webp|png)(?:\?|$)/i);
    const spriteExt = extMatch ? extMatch[1].toLowerCase() : 'webp';
    const spriteFilename = `spritesheet.${spriteExt}`;

    const [spriteRes, jsonRes] = await Promise.all([
      fetch(item.spritesheetUrl, {
        headers: { 'User-Agent': 'agy-pet/1.0' },
        signal: AbortSignal.timeout(25_000)
      }),
      fetch(item.petJsonUrl, {
        headers: { 'User-Agent': 'agy-pet/1.0' },
        signal: AbortSignal.timeout(15_000)
      }).catch(() => null)
    ]);

    if (!spriteRes.ok) {
      throw new Error(`下载精灵图失败（HTTP ${spriteRes.status}）`);
    }
    const spriteBuf = Buffer.from(await spriteRes.arrayBuffer());
    fs.writeFileSync(path.join(targetDir, spriteFilename), spriteBuf);

    let meta: RawPetJson = {};
    if (jsonRes && jsonRes.ok) {
      try {
        meta = (await jsonRes.json()) as RawPetJson;
      } catch {
        meta = {};
      }
    }

    const mergedMeta: RawPetJson = {
      ...meta,
      id: slug,
      displayName: meta.displayName || item.displayName || slug,
      submittedBy: meta.submittedBy || item.submittedBy || 'Petdex',
      kind: meta.kind || item.kind || 'creature',
      spriteVersionNumber: meta.spriteVersionNumber || item.spriteVersionNumber,
      spritesheetPath: spriteFilename
    };
    fs.writeFileSync(
      path.join(targetDir, 'pet.json'),
      JSON.stringify(mergedMeta, null, 2),
      'utf8'
    );

    this.refreshInstalled();
    const installed = this.installed.get(slug);
    if (!installed) {
      throw new Error('安装后未能读取本地宠物文件');
    }
    return installed;
  }

  deletePet(slug: string): boolean {
    const clean = sanitizeSlug(slug);
    if (clean === BUILTIN_DEFAULT_PET_SLUG) return false;
    const pet = this.installed.get(clean);
    if (!pet || pet.builtin) return false;
    fs.rmSync(pet.dirPath, { recursive: true, force: true });
    this.refreshInstalled();
    return true;
  }

  async ensureStarterPet(preferredSlug = BUILTIN_DEFAULT_PET_SLUG): Promise<InstalledPet | null> {
    const list = this.refreshInstalled();
    return list.find((p) => p.slug === preferredSlug) ?? BUILTIN_CHIBI_PET;
  }

  openPetsFolder(): void {
    void shell.openPath(getPetdexPetsDir());
  }
}
