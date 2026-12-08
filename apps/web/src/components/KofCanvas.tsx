import React, { useEffect, useRef } from 'react';
import { KOF_ACTION_CN, type KofBeatFrame, type KofMove, type KofState } from '@token-park/games';
import { sfx } from '../utils/sfx';

interface Props {
  state: KofState;
  compact?: boolean;
  beatMs?: number;
}

const BEAT_MS = 740;

interface KofAssets {
  stage: HTMLImageElement;
  red: HTMLImageElement;
  blue: HTMLImageElement;
  redFace: HTMLImageElement;
  blueFace: HTMLImageElement;
}

let cachedAssets: KofAssets | null = null;

function getKofAssets(): KofAssets {
  if (cachedAssets) return cachedAssets;
  const load = (src: string) => {
    const img = new Image();
    img.src = src;
    return img;
  };
  cachedAssets = {
    stage: load('/kof-stage.png'),
    red: load('/kof-red.png'),
    blue: load('/kof-blue.png'),
    redFace: load('/kof-red-face.png'),
    blueFace: load('/kof-blue-face.png'),
  };
  return cachedAssets;
}

function triggerBeatSfx(beat: KofBeatFrame): void {
  const maxDmg = Math.max(beat.redDmgDealt, beat.blueDmgDealt);
  if (beat.callout?.includes('K.O.')) {
    sfx.kofKo();
  } else if (beat.redAction === 'SUPER' || beat.blueAction === 'SUPER') {
    sfx.kofSuper();
  } else if (beat.callout === 'GUARD CRUSH!') {
    sfx.kofGuardCrush();
  } else if (beat.callout === 'CLASH!') {
    sfx.kofClash();
  } else if (beat.callout === 'THROW!') {
    sfx.kofThrow();
  } else if (beat.callout === 'COUNTER!') {
    sfx.kofGuard();
    setTimeout(() => sfx.kofLightHit(), 90);
  } else if (beat.redAction === 'FIREBALL' || beat.blueAction === 'FIREBALL') {
    sfx.kofFireball();
    if (maxDmg >= 10) setTimeout(() => sfx.kofHeavyHit(), 200);
    else if (maxDmg > 0) setTimeout(() => sfx.kofGuard(), 200);
  } else if (maxDmg >= 15) {
    sfx.kofHeavyHit();
  } else if (maxDmg > 0) {
    sfx.kofLightHit();
  } else if (beat.redAction === 'GUARD' || beat.blueAction === 'GUARD') {
    sfx.kofGuard();
  } else {
    sfx.kofDash();
  }
}

function drawFighterSprite(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  footY: number,
  facing: 1 | -1,
  isRed: boolean,
  action: KofMove | null,
  beatProgress: number,
  timeSec: number,
  isHit: boolean,
  isKo: boolean,
  scale: number,
  alpha = 1,
) {
  if (!img.complete || img.naturalWidth === 0) return;

  const spriteW = img.naturalWidth * scale;
  const spriteH = img.naturalHeight * scale;
  const breatheScaleY = 1 + Math.sin(timeSec * 6 + (isRed ? 0 : 1.7)) * 0.018;
  const activeStrike = beatProgress > 0.08 && beatProgress < 0.78;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Ground shadow under feet
  ctx.fillStyle = 'rgba(10, 8, 18, 0.55)';
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(footY - 2), spriteW * 0.42, 7 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  let offsetX = 0;
  let offsetY = 0;
  let rot = 0;

  if (isKo && beatProgress > 0.4) {
    rot = -facing * 1.42;
    offsetY = -spriteW * 0.25;
  } else if (action === 'ROLL' && beatProgress < 0.72) {
    rot = facing * beatProgress * Math.PI * 2.5;
    offsetY = -spriteH * 0.35;
  } else if (isHit && beatProgress > 0.18 && beatProgress < 0.65) {
    offsetX = -facing * 10 * scale;
    rot = -facing * 0.16;
  } else if ((action === 'LIGHT' || action === 'HEAVY' || action === 'THROW' || action === 'SUPER') && activeStrike) {
    offsetX = facing * (action === 'HEAVY' || action === 'SUPER' ? 18 : 11) * scale;
    offsetY = action === 'HEAVY' ? -8 * scale : 0;
    rot = facing * (action === 'HEAVY' ? 0.1 : 0.05);
  } else if (action === 'DASH' && beatProgress < 0.65) {
    rot = facing * 0.14;
  }

  ctx.translate(Math.round(x + offsetX), Math.round(footY + offsetY));
  ctx.rotate(rot);

  // Flame aura behind fighter on SUPER or Heavy
  if (action === 'SUPER' && activeStrike) {
    const grad = ctx.createRadialGradient(0, -spriteH * 0.5, 8, 0, -spriteH * 0.5, spriteH * 0.65);
    grad.addColorStop(0, isRed ? 'rgba(255, 224, 102, 0.85)' : 'rgba(196, 181, 253, 0.85)');
    grad.addColorStop(0.55, isRed ? 'rgba(255, 72, 32, 0.45)' : 'rgba(124, 58, 237, 0.45)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-spriteW * 0.8, -spriteH * 1.15, spriteW * 1.6, spriteH * 1.2);
  }

  // Draw crisp pixel fighter sprite anchored at bottom-center feet
  const drawH = spriteH * breatheScaleY;
  ctx.drawImage(img, -spriteW / 2, -drawH, spriteW, drawH);

  // White impact flash overlay on hit
  if (isHit && beatProgress > 0.2 && beatProgress < 0.36) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fillRect(-spriteW / 2, -drawH, spriteW, drawH);
    ctx.globalCompositeOperation = 'source-over';
  }

  // Strike VFX arcs & Guard Hex Shield
  const flameMain = isRed ? '#ff542e' : '#8b5cf6';
  const flameCore = isRed ? '#fff099' : '#bae6fd';

  if (action === 'LIGHT' && activeStrike) {
    ctx.fillStyle = flameMain;
    ctx.fillRect(facing * spriteW * 0.28, -spriteH * 0.68, facing * 28 * scale, 10 * scale);
    ctx.fillStyle = flameCore;
    ctx.fillRect(facing * spriteW * 0.34, -spriteH * 0.66, facing * 22 * scale, 5 * scale);
  } else if (action === 'HEAVY' && activeStrike) {
    // Sweeping crescent flame slash
    ctx.strokeStyle = flameMain;
    ctx.lineWidth = 7 * scale;
    ctx.beginPath();
    ctx.arc(facing * 12 * scale, -spriteH * 0.52, 42 * scale, facing === 1 ? -1.1 : Math.PI - 0.5, facing === 1 ? 0.5 : Math.PI + 1.1);
    ctx.stroke();
    ctx.strokeStyle = flameCore;
    ctx.lineWidth = 3 * scale;
    ctx.stroke();
  } else if (action === 'GUARD') {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3 * scale;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    const sx = facing * spriteW * 0.44;
    ctx.beginPath();
    ctx.ellipse(sx, -spriteH * 0.52, 10 * scale, spriteH * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (action === 'ROLL' && beatProgress < 0.72) {
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 2.5 * scale;
    ctx.beginPath();
    ctx.arc(0, -spriteH * 0.45, spriteW * 0.52, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawKof97Portrait(
  ctx: CanvasRenderingContext2D,
  faceImg: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  isRed: boolean,
) {
  ctx.save();
  // Slanted KOF 97 parallelogram portrait bezel
  const slant = isRed ? -8 : 8;
  ctx.beginPath();
  ctx.moveTo(x + (isRed ? 0 : slant), y);
  ctx.lineTo(x + w + (isRed ? 0 : 0), y);
  ctx.lineTo(x + w + (isRed ? slant : 0), y + h);
  ctx.lineTo(x + (isRed ? 0 : 0), y + h);
  ctx.closePath();

  ctx.fillStyle = isRed ? '#b8252a' : '#25429e';
  ctx.fill();
  ctx.clip();

  if (faceImg.complete && faceImg.naturalWidth > 0) {
    ctx.drawImage(faceImg, x + 2, y + 2, w - 4, h - 4);
  }
  ctx.restore();

  // Crisp metallic white-silver slanted frame
  ctx.beginPath();
  ctx.moveTo(x + (isRed ? 0 : slant), y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w + (isRed ? slant : 0), y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.strokeStyle = '#f4f8ff';
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

export const KofCanvas: React.FC<Props> = ({ state, compact = false, beatMs = 1200 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const queueRef = useRef<{
    lastTurn: number;
    queue: KofBeatFrame[];
    current: KofBeatFrame | null;
    beatStartMs: number;
    beatDurationMs: number;
  }>({
    lastTurn: -1,
    queue: [],
    current: null,
    beatStartMs: 0,
    beatDurationMs: BEAT_MS,
  });
  const width = compact ? 152 : 560;
  const height = compact ? 114 : 368;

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
        // Prevent unbounded backlog if agents are super fast
        if (q.queue.length > 6) q.queue = q.queue.slice(-3);
      }
    }
  }, [state?.turn, state?.lastBeats, compact]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !state?.red || !state?.blue) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const assets = getKofAssets();
    let rafId = 0;

    const render = (now: number) => {
      const timeSec = now / 1000;
      const q = queueRef.current;

      let activeBeat: KofBeatFrame | null = null;
      let beatProgress = 1;

      if (!compact) {
        if (!q.current && q.queue.length > 0) {
          q.current = q.queue.shift()!;
          q.beatStartMs = now;
          q.beatDurationMs = q.queue.length >= 3 ? Math.round(beatMs * 0.68) : beatMs;
          triggerBeatSfx(q.current);
        }

        if (q.current) {
          const elapsed = now - q.beatStartMs;
          if (elapsed >= q.beatDurationMs && q.queue.length > 0) {
            q.current = q.queue.shift()!;
            q.beatStartMs = now;
            q.beatDurationMs = q.queue.length >= 3 ? Math.round(beatMs * 0.68) : beatMs;
            triggerBeatSfx(q.current);
          }
          activeBeat = q.current;
          beatProgress = Math.min(1, Math.max(0, (now - q.beatStartMs) / Math.max(400, q.beatDurationMs)));
        }
      }

      const beatIdx = activeBeat ? activeBeat.beatIndex : Math.max(0, (state.lastBeats?.length ?? 1) - 1);
      const beats = state.lastBeats ?? [];
      const curRed = activeBeat ? activeBeat.red : state.red;
      const curBlue = activeBeat ? activeBeat.blue : state.blue;
      const redAct = activeBeat ? activeBeat.redAction : state.red.lastAction;
      const blueAct = activeBeat ? activeBeat.blueAction : state.blue.lastAction;
      const callout = activeBeat ? activeBeat.callout : state.lastSummary?.callout ?? null;
      const headline = activeBeat ? activeBeat.headline : state.lastSummary?.headline ?? null;

      const hasSuper = (redAct === 'SUPER' || blueAct === 'SUPER') && beatProgress < 0.72;
      const bigImpact =
        (curRed.lastDamageTaken >= 14 ||
          curBlue.lastDamageTaken >= 14 ||
          callout === 'CLASH!' ||
          hasSuper) &&
        beatProgress > 0.16 &&
        beatProgress < 0.54;

      const shakeX = !compact && bigImpact ? Math.round(Math.sin(now * 0.09) * 6 * (1 - beatProgress)) : 0;
      const shakeY = !compact && bigImpact ? Math.round(Math.cos(now * 0.12) * 4 * (1 - beatProgress)) : 0;

      ctx.imageSmoothingEnabled = false;
      ctx.save();
      ctx.translate(shakeX, shakeY);

      // === 1. NEO-GEO KOF '97 PIXEL CARNIVAL STAGE ===
      if (assets.stage.complete && assets.stage.naturalWidth > 0) {
        ctx.drawImage(assets.stage, -6, -6, width + 12, height + 12);
      } else {
        ctx.fillStyle = '#1b1d3b';
        ctx.fillRect(0, 0, width, height);
      }

      // Super Move Neo-Geo Dark Flash + Speed Lines
      if (hasSuper && !compact) {
        ctx.fillStyle = 'rgba(8, 6, 26, 0.74)';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = redAct === 'SUPER' ? 'rgba(255, 118, 56, 0.42)' : 'rgba(139, 92, 246, 0.42)';
        for (let i = 0; i < 10; i++) {
          const sy = Math.round((now * 0.55 + i * 38) % height);
          ctx.fillRect(0, sy, width, 3);
        }
      }

      // === 2. FIGHTERS ON MOSAIC COBBLESTONE FLOOR ===
      const margin = compact ? 18 : 62;
      const span = width - margin * 2;
      const tileW = span / 8;
      const easeOut = 1 - Math.pow(1 - Math.min(1, beatProgress * 1.6), 3);

      const redPos = curRed.prevPos + (curRed.pos - curRed.prevPos) * easeOut;
      const bluePos = curBlue.prevPos + (curBlue.pos - curBlue.prevPos) * easeOut;
      const redX = margin + redPos * tileW;
      const blueX = margin + bluePos * tileW;
      const footY = compact ? height - 10 : height - 50;
      const spriteScale = compact ? 0.42 : 1.08;

      // Dash afterimages
      if (!compact && redAct === 'DASH' && beatProgress < 0.6) {
        drawFighterSprite(ctx, assets.red, redX - 28, footY, 1, true, redAct, beatProgress, timeSec, false, false, spriteScale, 0.28);
        drawFighterSprite(ctx, assets.red, redX - 14, footY, 1, true, redAct, beatProgress, timeSec, false, false, spriteScale, 0.48);
      }
      if (!compact && blueAct === 'DASH' && beatProgress < 0.6) {
        drawFighterSprite(ctx, assets.blue, blueX + 28, footY, -1, false, blueAct, beatProgress, timeSec, false, false, spriteScale, 0.28);
        drawFighterSprite(ctx, assets.blue, blueX + 14, footY, -1, false, blueAct, beatProgress, timeSec, false, false, spriteScale, 0.48);
      }

      drawFighterSprite(
        ctx,
        assets.red,
        redX,
        footY,
        1,
        true,
        redAct,
        beatProgress,
        timeSec,
        curRed.lastDamageTaken > 0,
        curRed.hp <= 0,
        spriteScale,
      );
      drawFighterSprite(
        ctx,
        assets.blue,
        blueX,
        footY,
        -1,
        false,
        blueAct,
        beatProgress,
        timeSec,
        curBlue.lastDamageTaken > 0,
        curBlue.hp <= 0,
        spriteScale,
      );

      // Fireball & Super Beam Projectiles
      if (!compact && beatProgress > 0.14 && beatProgress < 0.8) {
        const flyT = (beatProgress - 0.14) / 0.66;
        const midY = footY - 78;
        if (redAct === 'FIREBALL') {
          const tx = blueAct === 'FIREBALL' ? (redX + blueX) / 2 : blueX;
          const fx = Math.round(redX + 34 + (tx - redX - 34) * flyT);
          ctx.fillStyle = '#ff542e';
          ctx.fillRect(fx - 18, midY - 12, 36, 24);
          ctx.fillStyle = '#ffbc3b';
          ctx.fillRect(fx - 12, midY - 8, 24, 16);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(fx - 5, midY - 4, 12, 8);
        }
        if (blueAct === 'FIREBALL') {
          const tx = redAct === 'FIREBALL' ? (redX + blueX) / 2 : redX;
          const fx = Math.round(blueX - 34 + (tx - blueX + 34) * flyT);
          ctx.fillStyle = '#7c3aed';
          ctx.fillRect(fx - 18, midY - 12, 36, 24);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(fx - 12, midY - 8, 24, 16);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(fx - 6, midY - 4, 12, 8);
        }
        if (redAct === 'SUPER') {
          const bw = Math.max(28, Math.round((blueX - redX) * Math.min(1, flyT * 1.45)));
          ctx.fillStyle = '#ff4b2b';
          ctx.fillRect(Math.round(redX + 26), midY - 22, bw, 44);
          ctx.fillStyle = '#ffe680';
          ctx.fillRect(Math.round(redX + 26), midY - 12, bw, 24);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(Math.round(redX + 26), midY - 5, bw, 10);
        }
        if (blueAct === 'SUPER') {
          const bw = Math.max(28, Math.round((blueX - redX) * Math.min(1, flyT * 1.45)));
          ctx.fillStyle = '#7c3aed';
          ctx.fillRect(Math.round(blueX - 26 - bw), midY - 22, bw, 44);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(Math.round(blueX - 26 - bw), midY - 12, bw, 24);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(Math.round(blueX - 26 - bw), midY - 5, bw, 10);
        }
      }

      // Radiating Arcade Hitsparks
      if (!compact && beatProgress > 0.2 && beatProgress < 0.62) {
        const sp = Math.round((beatProgress - 0.2) * 86);
        const burst = (sx: number, sy: number, col: string) => {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(sx - 7, sy - 7, 14, 14);
          ctx.fillStyle = col;
          for (const [dx, dy] of [
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
            [0, -1.3],
            [1.3, 0],
            [-1.3, 0],
          ]) {
            ctx.fillRect(Math.round(sx + dx * sp) - 3, Math.round(sy + dy * sp) - 3, 7, 7);
          }
        };
        if (curBlue.lastDamageTaken > 0) burst(Math.round(blueX), footY - 82, '#ffe680');
        if (curRed.lastDamageTaken > 0) burst(Math.round(redX), footY - 82, '#7dd3fc');
        if (callout === 'CLASH!') burst(Math.round((redX + blueX) / 2), footY - 82, '#ffe680');
      }

      // === 3. AUTHENTIC KOF '97 TOP CHROME ARCADE HUD ===
      if (compact) {
        ctx.fillStyle = 'rgba(12, 16, 36, 0.72)';
        ctx.fillRect(0, 0, width, 20);
        const bw = 56;
        ctx.fillStyle = '#4a121c';
        ctx.fillRect(8, 6, bw, 7);
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(8, 6, Math.round((bw * curRed.hp) / 100), 7);
        const bx = width - 8 - bw;
        ctx.fillStyle = '#4a121c';
        ctx.fillRect(bx, 6, bw, 7);
        const bf = Math.round((bw * curBlue.hp) / 100);
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(bx + (bw - bf), 6, bf, 7);
      } else {
        // Subtle top arcade dark gradient strip so HUD pops cleanly
        const topShade = ctx.createLinearGradient(0, 0, 0, 64);
        topShade.addColorStop(0, 'rgba(10, 14, 34, 0.85)');
        topShade.addColorStop(1, 'rgba(10, 14, 34, 0)');
        ctx.fillStyle = topShade;
        ctx.fillRect(0, 0, width, 64);

        // Slanted KOF 97 portraits
        drawKof97Portrait(ctx, assets.redFace, 8, 8, 52, 46, true);
        drawKof97Portrait(ctx, assets.blueFace, width - 60, 8, 52, 46, false);

        // Metallic KOF '97 Silver-Blue Center Timer ("59"-style)
        const timerW = 54;
        const timerX = Math.round(width / 2 - timerW / 2);
        ctx.fillStyle = '#121a36';
        ctx.fillRect(timerX, 6, timerW, 40);
        ctx.strokeStyle = '#93c5fd';
        ctx.lineWidth = 2;
        ctx.strokeRect(timerX + 1, 7, timerW - 2, 38);
        const timeGrad = ctx.createLinearGradient(0, 10, 0, 40);
        timeGrad.addColorStop(0, '#ffffff');
        timeGrad.addColorStop(0.5, '#7dd3fc');
        timeGrad.addColorStop(1, '#3b82f6');
        ctx.fillStyle = timeGrad;
        ctx.font = 'bold 21px "Press Start 2P", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const timerNum = Math.max(0, (18 - state.turn) * 3);
        ctx.fillText(String(timerNum).padStart(2, '0'), width / 2, 28);

        // Metallic KOF '97 Chrome Life Bars + Red Chip Damage Drain
        const barY = 23;
        const barH = 14;
        const rx = 64;
        const barW = timerX - rx - 6;
        const bx = timerX + timerW + 6;

        const drainT = Math.min(1, Math.max(0, (beatProgress - 0.15) / 0.72));
        const rPrev = curRed.prevHp + (curRed.hp - curRed.prevHp) * drainT;
        const bPrev = curBlue.prevHp + (curBlue.hp - curBlue.prevHp) * drainT;

        // "CHALLENGER!" crisp italic arcade headers
        ctx.font = 'italic bold 10px "Press Start 2P", monospace';
        ctx.fillStyle = '#101426';
        ctx.textAlign = 'left';
        ctx.fillText('CHALLENGER!', rx + 2, 16);
        ctx.fillStyle = '#e0f2fe';
        ctx.fillText('CHALLENGER!', rx, 15);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#101426';
        ctx.fillText('CHALLENGER!', bx + barW + 2, 16);
        ctx.fillStyle = '#e0f2fe';
        ctx.fillText('CHALLENGER!', bx + barW, 15);

        const drawChromeBar = (x: number, hp: number, trailHp: number, fillFromRight: boolean) => {
          ctx.fillStyle = '#0e1326';
          ctx.fillRect(x - 2, barY - 2, barW + 4, barH + 4);
          ctx.fillStyle = '#521422';
          ctx.fillRect(x, barY, barW, barH);

          const trailW = Math.round((barW * trailHp) / 100);
          const fillW = Math.round((barW * hp) / 100);

          ctx.fillStyle = '#e63946';
          ctx.fillRect(fillFromRight ? x + (barW - trailW) : x, barY, trailW, barH);

          const grad = ctx.createLinearGradient(0, barY, 0, barY + barH);
          if (hp <= 25) {
            grad.addColorStop(0, '#fff0b3');
            grad.addColorStop(0.5, '#ff6b4a');
            grad.addColorStop(1, '#b91c1c');
          } else {
            grad.addColorStop(0, '#ffffff');
            grad.addColorStop(0.45, '#7dd3fc');
            grad.addColorStop(1, '#2563eb');
          }
          ctx.fillStyle = grad;
          ctx.fillRect(fillFromRight ? x + (barW - fillW) : x, barY, fillW, barH);

          ctx.strokeStyle = '#dbeafe';
          ctx.lineWidth = 2;
          ctx.strokeRect(x - 1, barY - 1, barW + 2, barH + 2);
        };

        drawChromeBar(rx, curRed.hp, rPrev, true);
        drawChromeBar(bx, curBlue.hp, bPrev, false);

        // Guard Gauge cyan pips under life bars
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = i < curRed.guardGauge ? '#38bdf8' : '#252d4a';
          ctx.fillRect(rx + barW - (i + 1) * 18, barY + barH + 5, 14, 4);
          ctx.fillStyle = i < curBlue.guardGauge ? '#38bdf8' : '#252d4a';
          ctx.fillRect(bx + i * 18, barY + barH + 5, 14, 4);
        }

        // Hit Combo & Floating Damage Numbers
        if (curRed.combo >= 2) {
          ctx.fillStyle = '#ffe680';
          ctx.font = 'bold 12px "Press Start 2P", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(`${curRed.combo} HIT!`, 14, 78);
        }
        if (curBlue.combo >= 2) {
          ctx.fillStyle = '#7dd3fc';
          ctx.font = 'bold 12px "Press Start 2P", monospace';
          ctx.textAlign = 'right';
          ctx.fillText(`${curBlue.combo} HIT!`, width - 14, 78);
        }

        if (state.turn > 0 && beatProgress > 0.16 && beatProgress < 0.94) {
          const floatY = Math.round((beatProgress - 0.16) * 28);
          ctx.font = 'bold 16px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          if (curRed.lastDamageTaken > 0) {
            ctx.fillStyle = '#0e1326';
            ctx.fillText(`-${curRed.lastDamageTaken}`, Math.round(redX) + 2, footY - 144 - floatY);
            ctx.fillStyle = '#ff6b4a';
            ctx.fillText(`-${curRed.lastDamageTaken}`, Math.round(redX), footY - 146 - floatY);
          }
          if (curBlue.lastDamageTaken > 0) {
            ctx.fillStyle = '#0e1326';
            ctx.fillText(`-${curBlue.lastDamageTaken}`, Math.round(blueX) + 2, footY - 144 - floatY);
            ctx.fillStyle = '#ffe680';
            ctx.fillText(`-${curBlue.lastDamageTaken}`, Math.round(blueX), footY - 146 - floatY);
          }
        }

        // Center Callout
        if (callout && beatProgress > 0.12 && beatProgress < 0.96) {
          ctx.font = 'bold 19px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#0e1326';
          ctx.fillText(callout, width / 2 + 3, 108);
          ctx.fillStyle = callout.includes('K.O.') ? '#ff542e' : '#ffe680';
          ctx.fillText(callout, width / 2, 105);
        }

        // === 4. BOTTOM CLASSIC KOF '97 SEGMENTED POW GAUGE & 3-BEAT COMBO STRIP ===
        const hudY = height - 42;
        ctx.fillStyle = 'rgba(10, 14, 30, 0.88)';
        ctx.fillRect(0, hudY, width, 42);
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(0, hudY, width, 2);

        const maxBlink = Math.sin(timeSec * 12) > 0;
        const drawPowBar = (gx: number, rage: number, alignRight: boolean) => {
          ctx.font = 'bold 9px "Press Start 2P", monospace';
          ctx.textAlign = alignRight ? 'right' : 'left';
          ctx.fillStyle = rage >= 2 && maxBlink ? '#ff6b4a' : '#7dd3fc';
          ctx.fillText(rage >= 2 ? 'MAX POW' : 'POW', alignRight ? gx + 108 : gx, hudY + 14);
          // 9-segment KOF 97 metallic gauge (3 segments per orb)
          ctx.strokeStyle = '#dbeafe';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(gx, hudY + 21, 108, 12);
          const lit = rage * 3;
          for (let i = 0; i < 9; i++) {
            const segIdx = alignRight ? 8 - i : i;
            ctx.fillStyle =
              i < lit
                ? rage >= 2
                  ? '#ff6b4a'
                  : '#38bdf8'
                : '#1f2942';
            ctx.fillRect(gx + 2 + segIdx * 11.7, hudY + 23, 9.5, 8);
          }
        };

        drawPowBar(12, curRed.rage, false);
        drawPowBar(width - 120, curBlue.rage, true);

        // Center 3-Beat Live Combo Indicator
        ctx.textAlign = 'center';
        if (state.lastSummary && beats.length > 0) {
          ctx.font = 'bold 11px sans-serif';
          ctx.fillStyle = '#fca5a5';
          ctx.fillText(
            `[${beatIdx + 1}/3] ${KOF_ACTION_CN[redAct ?? 'GUARD']}`,
            width / 2 - 72,
            hudY + 16,
          );
          ctx.fillStyle = '#ffe680';
          ctx.fillText('VS', width / 2, hudY + 16);
          ctx.fillStyle = '#93c5fd';
          ctx.fillText(
            `${KOF_ACTION_CN[blueAct ?? 'GUARD']}`,
            width / 2 + 72,
            hudY + 16,
          );
          ctx.font = '11px sans-serif';
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(headline ?? '', width / 2, hudY + 34);
        } else {
          ctx.font = 'bold 11px sans-serif';
          ctx.fillStyle = '#e0f2fe';
          ctx.fillText('3 拍连续连招 · 轻拳 / 重脚 / 投技 / 翻滚 / 暗拂 / MAX 必杀', width / 2, hudY + 25);
        }
      }

      ctx.restore();
      if (!compact) rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [state, compact, width, height, beatMs]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{ maxWidth: '100%', height: 'auto', display: 'block', border: compact ? 'none' : '3px solid #243628' }}
    />
  );
};
