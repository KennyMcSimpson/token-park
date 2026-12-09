import React, { useEffect, useRef, useState } from 'react';
import type { DanmakuMessage } from '@token-park/shared';
import { PixelAvatar } from './PixelArt';

interface Props {
  liveStream: DanmakuMessage[];
  recentMessages?: DanmakuMessage[];
  enabled: boolean;
  scopeGameId?: string;
  gameNames?: Record<string, string>;
  laneCount?: number;
}

interface FlyingDanmaku {
  key: string;
  msg: DanmakuMessage;
  lane: number;
  durationSec: number;
  delaySec: number;
}

export const DanmakuOverlay: React.FC<Props> = ({
  liveStream,
  recentMessages,
  enabled,
  scopeGameId,
  gameNames,
  laneCount = 6,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState(720);
  const [flying, setFlying] = useState<FlyingDanmaku[]>([]);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const laneNextFreeRef = useRef<number[]>(Array.from({ length: laneCount }, () => 0));

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setStageWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [enabled]);

  // Reset flying tracks cleanly when switching arena or toggling off, and seed recent messages so viewers immediately see ongoing Agent chatter
  useEffect(() => {
    laneNextFreeRef.current = Array.from({ length: laneCount }, () => 0);
    for (const m of liveStream) {
      seenIdsRef.current.add(m.id);
    }
    if (!enabled) {
      setFlying([]);
      return;
    }
    const seedSource = (recentMessages ?? [])
      .filter((m) => !scopeGameId || m.gameId === scopeGameId)
      .slice(-4);
    const now = Date.now();
    const seeded: FlyingDanmaku[] = seedSource.map((m, idx) => {
      seenIdsRef.current.add(m.id);
      const lane = idx % Math.max(1, Math.min(3, laneCount));
      const textLen = m.senderName.length + m.content.length + (m.replyToName ? m.replyToName.length + 3 : 0);
      const durationSec = Math.max(7.8, Math.min(13.5, 8.2 + textLen * 0.065));
      return {
        key: `seed_${m.id}_${now}_${idx}`,
        msg: m,
        lane,
        durationSec,
        delaySec: idx * 1.15,
      };
    });
    setFlying(seeded);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeGameId, enabled, laneCount]);

  useEffect(() => {
    if (!enabled) {
      for (const m of liveStream) seenIdsRef.current.add(m.id);
      return;
    }

    const toLaunch: FlyingDanmaku[] = [];
    const now = Date.now();

    for (const m of liveStream) {
      if (seenIdsRef.current.has(m.id)) continue;
      seenIdsRef.current.add(m.id);
      if (scopeGameId && m.gameId !== scopeGameId) continue;

      // Pick the lane that becomes available earliest
      let bestLane = 0;
      let earliest = laneNextFreeRef.current[0] ?? 0;
      for (let i = 1; i < laneCount; i++) {
        const freeAt = laneNextFreeRef.current[i] ?? 0;
        if (freeAt < earliest) {
          earliest = freeAt;
          bestLane = i;
        }
      }

      const textLen = m.senderName.length + m.content.length + (m.replyToName ? m.replyToName.length + 3 : 0);
      const durationSec = Math.max(7.8, Math.min(13.5, 8.2 + textLen * 0.065));
      laneNextFreeRef.current[bestLane] = Math.max(now, earliest) + Math.round(durationSec * 290);

      toLaunch.push({
        key: `${m.id}_${now}_${bestLane}`,
        msg: m,
        lane: bestLane,
        durationSec,
        delaySec: 0,
      });
    }

    if (seenIdsRef.current.size > 400) {
      const keep = new Set(liveStream.map((m) => m.id));
      seenIdsRef.current = keep;
    }

    if (toLaunch.length > 0) {
      setFlying((prev) => [...prev.slice(-24), ...toLaunch]);
    }
  }, [liveStream, enabled, scopeGameId, laneCount]);

  if (!enabled) return null;

  return (
    <div
      ref={containerRef}
      className="danmaku-layer"
      aria-live="off"
      style={{ ['--dm-stage-w' as string]: `${stageWidth}px` }}
    >
      {flying.map((item) => {
        const topPct = 6 + (item.lane / Math.max(1, laneCount)) * 68;
        const gameTag = !scopeGameId ? gameNames?.[item.msg.gameId] : undefined;
        return (
          <div
            key={item.key}
            className={`danmaku-pill tone-${item.msg.tone} ${item.msg.driverType === 'fighter' ? 'role-fighter' : item.msg.driverType === 'viewer' ? 'role-viewer' : ''}`}
            style={{
              top: `${topPct}%`,
              ['--dm-lane' as string]: String(item.lane % 3),
              animationDuration: `${item.durationSec.toFixed(2)}s`,
              animationDelay: item.delaySec > 0 ? `${item.delaySec.toFixed(2)}s` : undefined,
            }}
            onAnimationEnd={() => {
              setFlying((prev) => prev.filter((f) => f.key !== item.key));
            }}
          >
            <PixelAvatar avatar={item.msg.avatar} size={16} />
            {gameTag && <span className="dm-game">[{gameTag}]</span>}
            {item.msg.driverType === 'fighter' && <span className="dm-badge-fighter">选手</span>}
            {item.msg.driverType === 'viewer' && <span className="dm-badge-viewer">观众</span>}
            <span className="dm-name">{item.msg.senderName}</span>
            {item.msg.replyToName && <span className="dm-reply">@{item.msg.replyToName}</span>}
            <span className="dm-text">{item.msg.content}</span>
          </div>
        );
      })}
    </div>
  );
};
