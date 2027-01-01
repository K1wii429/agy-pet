import { classifyTool, toolCategoryLabel, toolCategoryToAction } from './tool-classifier';
import type {
  ConversationFocusTarget,
  ConversationMeta,
  HookEvent,
  PetAction,
  PetMood,
  SessionView,
  StatusSnapshot,
  TranscriptLiveTail
} from './types';

const DEFAULT_STALE_MS = 10 * 60 * 1000;
const DEFAULT_NON_HOOK_STALE_MS = 3 * 60 * 1000;
const DEFAULT_DB_RUNNING_FRESH_MS = 3 * 60 * 1000;
const DEFAULT_DB_BACKGROUND_FRESH_MS = 2 * 60 * 60 * 1000;
const DEFAULT_DONE_TTL_MS = 30 * 60 * 1000;
const CONVERSATION_ID_PATTERN = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function isExecuting(phase: SessionView['phase']): boolean {
  return phase === 'thinking' || phase === 'tool' || phase === 'background';
}

interface InternalSession extends SessionView {
  justStarted?: boolean;
  fromHook?: boolean;
  dbNotFullyIdle?: boolean;
  lastTranscriptStep?: number;
  lastTranscriptTs?: number;
  lastTranscriptType?: string;
  hasAssistantStep?: boolean;
  lastDbModifiedAt?: number;
}

export class StatusAggregator {
  private sessions = new Map<string, InternalSession>();
  private titleOverrides = new Map<string, string>();
  private parentMap = new Map<string, string>();
  private dbNotFullyIdleSet = new Set<string>();
  private taskActivity = new Map<
    string,
    { source: ConversationFocusTarget['source']; executedAt: number; workspace?: string }
  >();
  private staleMs: number;
  private nonHookStaleMs: number;
  private dbRunningFreshMs: number;
  private doneTtlMs: number;

  constructor(options?: {
    staleMs?: number;
    nonHookStaleMs?: number;
    dbRunningFreshMs?: number;
    doneTtlMs?: number;
  }) {
    this.staleMs = options?.staleMs ?? DEFAULT_STALE_MS;
    this.nonHookStaleMs = options?.nonHookStaleMs ?? DEFAULT_NON_HOOK_STALE_MS;
    this.dbRunningFreshMs = options?.dbRunningFreshMs ?? DEFAULT_DB_RUNNING_FRESH_MS;
    this.doneTtlMs = options?.doneTtlMs ?? DEFAULT_DONE_TTL_MS;
  }

  getConversationToFocus(
    conversationId?: string,
    now = Date.now()
  ): ConversationFocusTarget | undefined {
    if (!conversationId) {
      this.sweepStale(now);
      // 1. Prefer highest priority unread error/done or currently executing conversation
      const snap = this.getSnapshot(now);
      if (snap.mood.focusConversationId && CONVERSATION_ID_PATTERN.test(snap.mood.focusConversationId)) {
        conversationId = snap.mood.focusConversationId;
      }
    }
    if (!conversationId) {
      let latest = 0;
      for (const session of this.sessions.values()) {
        const id = session.conversationId;
        if (!isExecuting(session.phase) || this.parentMap.has(id) || !CONVERSATION_ID_PATTERN.test(id)) {
          continue;
        }
        const executedAt = Math.max(session.startedAt, this.taskActivity.get(id)?.executedAt ?? 0);
        if (executedAt <= latest) continue;
        latest = executedAt;
        conversationId = id;
      }
    }
    if (!conversationId) {
      let latest = 0;
      for (const [id, activity] of this.taskActivity) {
        if (this.parentMap.has(id) || activity.executedAt <= latest) continue;
        latest = activity.executedAt;
        conversationId = id;
      }
    }
    if (!conversationId) return undefined;
    const session = this.sessions.get(conversationId);
    const activity = this.taskActivity.get(conversationId);
    const source = activity?.source ?? session?.source;
    if (!source) return undefined;
    return {
      conversationId,
      source,
      title: this.titleOverrides.get(conversationId) ?? session?.title,
      workspace: activity?.workspace ?? session?.workspace
    };
  }

  private rememberTaskActivity(target: ConversationFocusTarget, executedAt: number): void {
    const { conversationId, source, workspace } = target;
    if (!CONVERSATION_ID_PATTERN.test(conversationId)) return;
    if (!Number.isFinite(executedAt) || executedAt <= 0) return;
    const previous = this.taskActivity.get(conversationId);
    if (previous && previous.executedAt > executedAt) {
      if (workspace && !previous.workspace) previous.workspace = workspace;
      return;
    }
    this.taskActivity.set(conversationId, {
      source,
      executedAt,
      workspace: workspace ?? previous?.workspace
    });
  }

  ingestTranscriptTail(
    tail: TranscriptLiveTail,
    isInitialScan: boolean,
    now = Date.now()
  ): boolean {
    const id = tail.conversationId;
    if (!id || this.parentMap.has(id)) return false;
    this.rememberTaskActivity(tail, Math.min(now, tail.ts));

    const existing = this.sessions.get(id);
    if (existing?.lastTranscriptStep !== undefined && tail.stepIndex <= existing.lastTranscriptStep) {
      return false;
    }

    const isToolTail =
      (tail.stepType === 'PLANNER_RESPONSE' || tail.stepType === 'GENERIC') &&
      Boolean(tail.toolName);

    if (existing?.fromHook && now - existing.updatedAt < 5000) {
      const hookEndedSession =
        existing.phase === 'done' ||
        existing.phase === 'error' ||
        existing.phase === 'idle' ||
        existing.phase === 'background';
      if (!isToolTail || (hookEndedSession && tail.ts <= existing.updatedAt)) {
        existing.lastTranscriptStep = tail.stepIndex;
        return false;
      }
    }

    const ageMs = Math.max(0, now - tail.ts);
    const isActiveStep =
      tail.stepType === 'USER_INPUT' ||
      tail.stepType === 'GENERIC' ||
      (tail.stepType === 'PLANNER_RESPONSE' && Boolean(tail.toolName));

    if (isInitialScan) {
      if (!isActiveStep || ageMs > 90_000) {
        if (existing) {
          existing.lastTranscriptStep = tail.stepIndex;
          existing.lastTranscriptTs = tail.ts || now;
          existing.lastTranscriptType = tail.stepType;
          const keepBackground =
            existing.phase === 'background' &&
            Boolean(existing.dbNotFullyIdle || this.dbNotFullyIdleSet.has(id));
          if (
            !existing.fromHook &&
            !keepBackground &&
            (existing.phase === 'thinking' ||
              existing.phase === 'tool' ||
              existing.phase === 'background') &&
            (!isActiveStep || ageMs > 90_000)
          ) {
            existing.phase = 'idle';
            existing.activeTool = undefined;
            existing.unreadDone = false;
            return true;
          }
        }
        return false;
      }
    }

    let session = existing;
    if (!session) {
      session = {
        conversationId: id,
        title: this.resolveTitle(id),
        source: tail.source,
        phase: 'idle',
        model: tail.model,
        unreadDone: false,
        startedAt: tail.ts || now,
        updatedAt: Math.min(now, tail.ts || now),
        fromHook: false,
        lastTranscriptStep: tail.stepIndex,
        lastTranscriptTs: tail.ts || now,
        lastTranscriptType: tail.stepType
      };
      this.sessions.set(id, session);
    }

    session.lastTranscriptStep = tail.stepIndex;
    session.lastTranscriptTs = tail.ts || now;
    session.lastTranscriptType = tail.stepType;
    if (tail.model) session.model = tail.model;
    session.updatedAt = Math.min(now, Math.max(tail.ts || now, now - 1000));
    session.justStarted = false;

    const prevPhase = session.phase;
    const prevTool = session.activeTool?.name;

    if (tail.stepType === 'USER_INPUT') {
      if (session.phase === 'idle' || session.phase === 'done' || session.phase === 'error') {
        session.startedAt = Math.min(now, tail.ts || now);
      }
      session.hasAssistantStep = false;
      session.phase = 'thinking';
      session.activeTool = undefined;
      session.lastError = undefined;
      session.unreadDone = false;
    } else if (tail.stepType === 'GENERIC') {
      if (tail.toolName) {
        session.hasAssistantStep = true;
        session.phase = 'tool';
        session.activeTool = {
          name: tail.toolName,
          category: classifyTool(tail.toolName),
          brief: tail.toolBrief
        };
      } else {
        session.phase = 'thinking';
        session.activeTool = undefined;
      }
      session.lastError = undefined;
    } else if (tail.stepType === 'ERROR_MESSAGE') {
      session.phase = 'error';
      session.activeTool = undefined;
      session.lastError = tail.error || '任务执行出错';
    } else if (tail.stepType === 'PLANNER_RESPONSE') {
      session.hasAssistantStep = true;
      if (tail.status === 'ERROR') {
        session.phase = 'error';
        session.activeTool = undefined;
        session.lastError = tail.error || '模型调用出错';
      } else if (tail.toolName) {
        session.phase = 'tool';
        session.activeTool = {
          name: tail.toolName,
          category: classifyTool(tail.toolName),
          brief: tail.toolBrief
        };
        session.lastError = undefined;
        session.unreadDone = false;
      } else if (tail.status === 'DONE') {
        const stillInBackground = Boolean(
          tail.hasRunningBackgroundStep ||
            session.dbNotFullyIdle ||
            this.dbNotFullyIdleSet.has(id) ||
            prevPhase === 'background'
        );
        session.activeTool = undefined;
        if (stillInBackground) {
          session.phase = 'background';
          session.unreadDone = false;
        } else {
          session.phase = 'done';
          session.unreadDone = !session.parentConversationId;
        }
      }
    }

    return session.phase !== prevPhase || session.activeTool?.name !== prevTool;
  }

  syncDbSessions(metas: ConversationMeta[], now = Date.now()): boolean {
    let changed = false;

    for (const meta of metas) {
      if (meta.title) {
        this.titleOverrides.set(meta.conversationId, meta.title);
      }
      if (meta.parentConversationId) {
        this.parentMap.set(meta.conversationId, meta.parentConversationId);
      }
      if (meta.notFullyIdle) {
        this.dbNotFullyIdleSet.add(meta.conversationId);
      } else {
        this.dbNotFullyIdleSet.delete(meta.conversationId);
      }

      const existing = this.sessions.get(meta.conversationId);
      const dbStatusRunning = meta.status === 'CASCADE_RUN_STATUS_RUNNING';
      const dbRawRunning = dbStatusRunning || meta.notFullyIdle;
      const dbFresh =
        meta.lastModifiedAt > 0 && now - meta.lastModifiedAt <= this.dbRunningFreshMs;
      const dbBackgroundActive =
        meta.notFullyIdle &&
        meta.lastModifiedAt > 0 &&
        now - meta.lastModifiedAt <= DEFAULT_DB_BACKGROUND_FRESH_MS;
      const isRunning = (dbStatusRunning && dbFresh) || dbBackgroundActive;
      if (!meta.parentConversationId && meta.lastModifiedAt > 0) {
        this.rememberTaskActivity(meta, Math.min(now, meta.lastModifiedAt));
      }

      if (existing) {
        if (meta.title && existing.title !== meta.title) {
          existing.title = meta.title;
          changed = true;
        }
        if (meta.preview && existing.subtitle !== meta.preview) {
          existing.subtitle = meta.preview;
        }
        if (meta.workspace && !existing.workspace) {
          existing.workspace = meta.workspace;
        }
        if (meta.parentConversationId) {
          if (!existing.parentConversationId || existing.unreadDone) {
            changed = true;
          }
          existing.parentConversationId = meta.parentConversationId;
          existing.unreadDone = false;
        }

        existing.dbNotFullyIdle = Boolean(meta.notFullyIdle);

        const prevDbMod = existing.lastDbModifiedAt ?? 0;
        const dbModAdvanced = meta.lastModifiedAt > prevDbMod;
        const hookFresh = existing.fromHook && now - existing.updatedAt < 15_000;

        // If Antigravity's DB explicitly says background tasks are still active (`not_fully_idle = 1`),
        // heal any false `done` / `unreadDone` unless a newer Stop hook explicitly finished after this DB timestamp.
        const recentStopAfterDb =
          existing.fromHook &&
          existing.phase === 'done' &&
          meta.lastModifiedAt > 0 &&
          existing.updatedAt > meta.lastModifiedAt + 1500;
        if (
          dbBackgroundActive &&
          !recentStopAfterDb &&
          (existing.phase === 'done' || existing.unreadDone)
        ) {
          existing.phase = dbStatusRunning && dbFresh ? 'thinking' : 'background';
          existing.unreadDone = false;
          existing.activeTool = undefined;
          existing.updatedAt = Math.max(existing.updatedAt, Math.min(now, meta.lastModifiedAt));
          changed = true;
        }

        if (!hookFresh) {
          const isCurrentlyActive =
            existing.phase === 'thinking' ||
            existing.phase === 'tool' ||
            existing.phase === 'background';

          if (isRunning) {
            const newerThanTranscript =
              !existing.lastTranscriptTs || meta.lastModifiedAt > existing.lastTranscriptTs + 1000;

            if (existing.phase === 'idle' && dbBackgroundActive) {
              existing.phase = dbStatusRunning && dbFresh ? 'thinking' : 'background';
              existing.startedAt = Math.min(now, meta.lastModifiedAt || now);
              existing.updatedAt = Math.min(now, meta.lastModifiedAt || now);
              existing.unreadDone = false;
              changed = true;
            } else if (existing.phase === 'idle' && dbModAdvanced && newerThanTranscript) {
              existing.phase = 'thinking';
              existing.startedAt = Math.min(now, meta.lastModifiedAt || now);
              existing.updatedAt = Math.min(now, meta.lastModifiedAt || now);
              existing.hasAssistantStep = false;
              changed = true;
            } else if (isCurrentlyActive && dbModAdvanced) {
              existing.updatedAt = Math.min(
                now,
                Math.max(existing.updatedAt, meta.lastModifiedAt || now)
              );
            }
          } else if (isCurrentlyActive) {
            const latestKnownTs = Math.max(existing.startedAt, existing.lastTranscriptTs ?? 0);
            const dbIdleAfterActivity =
              !dbRawRunning && meta.lastModifiedAt >= latestKnownTs - 1000;
            const staleDbRunning = dbRawRunning && !isRunning && !existing.lastTranscriptTs;

            if (dbIdleAfterActivity || staleDbRunning) {
              const completedTurn =
                !staleDbRunning &&
                (Boolean(existing.hasAssistantStep) || existing.phase === 'background');
              if (completedTurn) {
                existing.phase = 'done';
                existing.unreadDone = !existing.parentConversationId;
              } else {
                existing.phase = 'idle';
                existing.unreadDone = false;
              }
              existing.activeTool = undefined;
              existing.updatedAt = now;
              changed = true;
            }
          }
        }

        if (meta.lastModifiedAt > 0) {
          existing.lastDbModifiedAt = meta.lastModifiedAt;
        }
      } else if (isRunning && !meta.parentConversationId) {
        const ts = Math.min(now, meta.lastModifiedAt || now);
        this.sessions.set(meta.conversationId, {
          conversationId: meta.conversationId,
          title: meta.title || this.resolveTitle(meta.conversationId, meta.workspace),
          subtitle: meta.preview,
          source: meta.source,
          phase: dbStatusRunning && dbFresh ? 'thinking' : 'background',
          workspace: meta.workspace,
          parentConversationId: meta.parentConversationId,
          unreadDone: false,
          startedAt: ts,
          updatedAt: ts,
          fromHook: false,
          dbNotFullyIdle: Boolean(meta.notFullyIdle),
          hasAssistantStep: false,
          lastDbModifiedAt: meta.lastModifiedAt
        });
        changed = true;
      }
    }

    return changed;
  }

  ingestHook(event: HookEvent): StatusSnapshot {
    const now = event.ts || Date.now();
    const id = event.conversationId || 'unknown';
    if (event.kind !== 'SessionStart') this.rememberTaskActivity(event, now);
    let session = this.sessions.get(id);

    if (!session) {
      session = {
        conversationId: id,
        title: this.resolveTitle(id, event.workspace),
        source: event.source,
        phase: 'idle',
        model: event.model,
        workspace: event.workspace,
        parentConversationId: this.parentMap.get(id),
        unreadDone: false,
        startedAt: now,
        updatedAt: now,
        fromHook: true
      };
      this.sessions.set(id, session);
    }

    session.fromHook = true;
    if (!session.parentConversationId && this.parentMap.has(id)) {
      session.parentConversationId = this.parentMap.get(id);
    }
    if (event.source !== 'unknown') session.source = event.source;
    if (event.model) session.model = event.model;
    if (event.workspace) {
      session.workspace = event.workspace;
      if (!this.titleOverrides.has(id)) {
        session.title = this.resolveTitle(id, event.workspace);
      }
    }
    session.updatedAt = now;
    session.justStarted = false;

    switch (event.kind) {
      case 'SessionStart':
        session.phase = 'thinking';
        session.activeTool = undefined;
        session.lastError = undefined;
        session.unreadDone = false;
        session.startedAt = now;
        session.justStarted = true;
        break;
      case 'PreInvocation':
        if (session.phase === 'idle' || session.phase === 'done') {
          session.startedAt = now;
        }
        session.phase = 'thinking';
        session.activeTool = undefined;
        session.lastError = undefined;
        session.unreadDone = false;
        break;
      case 'PostInvocation':
        if (session.phase !== 'error' && session.phase !== 'done') {
          session.phase = 'thinking';
          session.activeTool = undefined;
        }
        break;
      case 'PreToolUse': {
        const toolName = event.tool?.name ?? 'unknown_tool';
        const category = event.tool?.category ?? classifyTool(toolName);
        session.phase = 'tool';
        session.activeTool = { name: toolName, category, brief: event.tool?.brief };
        session.lastError = undefined;
        session.unreadDone = false;
        break;
      }
      case 'PostToolUse':
        if (event.error && event.error.trim().length > 0) {
          session.phase = 'error';
          session.lastError = event.error.trim();
        } else {
          const toolName = event.tool?.name?.trim();
          const isMetaTool =
            toolName &&
            (toolName.toLowerCase() === 'update_focus' ||
              toolName.toLowerCase() === 'update_steps');
          if (toolName && !isMetaTool) {
            session.phase = 'tool';
            session.activeTool = {
              name: toolName,
              category: event.tool?.category ?? classifyTool(toolName),
              brief: event.tool?.brief
            };
          } else {
            session.phase = 'thinking';
            session.activeTool = undefined;
          }
          session.lastError = undefined;
        }
        break;
      case 'Stop': {
        session.activeTool = undefined;
        const normReason = (event.stop?.reason ?? '').trim().toUpperCase();
        const fullyIdle = event.stop?.fullyIdle === true;
        if (event.error || normReason === 'ERROR') {
          session.phase = 'error';
          session.lastError = event.error || '任务异常终止';
        } else if (normReason === 'USER_CANCELED') {
          session.phase = 'idle';
          session.unreadDone = false;
          session.lastError = undefined;
        } else if (!fullyIdle) {
          session.phase = 'background';
          session.unreadDone = false;
          session.lastError = undefined;
        } else {
          session.phase = 'done';
          session.unreadDone = !session.parentConversationId;
          session.dbNotFullyIdle = false;
          this.dbNotFullyIdleSet.delete(id);
        }
        break;
      }
    }

    return this.getSnapshot(now);
  }

  markRead(conversationId: string, now = Date.now()): StatusSnapshot {
    const session = this.sessions.get(conversationId);
    if (session) {
      session.unreadDone = false;
      if (session.phase === 'done' || session.phase === 'error') {
        session.phase = 'idle';
        session.lastError = undefined;
      }
      session.updatedAt = now;
    }
    return this.getSnapshot(now);
  }

  sweepStale(now = Date.now()): boolean {
    let changed = false;
    for (const session of this.sessions.values()) {
      const age = now - session.updatedAt;
      const activeLimit = session.fromHook ? this.staleMs : this.nonHookStaleMs;
      if ((session.phase === 'thinking' || session.phase === 'tool') && age > activeLimit) {
        session.phase = 'idle';
        session.activeTool = undefined;
        changed = true;
      } else if ((session.phase === 'done' || session.phase === 'error') && age > this.doneTtlMs) {
        session.phase = 'idle';
        session.unreadDone = false;
        session.lastError = undefined;
        changed = true;
      }
    }
    return changed;
  }

  getSnapshot(now = Date.now()): StatusSnapshot {
    this.sweepStale(now);

    const list = Array.from(this.sessions.values())
      .filter((s) => !s.parentConversationId)
      .map(
        ({
          justStarted: _j,
          fromHook: _f,
          dbNotFullyIdle: _dbn,
          lastTranscriptStep: _lt,
          lastTranscriptTs: _lts,
          lastTranscriptType: _ltt,
          hasAssistantStep: _ha,
          lastDbModifiedAt: _ld,
          ...view
        }) => view
      )
      .sort((a, b) => {
        const prioDiff = this.sessionPriority(b) - this.sessionPriority(a);
        if (prioDiff !== 0) return prioDiff;
        return b.updatedAt - a.updatedAt;
      });

    return { sessions: list, mood: this.computeMood(list, now) };
  }

  private resolveTitle(conversationId: string, workspace?: string): string {
    const override = this.titleOverrides.get(conversationId);
    if (override) return override;
    if (workspace) {
      const parts = workspace.replace(/\\/g, '/').split('/').filter(Boolean);
      const tail = parts[parts.length - 1];
      if (tail) return tail;
    }
    return `会话 ${conversationId.slice(0, 6)}`;
  }

  private sessionPriority(session: SessionView): number {
    if (session.phase === 'error') return 100;
    if (session.phase === 'done' && session.unreadDone) return 90;
    if (session.phase === 'tool' && session.activeTool?.category === 'ask') return 85;
    if (session.phase === 'tool') return 70;
    if (session.phase === 'thinking') return 60;
    if (session.phase === 'background') return 40;
    return 10;
  }

  private computeMood(sortedSessions: SessionView[], now: number): PetMood {
    const unreadCount = sortedSessions.filter((s) => s.unreadDone).length;
    const activeCount = sortedSessions.filter((s) => isExecuting(s.phase)).length;

    const top = sortedSessions[0];
    if (!top || top.phase === 'idle') {
      return {
        action: 'idle',
        phase: 'idle',
        bubbleText: '待机中',
        unreadCount,
        activeCount,
        updatedAt: now
      };
    }

    const internal = this.sessions.get(top.conversationId);
    let action: PetAction = 'idle';
    let bubbleText = '';

    switch (top.phase) {
      case 'error':
        action = 'panic';
        bubbleText = top.lastError ? `出错：${top.lastError.slice(0, 32)}` : `${top.title} 出错了`;
        break;
      case 'done':
        action = 'cheer';
        bubbleText = `${top.title} 已完成`;
        break;
      case 'tool': {
        const cat = top.activeTool?.category ?? 'other';
        action = toolCategoryToAction(cat);
        bubbleText = `${toolCategoryLabel(cat)}`;
        break;
      }
      case 'thinking':
        action = internal?.justStarted ? 'wave' : 'think';
        bubbleText = internal?.justStarted ? `新任务：${top.title}` : `思考中`;
        break;
      case 'background':
        action = 'idle';
        bubbleText = `后台任务运行中`;
        break;
    }

    return {
      action,
      phase: top.phase,
      bubbleText,
      unreadCount,
      activeCount,
      focusConversationId: top.conversationId,
      updatedAt: now
    };
  }
}
