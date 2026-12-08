import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DANMAKU_COLORS,
  DANMAKU_COLOR_HEX,
  DANMAKU_DEFAULT_NICKNAME,
  DANMAKU_MAX_NICKNAME_LENGTH,
  DANMAKU_MAX_TEXT_LENGTH,
  isDanmakuColor,
  sanitizeDanmakuText,
  type DanmakuColor,
  type DanmakuMessage,
  type DanmakuMode,
  type DanmakuSendAck,
} from '@token-park/shared';
import {
  IconDanmakuHistory,
  IconDanmakuOff,
  IconDanmakuOn,
  IconDanmakuSettings,
} from './PixelArt';
import type { DanmakuDensity, DanmakuOpacity, DanmakuPrefs } from '../utils/danmakuPrefs';
import { sfx } from '../utils/sfx';

export interface DanmakuBarProps {
  gameId: string;
  prefs: DanmakuPrefs;
  onUpdatePrefs: (patch: Partial<DanmakuPrefs>) => void;
  history: DanmakuMessage[];
  connected: boolean;
  onSend: (payload: {
    text: string;
    nickname: string;
    color: DanmakuColor;
    mode: DanmakuMode;
  }) => Promise<DanmakuSendAck>;
}

type OpenPanel = 'settings' | 'history' | null;

const COLOR_LABELS: Record<DanmakuColor, string> = {
  white: '纯白',
  gold: '金黄',
  red: '烈红',
  blue: '天蓝',
  green: '草绿',
  purple: '电紫',
};

const MODE_OPTIONS: readonly { value: DanmakuMode; label: string }[] = [
  { value: 'scroll', label: '滚动' },
  { value: 'top', label: '顶部' },
  { value: 'bottom', label: '底部' },
];

const OPACITY_OPTIONS: readonly { value: DanmakuOpacity; label: string }[] = [
  { value: 0.45, label: '45%' },
  { value: 0.75, label: '75%' },
  { value: 1, label: '100%' },
];

const DENSITY_OPTIONS: readonly { value: DanmakuDensity; label: string }[] = [
  { value: 'compact', label: '精简' },
  { value: 'standard', label: '标准' },
  { value: 'full', label: '满屏' },
];

const QUICK_CHIPS: readonly string[] = ['666', '这波帅!', '翻盘了!', '稳住!'];
const DEFAULT_COOLDOWN_MS = 1500;
const FEEDBACK_DURATION_MS = 2800;

function limitCodePoints(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('') : value;
}

function formatTimeHHMM(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '--:--';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const DanmakuBar: React.FC<DanmakuBarProps> = React.memo(({
  gameId,
  prefs,
  onUpdatePrefs,
  history,
  connected,
  onSend,
}) => {
  const [draft, setDraft] = useState('');
  const [openPanel, setOpenPanel] = useState<OpenPanel>(null);
  const [sending, setSending] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);

  const barRef = useRef<HTMLDivElement | null>(null);
  const historyListRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<boolean>(true);
  const sendingRef = useRef<boolean>(false);
  const gameIdRef = useRef<string>(gameId);
  const cooldownUntilRef = useRef<number>(0);
  const cooldownIntervalRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const isComposingRef = useRef<boolean>(false);

  gameIdRef.current = gameId;

  const clearFeedback = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedback(null);
  }, []);

  const showFeedback = useCallback((message: string) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setFeedback(message);
    feedbackTimerRef.current = window.setTimeout(() => {
      feedbackTimerRef.current = null;
      if (mountedRef.current) {
        setFeedback(null);
      }
    }, FEEDBACK_DURATION_MS);
  }, []);

  const startCooldown = useCallback((durationMs: number) => {
    if (durationMs <= 0) return;
    const until = Date.now() + durationMs;
    if (until <= cooldownUntilRef.current) return;
    cooldownUntilRef.current = until;
    setCooldownSec(Math.ceil(durationMs / 1000));

    if (cooldownIntervalRef.current !== null) {
      window.clearInterval(cooldownIntervalRef.current);
    }
    cooldownIntervalRef.current = window.setInterval(() => {
      const remaining = cooldownUntilRef.current - Date.now();
      if (remaining <= 0) {
        if (cooldownIntervalRef.current !== null) {
          window.clearInterval(cooldownIntervalRef.current);
          cooldownIntervalRef.current = null;
        }
        cooldownUntilRef.current = 0;
        if (mountedRef.current) {
          setCooldownSec(0);
        }
        return;
      }
      if (mountedRef.current) {
        setCooldownSec(Math.ceil(remaining / 1000));
      }
    }, 200);
  }, []);

  // Track mount status and clean up all timers on unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      if (cooldownIntervalRef.current !== null) {
        window.clearInterval(cooldownIntervalRef.current);
        cooldownIntervalRef.current = null;
      }
    };
  }, []);

  // Close popovers and clear transient feedback when switching arena.
  useEffect(() => {
    setOpenPanel(null);
    clearFeedback();
    isComposingRef.current = false;
  }, [gameId, clearFeedback]);

  // Close open popover on outside click or Escape key.
  useEffect(() => {
    if (!openPanel) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (barRef.current && target && !barRef.current.contains(target)) {
        setOpenPanel(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenPanel(null);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openPanel]);

  // Keep history list scrolled to latest message when open.
  useEffect(() => {
    if (openPanel !== 'history') return;
    const listEl = historyListRef.current;
    if (listEl) {
      listEl.scrollTop = listEl.scrollHeight;
    }
  }, [openPanel, history.length]);

  const dispatchDanmaku = useCallback(
    async (rawText: string, clearDraftOnSuccess: boolean) => {
      if (!connected) {
        showFeedback('正在连接擂台，请稍后再试');
        return;
      }
      if (sendingRef.current) return;
      if (cooldownUntilRef.current > Date.now()) return;

      const cleaned = sanitizeDanmakuText(rawText, DANMAKU_MAX_TEXT_LENGTH);
      if (!cleaned) {
        showFeedback('请输入有效弹幕内容');
        return;
      }

      const cleanedNickname = sanitizeDanmakuText(prefs.nickname, DANMAKU_MAX_NICKNAME_LENGTH);
      const sentGameId = gameIdRef.current;

      sendingRef.current = true;
      setSending(true);
      clearFeedback();

      try {
        const res = await onSend({
          text: cleaned,
          nickname: cleanedNickname,
          color: prefs.color,
          mode: prefs.mode,
        });

        if (!mountedRef.current) return;

        if (res.ok) {
          if (clearDraftOnSuccess && gameIdRef.current === sentGameId) {
            setDraft('');
          }
          sfx.danmakuSend();
          startCooldown(DEFAULT_COOLDOWN_MS);
        } else {
          if (gameIdRef.current === sentGameId) {
            showFeedback(res.error || '发送失败');
          }
          if (typeof res.retryAfterMs === 'number' && res.retryAfterMs > 0) {
            startCooldown(res.retryAfterMs);
          }
        }
      } catch {
        if (mountedRef.current && gameIdRef.current === sentGameId) {
          showFeedback('发送失败，请稍后重试');
        }
      } finally {
        sendingRef.current = false;
        if (mountedRef.current) {
          setSending(false);
        }
      }
    },
    [
      clearFeedback,
      connected,
      onSend,
      prefs.color,
      prefs.mode,
      prefs.nickname,
      showFeedback,
      startCooldown,
    ],
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isComposingRef.current) return;
    void dispatchDanmaku(draft, true);
  };

  const handleQuickChip = (chipText: string) => {
    setOpenPanel(null);
    void dispatchDanmaku(chipText, false);
  };

  const draftLength = Array.from(draft).length;
  const canSend = connected && !sending && cooldownSec <= 0;

  return (
    <div ref={barRef} className="px-card danmaku-bar">
      <div className="danmaku-bar-row">
        <div className="danmaku-tools">
          <button
            type="button"
            className={`px-btn sm danmaku-toggle-btn ${prefs.enabled ? 'green' : 'subtle'}`}
            onClick={() => onUpdatePrefs({ enabled: !prefs.enabled })}
            title={prefs.enabled ? '关闭弹幕' : '开启弹幕'}
            aria-pressed={prefs.enabled}
          >
            {prefs.enabled ? <IconDanmakuOn size={15} /> : <IconDanmakuOff size={15} />}
            <span>{prefs.enabled ? '弹幕开' : '弹幕关'}</span>
          </button>

          <div className="danmaku-anchor">
            <button
              type="button"
              className={`px-btn sm subtle danmaku-ctrl-btn${openPanel === 'settings' ? ' active' : ''}`}
              onClick={() => setOpenPanel((cur) => (cur === 'settings' ? null : 'settings'))}
              title="弹幕样式与设置"
              aria-expanded={openPanel === 'settings'}
              aria-haspopup="dialog"
            >
              <IconDanmakuSettings size={15} />
              <span
                className="danmaku-swatch-dot"
                style={{
                  background: isDanmakuColor(prefs.color)
                    ? DANMAKU_COLOR_HEX[prefs.color]
                    : DANMAKU_COLOR_HEX.white,
                }}
              />
            </button>

            {openPanel === 'settings' && (
              <div className="px-card danmaku-popover" role="dialog" aria-label="弹幕设置">
                <div className="danmaku-popover-head">
                  <span>弹幕设置</span>
                  <span className="danmaku-popover-hint">ESC 关闭</span>
                </div>

                <div className="danmaku-popover-section">
                  <div className="danmaku-popover-label">颜色</div>
                  <div className="danmaku-color-grid">
                    {DANMAKU_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`danmaku-color-btn${prefs.color === color ? ' selected' : ''}`}
                        style={{ background: DANMAKU_COLOR_HEX[color] }}
                        aria-label={COLOR_LABELS[color]}
                        title={COLOR_LABELS[color]}
                        aria-pressed={prefs.color === color}
                        onClick={() => onUpdatePrefs({ color })}
                      />
                    ))}
                  </div>
                </div>

                <div className="danmaku-popover-section">
                  <div className="danmaku-popover-label">位置</div>
                  <div className="danmaku-seg-group">
                    {MODE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`danmaku-seg-btn${prefs.mode === opt.value ? ' active' : ''}`}
                        aria-pressed={prefs.mode === opt.value}
                        onClick={() => onUpdatePrefs({ mode: opt.value })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="danmaku-popover-section">
                  <div className="danmaku-popover-label">透明度</div>
                  <div className="danmaku-seg-group">
                    {OPACITY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`danmaku-seg-btn${prefs.opacity === opt.value ? ' active' : ''}`}
                        aria-pressed={prefs.opacity === opt.value}
                        onClick={() => onUpdatePrefs({ opacity: opt.value })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="danmaku-popover-section">
                  <div className="danmaku-popover-label">显示区域</div>
                  <div className="danmaku-seg-group">
                    {DENSITY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`danmaku-seg-btn${prefs.density === opt.value ? ' active' : ''}`}
                        aria-pressed={prefs.density === opt.value}
                        onClick={() => onUpdatePrefs({ density: opt.value })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="danmaku-popover-section">
                  <div className="danmaku-popover-label">AI 垃圾话弹幕</div>
                  <div className="danmaku-seg-group">
                    <button
                      type="button"
                      className={`danmaku-seg-btn${prefs.showAgentTaunts ? ' active' : ''}`}
                      aria-pressed={prefs.showAgentTaunts}
                      onClick={() => onUpdatePrefs({ showAgentTaunts: true })}
                    >
                      开启
                    </button>
                    <button
                      type="button"
                      className={`danmaku-seg-btn${!prefs.showAgentTaunts ? ' active' : ''}`}
                      aria-pressed={!prefs.showAgentTaunts}
                      onClick={() => onUpdatePrefs({ showAgentTaunts: false })}
                    >
                      关闭
                    </button>
                  </div>
                </div>

                <div className="danmaku-popover-section">
                  <div className="danmaku-popover-label">快捷弹幕</div>
                  <div className="danmaku-quick-grid">
                    {QUICK_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        className="danmaku-quick-chip"
                        disabled={!canSend}
                        onClick={() => handleQuickChip(chip)}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="danmaku-popover-section">
                  <div className="danmaku-popover-label">观战昵称</div>
                  <input
                    type="text"
                    className="px-input danmaku-nick-input"
                    maxLength={DANMAKU_MAX_NICKNAME_LENGTH * 2}
                    placeholder={DANMAKU_DEFAULT_NICKNAME}
                    value={prefs.nickname}
                    aria-label="观战昵称"
                    onChange={(e) =>
                      onUpdatePrefs({
                        nickname: limitCodePoints(e.target.value, DANMAKU_MAX_NICKNAME_LENGTH),
                      })
                    }
                    onBlur={() => {
                      const cleaned = sanitizeDanmakuText(
                        prefs.nickname,
                        DANMAKU_MAX_NICKNAME_LENGTH,
                      );
                      if (cleaned !== prefs.nickname) {
                        onUpdatePrefs({ nickname: cleaned });
                      }
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="danmaku-anchor">
            <button
              type="button"
              className={`px-btn sm subtle danmaku-ctrl-btn${openPanel === 'history' ? ' active' : ''}`}
              onClick={() => setOpenPanel((cur) => (cur === 'history' ? null : 'history'))}
              title="最近弹幕记录"
              aria-expanded={openPanel === 'history'}
              aria-haspopup="dialog"
            >
              <IconDanmakuHistory size={15} />
              {history.length > 0 && <span className="danmaku-count-badge">{history.length}</span>}
            </button>

            {openPanel === 'history' && (
              <div
                className="px-card danmaku-popover danmaku-history-popover"
                role="dialog"
                aria-label="最近弹幕"
              >
                <div className="danmaku-popover-head">
                  <span>最近弹幕 ({history.length})</span>
                </div>
                <div ref={historyListRef} className="danmaku-history-list">
                  {history.length === 0 ? (
                    <div className="danmaku-history-empty">暂无观众弹幕，抢个沙发吧</div>
                  ) : (
                    history.map((item) => (
                      <div key={item.id} className="danmaku-history-row">
                        <span
                          className="danmaku-history-dot"
                          style={{
                            background: isDanmakuColor(item.color)
                              ? DANMAKU_COLOR_HEX[item.color]
                              : DANMAKU_COLOR_HEX.white,
                          }}
                        />
                        <span className="danmaku-history-time">
                          {formatTimeHHMM(item.timestamp)}
                        </span>
                        <span className="danmaku-history-nick">
                          {item.nickname || DANMAKU_DEFAULT_NICKNAME}:
                        </span>
                        <span className="danmaku-history-text">{item.text}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <form className="danmaku-form" onSubmit={handleSubmit}>
          <div className="danmaku-input-wrap">
            <input
              className="px-input danmaku-input"
              type="text"
              value={draft}
              onChange={(e) => setDraft(limitCodePoints(e.target.value, DANMAKU_MAX_TEXT_LENGTH))}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                setDraft(limitCodePoints(e.currentTarget.value, DANMAKU_MAX_TEXT_LENGTH));
              }}
              onBlur={() => {
                isComposingRef.current = false;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.nativeEvent.isComposing || isComposingRef.current)) {
                  e.preventDefault();
                }
              }}
              maxLength={DANMAKU_MAX_TEXT_LENGTH * 2}
              disabled={!connected}
              placeholder={connected ? '发一条弹幕吐槽战局... (Enter 发射)' : '正在连接擂台...'}
              aria-label="弹幕内容"
            />
            {draft.length > 0 && (
              <span className="danmaku-char-count">
                {draftLength}/{DANMAKU_MAX_TEXT_LENGTH}
              </span>
            )}
          </div>
          <button
            type="submit"
            className="px-btn sm danmaku-send-btn"
            disabled={!canSend || !draft.trim()}
          >
            {cooldownSec > 0 ? `${cooldownSec}s` : '发射'}
          </button>
        </form>
      </div>

      {feedback && (
        <div className="danmaku-feedback error" role="status">
          {feedback}
        </div>
      )}
    </div>
  );
});
