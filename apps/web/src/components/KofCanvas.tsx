import React, { useEffect, useRef } from 'react';
import { KOF_ACTION_CN, type KofAction, type KofState } from '@token-park/games';
import { sfx } from '../utils/sfx';

interface Props {
  state: KofState;
  compact?: boolean;
}

interface AnimState {
  lastTurn: number;
  turnStartMs: number;
}

function drawFighterPortrait(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  isRed: boolean,
) {
  ctx.fillStyle = '#18141c';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = isRed ? '#7a1f24' : '#242254';
  ctx.fillRect(x + 2, y + 2, size - 4, size - 4);

  const p = size / 14;
  const px = (gx: number, gy: number, gw: number, gh: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(Math.round(x + gx * p), Math.round(y + gy * p), Math.ceil(gw * p), Math.ceil(gh * p));
  };

  if (isRed) {
    // Crimson-flame Kyo-style portrait
    px(3, 2, 8, 3, '#1a1a22');
    px(2, 4, 10, 2, '#f4f6f8'); // white headband
    px(4, 6, 6, 5, '#f6d2b4'); // face
    px(8, 7, 2, 1, '#1a1a22'); // sharp eye
    px(2, 11, 10, 3, '#b8322c'); // crimson collar
    px(5, 11, 4, 3, '#ffffff');
  } else {
    // Violet-flame Iori-style portrait
    px(3, 2, 8, 4, '#7d2238'); // burgundy-red spiky hair
    px(3, 5, 4, 4, '#7d2238'); // signature bangs
    px(5, 6, 6, 5, '#f4d6be'); // face
    px(6, 7, 2, 1, '#1a1a22'); // sharp eye
    px(2, 11, 10, 3, '#2d2552'); // dark violet coat
    px(5, 11, 4, 3, '#eef2ff');
  }

  ctx.strokeStyle = isRed ? '#f5ce54' : '#7dd3fc';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, size - 2, size - 2);
}

function drawDetailedFighter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  facing: 1 | -1,
  isRed: boolean,
  action: KofAction | null,
  progress: number, // 0..1 within current round anim
  timeSec: number,
  isHit: boolean,
  isKo: boolean,
  scale: number,
  alpha = 1,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(facing * scale, scale);

  const px = (gx: number, gy: number, w: number, h: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(gx, gy, w, h);
  };

  const breathe = Math.sin(timeSec * 6.5 + (isRed ? 0 : 1.8)) > 0 ? 0 : 1;
  const wave = Math.sin(timeSec * 9 + (isRed ? 0 : 2)) > 0 ? 1 : 0;

  const hair = isRed ? '#1b1b24' : '#8f253e';
  const hairHi = isRed ? '#3a3b4f' : '#c43b57';
  const skin = '#f7d3b5';
  const skinSh = '#d9a482';
  const jacket = isRed ? '#242b47' : '#262040';
  const jacketTrim = isRed ? '#d63e36' : '#5b439e';
  const shirt = '#f5f4ee';
  const pants = isRed ? '#1d2236' : '#8a263e';
  const flameMain = isRed ? '#ff5938' : '#8b5cf6';
  const flameCore = isRed ? '#ffe680' : '#bae6fd';
  const flashWhite = isHit && progress > 0.22 && progress < 0.36;

  // Ground shadow
  px(-10, 19, 20, 4, 'rgba(18, 14, 24, 0.5)');

  // KO flat pose
  if (isKo && progress > 0.45) {
    px(-18, 13, 30, 6, jacket);
    px(-14, 14, 10, 4, shirt);
    px(-22, 11, 8, 8, skin);
    px(-23, 10, 8, 4, hair);
    px(10, 14, 10, 5, pants);
    ctx.restore();
    return;
  }

  // AB Roll tucked spin pose
  if (action === 'ROLL' && progress < 0.72) {
    px(-7, 2, 14, 14, jacket);
    px(-5, 0, 10, 16, jacketTrim);
    px(-4, 4, 8, 8, shirt);
    px(-9, -1, 18, 18, 'rgba(125, 211, 252, 0.24)');
    ctx.restore();
    return;
  }

  const recoil = isHit && progress > 0.2 && progress < 0.65 ? -3 : 0;
  const lunge =
    (action === 'LIGHT' || action === 'HEAVY' || action === 'THROW' || action === 'SUPER') &&
    progress > 0.12 &&
    progress < 0.65
      ? 4
      : 0;
  ctx.translate(recoil + lunge, breathe);

  const c = (col: string) => (flashWhite ? '#ffffff' : col);

  // Back leg & Front leg
  px(-8, 7, 5, 11, c(pants));
  px(-9, 16, 6, 4, c('#18181f'));
  px(2, 7, 5, 11, c(pants));
  px(2, 16, 7, 4, c('#18181f'));
  // Signature Iori leg strap / Kyo shoe stripe
  if (!isRed) {
    px(-4, 12, 7, 2, c('#d9d9e8'));
  } else {
    px(3, 17, 4, 1, c('#f5ce54'));
  }

  // Coattail / Jacket lower flare
  if (!isRed) {
    px(-10, 2 + wave, 4, 12, c(jacket));
    px(-11, 5 + wave, 2, 9, c(jacketTrim));
  }

  // Torso (layered martial jacket + shirt)
  px(-7, -7, 14, 15, c(jacket));
  px(-3, -6, 7, 13, c(shirt));
  px(-7, -7, 4, 14, c(jacketTrim)); // collar/lapel highlight
  px(-7, 5, 14, 3, c('#18141c')); // belt
  px(-1, 5, 4, 3, c('#f5ce54')); // buckle

  // Head & expressive hair
  px(-5, -18, 10, 11, c(skin));
  px(-5, -9, 10, 2, c(skinSh));
  px(2, -14, 2, 2, c('#18141c')); // fierce eye
  px(1, -15, 4, 1, c('#18141c')); // eyebrow

  if (isRed) {
    // Kyo spiky black hair + iconic white headband with flowing tails
    px(-6, -21, 12, 5, c(hair));
    px(-7, -19, 3, 4, c(hair));
    px(-4, -22, 4, 2, c(hairHi));
    px(1, -22, 4, 2, c(hair));
    px(-6, -17, 12, 2, c('#ffffff')); // white headband
    px(-11, -17 + wave, 5, 2, c('#e5eef7')); // fluttering tail 1
    px(-13, -15 + wave, 4, 2, c('#cbd8e8')); // fluttering tail 2
  } else {
    // Iori burgundy hair with sweeping bangs over front eye
    px(-6, -21, 12, 5, c(hair));
    px(-7, -18, 3, 5, c(hair));
    px(-3, -22, 7, 2, c(hairHi));
    px(1, -17, 5, 4, c(hair)); // swept bangs
  }

  // Arms & Attack VFX
  const activeStrike = progress > 0.1 && progress < 0.72;

  if (action === 'LIGHT' && activeStrike) {
    // Fast flaming jab
    px(-9, -4, 4, 7, c(jacket));
    px(5, -6, 12, 4, c(skin));
    px(14, -7, 5, 6, c(isRed ? '#d63e36' : '#5b439e'));
    // Crisp impact streak
    px(19, -8, 6, 8, flameMain);
    px(20, -6, 4, 4, flameCore);
  } else if (action === 'HEAVY' && activeStrike) {
    // High power flaming kick / upper blow
    px(-9, -4, 4, 7, c(jacket));
    px(4, -5, 10, 5, c(jacket));
    px(6, 2, 14, 5, c(pants));
    px(17, 0, 7, 7, flameMain);
    px(19, -6, 8, 18, flameMain);
    px(21, -3, 4, 12, flameCore);
  } else if (action === 'GUARD') {
    // Braced guard stance + octagonal cyan barrier
    px(4, -8, 4, 12, c(jacket));
    px(6, -9, 3, 5, c(skin));
    px(10, -15, 3, 28, '#38bdf8');
    px(12, -12, 2, 22, '#e0f7ff');
    px(8, -12, 2, 4, '#7dd3fc');
    px(8, 6, 2, 4, '#7dd3fc');
  } else if (action === 'THROW' && activeStrike) {
    // Grab slam surge
    px(5, -6, 11, 5, c(skin));
    px(14, -9, 6, 11, '#f5ce54');
    px(16, -6, 3, 5, '#ffffff');
  } else if (action === 'FIREBALL' && activeStrike) {
    // Two-handed energy launch pose
    px(4, -5, 9, 4, c(jacket));
    px(11, -6, 4, 5, c(skin));
    px(15, -7, 6, 7, flameMain);
    px(16, -5, 4, 3, flameCore);
  } else if (action === 'SUPER' && activeStrike) {
    // Overdrive aura + massive blazing flame fist
    px(-11, -22, 24, 42, isRed ? 'rgba(255, 89, 56, 0.25)' : 'rgba(139, 92, 246, 0.25)');
    px(5, -7, 13, 6, c(jacket));
    px(15, -9, 7, 9, flameMain);
    px(17, -7, 4, 5, '#ffffff');
  } else {
    // Classic martial idle guard with flickering hand flame
    px(-9, -4, 4, 8, c(jacket));
    px(-9, 2, 4, 3, c(skin));
    px(6, -5, 5, 7, c(jacket));
    px(9, -6, 4, 4, c(skin));
    // Subtle signature flame ember on lead fist
    px(10, -9 - wave, 3, 3, flameMain);
    px(11, -8 - wave, 1, 2, flameCore);
  }

  ctx.restore();
}

export const KofCanvas: React.FC<Props> = ({ state, compact = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef<AnimState>({ lastTurn: -1, turnStartMs: 0 });
  const width = compact ? 152 : 560;
  const height = compact ? 114 : 368;

  useEffect(() => {
    if (state?.turn !== undefined && state.turn !== animRef.current.lastTurn) {
      const prevTurn = animRef.current.lastTurn;
      animRef.current = { lastTurn: state.turn, turnStartMs: performance.now() };
      if (!compact && prevTurn >= 0 && state.turn > 0 && state.lastSummary) {
        const sum = state.lastSummary;
        const maxDmg = Math.max(sum.redDmgDealt, sum.blueDmgDealt);
        if (sum.callout?.includes('K.O.')) {
          sfx.kofKo();
        } else if (sum.redAction === 'SUPER' || sum.blueAction === 'SUPER') {
          sfx.kofSuper();
        } else if (sum.callout === 'GUARD CRUSH!') {
          sfx.kofGuardCrush();
        } else if (sum.callout === 'CLASH!') {
          sfx.kofClash();
        } else if (sum.callout === 'THROW!') {
          sfx.kofThrow();
        } else if (sum.callout === 'COUNTER!') {
          sfx.kofGuard();
          setTimeout(() => sfx.kofLightHit(), 90);
        } else if (sum.redAction === 'FIREBALL' || sum.blueAction === 'FIREBALL') {
          sfx.kofFireball();
          if (maxDmg >= 10) setTimeout(() => sfx.kofHeavyHit(), 220);
          else if (maxDmg > 0) setTimeout(() => sfx.kofGuard(), 220);
        } else if (maxDmg >= 20) {
          sfx.kofHeavyHit();
        } else if (maxDmg > 0) {
          sfx.kofLightHit();
        } else if (sum.redAction === 'GUARD' || sum.blueAction === 'GUARD') {
          sfx.kofGuard();
        } else {
          sfx.kofDash();
        }
      }
    }
  }, [state?.turn, state?.lastSummary, compact]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !state?.red || !state?.blue) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const render = (now: number) => {
      const timeSec = now / 1000;
      const elapsed = now - animRef.current.turnStartMs;
      const animDuration = 820;
      const progress = state.turn === 0 ? 1 : Math.min(1, elapsed / animDuration);

      ctx.imageSmoothingEnabled = false;

      const redAct = state.red.lastAction;
      const blueAct = state.blue.lastAction;
      const hasSuper = (redAct === 'SUPER' || blueAct === 'SUPER') && progress < 0.7;
      const bigImpact =
        (state.red.lastDamageTaken >= 16 ||
          state.blue.lastDamageTaken >= 16 ||
          state.lastSummary?.callout === 'CLASH!' ||
          hasSuper) &&
        progress > 0.18 &&
        progress < 0.52;

      // Screen shake on heavy impact
      const shakeX = !compact && bigImpact ? Math.round(Math.sin(now * 0.08) * 5 * (1 - progress)) : 0;
      const shakeY = !compact && bigImpact ? Math.round(Math.cos(now * 0.11) * 3 * (1 - progress)) : 0;

      ctx.save();
      ctx.translate(shakeX, shakeY);

      // === 1. KOF '97/'98 SUNSET SKY & CLASSIC STAGE ===
      const skyH = Math.round(height * 0.66);
      ctx.fillStyle = '#2d234a';
      ctx.fillRect(-8, -8, width + 16, Math.round(skyH * 0.32) + 8);
      ctx.fillStyle = '#6b2f52';
      ctx.fillRect(-8, Math.round(skyH * 0.32), width + 16, Math.round(skyH * 0.25));
      ctx.fillStyle = '#b84644';
      ctx.fillRect(-8, Math.round(skyH * 0.57), width + 16, Math.round(skyH * 0.24));
      ctx.fillStyle = '#eb8d49';
      ctx.fillRect(-8, Math.round(skyH * 0.81), width + 16, Math.round(skyH * 0.22));

      // Glowing setting sun
      const sunR = compact ? 14 : 42;
      ctx.fillStyle = '#ffe596';
      ctx.fillRect(Math.round(width / 2 - sunR), Math.round(skyH * 0.55 - sunR * 0.45), sunR * 2, Math.round(sunR * 1.1));

      // Colosseum stone pillars + Chinese archway silhouette (KOF '97/'98 iconic mix)
      if (!compact) {
        // Distant Colosseum colonnade
        ctx.fillStyle = '#47253d';
        ctx.fillRect(0, skyH - 72, width, 72);
        for (let i = 0; i < 9; i++) {
          const px = 22 + i * 62;
          ctx.fillStyle = '#7c4e4a';
          ctx.fillRect(px, skyH - 94, 18, 94);
          ctx.fillStyle = '#a37062';
          ctx.fillRect(px + 2, skyH - 94, 5, 94);
          ctx.fillStyle = '#5c3338';
          ctx.fillRect(px - 3, skyH - 98, 24, 6);
        }

        // Red Chinese Festival Archway Roof on center-left & right
        ctx.fillStyle = '#8f2226';
        ctx.fillRect(0, skyH - 110, 155, 14);
        ctx.fillRect(width - 155, skyH - 110, 155, 14);
        ctx.fillStyle = '#f5ce54';
        ctx.fillRect(0, skyH - 98, 155, 3);
        ctx.fillRect(width - 155, skyH - 98, 155, 3);

        // Gently swaying pixel red lanterns
        const lanternSway = Math.round(Math.sin(timeSec * 3.2) * 2);
        for (const lx of [34, 96, width - 96, width - 34]) {
          ctx.fillStyle = '#f5ce54';
          ctx.fillRect(lx + 4, skyH - 96, 2, 6);
          ctx.fillStyle = '#e03a32';
          ctx.fillRect(lx + lanternSway, skyH - 90, 10, 13);
          ctx.fillStyle = '#ff8a5c';
          ctx.fillRect(lx + 3 + lanternSway, skyH - 88, 4, 9);
          ctx.fillStyle = '#f5ce54';
          ctx.fillRect(lx + 2 + lanternSway, skyH - 91, 6, 2);
          ctx.fillRect(lx + 2 + lanternSway, skyH - 77, 6, 2);
        }

        // Animated cheering pixel crowd behind guardrail!
        const crowdColors = ['#d97757', '#4d6bfe', '#f5ce54', '#5ca158', '#c77dff', '#e85d52'];
        for (let i = 0; i < 12; i++) {
          const cx = 40 + i * 44;
          const hop = Math.sin(timeSec * 6.5 + i * 1.1) > 0.25 ? -3 : 0;
          const cy = skyH - 22 + hop;
          ctx.fillStyle = '#241826';
          ctx.fillRect(cx - 1, cy - 1, 12, 22);
          ctx.fillStyle = '#f5cfa8';
          ctx.fillRect(cx + 2, cy, 6, 6);
          ctx.fillStyle = crowdColors[i % crowdColors.length];
          ctx.fillRect(cx, cy + 6, 10, 14);
          // Raised cheering arm
          if (hop < 0) {
            ctx.fillStyle = crowdColors[i % crowdColors.length];
            ctx.fillRect(cx + (i % 2 === 0 ? -3 : 10), cy + 1, 3, 7);
          }
        }
        // Wooden festival fence
        ctx.fillStyle = '#47281a';
        ctx.fillRect(0, skyH - 8, width, 8);
        ctx.fillStyle = '#7a482c';
        ctx.fillRect(0, skyH - 7, width, 2);
      }

      // === 2. PERSPECTIVE STONE ARENA FLOOR ===
      ctx.fillStyle = '#755c4a';
      ctx.fillRect(-8, skyH, width + 16, height - skyH + 16);
      ctx.fillStyle = '#a6876d';
      ctx.fillRect(-8, skyH, width + 16, compact ? 4 : 12);
      ctx.fillStyle = '#241826';
      ctx.fillRect(-8, skyH, width + 16, 2);

      // Perspective stone slabs & 9-tile markers
      const margin = compact ? 14 : 48;
      const span = width - margin * 2;
      const tileW = span / 8;

      if (!compact) {
        ctx.fillStyle = '#5c4637';
        ctx.fillRect(0, skyH + 34, width, 2);
        ctx.fillRect(0, skyH + 68, width, 2);
        for (let i = 0; i < 9; i++) {
          const tx = Math.round(margin + i * tileW);
          ctx.fillStyle = '#5c4637';
          ctx.fillRect(tx - 1, skyH + 8, 2, 58);
          ctx.fillStyle = '#c4a688';
          ctx.fillRect(tx - 3, skyH + 14, 6, 4);
        }
      }

      // Super Move Neo-Geo Dark Flash Backdrop
      if (hasSuper && !compact) {
        ctx.fillStyle = 'rgba(12, 8, 28, 0.72)';
        ctx.fillRect(0, 0, width, height);
        // Radial speed lines
        ctx.fillStyle = redAct === 'SUPER' ? 'rgba(255, 110, 64, 0.35)' : 'rgba(139, 92, 246, 0.35)';
        for (let i = 0; i < 8; i++) {
          const sy = Math.round(((now * 0.4 + i * 48) % height));
          ctx.fillRect(0, sy, width, 3);
        }
      }

      // === 3. FIGHTERS + AFTERIMAGES + PROJECTILES ===
      const easeOut = 1 - Math.pow(1 - Math.min(1, progress * 1.6), 3);
      const redPosInterp = state.red.prevPos + (state.red.pos - state.red.prevPos) * easeOut;
      const bluePosInterp = state.blue.prevPos + (state.blue.pos - state.blue.prevPos) * easeOut;
      const redX = margin + redPosInterp * tileW;
      const blueX = margin + bluePosInterp * tileW;
      const fighterY = skyH + (compact ? 4 : 18);
      const scale = compact ? 1.12 : 2.85;

      // Dash afterimage ghosts
      if (!compact && redAct === 'DASH' && progress < 0.65) {
        drawDetailedFighter(ctx, redX - 24, fighterY, 1, true, redAct, progress, timeSec, false, false, scale, 0.28);
        drawDetailedFighter(ctx, redX - 12, fighterY, 1, true, redAct, progress, timeSec, false, false, scale, 0.48);
      }
      if (!compact && blueAct === 'DASH' && progress < 0.65) {
        drawDetailedFighter(ctx, blueX + 24, fighterY, -1, false, blueAct, progress, timeSec, false, false, scale, 0.28);
        drawDetailedFighter(ctx, blueX + 12, fighterY, -1, false, blueAct, progress, timeSec, false, false, scale, 0.48);
      }

      drawDetailedFighter(
        ctx,
        redX,
        fighterY,
        1,
        true,
        redAct,
        progress,
        timeSec,
        state.red.lastDamageTaken > 0,
        state.red.hp <= 0,
        scale,
      );
      drawDetailedFighter(
        ctx,
        blueX,
        fighterY,
        -1,
        false,
        blueAct,
        progress,
        timeSec,
        state.blue.lastDamageTaken > 0,
        state.blue.hp <= 0,
        scale,
      );

      // Animated Fireball / Super Beam Projectiles
      if (!compact && progress > 0.14 && progress < 0.78) {
        const flyT = (progress - 0.14) / 0.64;
        if (redAct === 'FIREBALL') {
          const targetX = blueAct === 'FIREBALL' ? (redX + blueX) / 2 : blueX;
          const fx = Math.round(redX + 36 + (targetX - redX - 36) * flyT);
          const fy = fighterY - 14;
          ctx.fillStyle = '#ff5938';
          ctx.fillRect(fx - 16, fy - 12, 32, 24);
          ctx.fillStyle = '#ffae38';
          ctx.fillRect(fx - 10, fy - 8, 22, 16);
          ctx.fillStyle = '#fff7cc';
          ctx.fillRect(fx - 4, fy - 4, 12, 8);
        }
        if (blueAct === 'FIREBALL') {
          const targetX = redAct === 'FIREBALL' ? (redX + blueX) / 2 : redX;
          const fx = Math.round(blueX - 36 + (targetX - blueX + 36) * flyT);
          const fy = fighterY - 14;
          ctx.fillStyle = '#7c3aed';
          ctx.fillRect(fx - 16, fy - 12, 32, 24);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(fx - 12, fy - 8, 22, 16);
          ctx.fillStyle = '#f0f9ff';
          ctx.fillRect(fx - 8, fy - 4, 12, 8);
        }
        if (redAct === 'SUPER') {
          const beamW = Math.max(24, Math.round((blueX - redX) * Math.min(1, flyT * 1.4)));
          ctx.fillStyle = '#ff5938';
          ctx.fillRect(Math.round(redX + 26), fighterY - 34, beamW, 38);
          ctx.fillStyle = '#ffe680';
          ctx.fillRect(Math.round(redX + 26), fighterY - 24, beamW, 18);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(Math.round(redX + 26), fighterY - 18, beamW, 6);
        }
        if (blueAct === 'SUPER') {
          const beamW = Math.max(24, Math.round((blueX - redX) * Math.min(1, flyT * 1.4)));
          ctx.fillStyle = '#7c3aed';
          ctx.fillRect(Math.round(blueX - 26 - beamW), fighterY - 34, beamW, 38);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(Math.round(blueX - 26 - beamW), fighterY - 24, beamW, 18);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(Math.round(blueX - 26 - beamW), fighterY - 18, beamW, 6);
        }
      }

      // Radiating Pixel Hitsparks on impact
      if (!compact && progress > 0.2 && progress < 0.62) {
        const sparkSpread = Math.round((progress - 0.2) * 75);
        const drawSparks = (sx: number, sy: number, color: string) => {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(sx - 6, sy - 6, 12, 12);
          ctx.fillStyle = color;
          for (const [dx, dy] of [
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
            [0, -1.3],
            [1.3, 0],
            [-1.3, 0],
          ]) {
            ctx.fillRect(Math.round(sx + dx * sparkSpread) - 3, Math.round(sy + dy * sparkSpread) - 3, 6, 6);
          }
        };
        if (state.blue.lastDamageTaken > 0) drawSparks(Math.round(blueX), fighterY - 16, '#ffe680');
        if (state.red.lastDamageTaken > 0) drawSparks(Math.round(redX), fighterY - 16, '#7dd3fc');
        if (state.lastSummary?.callout === 'CLASH!') {
          drawSparks(Math.round((redX + blueX) / 2), fighterY - 16, '#ffe680');
        }
      }

      // === 4. CLASSIC KOF '97/'98 TOP HUD ===
      if (compact) {
        const barW = 54;
        ctx.fillStyle = '#18141c';
        ctx.fillRect(8, 7, barW + 4, 10);
        ctx.fillStyle = '#5c1922';
        ctx.fillRect(10, 9, barW, 6);
        ctx.fillStyle = '#f5ce54';
        ctx.fillRect(10, 9, Math.round((barW * state.red.hp) / 100), 6);

        const bx = width - 12 - barW;
        ctx.fillStyle = '#18141c';
        ctx.fillRect(bx - 2, 7, barW + 4, 10);
        ctx.fillStyle = '#1d2547';
        ctx.fillRect(bx, 9, barW, 6);
        const bFill = Math.round((barW * state.blue.hp) / 100);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(bx + (barW - bFill), 9, bFill, 6);
      } else {
        // Portraits
        drawFighterPortrait(ctx, 12, 10, 42, true);
        drawFighterPortrait(ctx, width - 54, 10, 42, false);

        // Central Arcade Timer Bezel
        const timerW = 54;
        const timerX = Math.round(width / 2 - timerW / 2);
        ctx.fillStyle = '#18141c';
        ctx.fillRect(timerX, 8, timerW, 40);
        ctx.strokeStyle = '#f5ce54';
        ctx.lineWidth = 2;
        ctx.strokeRect(timerX + 2, 10, timerW - 4, 36);
        ctx.fillStyle = '#ffe680';
        ctx.font = 'bold 20px "Press Start 2P", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const timeLeft = Math.max(0, 30 - state.turn);
        ctx.fillText(String(timeLeft).padStart(2, '0'), width / 2, 30);

        // Metallic Golden HP Bars + Red Trailing Chip Damage Drain
        const barW = timerX - 64;
        const barY = 14;
        const barH = 18;
        const drainT = Math.min(1, Math.max(0, (progress - 0.15) / 0.75));
        const redDisplayPrev = state.red.prevHp + (state.red.hp - state.red.prevHp) * drainT;
        const blueDisplayPrev = state.blue.prevHp + (state.blue.hp - state.blue.prevHp) * drainT;

        // 1P HP (fills right-to-left from center like authentic KOF!)
        const rx = 58;
        ctx.fillStyle = '#18141c';
        ctx.fillRect(rx - 2, barY - 2, barW + 4, barH + 4);
        ctx.strokeStyle = '#f5ce54';
        ctx.lineWidth = 2;
        ctx.strokeRect(rx - 1, barY - 1, barW + 2, barH + 2);
        ctx.fillStyle = '#4a121c';
        ctx.fillRect(rx, barY, barW, barH);
        const rTrail = Math.round((barW * redDisplayPrev) / 100);
        ctx.fillStyle = '#e63946';
        ctx.fillRect(rx + (barW - rTrail), barY, rTrail, barH);
        const rFill = Math.round((barW * state.red.hp) / 100);
        ctx.fillStyle = state.red.hp <= 25 ? '#ff6b4a' : '#f5d94c';
        ctx.fillRect(rx + (barW - rFill), barY, rFill, barH);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(rx + (barW - rFill), barY, rFill, 4);

        // 2P HP (fills left-to-right from center like authentic KOF!)
        const bx = timerX + timerW + 6;
        ctx.fillStyle = '#18141c';
        ctx.fillRect(bx - 2, barY - 2, barW + 4, barH + 4);
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx - 1, barY - 1, barW + 2, barH + 2);
        ctx.fillStyle = '#4a121c';
        ctx.fillRect(bx, barY, barW, barH);
        const bTrail = Math.round((barW * blueDisplayPrev) / 100);
        ctx.fillStyle = '#e63946';
        ctx.fillRect(bx, barY, bTrail, barH);
        const bFill = Math.round((barW * state.blue.hp) / 100);
        ctx.fillStyle = state.blue.hp <= 25 ? '#ff6b4a' : '#5ee078';
        ctx.fillRect(bx, barY, bFill, barH);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(bx, barY, bFill, 4);

        // Guard Gauge (3 cyan blocks under each HP bar)
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = i < state.red.guardGauge ? '#38bdf8' : '#2a2a38';
          ctx.fillRect(rx + barW - (i + 1) * 20, barY + barH + 6, 16, 5);
          ctx.fillStyle = i < state.blue.guardGauge ? '#38bdf8' : '#2a2a38';
          ctx.fillRect(bx + i * 20, barY + barH + 6, 16, 5);
        }

        // HP numbers & Combo callouts
        ctx.font = 'bold 10px monospace';
        ctx.fillStyle = '#fffdf5';
        ctx.textAlign = 'left';
        ctx.fillText(`1P ${state.red.hp}`, rx + 4, barY + 12);
        ctx.textAlign = 'right';
        ctx.fillText(`${state.blue.hp} 2P`, bx + barW - 4, barY + 12);

        if (state.red.combo >= 2) {
          ctx.fillStyle = '#ffe680';
          ctx.font = 'bold 13px "Press Start 2P", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(`${state.red.combo} HIT!`, 16, 74);
        }
        if (state.blue.combo >= 2) {
          ctx.fillStyle = '#7dd3fc';
          ctx.font = 'bold 13px "Press Start 2P", monospace';
          ctx.textAlign = 'right';
          ctx.fillText(`${state.blue.combo} HIT!`, width - 16, 74);
        }

        // Floating Damage Popups
        if (state.turn > 0 && progress > 0.16 && progress < 0.92) {
          const floatY = Math.round((progress - 0.16) * 24);
          ctx.font = 'bold 16px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          if (state.red.lastDamageTaken > 0) {
            ctx.fillStyle = '#18141c';
            ctx.fillText(`-${state.red.lastDamageTaken}`, Math.round(redX) + 2, fighterY - 62 - floatY);
            ctx.fillStyle = '#ff6b4a';
            ctx.fillText(`-${state.red.lastDamageTaken}`, Math.round(redX), fighterY - 64 - floatY);
          }
          if (state.blue.lastDamageTaken > 0) {
            ctx.fillStyle = '#18141c';
            ctx.fillText(`-${state.blue.lastDamageTaken}`, Math.round(blueX) + 2, fighterY - 62 - floatY);
            ctx.fillStyle = '#ffe680';
            ctx.fillText(`-${state.blue.lastDamageTaken}`, Math.round(blueX), fighterY - 64 - floatY);
          }
        }

        // Center Arcade Callout Banner (COUNTER! / GUARD CRUSH! / CLASH! / MAX SUPER! / K.O.!)
        if (state.lastSummary?.callout && progress > 0.15 && progress < 0.95) {
          ctx.font = 'bold 18px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#18141c';
          ctx.fillText(state.lastSummary.callout, width / 2 + 3, 114);
          ctx.fillStyle = state.lastSummary.callout.includes('K.O.') ? '#ff5938' : '#ffe680';
          ctx.fillText(state.lastSummary.callout, width / 2, 111);
        }

        // === 5. BOTTOM CLASSIC KOF POWER GAUGE & MOVE LAMP BAR ===
        const hudY = height - 42;
        ctx.fillStyle = 'rgba(20, 16, 28, 0.88)';
        ctx.fillRect(0, hudY, width, 42);
        ctx.fillStyle = '#f5ce54';
        ctx.fillRect(0, hudY, width, 2);

        // Left & Right Power Orbs (MAX flashes at >=2)
        const maxBlink = Math.sin(timeSec * 12) > 0;
        const drawPowerGauge = (gx: number, rage: number, alignRight: boolean) => {
          ctx.font = 'bold 9px "Press Start 2P", monospace';
          ctx.textAlign = alignRight ? 'right' : 'left';
          ctx.fillStyle = rage >= 2 && maxBlink ? '#ff6b4a' : '#ffe680';
          ctx.fillText(rage >= 2 ? 'MAX READY' : 'POWER', alignRight ? gx + 96 : gx, hudY + 14);
          for (let i = 0; i < 3; i++) {
            const ox = alignRight ? gx + 96 - (i + 1) * 28 : gx + i * 28;
            ctx.fillStyle = '#2d293b';
            ctx.fillRect(ox, hudY + 22, 24, 10);
            if (i < rage) {
              ctx.fillStyle = rage >= 2 ? '#ff6b4a' : '#f5ce54';
              ctx.fillRect(ox + 2, hudY + 24, 20, 6);
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(ox + 4, hudY + 25, 8, 2);
            }
          }
        };

        drawPowerGauge(14, state.red.rage, false);
        drawPowerGauge(width - 110, state.blue.rage, true);

        // Center Round Move Ticker
        ctx.textAlign = 'center';
        ctx.font = 'bold 12px sans-serif';
        if (state.lastSummary) {
          ctx.fillStyle = '#ff9d8a';
          ctx.fillText(KOF_ACTION_CN[state.lastSummary.redAction], width / 2 - 86, hudY + 16);
          ctx.fillStyle = '#ffe680';
          ctx.fillText('VS', width / 2, hudY + 16);
          ctx.fillStyle = '#93c5fd';
          ctx.fillText(KOF_ACTION_CN[state.lastSummary.blueAction], width / 2 + 86, hudY + 16);

          ctx.font = '11px sans-serif';
          ctx.fillStyle = '#e8ddbe';
          ctx.fillText(state.lastSummary.headline, width / 2, hudY + 34);
        } else {
          ctx.fillStyle = '#ffe680';
          ctx.fillText('A 轻拳 · B 翻滚 · C 重击 · D 防反 · 投技 · 暗拂波 · MAX 必杀', width / 2, hudY + 25);
        }
      }

      ctx.restore();

      if (!compact) {
        rafId = requestAnimationFrame(render);
      }
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [state, compact, width, height]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{ maxWidth: '100%', height: 'auto', display: 'block', border: compact ? 'none' : '3px solid #243628' }}
    />
  );
};
