import {
  DANMAKU_MAX_NICKNAME_LENGTH,
  isDanmakuColor,
  isDanmakuMode,
  sanitizeDanmakuText,
  type DanmakuColor,
  type DanmakuMode,
} from '@token-park/shared';

export type DanmakuDensity = 'compact' | 'standard' | 'full';
export type DanmakuOpacity = 0.45 | 0.75 | 1;

export interface DanmakuPrefs {
  enabled: boolean;
  color: DanmakuColor;
  mode: DanmakuMode;
  opacity: DanmakuOpacity;
  density: DanmakuDensity;
  showAgentTaunts: boolean;
  nickname: string;
}

export const DEFAULT_DANMAKU_PREFS: DanmakuPrefs = {
  enabled: true,
  color: 'white',
  mode: 'scroll',
  opacity: 1,
  density: 'standard',
  showAgentTaunts: true,
  nickname: '',
};

const STORAGE_KEY = 'tokenpark.danmaku.prefs.v1';
const VALID_DENSITIES: readonly DanmakuDensity[] = ['compact', 'standard', 'full'];
const VALID_OPACITIES: readonly DanmakuOpacity[] = [0.45, 0.75, 1];

function isDanmakuDensity(value: unknown): value is DanmakuDensity {
  return typeof value === 'string' && (VALID_DENSITIES as readonly string[]).includes(value);
}

function isDanmakuOpacity(value: unknown): value is DanmakuOpacity {
  return typeof value === 'number' && (VALID_OPACITIES as readonly number[]).includes(value);
}

function normalizeDanmakuPrefs(raw: unknown): DanmakuPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_DANMAKU_PREFS };
  }
  const data = raw as Record<string, unknown>;
  return {
    enabled: typeof data.enabled === 'boolean' ? data.enabled : DEFAULT_DANMAKU_PREFS.enabled,
    color: isDanmakuColor(data.color) ? data.color : DEFAULT_DANMAKU_PREFS.color,
    mode: isDanmakuMode(data.mode) ? data.mode : DEFAULT_DANMAKU_PREFS.mode,
    opacity: isDanmakuOpacity(data.opacity) ? data.opacity : DEFAULT_DANMAKU_PREFS.opacity,
    density: isDanmakuDensity(data.density) ? data.density : DEFAULT_DANMAKU_PREFS.density,
    showAgentTaunts:
      typeof data.showAgentTaunts === 'boolean'
        ? data.showAgentTaunts
        : DEFAULT_DANMAKU_PREFS.showAgentTaunts,
    nickname:
      typeof data.nickname === 'string'
        ? sanitizeDanmakuText(data.nickname, DANMAKU_MAX_NICKNAME_LENGTH)
        : DEFAULT_DANMAKU_PREFS.nickname,
  };
}

export function loadDanmakuPrefs(): DanmakuPrefs {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_DANMAKU_PREFS };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_DANMAKU_PREFS };
    }
    const parsed: unknown = JSON.parse(raw);
    return normalizeDanmakuPrefs(parsed);
  } catch {
    return { ...DEFAULT_DANMAKU_PREFS };
  }
}

export function saveDanmakuPrefs(prefs: DanmakuPrefs): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    const clean = normalizeDanmakuPrefs(prefs);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or private-mode access errors.
  }
}
