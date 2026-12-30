import type { PetAction, PetdexStateId } from './types';

export const PETDEX_COLUMNS = 8;
export const PETDEX_CANONICAL_FRAME_W = 192;
export const PETDEX_CANONICAL_FRAME_H = 208;

export interface PetdexStateSpec {
  id: PetdexStateId;
  row: number;
  frames: number;
  durationMs: number;
}

export const PETDEX_STATES: Record<PetdexStateId, PetdexStateSpec> = {
  idle: { id: 'idle', row: 0, frames: 6, durationMs: 1100 },
  'running-right': { id: 'running-right', row: 1, frames: 8, durationMs: 1060 },
  'running-left': { id: 'running-left', row: 2, frames: 8, durationMs: 1060 },
  waving: { id: 'waving', row: 3, frames: 4, durationMs: 700 },
  jumping: { id: 'jumping', row: 4, frames: 5, durationMs: 840 },
  failed: { id: 'failed', row: 5, frames: 8, durationMs: 1220 },
  waiting: { id: 'waiting', row: 6, frames: 6, durationMs: 1010 },
  running: { id: 'running', row: 7, frames: 6, durationMs: 820 },
  review: { id: 'review', row: 8, frames: 6, durationMs: 1030 }
};

export type DetectedAtlasLayout =
  | { mode: 'atlas'; cols: 8; rows: 9 | 11 }
  | { mode: 'single' };

/**
 * Automatically detects whether a loaded image is a Petdex 8x9 (v1) / 8x11 (v2)
 * sprite atlas or a standalone single character image.
 */
export function detectSpriteLayout(width: number, height: number): DetectedAtlasLayout {
  if (width <= 0 || height <= 0) return { mode: 'single' };
  const targetCellRatio = PETDEX_CANONICAL_FRAME_W / PETDEX_CANONICAL_FRAME_H;

  if (width >= 384 && height >= 450) {
    for (const rows of [9, 11] as const) {
      const cellRatio = (width / PETDEX_COLUMNS) / (height / rows);
      if (Math.abs(cellRatio - targetCellRatio) / targetCellRatio <= 0.04) {
        return { mode: 'atlas', cols: 8, rows };
      }
    }
  }
  return { mode: 'single' };
}

export function detectAtlasRows(width: number, height: number): 9 | 11 {
  const layout = detectSpriteLayout(width, height);
  return layout.mode === 'atlas' ? layout.rows : 9;
}

export function mapPetActionToPetdexState(
  action: PetAction,
  options?: { dragging?: boolean; walking?: boolean; walkDir?: 'left' | 'right' }
): PetdexStateId {
  if (options?.dragging) return 'jumping';
  if (options?.walking && action === 'idle') {
    return options.walkDir === 'left' ? 'running-left' : 'running-right';
  }
  switch (action) {
    case 'typing':
    case 'terminal':
      return 'running';
    case 'think':
    case 'read':
    case 'browse':
    case 'summon':
      return 'review';
    case 'wait':
    case 'sleep':
      return 'waiting';
    case 'panic':
      return 'failed';
    case 'cheer':
      return 'jumping';
    case 'wave':
      return 'waving';
    case 'drag':
      return 'jumping';
    case 'idle':
    default:
      return 'idle';
  }
}

export const ACTION_META: Record<PetAction, { label: string; color: string }> = {
  idle: { label: '待机中', color: '#94A3B8' },
  sleep: { label: '打盹中', color: '#A5B4FC' },
  wave: { label: '新任务', color: '#F472B6' },
  think: { label: '思考中', color: '#FBBF24' },
  typing: { label: '写代码中', color: '#38BDF8' },
  terminal: { label: '执行命令', color: '#4ADE80' },
  read: { label: '查资料中', color: '#C084FC' },
  browse: { label: '浏览网页', color: '#22D3EE' },
  summon: { label: '子助手中', color: '#FBBF24' },
  wait: { label: '等你确认', color: '#FACC15' },
  panic: { label: '出错啦', color: '#FB7185' },
  cheer: { label: '完成啦', color: '#34D399' },
  drag: { label: '移动中', color: '#F472B6' }
};
