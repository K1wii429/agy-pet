import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2
} from 'lucide-react';
import {
  DEFAULT_LITE_SETTINGS,
  type InstalledPet,
  type LiteSettings,
  type PetdexCatalogItem
} from '@core/types';
import { PetdexSprite } from './PetdexSprite';

type GalleryTab = 'online' | 'installed';

const KIND_OPTIONS = [
  { id: 'all', label: '全部' },
  { id: 'character', label: '角色' },
  { id: 'creature', label: '生物' },
  { id: 'object', label: '物品' }
];

export function GalleryPicker() {
  const [tab, setTab] = useState<GalleryTab>('online');
  const [settings, setSettings] = useState<LiteSettings>(DEFAULT_LITE_SETTINGS);
  const [installed, setInstalled] = useState<InstalledPet[]>([]);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [page, setPage] = useState(1);
  const [totalCatalog, setTotalCatalog] = useState(0);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [items, setItems] = useState<PetdexCatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);

  const pageSize = 24;

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!window.petlite) return;
    window.petlite.getSettings().then(setSettings).catch(() => {});
    window.petlite.getInstalledPets().then(setInstalled).catch(() => {});

    const offSettings = window.petlite.onSettingsChanged(setSettings);
    const offPets = window.petlite.onPetsChanged(setInstalled);
    return () => {
      offSettings();
      offPets();
    };
  }, []);

  const loadCatalog = useCallback(
    async (forceRefresh = false) => {
      if (!window.petlite) return;
      setLoading(true);
      setError(null);
      try {
        const res = await window.petlite.searchCatalog({
          query: debouncedQuery,
          kind,
          page,
          pageSize,
          forceRefresh
        });
        setTotalCatalog(res.totalCatalog);
        setFilteredTotal(res.filteredTotal);
        setItems(res.items);
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载 Petdex 图库失败');
      } finally {
        setLoading(false);
      }
    },
    [debouncedQuery, kind, page]
  );

  useEffect(() => {
    if (tab === 'online') {
      void loadCatalog(false);
    }
  }, [tab, loadCatalog]);

  const installedSet = new Set(installed.map((p) => p.slug));
  const totalPages = Math.max(1, Math.ceil(filteredTotal / pageSize));

  const handleSelectInstalled = async (slug: string) => {
    await window.petlite?.setSettings({ activePetSlug: slug });
  };

  const handleInstallAndUse = async (item: PetdexCatalogItem) => {
    setInstallingSlug(item.slug);
    setError(null);
    try {
      await window.petlite?.installPet(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : `下载 ${item.displayName} 失败`);
    } finally {
      setInstallingSlug(null);
    }
  };

  const handleDelete = async (slug: string) => {
    await window.petlite?.deletePet(slug);
  };

  const handleOpenExternal = (url: string) => {
    void window.petlite?.openExternal(url);
  };

  const petWebUrl = (slug: string) => `https://petdex.dev/pets/${encodeURIComponent(slug)}`;

  return (
    <div className="flex h-full w-full flex-col bg-[#0F1117] text-slate-100">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold text-white">Petdex 外观图库</h1>
            <p className="text-[11px] text-slate-400">
              {totalCatalog > 0
                ? `已接入 ${totalCatalog.toLocaleString()} 个社区宠物，点击即可下载适配`
                : '直接从 petdex.dev 图库挑选并实时切换外观'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleOpenExternal('https://petdex.dev/')}
            title="在浏览器中打开 petdex.dev 网页版"
            className="flex items-center gap-1.5 rounded-lg border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-1.5 text-xs text-indigo-200 transition hover:bg-indigo-500/25"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            前往网页版
          </button>
          <button
            type="button"
            onClick={() => window.petlite?.openPetsFolder()}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 transition hover:bg-white/10"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            本地目录
          </button>
          <button
            type="button"
            onClick={() => {
              if (tab === 'online') {
                void loadCatalog(true);
              } else {
                void window.petlite?.refreshInstalledPets();
              }
            }}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 transition hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </header>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
        <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1">
          <button
            type="button"
            onClick={() => setTab('online')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition ${
              tab === 'online'
                ? 'bg-indigo-500 text-white shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            在线图库
          </button>
          <button
            type="button"
            onClick={() => setTab('installed')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition ${
              tab === 'installed'
                ? 'bg-indigo-500 text-white shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            已下载 ({installed.length})
          </button>
        </div>

        {tab === 'online' && (
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <div className="relative min-w-[200px] max-w-[280px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索名称、slug 或作者..."
                className="w-full rounded-lg border border-white/10 bg-white/5 py-1.5 pl-8 pr-3 text-xs text-white placeholder-slate-400 outline-none focus:border-indigo-400"
              />
            </div>

            <div className="flex items-center gap-1">
              {KIND_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setKind(opt.id);
                    setPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs transition ${
                    kind === opt.id
                      ? 'bg-white/15 font-medium text-white'
                      : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Error banner */}
      {error && (
        <div className="mx-5 mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Main grid */}
      <main className="flex-1 overflow-y-auto p-5">
        {tab === 'installed' ? (
          installed.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-slate-400">
              <p className="text-sm">还没有已下载的外观</p>
              <button
                type="button"
                onClick={() => setTab('online')}
                className="mt-3 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400"
              >
                去在线图库挑选
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {installed.map((pet) => {
                const isActive = settings.activePetSlug === pet.slug;
                return (
                  <div
                    key={pet.slug}
                    onMouseEnter={() => setHoveredSlug(pet.slug)}
                    onMouseLeave={() => setHoveredSlug(null)}
                    className={`group flex flex-col items-center rounded-xl border p-3 transition ${
                      isActive
                        ? 'border-emerald-400/60 bg-emerald-500/10'
                        : 'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]'
                    }`}
                  >
                    <PetdexSprite
                      spritesheetUrl={pet.spritesheetUrl}
                      state="idle"
                      width={96}
                      height={104}
                      animate={hoveredSlug === pet.slug || isActive}
                    />
                    <div className="mt-2 w-full text-center">
                      <div className="truncate text-xs font-medium text-white">
                        {pet.displayName}
                      </div>
                      <div className="truncate text-[10px] text-slate-400">
                        @{pet.author}
                      </div>
                    </div>
                    <div className="mt-2.5 flex w-full items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isActive}
                        onClick={() => void handleSelectInstalled(pet.slug)}
                        className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition ${
                          isActive
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-indigo-500 text-white hover:bg-indigo-400'
                        }`}
                      >
                        {isActive ? (
                          <>
                            <Check className="h-3 w-3" /> 使用中
                          </>
                        ) : (
                          '切换使用'
                        )}
                      </button>
                      {!pet.builtin && installed.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(pet.slug)}
                          className="rounded-lg border border-white/10 p-1.5 text-slate-400 transition hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-300"
                          title="删除本地副本"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : loading && items.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在读取 Petdex 图库…
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-400">
            没有找到匹配的外观，换个关键词试试
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {items.map((item) => {
              const isInstalled = installedSet.has(item.slug);
              const isActive = settings.activePetSlug === item.slug;
              const isBusy = installingSlug === item.slug;

              return (
                <div
                  key={item.slug}
                  onMouseEnter={() => setHoveredSlug(item.slug)}
                  onMouseLeave={() => setHoveredSlug(null)}
                  className={`group relative flex flex-col items-center rounded-xl border p-3 transition ${
                    isActive
                      ? 'border-emerald-400/60 bg-emerald-500/10'
                      : 'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleOpenExternal(petWebUrl(item.slug))}
                    title="在浏览器中打开网页预览"
                    className="absolute right-2 top-2 rounded-md border border-white/10 bg-slate-900/70 p-1 text-slate-400 opacity-70 transition hover:border-indigo-400/50 hover:text-indigo-200 hover:opacity-100"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenExternal(petWebUrl(item.slug))}
                    title="点击在浏览器中打开 Petdex 网页预览"
                    className="flex flex-col items-center rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-400/60"
                  >
                    <PetdexSprite
                      spritesheetUrl={item.spritesheetUrl}
                      state="idle"
                      width={96}
                      height={104}
                      animate={hoveredSlug === item.slug}
                    />
                  </button>
                  <div className="mt-2 w-full text-center">
                    <button
                      type="button"
                      onClick={() => handleOpenExternal(petWebUrl(item.slug))}
                      title={`在浏览器中预览 ${item.displayName}`}
                      className="max-w-full truncate text-xs font-medium text-white hover:text-indigo-300 hover:underline"
                    >
                      {item.displayName}
                    </button>
                    <div className="truncate text-[10px] text-slate-400">
                      {item.submittedBy ? `@${item.submittedBy}` : item.slug}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isActive || isBusy}
                    onClick={() =>
                      isInstalled
                        ? void handleSelectInstalled(item.slug)
                        : void handleInstallAndUse(item)
                    }
                    className={`mt-2.5 flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition ${
                      isActive
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : isInstalled
                          ? 'bg-white/10 text-white hover:bg-white/20'
                          : 'bg-indigo-500 text-white hover:bg-indigo-400 disabled:opacity-60'
                    }`}
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" /> 下载中…
                      </>
                    ) : isActive ? (
                      <>
                        <Check className="h-3 w-3" /> 使用中
                      </>
                    ) : isInstalled ? (
                      '切换使用'
                    ) : (
                      <>
                        <Download className="h-3 w-3" /> 下载并使用
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Pagination Footer */}
      {tab === 'online' && filteredTotal > 0 && (
        <footer className="flex items-center justify-between border-t border-white/10 px-5 py-2.5 text-xs text-slate-400">
          <span>
            匹配 {filteredTotal.toLocaleString()} 个 · 第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> 上一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
            >
              下一页 <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
