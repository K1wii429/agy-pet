export type HookKind =
  | 'SessionStart'
  | 'PreInvocation'
  | 'PostInvocation'
  | 'PreToolUse'
  | 'PostToolUse'
  | 'Stop';

export type AgSource = 'app' | 'cli' | 'ide' | 'unknown';

export type ToolCategory =
  | 'write'
  | 'command'
  | 'read'
  | 'browse'
  | 'agent'
  | 'ask'
  | 'other';

export type SessionPhase =
  | 'idle'
  | 'thinking'
  | 'tool'
  | 'error'
  | 'done'
  | 'background';

export type PetAction =
  | 'idle'
  | 'sleep'
  | 'wave'
  | 'think'
  | 'typing'
  | 'terminal'
  | 'read'
  | 'browse'
  | 'summon'
  | 'wait'
  | 'panic'
  | 'cheer'
  | 'drag';

export type PetdexStateId =
  | 'idle'
  | 'running-right'
  | 'running-left'
  | 'waving'
  | 'jumping'
  | 'failed'
  | 'waiting'
  | 'running'
  | 'review';

export type FullscreenYieldMode = 'off' | 'hide';

export interface ToolInfo {
  name: string;
  category: ToolCategory;
  brief?: string;
}

export interface StopInfo {
  reason: string;
  fullyIdle: boolean;
}

export interface HookEvent {
  kind: HookKind;
  conversationId: string;
  source: AgSource;
  model?: string;
  workspace?: string;
  tool?: ToolInfo;
  error?: string;
  stop?: StopInfo;
  ts: number;
}

export interface SessionView {
  conversationId: string;
  title: string;
  subtitle?: string;
  source: AgSource;
  phase: SessionPhase;
  model?: string;
  workspace?: string;
  parentConversationId?: string;
  activeTool?: ToolInfo;
  lastError?: string;
  unreadDone: boolean;
  startedAt: number;
  updatedAt: number;
}

export interface PetMood {
  action: PetAction;
  phase: SessionPhase;
  bubbleText: string;
  unreadCount: number;
  activeCount: number;
  focusConversationId?: string;
  updatedAt: number;
}

export interface StatusSnapshot {
  sessions: SessionView[];
  mood: PetMood;
}

export interface ConversationMeta {
  conversationId: string;
  title: string;
  preview?: string;
  workspace?: string;
  source: AgSource;
  status: string;
  parentConversationId?: string;
  notFullyIdle: boolean;
  lastModifiedAt: number;
}

export interface ConversationFocusTarget {
  conversationId: string;
  source: AgSource;
  title?: string;
  workspace?: string;
}

export interface TranscriptLiveTail {
  conversationId: string;
  source: AgSource;
  stepIndex: number;
  stepType: string;
  status: string;
  model?: string;
  toolName?: string;
  toolBrief?: string;
  hasRunningBackgroundStep?: boolean;
  error?: string;
  ts: number;
}

export interface PetdexCatalogItem {
  slug: string;
  displayName: string;
  kind: string;
  submittedBy: string | null;
  spritesheetUrl: string;
  petJsonUrl: string;
  zipUrl: string | null;
  spriteVersionNumber: 1 | 2;
}

export interface InstalledPet {
  slug: string;
  displayName: string;
  description: string;
  author: string;
  kind: string;
  dirPath: string;
  spritesheetUrl: string;
  spriteVersionNumber?: 1 | 2;
  builtin?: boolean;
}

export const BUILTIN_DEFAULT_PET_SLUG = 'antigravity-chibi';
export const BUILTIN_DEFAULT_PET_URL = 'builtin://antigravity-chibi';

export type QuotaPeriod = '5h' | 'weekly';
export type QuotaGroup = 'gemini' | 'claudeGpt';

export interface QuotaWindow {
  remainingFraction: number;
  resetAt: number | null;
}

export type QuotaSnapshot = Record<QuotaGroup, Partial<Record<QuotaPeriod, QuotaWindow>>>;

export interface LiteSettings {
  activePetSlug: string;
  petScale: number; // 0.6 ~ 1.4
  alwaysOnTop: boolean;
  fullscreenYield: FullscreenYieldMode;
  petWalkEnabled: boolean;
  showStatusPill: boolean;
  petHidden: boolean;
  followAntigravity: boolean;
  petPosition?: { x: number; y: number };
}

export const DEFAULT_LITE_SETTINGS: LiteSettings = {
  activePetSlug: BUILTIN_DEFAULT_PET_SLUG,
  petScale: 0.9,
  alwaysOnTop: true,
  fullscreenYield: 'hide',
  petWalkEnabled: true,
  showStatusPill: true,
  petHidden: false,
  followAntigravity: true
};
