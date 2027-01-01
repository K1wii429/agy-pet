import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ACTION_META,
  PETDEX_CANONICAL_FRAME_H,
  PETDEX_CANONICAL_FRAME_W,
  mapPetActionToPetdexState
} from '@core/petdex-states';
import { toolCategoryLabel, toolCategoryToAction } from '@core/tool-classifier';
import {
  DEFAULT_LITE_SETTINGS,
  type InstalledPet,
  type LiteSettings,
  type PetAction,
  type QuotaSnapshot,
  type QuotaWindow,
  type SessionView,
  type StatusSnapshot
} from '@core/types';
import { ArcRing } from './ArcRing';
import { PetdexSprite } from './PetdexSprite';

const INITIAL_SNAPSHOT: StatusSnapshot = {
  sessions: [],
  mood: {
    action: 'idle',
    phase: 'idle',
    bubbleText: '待机中',
    unreadCount: 0,
    activeCount: 0,
    updatedAt: Date.now()
  }
};

const IDLE_SLEEP_MS = 5 * 60 * 1000;
const QUOTA_REFRESH_MS = 60_000;

function formatQuotaPct(win?: QuotaWindow): { percent: number; text: string; available: boolean } {
  if (!win) return { percent: 0, text: '—', available: false };
  const raw = win.remainingFraction * 100;
  const rounded = Math.round(raw);
  const text =
    raw > 0 && rounded === 0 ? '<1%' : raw < 100 && rounded === 100 ? '>99%' : `${rounded}%`;
  return { percent: raw, text, available: true };
}

function ringColorFor(percent: number, available: boolean, healthyColor: string): string {
  if (!available) return '#64748B';
  if (percent <= 15) return '#FB7185';
  if (percent <= 40) return '#FBBF24';
  return healthyColor;
}

function sessionStatusInfo(session: SessionView): { label: string; color: string; pulse: boolean } {
  if (session.phase === 'error') {
    return { label: '出错', color: '#FDA4AF', pulse: false };
  }
  if (session.phase === 'tool') {
    const cat = session.activeTool?.category ?? 'other';
    return { label: toolCategoryLabel(cat), color: '#38BDF8', pulse: true };
  }
  if (session.phase === 'thinking') {
    return { label: '思考中', color: '#FDE047', pulse: true };
  }
  if (session.phase === 'background') {
    return { label: '后台运行', color: '#C4B5FD', pulse: true };
  }
  if (session.phase === 'done') {
    return { label: '已完成', color: '#4ADE80', pulse: false };
  }
  return { label: '待机', color: '#CBD5E1', pulse: false };
}

export function PetStage() {
  const [snapshot, setSnapshot] = useState<StatusSnapshot>(INITIAL_SNAPSHOT);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [settings, setSettings] = useState<LiteSettings>(DEFAULT_LITE_SETTINGS);
  const [installedPets, setInstalledPets] = useState<InstalledPet[]>([]);
  const [dragging, setDragging] = useState(false);
  const [dragTilt, setDragTilt] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [walking, setWalking] = useState(false);
  const [manualWalkReq, setManualWalkReq] = useState<{ seq: number; dir?: 'left' | 'right' | 'auto' }>({ seq: 0 });
  const [previewAction, setPreviewAction] = useState<PetAction | null>(null);
  const [walkDir, setWalkDir] = useState<'left' | 'right'>('right');
  const [sleeping, setSleeping] = useState(false);
  const [jumpPulse, setJumpPulse] = useState(false);

  const ignoreRef = useRef(true);
  const hoveredRef = useRef(false);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastQuotaFetchRef = useRef(0);
  const dragRef = useRef({
    active: false,
    moved: false,
    lastX: 0,
    lastY: 0,
    startX: 0,
    startY: 0
  });
  const walkStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const walkTickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setInteractive = useCallback((interactive: boolean) => {
    hoveredRef.current = interactive;
    const nextIgnore = !interactive;
    if (ignoreRef.current !== nextIgnore) {
      ignoreRef.current = nextIgnore;
      window.petlite?.setIgnoreMouseEvents(nextIgnore);
    }
  }, []);

  const refreshQuota = useCallback((force = false) => {
    if (!window.petlite) return;
    const now = Date.now();
    if (!force && now - lastQuotaFetchRef.current < 15_000) return;
    lastQuotaFetchRef.current = now;
    window.petlite
      .getQuota()
      .then((q) => {
        if (q) setQuota(q);
      })
      .catch(() => {});
  }, []);

  const enterInteractiveZone = useCallback(() => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setHovered(true);
    setInteractive(true);
    refreshQuota(false);
  }, [setInteractive, refreshQuota]);

  const scheduleLeaveInteractiveZone = useCallback(() => {
    if (dragRef.current.active) return;
    if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = setTimeout(() => {
      leaveTimerRef.current = null;
      if (!dragRef.current.active) {
        setHovered(false);
        setTasksOpen(false);
        setInteractive(false);
      }
    }, 200);
  }, [setInteractive]);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!window.petlite) return;
    window.petlite.getStatus().then(setSnapshot).catch(() => {});
    window.petlite.getSettings().then(setSettings).catch(() => {});
    window.petlite.getInstalledPets().then(setInstalledPets).catch(() => {});
    refreshQuota(true);

    const quotaTimer = setInterval(() => refreshQuota(true), QUOTA_REFRESH_MS);
    const offStatus = window.petlite.onStatusChanged(setSnapshot);
    const offSettings = window.petlite.onSettingsChanged(setSettings);
    const offPets = window.petlite.onPetsChanged(setInstalledPets);
    const offWalk = window.petlite.onTriggerWalk((dir) => {
      if (previewTimerRef.current) {
        clearTimeout(previewTimerRef.current);
        previewTimerRef.current = null;
      }
      setPreviewAction(null);
      setManualWalkReq((prev) => ({ seq: prev.seq + 1, dir }));
    });
    const offPreview = window.petlite.onPreviewAction((act) => {
      if (previewTimerRef.current) {
        clearTimeout(previewTimerRef.current);
        previewTimerRef.current = null;
      }
      if (act === '__clear__') {
        setPreviewAction(null);
        return;
      }
      setPreviewAction(act as PetAction);
      previewTimerRef.current = setTimeout(() => {
        previewTimerRef.current = null;
        setPreviewAction(null);
      }, 5000);
    });
    return () => {
      clearInterval(quotaTimer);
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
      offStatus();
      offSettings();
      offPets();
      offWalk();
      offPreview();
    };
  }, [refreshQuota]);

  // Sleep after 5 minutes of strict idle
  useEffect(() => {
    if (snapshot.mood.phase !== 'idle' || dragging || hovered || walking) {
      setSleeping(false);
      return;
    }
    const timer = setTimeout(() => setSleeping(true), IDLE_SLEEP_MS);
    return () => clearTimeout(timer);
  }, [snapshot.mood.phase, snapshot.mood.updatedAt, dragging, hovered, walking]);

  // Optional idle strolling
  const isStrictlyIdle =
    snapshot.mood.phase === 'idle' &&
    snapshot.mood.activeCount === 0 &&
    snapshot.mood.unreadCount === 0;

  const stopWalkTimers = useCallback(() => {
    if (walkStopRef.current) {
      clearTimeout(walkStopRef.current);
      walkStopRef.current = null;
    }
    if (walkTickRef.current) {
      clearInterval(walkTickRef.current);
      walkTickRef.current = null;
    }
    setWalking(false);
  }, []);

  const startSingleStroll = useCallback(
    async (onComplete?: () => void, forcedDir?: 'left' | 'right' | 'auto') => {
      const bounds = await window.petlite?.getScreenBounds().catch(() => null);
      if (!bounds) {
        onComplete?.();
        return;
      }
      const roomLeft = bounds.visLeft - bounds.workX;
      const roomRight = bounds.workX + bounds.workW - bounds.visRight;
      let dir: 'left' | 'right' =
        forcedDir === 'left' || forcedDir === 'right'
          ? forcedDir
          : Math.random() < 0.5
            ? 'left'
            : 'right';
      if (forcedDir !== 'left' && forcedDir !== 'right') {
        if (dir === 'left' && roomLeft < 100 && roomRight >= 100) dir = 'right';
        if (dir === 'right' && roomRight < 100 && roomLeft >= 100) dir = 'left';
        if (roomLeft < 50 && roomRight < 50) {
          onComplete?.();
          return;
        }
      }

      stopWalkTimers();
      setWalkDir(dir);
      setWalking(true);

      const stepDx = dir === 'left' ? -2 : 2;
      walkTickRef.current = setInterval(() => {
        window.petlite?.movePet(stepDx, 0);
      }, 32);

      const walkDuration = 2800 + Math.floor(Math.random() * 2000);
      walkStopRef.current = setTimeout(() => {
        stopWalkTimers();
        onComplete?.();
      }, walkDuration);
    },
    [stopWalkTimers]
  );

  // Manual one-shot stroll triggered from context menu
  useEffect(() => {
    if (manualWalkReq.seq <= 0 || dragging) return;
    void startSingleStroll(undefined, manualWalkReq.dir);
  }, [manualWalkReq, dragging, startSingleStroll]);

  // Recurring autonomous idle strolling loop
  useEffect(() => {
    if (!settings.petWalkEnabled || !isStrictlyIdle || dragging || hovered) {
      stopWalkTimers();
      return;
    }

    let cancelled = false;
    let nextTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = (firstRun: boolean) => {
      if (cancelled) return;
      const delayMs = firstRun
        ? 8_000 + Math.floor(Math.random() * 6_000)
        : 12_000 + Math.floor(Math.random() * 12_000);
      nextTimer = setTimeout(() => {
        if (cancelled) return;
        void startSingleStroll(() => {
          if (!cancelled) scheduleNext(false);
        });
      }, delayMs);
    };

    scheduleNext(true);

    return () => {
      cancelled = true;
      if (nextTimer) clearTimeout(nextTimer);
      stopWalkTimers();
    };
  }, [settings.petWalkEnabled, isStrictlyIdle, dragging, hovered, startSingleStroll, stopWalkTimers]);

  // Global mouse drag handling
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d.active) return;
      const totalDist = Math.hypot(e.screenX - d.startX, e.screenY - d.startY);
      if (!d.moved && totalDist > 4) {
        d.moved = true;
        setDragging(true);
        setTasksOpen(false);
      }
      if (d.moved) {
        const dx = e.screenX - d.lastX;
        const dy = e.screenY - d.lastY;
        d.lastX = e.screenX;
        d.lastY = e.screenY;
        if (dx !== 0 || dy !== 0) {
          setDragTilt(Math.max(-18, Math.min(18, -dx * 1.15)));
          window.petlite?.movePet(dx, dy);
        }
      }
    };

    const onMouseUp = () => {
      const d = dragRef.current;
      if (!d.active) return;
      d.active = false;
      setDragTilt(0);
      if (d.moved) {
        setDragging(false);
        setTimeout(() => {
          d.moved = false;
        }, 80);
      }
      if (!hoveredRef.current) {
        setInteractive(false);
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [setInteractive]);

  const startDrag = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setInteractive(true);
    dragRef.current = {
      active: true,
      moved: false,
      lastX: e.screenX,
      lastY: e.screenY,
      startX: e.screenX,
      startY: e.screenY
    };
  };

  const focusSpecificTask = useCallback(
    (conversationId?: string) => {
      setJumpPulse(true);
      setTimeout(() => setJumpPulse(false), 750);
      setTasksOpen(false);
      window.petlite?.focusAntigravity(conversationId).catch(() => {});
    },
    []
  );

  const badgeTarget =
    snapshot.sessions.find((s) => s.phase === 'error') ??
    snapshot.sessions.find((s) => s.phase === 'done' && s.unreadDone) ??
    snapshot.sessions.find((s) => s.unreadDone);

  const handleFocusBadge = useCallback(() => {
    const targetId = badgeTarget?.conversationId ?? snapshot.mood.focusConversationId;
    focusSpecificTask(targetId);
  }, [badgeTarget, snapshot.mood.focusConversationId, focusSpecificTask]);

  const handleFocusDefaultTask = useCallback(() => {
    if (dragRef.current.moved) return;
    const prioritySession =
      badgeTarget ??
      snapshot.sessions.find((s) => s.phase === 'tool' || s.phase === 'thinking' || s.phase === 'background') ??
      snapshot.sessions[0];

    const targetId = prioritySession?.conversationId ?? snapshot.mood.focusConversationId;
    focusSpecificTask(targetId);
  }, [badgeTarget, snapshot, focusSpecificTask]);

  const activePet =
    installedPets.find((p) => p.slug === settings.activePetSlug) ?? installedPets[0] ?? null;

  const displayedAction: PetAction = (() => {
    if (dragging) return 'drag';
    if (previewAction) return previewAction;
    if (jumpPulse) return 'cheer';
    if (snapshot.mood.phase === 'idle' && sleeping) return 'sleep';
    if (snapshot.mood.phase === 'tool') {
      const running = snapshot.sessions.find((s) => s.phase === 'tool');
      if (running?.activeTool) {
        return toolCategoryToAction(running.activeTool.category);
      }
    }
    return snapshot.mood.action;
  })();

  const petdexState = mapPetActionToPetdexState(displayedAction, {
    dragging,
    walking,
    walkDir
  });

  const actionMeta = ACTION_META[displayedAction] ?? ACTION_META.idle;
  const hasError = snapshot.mood.phase === 'error';
  const hasUnread = snapshot.mood.unreadCount > 0;
  const isBusy = snapshot.mood.activeCount > 0;

  const scale = settings.petScale || 0.9;
  const spriteW = Math.round(PETDEX_CANONICAL_FRAME_W * 0.76 * scale);
  const spriteH = Math.round(PETDEX_CANONICAL_FRAME_H * 0.76 * scale);

  // Only show Gemini weekly + Gemini 5h quotas
  const geminiWeekly = formatQuotaPct(quota?.gemini?.weekly);
  const gemini5h = formatQuotaPct(quota?.gemini?.['5h']);
  const weeklyColor = ringColorFor(geminiWeekly.percent, geminiWeekly.available, '#34D399');
  const fiveHourColor = ringColorFor(gemini5h.percent, gemini5h.available, '#38BDF8');

  // Running tasks (plus error / unread done tasks that need attention)
  const runningTasks = snapshot.sessions.filter(
    (s) => s.phase === 'thinking' || s.phase === 'tool' || s.phase === 'background'
  );
  const attentionTasks = snapshot.sessions.filter(
    (s) => s.phase === 'error' || (s.phase === 'done' && s.unreadDone)
  );
  const popoverTasks = [...runningTasks, ...attentionTasks];

  const taskSummary =
    runningTasks.length > 0
      ? `${runningTasks.length} 个任务`
      : hasError
        ? '任务出错'
        : hasUnread
          ? `${snapshot.mood.unreadCount} 个完成`
          : '0 个任务';

  const taskDotColor =
    runningTasks.length > 0
      ? '#38BDF8'
      : hasError
        ? '#FB7185'
        : hasUnread
          ? '#34D399'
          : '#64748B';

  return (
    <div
      className="relative flex h-full w-full flex-col items-center justify-end overflow-hidden pb-1.5"
      onMouseLeave={scheduleLeaveInteractiveZone}
    >
      {/* Unified interactive column (zero dead gap between popover -> bubble -> pet) */}
      <div
        className="flex flex-col items-center"
        onMouseEnter={enterInteractiveZone}
        onMouseMove={() => {
          if (!hoveredRef.current) enterInteractiveZone();
        }}
        onMouseLeave={scheduleLeaveInteractiveZone}
      >
        {/* Clickable Running Tasks Popover */}
        {hovered && tasksOpen && (
          <div className="pb-1.5">
            <div className="w-[238px] overflow-hidden rounded-xl border border-white/20 bg-slate-950/60 shadow-xl backdrop-blur-md">
              <div className="flex items-center justify-between border-b border-white/15 px-2.5 py-1.5 text-[10px] font-medium text-slate-200">
                <span>
                  {runningTasks.length > 0
                    ? `正在处理 (${runningTasks.length})`
                    : attentionTasks.length > 0
                      ? `待查看任务 (${attentionTasks.length})`
                      : '当前任务'}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTasksOpen(false);
                  }}
                  className="text-slate-300 transition hover:text-white"
                >
                  ✕
                </button>
              </div>
              <div className="max-h-[126px] overflow-y-auto p-1">
                {popoverTasks.length === 0 ? (
                  <div className="px-2 py-2.5 text-center text-[11px] font-medium text-slate-200">
                    当前没有运行中的任务
                  </div>
                ) : (
                  popoverTasks.map((session) => {
                    const st = sessionStatusInfo(session);
                    return (
                      <button
                        key={session.conversationId}
                        type="button"
                        title={`点击跳转到：${session.title || session.conversationId.slice(0, 6)}`}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          focusSpecificTask(session.conversationId);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/15"
                      >
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${st.pulse ? 'animate-pulse' : ''}`}
                          style={{ backgroundColor: st.color }}
                        />
                        <span
                          className="min-w-0 flex-1 truncate text-[11px] font-semibold text-white"
                          style={{ textShadow: '0 1px 2px rgba(0, 0, 0, 0.8)' }}
                        >
                          {session.title || `会话 ${session.conversationId.slice(0, 6)}`}
                        </span>
                        <span
                          className="shrink-0 text-[10px] font-semibold"
                          style={{
                            color: st.color,
                            textShadow: '0 1px 2px rgba(0, 0, 0, 0.75)'
                          }}
                        >
                          {st.label}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* Compact Hover Bubble: Gemini Weekly + 5h Rings + Clickable Task Count */}
        {hovered && (
          <div className="pb-1">
            <div className="flex max-w-[248px] items-center gap-2 rounded-full border border-white/15 bg-slate-900/90 px-2.5 py-1 text-[11px] text-slate-100 shadow-lg backdrop-blur-md">
              {/* Gemini Weekly Quota Ring */}
              <div className="flex items-center gap-1" title="Gemini 周额度">
                <ArcRing
                  percent={geminiWeekly.percent}
                  size={19}
                  strokeWidth={2.3}
                  trackColor="rgba(255, 255, 255, 0.14)"
                  fillColor={weeklyColor}
                  label="周"
                  labelColor={weeklyColor}
                  labelClassName="text-[7.5px] font-bold leading-none"
                />
                <span className="font-semibold tabular-nums" style={{ color: weeklyColor }}>
                  {geminiWeekly.text}
                </span>
              </div>

              {/* Gemini 5-Hour Quota Ring */}
              <div className="flex items-center gap-1" title="Gemini 5 小时额度">
                <ArcRing
                  percent={gemini5h.percent}
                  size={19}
                  strokeWidth={2.3}
                  trackColor="rgba(255, 255, 255, 0.14)"
                  fillColor={fiveHourColor}
                  label="5h"
                  labelColor={fiveHourColor}
                  labelClassName="text-[6.5px] font-bold leading-none"
                />
                <span className="font-semibold tabular-nums" style={{ color: fiveHourColor }}>
                  {gemini5h.text}
                </span>
              </div>

              <span className="h-3 w-px bg-white/15" />

              {/* Clickable Tasks Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setTasksOpen((prev) => !prev);
                }}
                className={`flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 transition ${
                  tasksOpen
                    ? 'bg-white/15 text-white'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${isBusy ? 'animate-pulse' : ''}`}
                  style={{ backgroundColor: taskDotColor }}
                />
                <span className="tabular-nums">{taskSummary}</span>
                <span className="text-[9px] text-slate-400">{tasksOpen ? '▴' : '▾'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Interactive Pet Hit Area */}
        <div
          className={`relative flex flex-col items-center ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          onMouseDown={startDrag}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            handleFocusDefaultTask();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (leaveTimerRef.current) {
              clearTimeout(leaveTimerRef.current);
              leaveTimerRef.current = null;
            }
            ignoreRef.current = true;
            hoveredRef.current = false;
            setHovered(false);
            setTasksOpen(false);
            window.petlite?.showContextMenu();
          }}
        >
          {/* Minimal Alert / Completion Badge */}
          {(hasError || hasUnread) && (
            <button
              type="button"
              title={
                badgeTarget?.title
                  ? `点击跳转到：${badgeTarget.title}`
                  : hasError
                    ? '点击查看出错任务'
                    : '点击查看已完成任务'
              }
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                handleFocusBadge();
              }}
              className="anim-pulse-badge absolute right-1 top-1 z-20 flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white shadow-md"
              style={{
                backgroundColor: hasError ? '#EF4444' : '#10B981'
              }}
            >
              {hasError ? '!' : snapshot.mood.unreadCount > 1 ? snapshot.mood.unreadCount : '✓'}
            </button>
          )}

          <PetdexSprite
            spritesheetUrl={activePet?.spritesheetUrl ?? null}
            state={petdexState}
            width={spriteW}
            height={spriteH}
            dragging={dragging}
            dragTilt={dragTilt}
          />

          {/* Minimal Status Pill */}
          {settings.showStatusPill && (
            <div className="mt-0.5 flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/75 px-2.5 py-0.5 text-[11px] font-medium text-slate-100 shadow-md backdrop-blur-md transition-colors hover:bg-slate-900/90">
              <span
                className={`h-2 w-2 rounded-full ${isBusy ? 'animate-pulse' : ''}`}
                style={{ backgroundColor: actionMeta.color }}
              />
              <span className="max-w-[140px] truncate">
                {dragging
                  ? '拎起来啦'
                  : walking
                    ? '散步中'
                    : snapshot.mood.activeCount > 1
                      ? `${actionMeta.label} (${snapshot.mood.activeCount})`
                      : actionMeta.label}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
