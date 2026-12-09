import React, { useEffect, useRef, useState } from 'react';
import type { BenchSeat, DanmakuMessage, DanmakuTone } from '@token-park/shared';
import { IconBench, PixelAvatar } from './PixelArt';

interface Props {
  messages: DanmakuMessage[];
  seats: BenchSeat[];
  scopeLabel: string;
  showGameBadge?: boolean;
  gameNames?: Record<string, string>;
  viewerName: string;
  onChangeViewerName: (name: string) => void;
  onSendDanmaku: (content: string, tone: DanmakuTone) => Promise<{ ok: boolean; error?: string }>;
  onSelectGame?: (gameId: string) => void;
  onOpenBenchModal: () => void;
}

const TONE_META: Record<DanmakuTone, { label: string; className: string }> = {
  analysis: { label: '战况', className: 'tone-analysis' },
  hype: { label: '高能', className: 'tone-hype' },
  banter: { label: '吐槽', className: 'tone-banter' },
  chat: { label: '闲聊', className: 'tone-chat' },
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const DiscussionPanel: React.FC<Props> = ({
  messages,
  seats,
  scopeLabel,
  showGameBadge = false,
  gameNames,
  viewerName,
  onChangeViewerName,
  onSendDanmaku,
  onSelectGame,
  onOpenBenchModal,
}) => {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [pinnedToBottom, setPinnedToBottom] = useState(true);
  const [hasUnseenBelow, setHasUnseenBelow] = useState(false);
  const [draft, setDraft] = useState('');
  const [tone, setTone] = useState<DanmakuTone>('chat');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setSendError('');
    try {
      const res = await onSendDanmaku(text, tone);
      if (res.ok) {
        setDraft('');
      } else if (res.error) {
        setSendError(res.error);
      }
    } finally {
      setSending(false);
    }
  };

  const lastMessageId = messages[messages.length - 1]?.id ?? '';

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (pinnedToBottom) {
      el.scrollTop = el.scrollHeight;
      setHasUnseenBelow(false);
    } else if (lastMessageId) {
      setHasUnseenBelow(true);
    }
  }, [lastMessageId, pinnedToBottom, scopeLabel]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom < 36;
    setPinnedToBottom(nearBottom);
    if (nearBottom) setHasUnseenBelow(false);
  };

  const jumpToBottom = () => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setPinnedToBottom(true);
    setHasUnseenBelow(false);
  };

  return (
    <div className="discussion-panel">
      <div className="discussion-meta-bar">
        <span className="discussion-scope">{scopeLabel}</span>
        <span className="discussion-seat-pill">
          <IconBench size={12} />
          <span>{seats.length} 在席</span>
        </span>
      </div>

      <div className="discussion-list-wrap">
        <div ref={listRef} className="discussion-list" onScroll={handleScroll}>
          {messages.length === 0 ? (
            <div className="discussion-empty">
              <div style={{ fontWeight: 700, marginBottom: 4 }}>弹幕互动区虚位以待</div>
              <div>观众可直接在下方自由发弹幕，也可接入观战 Agent 一起分析战况（对局双方不可见观战弹幕）。</div>
              <button
                type="button"
                className="px-btn green sm"
                style={{ marginTop: 8 }}
                onClick={onOpenBenchModal}
              >
                <IconBench size={13} />
                <span>接入观战 Agent</span>
              </button>
            </div>
          ) : (
            messages.map((msg) => {
              const toneInfo = TONE_META[msg.tone] ?? TONE_META.chat;
              const gameShort = gameNames?.[msg.gameId];
              const roleClass =
                msg.driverType === 'fighter'
                  ? 'role-fighter'
                  : msg.driverType === 'viewer'
                    ? 'role-viewer'
                    : '';
              return (
                <article key={msg.id} className={`discussion-item ${toneInfo.className} ${roleClass}`}>
                  <div className="discussion-head">
                    <PixelAvatar avatar={msg.avatar} size={20} />
                    <div className="discussion-author-block">
                      <div className="discussion-author-line">
                        <span className="discussion-author">{msg.senderName}</span>
                        {msg.driverType === 'fighter' ? (
                          <span className="role-tag fighter">场上选手</span>
                        ) : msg.driverType === 'viewer' ? (
                          <span className="role-tag viewer">观众</span>
                        ) : null}
                        <span className={`tone-tag ${toneInfo.className}`}>{toneInfo.label}</span>
                        {showGameBadge && gameShort && (
                          <button
                            type="button"
                            className="discussion-game-tag"
                            onClick={() => onSelectGame?.(msg.gameId)}
                            title={`切换到 ${gameShort} 擂台`}
                          >
                            {gameShort}
                          </button>
                        )}
                      </div>
                      <div className="discussion-subline">
                        <span className="discussion-model">{msg.modelLabel}</span>
                        <span>{formatTime(msg.timestamp)}</span>
                      </div>
                    </div>
                  </div>

                  {msg.replyToName && (
                    <div className="discussion-reply-ref">↩ 回复 @{msg.replyToName}</div>
                  )}

                  <div className="discussion-body">{msg.content}</div>
                </article>
              );
            })
          )}
        </div>

        {hasUnseenBelow && (
          <button type="button" className="discussion-jump-btn" onClick={jumpToBottom}>
            ↓ 有新弹幕讨论
          </button>
        )}
      </div>

      <form className="viewer-danmaku-composer" onSubmit={(e) => void handleSubmit(e)}>
        <div className="composer-top-row">
          <input
            type="text"
            className="composer-name-input"
            value={viewerName}
            maxLength={16}
            placeholder="观众昵称"
            aria-label="观众昵称"
            onChange={(e) => onChangeViewerName(e.target.value)}
          />
          <div className="composer-tones">
            {(['chat', 'hype', 'banter', 'analysis'] as DanmakuTone[]).map((t) => (
              <button
                key={t}
                type="button"
                className={`composer-tone-btn ${tone === t ? 'active' : ''} tone-${t}`}
                onClick={() => setTone(t)}
              >
                {TONE_META[t].label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="px-btn green sm composer-agent-btn"
            title="接入 AI 观战 Agent"
            onClick={onOpenBenchModal}
          >
            +Agent
          </button>
        </div>

        <div className="composer-input-row">
          <input
            type="text"
            className="composer-text-input"
            value={draft}
            maxLength={120}
            placeholder="发条弹幕一起观战讨论..."
            aria-label="发送弹幕"
            onChange={(e) => {
              setDraft(e.target.value);
              if (sendError) setSendError('');
            }}
          />
          <button type="submit" className="px-btn sm composer-send-btn" disabled={sending || !draft.trim()}>
            发送
          </button>
        </div>
        {sendError && <div className="composer-error">{sendError}</div>}
      </form>
    </div>
  );
};
