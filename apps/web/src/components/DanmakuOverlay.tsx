import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DANMAKU_COLOR_HEX,
  isDanmakuColor,
  isDanmakuMode,
  type DanmakuColor,
  type DanmakuMode,
} from '@token-park/shared';
import type { DanmakuDensity, DanmakuOpacity } from '../utils/danmakuPrefs';

export interface LiveDanmakuEvent {
  id: string;
  text: string;
  nickname?: string;
  color: DanmakuColor;
  mode: DanmakuMode;
  isSelf?: boolean;
  badge?: { label: string; tone: 'red' | 'blue' | 'green' | 'self' };
}

export interface DanmakuOverlayProps {
  gameId: string;
  enabled: boolean;
  opacity: DanmakuOpacity;
  density: DanmakuDensity;
  stream: LiveDanmakuEvent[];
}

interface DensityConfig {
  heightFraction: number;
  maxTracks: number;
  maxActive: number;
}

interface ScrollTrackOccupancy {
  startedAt: number;
  durationMs: number;
  dist: number;
  itemWidth: number;
  freeAt: number;
  endAt: number;
}

interface FixedTrackOccupancy {
  freeAt: number;
}

interface ActiveDanmakuItem {
  uid: string;
  text: string;
  color: DanmakuColor;
  mode: DanmakuMode;
  isSelf: boolean;
  badge?: { label: string; tone: 'red' | 'blue' | 'green' | 'self' };
  offsetPx: number;
  durationMs: number;
  fromX?: number;
  expiresAt: number;
}

type DanmakuItemStyle = React.CSSProperties & {
  '--dm-from-x'?: string;
};

const SAFE_GAMES = new Set(['kof', 'tank', 'gomoku', 'xiangqi']);
const DEFAULT_WIDTH = 520;
const DEFAULT_HEIGHT = 300;
const FIXED_DURATION_MS = 3800;
const SCROLL_MIN_DURATION_MS = 5800;
const SCROLL_MAX_DURATION_MS = 9600;
const ENTRY_CLEARANCE_PX = 26;
const SAFETY_TIMEOUT_PAD_MS = 500;
const SEEN_ID_HIGH_WATER = 400;
const SEEN_ID_KEEP = 200;

const DENSITY_CONFIG: Record<DanmakuDensity, DensityConfig> = {
  compact: { heightFraction: 0.45, maxTracks: 4, maxActive: 18 },
  standard: { heightFraction: 0.75, maxTracks: 7, maxActive: 32 },
  full: { heightFraction: 1.0, maxTracks: 10, maxActive: 48 },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function estimateCharWidth(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (
    (code >= 0x1f000 && code <= 0x1faff) ||
    (code >= 0x2600 && code <= 0x27bf) ||
    code >= 0x20000
  ) {
    return 18;
  }
  if (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6)
  ) {
    return 16;
  }
  if (ch === ' ') {
    return 6;
  }
  return 12;
}

function estimateItemWidth(text: string, badge?: LiveDanmakuEvent['badge']): number {
  let width = 24;
  for (const ch of text) {
    width += estimateCharWidth(ch);
  }
  if (badge && badge.label) {
    let badgeTextWidth = 0;
    for (const ch of badge.label) {
      badgeTextWidth += estimateCharWidth(ch) * 0.78;
    }
    width += Math.max(44, Math.ceil(badgeTextWidth) + 16);
  }
  return Math.max(56, Math.ceil(width));
}

function pruneSeenIds(seen: Set<string>): void {
  if (seen.size <= SEEN_ID_HIGH_WATER) return;
  const toRemove = seen.size - SEEN_ID_KEEP;
  let removed = 0;
  for (const id of seen) {
    seen.delete(id);
    removed += 1;
    if (removed >= toRemove) break;
  }
}

export const DanmakuOverlay: React.FC<DanmakuOverlayProps> = React.memo(({
  gameId,
  enabled,
  opacity,
  density,
  stream,
}) => {
  const [activeItems, setActiveItems] = useState<ActiveDanmakuItem[]>([]);

  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
  });
  const densityRef = useRef<DanmakuDensity>(density);
  densityRef.current = density;

  const prevGameIdRef = useRef<string>(gameId);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const activeItemsRef = useRef<ActiveDanmakuItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const seqRef = useRef<number>(1);

  const scrollTracksRef = useRef<Array<ScrollTrackOccupancy | undefined>>([]);
  const topTracksRef = useRef<Array<FixedTrackOccupancy | undefined>>([]);
  const bottomTracksRef = useRef<Array<FixedTrackOccupancy | undefined>>([]);

  const removeItem = useCallback((uid: string) => {
    const timer = timersRef.current.get(uid);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(uid);
    }
    if (!activeItemsRef.current.some((item) => item.uid === uid)) {
      return;
    }
    const next = activeItemsRef.current.filter((item) => item.uid !== uid);
    activeItemsRef.current = next;
    setActiveItems(next);
  }, []);

  const scheduleSafetyTimeout = useCallback(
    (uid: string, delayMs: number) => {
      const existing = timersRef.current.get(uid);
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      const id = window.setTimeout(() => {
        timersRef.current.delete(uid);
        removeItem(uid);
      }, Math.max(0, delayMs));
      timersRef.current.set(uid, id);
    },
    [removeItem],
  );

  const clearAllTimers = useCallback(() => {
    for (const timer of timersRef.current.values()) {
      window.clearTimeout(timer);
    }
    timersRef.current.clear();
  }, []);

  const clearAllActive = useCallback(() => {
    clearAllTimers();
    scrollTracksRef.current = [];
    topTracksRef.current = [];
    bottomTracksRef.current = [];
    if (activeItemsRef.current.length > 0) {
      activeItemsRef.current = [];
      setActiveItems([]);
    }
  }, [clearAllTimers]);

  // Align the overlay box pixel-for-pixel with the sibling <canvas> inside .stage-frame,
  // preserving native 100dvh flex canvas scaling without an intermediate wrapper.
  useEffect(() => {
    const box = stageBoxRef.current;
    const parent = box?.parentElement;
    if (!box || !parent) return;

    let observedCanvas: HTMLCanvasElement | null = null;
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncBounds()) : null;

    const syncBounds = () => {
      const canvas = parent.querySelector('canvas');
      if (canvas !== observedCanvas) {
        if (observedCanvas && resizeObserver) {
          resizeObserver.unobserve(observedCanvas);
        }
        observedCanvas = canvas;
        if (observedCanvas && resizeObserver) {
          resizeObserver.observe(observedCanvas);
        }
      }

      if (canvas && canvas.offsetWidth > 0 && canvas.offsetHeight > 0) {
        box.style.left = `${canvas.offsetLeft}px`;
        box.style.top = `${canvas.offsetTop}px`;
        box.style.width = `${canvas.offsetWidth}px`;
        box.style.height = `${canvas.offsetHeight}px`;
        box.style.right = 'auto';
        box.style.bottom = 'auto';
      } else {
        box.style.left = '';
        box.style.top = '';
        box.style.width = '';
        box.style.height = '';
        box.style.right = '';
        box.style.bottom = '';
      }
    };

    syncBounds();
    resizeObserver?.observe(parent);

    const mutationObserver =
      typeof MutationObserver !== 'undefined' ? new MutationObserver(() => syncBounds()) : null;
    mutationObserver?.observe(parent, { childList: true });

    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [gameId]);

  // Measure live layer dimensions via ResizeObserver without causing re-renders.
  useEffect(() => {
    const el = layerRef.current;
    if (!el) return;

    const syncSize = (w: number, h: number) => {
      sizeRef.current = {
        width: w > 0 ? w : DEFAULT_WIDTH,
        height: h > 0 ? h : DEFAULT_HEIGHT,
      };
    };

    syncSize(el.clientWidth, el.clientHeight);

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const rect = entry.contentRect;
        syncSize(rect.width || el.clientWidth, rect.height || el.clientHeight);
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  // Reconcile safety timeouts on StrictMode remount and clear all on unmount.
  useEffect(() => {
    const now = Date.now();
    for (const item of activeItemsRef.current) {
      if (!timersRef.current.has(item.uid)) {
        scheduleSafetyTimeout(item.uid, item.expiresAt - now);
      }
    }
    return () => {
      clearAllTimers();
    };
  }, [clearAllTimers, scheduleSafetyTimeout]);

  // Process gameId switches, enabled toggles, and newly arriving stream events.
  useEffect(() => {
    if (prevGameIdRef.current !== gameId) {
      prevGameIdRef.current = gameId;
      clearAllActive();
      seenIdsRef.current.clear();
    }

    if (!enabled) {
      clearAllActive();
      for (const evt of stream) {
        if (evt.id) {
          seenIdsRef.current.add(evt.id);
        }
      }
      pruneSeenIds(seenIdsRef.current);
      return;
    }

    const unseen: LiveDanmakuEvent[] = [];
    for (const evt of stream) {
      if (!evt.id || seenIdsRef.current.has(evt.id)) continue;
      seenIdsRef.current.add(evt.id);
      if (evt.text && evt.text.trim().length > 0) {
        unseen.push(evt);
      }
    }
    pruneSeenIds(seenIdsRef.current);

    if (unseen.length === 0) return;

    const el = layerRef.current;
    const containerWidth =
      el && el.clientWidth > 0 ? el.clientWidth : sizeRef.current.width || DEFAULT_WIDTH;
    const containerHeight =
      el && el.clientHeight > 0 ? el.clientHeight : sizeRef.current.height || DEFAULT_HEIGHT;
    sizeRef.current = { width: containerWidth, height: containerHeight };

    const cfg = DENSITY_CONFIG[densityRef.current] ?? DENSITY_CONFIG.standard;
    const trackHeight = containerHeight < 260 ? 24 : 28;
    const usableHeight = Math.max(trackHeight * 2, containerHeight * cfg.heightFraction - 10);
    const trackCount = Math.max(2, Math.min(cfg.maxTracks, Math.floor(usableHeight / trackHeight)));

    const now = Date.now();
    let workingActive = activeItemsRef.current.slice();
    const added: ActiveDanmakuItem[] = [];

    for (const evt of unseen) {
      const isSelf = Boolean(evt.isSelf);

      if (workingActive.length >= cfg.maxActive) {
        if (!isSelf) {
          continue;
        }
        const evictIdx = workingActive.findIndex((item) => !item.isSelf);
        if (evictIdx !== -1) {
          const [evicted] = workingActive.splice(evictIdx, 1);
          const evictedTimer = timersRef.current.get(evicted.uid);
          if (evictedTimer !== undefined) {
            window.clearTimeout(evictedTimer);
            timersRef.current.delete(evicted.uid);
          }
        }
      }

      const mode: DanmakuMode = isDanmakuMode(evt.mode) ? evt.mode : 'scroll';
      const color: DanmakuColor = isDanmakuColor(evt.color) ? evt.color : 'white';
      const uid = `${evt.id}-${seqRef.current++}`;

      if (mode === 'scroll') {
        const itemWidth = estimateItemWidth(evt.text, evt.badge);
        const dist = containerWidth + itemWidth + 40;
        const lengthFactor = Math.min(1, itemWidth / 420);
        const targetSpeedPxPerSec = 98 + lengthFactor * 17;
        const durationMs = clamp(
          Math.round((dist / targetSpeedPxPerSec) * 1000),
          SCROLL_MIN_DURATION_MS,
          SCROLL_MAX_DURATION_MS,
        );
        const newSpeedPxPerSec = dist / (durationMs / 1000);
        const newCrossTimeMs = (containerWidth / newSpeedPxPerSec) * 1000;

        let chosenTrack = -1;
        let fallbackTrack = 0;
        let earliestFreeAt = Number.POSITIVE_INFINITY;

        for (let i = 0; i < trackCount; i += 1) {
          const prev = scrollTracksRef.current[i];
          if (!prev || now >= prev.endAt) {
            chosenTrack = i;
            break;
          }

          const elapsed = now - prev.startedAt;
          const entryClearMs = ((prev.itemWidth + ENTRY_CLEARANCE_PX) / prev.dist) * prev.durationMs;
          const remainingPrevTime = prev.endAt - now;

          if (elapsed >= entryClearMs && remainingPrevTime <= newCrossTimeMs) {
            chosenTrack = i;
            break;
          }

          const trackReadyAt = Math.max(prev.freeAt, prev.endAt - newCrossTimeMs);
          if (trackReadyAt < earliestFreeAt) {
            earliestFreeAt = trackReadyAt;
            fallbackTrack = i;
          }
        }

        const trackIndex = chosenTrack !== -1 ? chosenTrack : fallbackTrack;
        const entryClearMs = ((itemWidth + ENTRY_CLEARANCE_PX) / dist) * durationMs;
        scrollTracksRef.current[trackIndex] = {
          startedAt: now,
          durationMs,
          dist,
          itemWidth,
          freeAt: now + entryClearMs,
          endAt: now + durationMs,
        };

        const item: ActiveDanmakuItem = {
          uid,
          text: evt.text,
          color,
          mode,
          isSelf,
          badge: evt.badge,
          offsetPx: trackIndex * trackHeight + 4,
          durationMs,
          fromX: containerWidth + 16,
          expiresAt: now + durationMs + SAFETY_TIMEOUT_PAD_MS,
        };
        workingActive.push(item);
        added.push(item);
      } else {
        const tracks = mode === 'top' ? topTracksRef.current : bottomTracksRef.current;
        let chosenTrack = -1;
        let fallbackTrack = 0;
        let earliestFreeAt = Number.POSITIVE_INFINITY;

        for (let i = 0; i < trackCount; i += 1) {
          const prev = tracks[i];
          if (!prev || prev.freeAt <= now) {
            chosenTrack = i;
            break;
          }
          if (prev.freeAt < earliestFreeAt) {
            earliestFreeAt = prev.freeAt;
            fallbackTrack = i;
          }
        }

        const trackIndex = chosenTrack !== -1 ? chosenTrack : fallbackTrack;
        tracks[trackIndex] = { freeAt: now + FIXED_DURATION_MS };

        const item: ActiveDanmakuItem = {
          uid,
          text: evt.text,
          color,
          mode,
          isSelf,
          badge: evt.badge,
          offsetPx: trackIndex * trackHeight + 6,
          durationMs: FIXED_DURATION_MS,
          expiresAt: now + FIXED_DURATION_MS + SAFETY_TIMEOUT_PAD_MS,
        };
        workingActive.push(item);
        added.push(item);
      }
    }

    if (added.length === 0) return;

    activeItemsRef.current = workingActive;
    setActiveItems(workingActive);

    for (const item of added) {
      scheduleSafetyTimeout(item.uid, item.durationMs + SAFETY_TIMEOUT_PAD_MS);
    }
  }, [clearAllActive, enabled, gameId, scheduleSafetyTimeout, stream]);

  const safeGameClass = SAFE_GAMES.has(gameId) ? gameId : 'default';

  return (
    <div ref={stageBoxRef} className="danmaku-stage-box" aria-hidden="true">
      <div
        ref={layerRef}
        className={`danmaku-layer danmaku-safe-${safeGameClass}`}
        style={{ opacity }}
      >
        {activeItems.map((item) => {
          const style: DanmakuItemStyle = {
            color: DANMAKU_COLOR_HEX[item.color],
            animationDuration: `${item.durationMs}ms`,
          };
          if (item.mode === 'scroll') {
            style.top = `${item.offsetPx}px`;
            style['--dm-from-x'] = `${item.fromX ?? DEFAULT_WIDTH + 16}px`;
          } else if (item.mode === 'top') {
            style.top = `${item.offsetPx}px`;
          } else {
            style.bottom = `${item.offsetPx}px`;
          }

          return (
            <div
              key={item.uid}
              className={`danmaku-item ${item.mode}${item.isSelf ? ' is-self' : ''}`}
              style={style}
              onAnimationEnd={(e) => {
                if (e.target !== e.currentTarget) return;
                removeItem(item.uid);
              }}
            >
              {item.badge && (
                <span className={`danmaku-badge ${item.badge.tone}`}>{item.badge.label}</span>
              )}
              <span className="danmaku-text">{item.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
});
