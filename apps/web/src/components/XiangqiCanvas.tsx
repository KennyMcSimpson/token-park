import React, { useEffect, useRef } from 'react';
import type { XiangqiState } from '@token-park/games';
import { sfx } from '../utils/sfx';

interface Props {
  state: XiangqiState;
  compact?: boolean;
}

const PIECE_CN: Record<string, string> = {
  R: '车',
  N: '马',
  B: '相',
  A: '仕',
  K: '帅',
  C: '炮',
  P: '兵',
  r: '車',
  n: '馬',
  b: '象',
  a: '士',
  k: '將',
  c: '砲',
  p: '卒',
};

export const XiangqiCanvas: React.FC<Props> = ({ state, compact = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastMoveCountRef = useRef<number>(state?.moveCount ?? 0);
  const width = compact ? 110 : 416;
  const height = compact ? 118 : 456;

  useEffect(() => {
    if (!compact && state && state.moveCount > lastMoveCountRef.current) {
      if (state.inCheck) sfx.chessCheck();
      else if (state.lastMove?.captured) sfx.chessCapture();
      else sfx.stonePlace();
    }
    lastMoveCountRef.current = state?.moveCount ?? 0;
  }, [state?.moveCount, state?.inCheck, state?.lastMove?.captured, compact]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !state?.board) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    const padX = compact ? 10 : 32;
    const padY = compact ? 10 : 28;
    const cellX = (width - padX * 2) / 8;
    const cellY = (height - padY * 2) / 9;

    // Board wood texture
    ctx.fillStyle = '#e4c283';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#5e3c1c';
    ctx.lineWidth = compact ? 1 : 3;
    ctx.strokeRect(padX - (compact ? 3 : 8), padY - (compact ? 3 : 8), width - (padX - (compact ? 3 : 8)) * 2, height - (padY - (compact ? 3 : 8)) * 2);

    // River band
    ctx.fillStyle = '#d3e3d8';
    ctx.fillRect(padX, padY + 4 * cellY, cellX * 8, cellY);

    ctx.strokeStyle = '#6f4824';
    ctx.lineWidth = 1;

    // Horizontal lines
    for (let r = 0; r < 10; r++) {
      const y = Math.round(padY + r * cellY) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + 8 * cellX, y);
      ctx.stroke();
    }

    // Vertical lines (split by river)
    for (let c = 0; c < 9; c++) {
      const x = Math.round(padX + c * cellX) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, padY);
      ctx.lineTo(x, padY + (c === 0 || c === 8 ? 9 : 4) * cellY);
      ctx.stroke();

      if (c > 0 && c < 8) {
        ctx.beginPath();
        ctx.moveTo(x, padY + 5 * cellY);
        ctx.lineTo(x, padY + 9 * cellY);
        ctx.stroke();
      }
    }

    // Palace diagonals
    const drawDiag = (r1: number, c1: number, r2: number, c2: number) => {
      ctx.beginPath();
      ctx.moveTo(padX + c1 * cellX, padY + r1 * cellY);
      ctx.lineTo(padX + c2 * cellX, padY + r2 * cellY);
      ctx.stroke();
    };
    drawDiag(0, 3, 2, 5);
    drawDiag(0, 5, 2, 3);
    drawDiag(7, 3, 9, 5);
    drawDiag(7, 5, 9, 3);

    if (!compact) {
      ctx.fillStyle = '#4e6f5b';
      ctx.font = 'bold 16px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('楚 河', padX + cellX * 2, padY + cellY * 4.5);
      ctx.fillText('汉 界', padX + cellX * 6, padY + cellY * 4.5);
    }

    // Highlight last move
    if (state.lastMove) {
      const { from, to } = state.lastMove;
      ctx.strokeStyle = '#f5ce54';
      ctx.lineWidth = compact ? 1.5 : 3;
      const rBox = Math.max(4, cellX * 0.44);
      for (const [mr, mc] of [from, to]) {
        ctx.strokeRect(padX + mc * cellX - rBox, padY + mr * cellY - rBox, rBox * 2, rBox * 2);
      }
    }

    // Pieces
    const rad = Math.max(4, Math.min(cellX, cellY) * 0.44);
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 9; c++) {
        const p = state.board[r]?.[c];
        if (!p) continue;
        const red = p === p.toUpperCase();
        const x = padX + c * cellX;
        const y = padY + r * cellY;

        // Shadow & token disc
        ctx.fillStyle = '#243628';
        ctx.beginPath();
        ctx.arc(x, y + (compact ? 1 : 2), rad + (compact ? 0.5 : 1.2), 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = red ? '#fdf1db' : '#e8f1fb';
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = red ? '#c9473d' : '#2f65a3';
        ctx.lineWidth = compact ? 1 : 2;
        ctx.beginPath();
        ctx.arc(x, y, rad - (compact ? 0.8 : 2.5), 0, Math.PI * 2);
        ctx.stroke();

        if (!compact) {
          ctx.fillStyle = red ? '#b83228' : '#23528a';
          ctx.font = 'bold 17px "Songti SC", "SimSun", serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(PIECE_CN[p] ?? p, x, y + 1);
        }
      }
    }

    // Referee alert strip on board when repetition / perpetual-check warning is active
    if (!compact && state.ruleWarning) {
      const barH = 22;
      ctx.fillStyle = 'rgba(184, 50, 40, 0.92)';
      ctx.fillRect(0, 0, width, barH);
      ctx.fillStyle = '#fff9e6';
      ctx.font = 'bold 11px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = state.ruleWarning.length > 34 ? `${state.ruleWarning.slice(0, 33)}…` : state.ruleWarning;
      ctx.fillText(label, width / 2, barH / 2 + 0.5);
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
