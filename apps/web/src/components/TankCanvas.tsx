import React, { useEffect, useRef } from 'react';
import {
  TILE_BRICK,
  TILE_BUSH,
  TILE_STEEL,
  type TankBeatFrame,
  type TankDir,
  type TankState,
  type TankUnit,
} from '@token-park/games';
import { sfx } from '../utils/sfx';

interface Props {
  state: TankState;
  compact?: boolean;
  beatMs?: number;
}

const BEAT_MS = 680;

function drawDirtTile(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, r: number, c: number) {
  ctx.fillStyle = '#5a3d14';
  ctx.fillRect(x, y, s, s);
  // Subtle authentic Battle City soil grain
  const seed = (r * 31 + c * 17) % 11;
  ctx.fillStyle = '#4a310e';
  ctx.fillRect(x + ((seed * 3) % (s - 4)), y + ((seed * 5) % (s - 4)), 3, 2);
  ctx.fillRect(x + ((seed * 7 + 4) % (s - 4)), y + ((seed * 2 + 8) % (s - 4)), 2, 2);
  ctx.fillStyle = '#6c4b1c';
  ctx.fillRect(x + ((seed * 5 + 9) % (s - 4)), y + ((seed * 3 + 3) % (s - 4)), 2, 2);
}

function drawBrickTile(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.fillStyle = '#3d1c12';
  ctx.fillRect(x, y, s, s);
  const rows = 4;
  const bh = s / rows;
  for (let i = 0; i < rows; i++) {
    const by = Math.round(y + i * bh);
    const h = Math.max(2, Math.round(bh) - 1);
    const offset = i % 2 === 0 ? 0 : Math.round(s / 4);
    for (let bx = x - offset; bx < x + s; bx += Math.round(s / 2)) {
      const left = Math.max(x, bx + 1);
      const right = Math.min(x + s, bx + Math.round(s / 2));
      if (right - left <= 1) continue;
      ctx.fillStyle = '#c85038';
      ctx.fillRect(left, by, right - left, h);
      ctx.fillStyle = '#e88266';
      ctx.fillRect(left, by, right - left, Math.max(1, Math.floor(h / 3)));
      ctx.fillStyle = '#8f2f1e';
      ctx.fillRect(left, by + h - 1, right - left, 1);
    }
  }
}

function drawSteelTile(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  // Classic gleaming Battle City silver steel plates (2x2 sub-blocks)
  const sub = s / 2;
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const sx = Math.round(x + dx * sub);
      const sy = Math.round(y + dy * sub);
      const w = Math.ceil(sub);
      ctx.fillStyle = '#2c333b';
      ctx.fillRect(sx, sy, w, w);
      ctx.fillStyle = '#adb7c2';
      ctx.fillRect(sx + 1, sy + 1, w - 2, w - 2);
      ctx.fillStyle = '#eef4fa';
      ctx.fillRect(sx + 2, sy + 2, Math.max(2, w - 6), Math.max(2, w - 6));
      ctx.fillStyle = '#6c7785';
      ctx.fillRect(sx + 1, sy + w - 2, w - 2, 1);
      ctx.fillRect(sx + w - 2, sy + 1, 1, w - 2);
    }
  }
}

function drawBushTile(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, timeSec: number) {
  // Lush layered green palm/jungle fronds like reference image
  const sway = Math.sin(timeSec * 2.5 + x * 0.05) > 0.4 ? 1 : 0;
  ctx.fillStyle = '#183d14';
  ctx.fillRect(x + 1, y + 1, s - 2, s - 2);
  ctx.fillStyle = '#2d6e22';
  ctx.fillRect(x + 2, y + 3, s - 4, s - 6);
  ctx.fillRect(x + 4, y + 1, s - 8, s - 2);
  // Bright tropical leaf highlights
  ctx.fillStyle = '#5eb038';
  ctx.fillRect(x + 3 + sway, y + 3, 5, 4);
  ctx.fillRect(x + s - 9, y + 4, 5, 4);
  ctx.fillRect(x + 4, y + s - 9, 6, 4);
  ctx.fillRect(x + s - 10 + sway, y + s - 8, 6, 4);
  ctx.fillStyle = '#9fe062';
  ctx.fillRect(x + 4 + sway, y + 4, 2, 2);
  ctx.fillRect(x + s - 7, y + 5, 2, 2);
  ctx.fillRect(x + 6, y + s - 8, 2, 2);
}

function drawPixelTank(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  tank: TankUnit,
  timeSec: number,
) {
  const bodyColors =
    tank.side === 'red'
      ? { dark: '#6e1e1a', main: '#d6473c', light: '#f5988e' }
      : tank.side === 'blue'
        ? { dark: '#1a3b6e', main: '#3878c4', light: '#93c5fd' }
        : { dark: '#544a14', main: '#d4a72c', light: '#ffe680' };

  ctx.save();
  ctx.translate(cx, cy);
  const angleMap: Record<TankDir, number> = {
    UP: 0,
    RIGHT: Math.PI / 2,
    DOWN: Math.PI,
    LEFT: -Math.PI / 2,
  };
  ctx.rotate(angleMap[tank.dir]);

  const half = size * 0.44;
  const treadPhase = Math.floor(timeSec * 8) % 2;

  // Shadows
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(-half + 2, -half + 2, half * 2, half * 2);

  // Left & Right metallic treads
  ctx.fillStyle = '#1f2326';
  ctx.fillRect(-half, -half, half * 0.45, half * 2);
  ctx.fillRect(half * 0.55, -half, half * 0.45, half * 2);
  ctx.fillStyle = '#5c6670';
  for (let ty = -half + treadPhase * 3; ty < half - 2; ty += 5) {
    ctx.fillRect(-half + 1, ty, half * 0.36, 2);
    ctx.fillRect(half * 0.6, ty, half * 0.36, 2);
  }

  // Armored hull
  ctx.fillStyle = bodyColors.dark;
  ctx.fillRect(-half * 0.58, -half * 0.85, half * 1.16, half * 1.7);
  ctx.fillStyle = bodyColors.main;
  ctx.fillRect(-half * 0.48, -half * 0.72, half * 0.96, half * 1.44);
  ctx.fillStyle = bodyColors.light;
  ctx.fillRect(-half * 0.38, -half * 0.6, half * 0.25, half * 1.2);

  // Turret & Cannon barrel
  ctx.fillStyle = bodyColors.dark;
  ctx.fillRect(-half * 0.36, -half * 0.36, half * 0.72, half * 0.72);
  ctx.fillStyle = bodyColors.light;
  ctx.fillRect(-half * 0.22, -half * 0.22, half * 0.44, half * 0.44);

  // Barrel pointing UP
  ctx.fillStyle = '#1f2326';
  ctx.fillRect(-half * 0.16, -half * 1.25, half * 0.32, half * 0.95);
  ctx.fillStyle = bodyColors.light;
  ctx.fillRect(-half * 0.08, -half * 1.2, half * 0.16, half * 0.85);

  ctx.restore();

  // Compact HP pips below tank
  if (size >= 22) {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < tank.hp ? bodyColors.light : '#2a221c';
      ctx.fillRect(cx - 10 + i * 7, cy + size * 0.42, 5, 3);
    }
  }
}

export const TankCanvas: React.FC<Props> = ({ state, compact = false, beatMs = 1200 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const queueRef = useRef<{
    lastTurn: number;
    queue: TankBeatFrame[];
    current: TankBeatFrame | null;
    beatStartMs: number;
    beatDurationMs: number;
  }>({
    lastTurn: -1,
    queue: [],
    current: null,
    beatStartMs: 0,
    beatDurationMs: BEAT_MS,
  });

  const tile = compact ? 9 : 32;
  const hudW = compact ? 0 : 76;
  const width = (state?.cols || 15) * tile + hudW;
  const height = (state?.rows || 11) * tile;

  useEffect(() => {
    const q = queueRef.current;
    if (!state) return;
    if (state.turn === 0 || state.turn < q.lastTurn) {
      q.lastTurn = state.turn;
      q.queue = [];
      q.current = null;
      q.beatStartMs = performance.now();
      return;
    }
    if (state.turn > q.lastTurn) {
      q.lastTurn = state.turn;
      if (!compact && state.lastBeats && state.lastBeats.length > 0) {
        q.queue.push(...state.lastBeats);
        if (q.queue.length > 6) q.queue = q.queue.slice(-3);
      }
    }
  }, [state?.turn, state?.lastBeats, compact]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !state?.board) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const triggerTankSfx = (b: TankBeatFrame) => {
      if (b.explosions.some((e) => e.kind === 'kill')) sfx.tankExplode();
      else if (b.explosions.some((e) => e.kind === 'hit')) sfx.kofHeavyHit();
      else if (b.explosions.some((e) => e.kind === 'brick')) sfx.tankBrick();
      else if (b.explosions.some((e) => e.kind === 'steel')) sfx.tankRicochet();
      else if (b.shells.length > 0) sfx.tankFire();
    };

    let rafId = 0;

    const render = (now: number) => {
      const timeSec = now / 1000;
      const q = queueRef.current;

      let activeBeat: TankBeatFrame | null = null;
      let beatProgress = 1;

      if (!compact) {
        if (!q.current && q.queue.length > 0) {
          q.current = q.queue.shift()!;
          q.beatStartMs = now;
          q.beatDurationMs = q.queue.length >= 3 ? Math.round(beatMs * 0.68) : beatMs;
          triggerTankSfx(q.current);
        }

        if (q.current) {
          const elapsed = now - q.beatStartMs;
          if (elapsed >= q.beatDurationMs && q.queue.length > 0) {
            q.current = q.queue.shift()!;
            q.beatStartMs = now;
            q.beatDurationMs = q.queue.length >= 3 ? Math.round(beatMs * 0.68) : beatMs;
            triggerTankSfx(q.current);
          }
          activeBeat = q.current;
          beatProgress = Math.min(1, Math.max(0, (now - q.beatStartMs) / Math.max(400, q.beatDurationMs)));
        }
      }

      const board = activeBeat ? activeBeat.board : state.board;
      const tanks = activeBeat ? activeBeat.tanks : state.tanks;
      const shells = activeBeat ? activeBeat.shells : state.shells;
      const explosions = activeBeat && beatProgress < 0.7 ? activeBeat.explosions : [];

      ctx.imageSmoothingEnabled = false;

      // 1. Dirt, Brick, Steel terrain layer
      for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
          const x = c * tile;
          const y = r * tile;
          const cell = board[r]?.[c] ?? 0;
          if (cell === TILE_BRICK) drawBrickTile(ctx, x, y, tile);
          else if (cell === TILE_STEEL) drawSteelTile(ctx, x, y, tile);
          else drawDirtTile(ctx, x, y, tile, r, c);
        }
      }

      // 2. Tanks (smoothly interpolated between prevR/prevC and r/c!)
      const ease = 1 - Math.pow(1 - beatProgress, 2);
      for (const s of state.activeSides) {
        const t = tanks[s];
        if (!t || !t.alive) continue;
        const ir = t.prevR + (t.r - t.prevR) * ease;
        const ic = t.prevC + (t.c - t.prevC) * ease;
        drawPixelTank(ctx, ic * tile + tile / 2, ir * tile + tile / 2, tile, t, timeSec);
      }

      // 3. Flying Shells
      for (const sh of shells) {
        const sr = sh.prevR + (sh.r - sh.prevR) * ease;
        const sc = sh.prevC + (sh.c - sh.prevC) * ease;
        const sx = Math.round(sc * tile + tile / 2);
        const sy = Math.round(sr * tile + tile / 2);
        ctx.fillStyle = '#ff6b35';
        ctx.fillRect(sx - 4, sy - 4, 8, 8);
        ctx.fillStyle = '#fff5b8';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      }

      // 4. Green Jungle Bushes drawn OVER tanks (semi-transparent when a tank hides inside so spectators still see stealth ambushes!)
      for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
          if (board[r]?.[c] === TILE_BUSH) {
            const tankInside = state.activeSides.some((s) => {
              const t = tanks[s];
              return t && t.alive && Math.abs(t.r - r) <= 0.6 && Math.abs(t.c - c) <= 0.6;
            });
            ctx.save();
            ctx.globalAlpha = tankInside ? 0.56 : 0.94;
            drawBushTile(ctx, c * tile, r * tile, tile, timeSec);
            ctx.restore();
          }
        }
      }

      // 5. Explosions (brick shatter / steel sparks / tank boom!)
      for (const ex of explosions) {
        const exX = ex.c * tile + tile / 2;
        const exY = ex.r * tile + tile / 2;
        const rad = ex.kind === 'kill' ? tile * 0.85 : ex.kind === 'hit' ? tile * 0.55 : tile * 0.38;
        ctx.fillStyle = ex.kind === 'steel' ? '#bae6fd' : '#ff5938';
        ctx.fillRect(exX - rad, exY - rad, rad * 2, rad * 2);
        ctx.fillStyle = '#ffe680';
        ctx.fillRect(exX - rad * 0.6, exY - rad * 0.6, rad * 1.2, rad * 1.2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(exX - rad * 0.25, exY - rad * 0.25, rad * 0.5, rad * 0.5);
      }

      // 6. Classic Metallic Right-Side Battle City Instrument Panel (like reference image!)
      if (!compact) {
        const hx = state.cols * tile;
        ctx.fillStyle = '#474f43';
        ctx.fillRect(hx, 0, hudW, height);
        ctx.fillStyle = '#6f7a68';
        ctx.fillRect(hx + 3, 0, 5, height);
        ctx.fillStyle = '#252b22';
        ctx.fillRect(hx, 0, 3, height);
        ctx.fillRect(hx + hudW - 4, 0, 4, height);

        // Top round dial badge
        ctx.fillStyle = '#1d221c';
        ctx.fillRect(hx + 14, 14, 48, 36);
        ctx.strokeStyle = '#9ea896';
        ctx.lineWidth = 2;
        ctx.strokeRect(hx + 14, 14, 48, 36);
        ctx.fillStyle = '#ffe680';
        ctx.font = 'bold 14px "Press Start 2P", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(Math.max(0, 25 - state.turn)).padStart(2, '0'), hx + 38, 33);

        // Per-tank status gauges (supports 2 or 3 tanks!)
        state.activeSides.forEach((s, idx) => {
          const t = tanks[s];
          const py = 74 + idx * 84;
          const tint = s === 'red' ? '#d6473c' : s === 'blue' ? '#3878c4' : '#d4a72c';
          ctx.fillStyle = '#262b24';
          ctx.fillRect(hx + 12, py, 52, 66);
          ctx.strokeStyle = tint;
          ctx.lineWidth = 2;
          ctx.strokeRect(hx + 12, py, 52, 66);

          ctx.fillStyle = tint;
          ctx.font = 'bold 10px monospace';
          ctx.fillText(s.toUpperCase(), hx + 38, py + 14);

          // HP bars
          for (let h = 0; h < 3; h++) {
            ctx.fillStyle = t && h < t.hp ? '#ffe680' : '#3a4236';
            ctx.fillRect(hx + 18 + h * 14, py + 26, 11, 8);
          }

          ctx.fillStyle = t?.alive ? '#d9f2cc' : '#8a8f87';
          ctx.font = 'bold 9px monospace';
          ctx.fillText(t?.alive ? `K:${t.kills}` : 'OUT', hx + 38, py + 50);
        });
      }

      if (!compact) rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [state, compact, tile, hudW, width, height, beatMs]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{ maxWidth: '100%', height: 'auto', display: 'block', border: compact ? 'none' : '3px solid #243628' }}
    />
  );
};
