import React, { useEffect, useRef } from 'react';
import { KOF_ACTION_CN, type KofState } from '@token-park/games';

interface Props {
  state: KofState;
  compact?: boolean;
}

function drawPixelFighter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  facing: 1 | -1,
  color: string,
  accent: string,
  action: string | null,
  scale: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing * scale, scale);

  const px = (gx: number, gy: number, w: number, h: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(gx, gy, w, h);
  };

  // Shadow
  px(-9, 18, 18, 4, 'rgba(36, 54, 40, 0.4)');

  // Legs
  px(-6, 8, 5, 11, '#243628');
  px(2, 8, 5, 11, '#243628');
  px(-5, 16, 5, 3, accent);
  px(2, 16, 5, 3, accent);

  // Torso (martial gi)
  px(-7, -4, 14, 13, color);
  px(-7, 5, 14, 3, '#243628'); // belt
  px(-2, 5, 4, 3, accent);

  // Head & headband
  px(-5, -14, 10, 10, '#f7d5b2');
  px(-6, -15, 12, 3, color); // headband
  px(-10, -14, 4, 2, accent); // flowing tie
  px(1, -11, 2, 2, '#243628'); // eye

  // Action poses & VFX
  if (action === 'JAB') {
    px(7, -3, 12, 4, '#f7d5b2');
    px(16, -4, 5, 6, accent);
    px(22, -6, 4, 10, '#ffe688');
  } else if (action === 'HEAVY') {
    px(6, 2, 14, 5, color);
    px(17, 1, 6, 6, accent);
    px(23, -4, 6, 14, '#f5ce54');
  } else if (action === 'GUARD') {
    px(7, -12, 5, 24, '#8fd3ff');
    px(9, -10, 2, 20, '#ffffff');
  } else if (action === 'FIREBALL') {
    px(7, -2, 8, 4, '#f7d5b2');
    px(17, -6, 12, 12, accent);
    px(19, -4, 8, 8, '#ffe688');
    px(21, -2, 4, 4, '#ffffff');
  } else if (action === 'SUPER') {
    px(7, -5, 10, 6, '#ffe688');
    px(17, -10, 42, 18, accent);
    px(17, -6, 40, 10, '#ffe688');
    px(17, -3, 38, 4, '#ffffff');
  } else {
    px(6, -1, 6, 4, '#f7d5b2');
    px(-10, 0, 4, 4, '#f7d5b2');
  }

  ctx.restore();
}

export const KofCanvas: React.FC<Props> = ({ state, compact = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const width = compact ? 152 : 520;
  const height = compact ? 114 : 360;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !state?.red || !state?.blue) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;

    // Sunset Pixel Dojo Backdrop
    ctx.fillStyle = '#4876a8';
    ctx.fillRect(0, 0, width, height * 0.35);
    ctx.fillStyle = '#d9845b';
    ctx.fillRect(0, height * 0.35, width, height * 0.25);
    ctx.fillStyle = '#f2be6b';
    ctx.fillRect(0, height * 0.52, width, height * 0.14);

    // Pixel Sun
    const sunR = compact ? 12 : 34;
    ctx.fillStyle = '#fff0b3';
    ctx.fillRect(width / 2 - sunR, height * 0.36 - sunR / 2, sunR * 2, sunR);

    // Dojo Wooden Floor
    const floorY = Math.round(height * 0.66);
    ctx.fillStyle = '#8f5d34';
    ctx.fillRect(0, floorY, width, height - floorY);
    ctx.fillStyle = '#b57f4b';
    ctx.fillRect(0, floorY, width, compact ? 4 : 10);
    ctx.fillStyle = '#243628';
    ctx.fillRect(0, floorY - 2, width, 2);

    // 9 Stage Grid Markers
    const margin = compact ? 14 : 44;
    const span = width - margin * 2;
    const tileW = span / 8;

    for (let i = 0; i < 9; i++) {
      const tx = Math.round(margin + i * tileW);
      ctx.fillStyle = '#6c4220';
      ctx.fillRect(tx - 1, floorY + (compact ? 4 : 12), 2, compact ? 10 : 24);
    }

    // HUD HP & Rage bars
    const barW = compact ? 52 : 190;
    const barH = compact ? 8 : 18;
    const barY = compact ? 8 : 18;

    // Red HP
    ctx.fillStyle = '#243628';
    ctx.fillRect(10, barY, barW + 4, barH + 4);
    ctx.fillStyle = '#542623';
    ctx.fillRect(12, barY + 2, barW, barH);
    ctx.fillStyle = '#e04c3e';
    ctx.fillRect(12, barY + 2, Math.round((barW * state.red.hp) / 100), barH);

    // Blue HP (fills from right)
    const bx = width - 14 - barW;
    ctx.fillStyle = '#243628';
    ctx.fillRect(bx - 2, barY, barW + 4, barH + 4);
    ctx.fillStyle = '#1e3552';
    ctx.fillRect(bx, barY + 2, barW, barH);
    const blueFill = Math.round((barW * state.blue.hp) / 100);
    ctx.fillStyle = '#4086d6';
    ctx.fillRect(bx + (barW - blueFill), barY + 2, blueFill, barH);

    // Rage pips
    if (!compact) {
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < state.red.rage ? '#f5ce54' : '#3a4a3d';
        ctx.fillRect(12 + i * 26, barY + barH + 8, 22, 7);
        ctx.fillStyle = i < state.blue.rage ? '#f5ce54' : '#3a4a3d';
        ctx.fillRect(bx + barW - 22 - i * 26, barY + barH + 8, 22, 7);
      }

      ctx.fillStyle = '#fffdf5';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`HP ${state.red.hp}`, 16, barY + 15);
      ctx.textAlign = 'right';
      ctx.fillText(`HP ${state.blue.hp}`, bx + barW - 4, barY + 15);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe688';
      ctx.fillText(`R${state.turn}`, width / 2, barY + 15);
    }

    // Fighters
    const redX = Math.round(margin + state.red.pos * tileW);
    const blueX = Math.round(margin + state.blue.pos * tileW);
    const fighterY = floorY + (compact ? 2 : 6);
    const scale = compact ? 1.15 : 3.2;

    drawPixelFighter(ctx, redX, fighterY, 1, '#c9473d', '#f5ce54', state.red.lastAction, scale);
    drawPixelFighter(ctx, blueX, fighterY, -1, '#3875b5', '#8fd3ff', state.blue.lastAction, scale);

    // Damage popups & round headline
    if (!compact && state.lastSummary) {
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'center';
      if (state.red.lastDamageTaken > 0) {
        ctx.fillStyle = '#ffe688';
        ctx.fillText(`-${state.red.lastDamageTaken}`, redX, fighterY - 64);
      }
      if (state.blue.lastDamageTaken > 0) {
        ctx.fillStyle = '#ffe688';
        ctx.fillText(`-${state.blue.lastDamageTaken}`, blueX, fighterY - 64);
      }

      // Action labels under feet
      ctx.font = 'bold 12px sans-serif';
      ctx.fillStyle = '#fff5e4';
      ctx.fillText(KOF_ACTION_CN[state.lastSummary.redAction], redX, floorY + 86);
      ctx.fillText(KOF_ACTION_CN[state.lastSummary.blueAction], blueX, floorY + 86);

      // Headline ribbon
      ctx.fillStyle = 'rgba(36, 54, 40, 0.85)';
      ctx.fillRect(width / 2 - 150, height - 34, 300, 24);
      ctx.strokeStyle = '#f5ce54';
      ctx.lineWidth = 2;
      ctx.strokeRect(width / 2 - 150, height - 34, 300, 24);
      ctx.fillStyle = '#ffe688';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(state.lastSummary.headline, width / 2, height - 18);
    }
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
