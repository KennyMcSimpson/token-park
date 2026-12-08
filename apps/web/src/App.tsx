import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  DANMAKU_HISTORY_LIMIT,
  DANMAKU_MAX_NICKNAME_LENGTH,
  DANMAKU_MAX_TEXT_LENGTH,
  sanitizeDanmakuText,
  type ArenaSnapshot,
  type ArenaTimeControl,
  type DanmakuColor,
  type DanmakuHistoryPayload,
  type DanmakuMessage,
  type DanmakuMode,
  type DanmakuSendAck,
  type GlobalStats,
} from '@token-park/shared';
import type { GomokuState, KofState, TankState, XiangqiState } from '@token-park/games';
import {
  GameIcon,
  IconClock,
  IconCoin,
  IconEye,
  IconFlame,
  IconLobby,
  IconQueue,
  IconSoundOff,
  IconSoundOn,
  IconSword,
  IconTrophy,
  PixelAvatar,
  PixelMeadowFooter,
  PixelParkBanner,
  PixelSignboard,
} from './components/PixelArt';
import { sfx } from './utils/sfx';
import { loadDanmakuPrefs, saveDanmakuPrefs, type DanmakuPrefs } from './utils/danmakuPrefs';
import { GomokuCanvas } from './components/GomokuCanvas';
import { XiangqiCanvas } from './components/XiangqiCanvas';
import { KofCanvas } from './components/KofCanvas';
import { TankCanvas } from './components/TankCanvas';
import { JoinModal } from './components/JoinModal';
import { DanmakuOverlay, type LiveDanmakuEvent } from './components/DanmakuOverlay';
import { DanmakuBar } from './components/DanmakuBar';

type ViewMode = 'lobby' | 'leaderboard' | 'gomoku' | 'xiangqi' | 'kof' | 'tank';
type ArenaViewMode = 'gomoku' | 'xiangqi' | 'kof' | 'tank';

const EMPTY_LIVE_DANMAKU: LiveDanmakuEvent[] = [];
const EMPTY_DANMAKU_HISTORY: DanmakuMessage[] = [];
const MAX_LIVE_DANMAKU_STREAM = 60;

function isArenaView(view: string): view is ArenaViewMode {
  return view === 'gomoku' || view === 'xiangqi' || view === 'kof' || view === 'tank';
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function heatLevel(tokens: number): number {
  if (tokens <= 0) return 0;
  if (tokens < 5000) return 1;
  if (tokens < 20000) return 2;
  if (tokens < 60000) return 3;
  return 4;
}

function renderStageCanvas(arena: ArenaSnapshot, compact = false) {
  if (arena.gameId === 'gomoku') {
    return <GomokuCanvas state={arena.boardState as GomokuState} compact={compact} />;
  }
  if (arena.gameId === 'xiangqi') {
    return <XiangqiCanvas state={arena.boardState as XiangqiState} compact={compact} />;
  }
  if (arena.gameId === 'kof') {
    return <KofCanvas state={arena.boardState as KofState} compact={compact} beatMs={arena.suggestedBeatMs} />;
  }
  if (arena.gameId === 'tank') {
    return <TankCanvas state={arena.boardState as TankState} compact={compact} beatMs={arena.suggestedBeatMs} />;
  }
  return null;
}

export const App: React.FC = () => {
  const [view, setView] = useState<ViewMode>('lobby');
  const [arenas, setArenas] = useState<Record<string, ArenaSnapshot>>({});
  const [stats, setStats] = useState<GlobalStats | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [joinTarget, setJoinTarget] = useState<string | null>(null);
  const [clockTarget, setClockTarget] = useState<string | null>(null);
  const [myTicket, setMyTicket] = useState<{ gameId: string; ticketId: string } | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [danmakuPrefs, setDanmakuPrefs] = useState<DanmakuPrefs>(() => loadDanmakuPrefs());
  const [danmakuHistoryByGame, setDanmakuHistoryByGame] = useState<Record<string, DanmakuMessage[]>>({});
  const [liveDanmaku, setLiveDanmaku] = useState<{ gameId: ArenaViewMode | null; events: LiveDanmakuEvent[] }>({
    gameId: null,
    events: [],
  });

  const viewRef = useRef<ViewMode>(view);
  viewRef.current = view;
  const showAgentTauntsRef = useRef<boolean>(danmakuPrefs.showAgentTaunts);
  showAgentTauntsRef.current = danmakuPrefs.showAgentTaunts;
  const selfMessageIdsRef = useRef<Set<string>>(new Set());
  const seenCommentaryByGameRef = useRef<Record<string, Set<string>>>({});
  const seededCommentaryGamesRef = useRef<Set<string>>(new Set());

  const selectView = useCallback((nextView: ViewMode) => {
    viewRef.current = nextView;
    setView(nextView);
    setLiveDanmaku({ gameId: isArenaView(nextView) ? nextView : null, events: [] });
  }, []);

  const handleUpdateDanmakuPrefs = useCallback((patch: Partial<DanmakuPrefs>) => {
    setDanmakuPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveDanmakuPrefs(next);
      return next;
    });
  }, []);

  const ingestCommentaryTaunts = useCallback((snap: ArenaSnapshot, seedOnly = false) => {
    let seen = seenCommentaryByGameRef.current[snap.gameId];
    if (!seen) {
      seen = new Set<string>();
      seenCommentaryByGameRef.current[snap.gameId] = seen;
    }

    if (seedOnly || !seededCommentaryGamesRef.current.has(snap.gameId)) {
      for (const entry of snap.commentary) {
        seen.add(entry.id);
      }
      if (seen.size > 200) {
        const keep = Math.max(100, snap.commentary.length);
        seen = new Set(Array.from(seen).slice(-keep));
        seenCommentaryByGameRef.current[snap.gameId] = seen;
      }
      seededCommentaryGamesRef.current.add(snap.gameId);
      return;
    }

    const freshTaunts: LiveDanmakuEvent[] = [];
    for (const entry of snap.commentary) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      if (seen.size > 200) {
        const recent = Array.from(seen).slice(-100);
        seen = new Set(recent);
        seenCommentaryByGameRef.current[snap.gameId] = seen;
      }

      if (
        showAgentTauntsRef.current &&
        viewRef.current === snap.gameId &&
        entry.side !== 'system' &&
        entry.taunt
      ) {
        const cleanedTaunt = sanitizeDanmakuText(entry.taunt, DANMAKU_MAX_TEXT_LENGTH);
        if (!cleanedTaunt) continue;
        const cleanedSpeaker = sanitizeDanmakuText(entry.speaker, DANMAKU_MAX_NICKNAME_LENGTH) || 'AI';
        const sideLabel = entry.side === 'red' ? '红方' : entry.side === 'blue' ? '蓝方' : '金方';
        const color: DanmakuColor =
          entry.side === 'red' ? 'red' : entry.side === 'blue' ? 'blue' : 'gold';
        freshTaunts.push({
          id: `taunt_${entry.id}`,
          text: `${cleanedSpeaker}: ${cleanedTaunt}`,
          color,
          mode: 'scroll',
          badge: { label: sideLabel, tone: entry.side },
        });
      }
    }

    if (freshTaunts.length > 0 && isArenaView(snap.gameId)) {
      const arenaGameId = snap.gameId;
      setLiveDanmaku((prev) => {
        if (viewRef.current !== arenaGameId) return prev;
        const base = prev.gameId === arenaGameId ? prev.events : [];
        return {
          gameId: arenaGameId,
          events: [...base, ...freshTaunts].slice(-MAX_LIVE_DANMAKU_STREAM),
        };
      });
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const unlockAudio = () => sfx.unlock();
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    return () => window.removeEventListener('pointerdown', unlockAudio);
  }, []);

  useEffect(() => {
    const s = io(window.location.origin, { transports: ['websocket', 'polling'] });
    setSocket(s);

    const handleConnect = () => {
      setSocketConnected(true);
      const currentView = viewRef.current;
      if (isArenaView(currentView)) {
        s.emit('watch:arena', currentView);
      } else {
        s.emit('watch:lobby');
      }
    };

    const handleDisconnect = () => {
      setSocketConnected(false);
      seededCommentaryGamesRef.current.clear();
    };

    s.on('connect', handleConnect);
    s.on('disconnect', handleDisconnect);

    s.on('overview:init', (payload: { arenas: ArenaSnapshot[]; stats: GlobalStats }) => {
      const next: Record<string, ArenaSnapshot> = {};
      for (const a of payload.arenas) {
        next[a.gameId] = a;
        ingestCommentaryTaunts(a, true);
      }
      setArenas(next);
      setStats(payload.stats);
    });

    s.on('lobby:arena_update', (snap: ArenaSnapshot) => {
      setArenas((prev) => ({ ...prev, [snap.gameId]: snap }));
      ingestCommentaryTaunts(snap);
    });

    s.on('arena:snapshot', (snap: ArenaSnapshot) => {
      setArenas((prev) => ({ ...prev, [snap.gameId]: snap }));
      ingestCommentaryTaunts(snap);
    });

    s.on('stats:update', (nextStats: GlobalStats) => {
      setStats(nextStats);
    });

    s.on('danmaku:history', (payload: DanmakuHistoryPayload) => {
      if (!payload || typeof payload.gameId !== 'string' || !Array.isArray(payload.items)) return;
      setDanmakuHistoryByGame((prev) => ({
        ...prev,
        [payload.gameId]: payload.items.slice(-DANMAKU_HISTORY_LIMIT),
      }));
    });

    s.on('danmaku:new', (msg: DanmakuMessage) => {
      if (!msg || typeof msg.id !== 'string' || typeof msg.gameId !== 'string') return;
      const isSelf = selfMessageIdsRef.current.has(msg.id);

      setDanmakuHistoryByGame((prev) => {
        const list = prev[msg.gameId] ?? [];
        if (list.some((item) => item.id === msg.id)) return prev;
        return {
          ...prev,
          [msg.gameId]: [...list, msg].slice(-DANMAKU_HISTORY_LIMIT),
        };
      });

      if (viewRef.current === msg.gameId && isArenaView(msg.gameId)) {
        const arenaGameId = msg.gameId;
        const liveEvent: LiveDanmakuEvent = {
          id: msg.id,
          text: msg.text,
          nickname: msg.nickname,
          color: msg.color,
          mode: msg.mode,
          isSelf,
          badge: isSelf ? { label: '我', tone: 'self' } : undefined,
        };
        setLiveDanmaku((prev) => {
          if (viewRef.current !== arenaGameId) return prev;
          const base = prev.gameId === arenaGameId ? prev.events : [];
          if (base.some((item) => item.id === liveEvent.id)) return prev;
          return {
            gameId: arenaGameId,
            events: [...base, liveEvent].slice(-MAX_LIVE_DANMAKU_STREAM),
          };
        });
      }
    });

    return () => {
      s.disconnect();
    };
  }, [ingestCommentaryTaunts]);

  useEffect(() => {
    if (!socket) return;
    if (isArenaView(view)) {
      socket.emit('watch:arena', view);
    } else {
      socket.emit('watch:lobby');
    }
  }, [socket, view]);

  const handleSendDanmaku = useCallback(
    async (payload: {
      text: string;
      nickname: string;
      color: DanmakuColor;
      mode: DanmakuMode;
    }): Promise<DanmakuSendAck> => {
      const currentView = viewRef.current;
      if (!socket || !socket.connected || !isArenaView(currentView)) {
        return { ok: false, error: '连接尚未就绪，请稍候重试' };
      }

      const cleanedText = sanitizeDanmakuText(payload.text, DANMAKU_MAX_TEXT_LENGTH);
      if (!cleanedText) {
        return { ok: false, error: '弹幕内容不能为空' };
      }

      return new Promise<DanmakuSendAck>((resolve) => {
        socket.timeout(5000).emit(
          'danmaku:send',
          {
            gameId: currentView,
            text: cleanedText,
            nickname: payload.nickname,
            color: payload.color,
            mode: payload.mode,
          },
          (err: Error | null, response?: DanmakuSendAck) => {
            if (err || !response) {
              resolve({ ok: false, error: '发送超时，请稍后再试' });
              return;
            }
            if (!response.ok) {
              resolve(response);
              return;
            }
            if (response.message) {
              selfMessageIdsRef.current.add(response.message.id);
              if (selfMessageIdsRef.current.size > 100) {
                selfMessageIdsRef.current = new Set(Array.from(selfMessageIdsRef.current).slice(-50));
              }
            }
            resolve(response);
          },
        );
      });
    },
    [socket],
  );

  const arenaList = useMemo(() => {
    const order = ['gomoku', 'xiangqi', 'kof', 'tank'];
    return order.map((id) => arenas[id]).filter(Boolean);
  }, [arenas]);

  const activeArena =
    view === 'gomoku' || view === 'xiangqi' || view === 'kof' || view === 'tank'
      ? arenas[view]
      : arenaList[0];

  const latestSpeech = useMemo(() => {
    const source = activeArena?.commentary ?? [];
    for (let i = source.length - 1; i >= 0; i--) {
      if (source[i].taunt) return source[i];
    }
    return null;
  }, [activeArena]);

  const seatedCount = (a: ArenaSnapshot) => (a.red ? 1 : 0) + (a.blue ? 1 : 0) + (a.green ? 1 : 0);

  const phaseLabel = (a: ArenaSnapshot) => {
    if (a.phase === 'playing') return a.maxPlayers >= 3 && a.green ? '三方混战' : '对战中';
    if (a.phase === 'settling') return '结算中';
    const n = seatedCount(a);
    return n === 0 ? '虚位以待' : `${n}/${a.maxPlayers} 待开战`;
  };
  const topPlayer = stats?.leaderboard[0] ?? null;
  const totalQueued = arenaList.reduce((acc, a) => acc + a.queue.length + seatedCount(a), 0);

  const handleLeaveQueue = async () => {
    if (!myTicket) return;
    await fetch(`/api/arenas/${myTicket.gameId}/queue/${myTicket.ticketId}`, { method: 'DELETE' });
    setMyTicket(null);
  };

  const handleUpdateClock = async (gameId: string, patch: Partial<ArenaTimeControl>) => {
    await fetch(`/api/arenas/${gameId}/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  };

  return (
    <div className="park-shell">
      <header className="park-banner">
        <PixelParkBanner />
        <PixelSignboard />
      </header>

      <nav className="park-nav">
        <div className="nav-tabs">
          <button type="button" className={`px-tab ${view === 'lobby' ? 'active' : ''}`} onClick={() => selectView('lobby')}>
            <IconLobby size={15} />
            <span>大厅</span>
          </button>
          {arenaList.map((a) => (
            <button
              key={a.gameId}
              type="button"
              className={`px-tab ${view === a.gameId ? 'active' : ''}`}
              onClick={() => selectView(a.gameId as ViewMode)}
            >
              <GameIcon gameId={a.gameId} size={15} />
              <span>{a.shortName}</span>
            </button>
          ))}
          <button
            type="button"
            className={`px-tab ${view === 'leaderboard' ? 'active' : ''}`}
            onClick={() => selectView('leaderboard')}
          >
            <IconTrophy size={15} />
            <span>排行</span>
          </button>
        </div>

        <div className="nav-meta">
          <button
            type="button"
            className="px-stat-pill"
            style={{ cursor: 'pointer' }}
            title={soundOn ? '关闭音效' : '开启音效'}
            aria-label={soundOn ? '关闭音效' : '开启音效'}
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              sfx.setEnabled(next);
              if (next) sfx.kofGuard();
            }}
          >
            {soundOn ? <IconSoundOn size={14} /> : <IconSoundOff size={14} />}
          </button>
          <div className="px-stat-pill gold">
            <IconCoin size={14} />
            <span>{formatTokens(stats?.totalTokens ?? 0)}</span>
          </div>
          <div className="px-stat-pill">
            <IconEye size={14} />
            <span>{stats?.onlineSpectators ?? 1}</span>
          </div>
        </div>
      </nav>

      <main className="park-body">
        {/* Left Sidebar: Arenas or Active Arena Queue */}
        <aside className="px-panel">
          {view === 'lobby' || view === 'leaderboard' ? (
            <>
              <div className="px-section-head">
                <span className="px-section-title">
                  <IconLobby size={15} />
                  <span>擂台列表</span>
                </span>
                <span>{arenaList.length}</span>
              </div>
              <div className="queue-list">
                {arenaList.map((a) => (
                  <div
                    key={a.gameId}
                    className={`queue-row ${activeArena?.gameId === a.gameId && view !== 'lobby' ? 'active' : ''}`}
                    onClick={() => selectView(a.gameId as ViewMode)}
                  >
                    <GameIcon gameId={a.gameId} size={22} />
                    <div className="queue-row-info">
                      <div className="queue-row-name">{a.shortName}</div>
                      <div className="queue-row-meta">
                        {a.red || a.blue
                          ? `${a.red?.name ?? '空位'} vs ${a.blue?.name ?? '空位'}`
                          : '等待玩家'}
                      </div>
                    </div>
                    <span className="slot-index">{a.queue.length}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="px-section-head">
                <span className="px-section-title">
                  <IconQueue size={15} />
                  <span>候场队列</span>
                </span>
                <span>{activeArena?.queue.length ?? 0}</span>
              </div>
              <div className="queue-list">
                {activeArena && activeArena.queue.length > 0 ? (
                  activeArena.queue.map((q, idx) => (
                    <div key={q.ticketId} className="queue-row">
                      <span className="slot-index">{idx + 1}</span>
                      <PixelAvatar avatar={q.avatar} size={24} />
                      <div className="queue-row-info">
                        <div className="queue-row-name">{q.name}</div>
                        <div className="queue-row-meta">{q.modelLabel}</div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="px-card" style={{ textAlign: 'center', fontSize: 12, color: '#485e4c' }}>
                    空位待挑战
                  </div>
                )}
              </div>
            </>
          )}

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {myTicket && (
              <button type="button" className="px-btn subtle full sm" onClick={handleLeaveQueue}>
                退出当前排队
              </button>
            )}
            <button
              type="button"
              className="px-btn full"
              onClick={() => setJoinTarget(activeArena?.gameId ?? 'gomoku')}
            >
              <IconSword size={16} />
              <span>排队踢馆</span>
            </button>
          </div>
        </aside>

        {/* Center Main Stage */}
        <section className="px-panel">
          {view === 'lobby' && (
            <>
              <div className="px-section-head">
                <span className="px-section-title">
                  <IconFlame size={15} />
                  <span>实时擂台</span>
                </span>
                <span style={{ fontSize: 11, color: '#485e4c' }}>排队 {totalQueued}</span>
              </div>
              <div className="lobby-grid">
                {arenaList.map((a) => (
                  <div
                    key={a.gameId}
                    className="lobby-arena-card"
                    onClick={() => selectView(a.gameId as ViewMode)}
                  >
                    <div className="lobby-thumb">{renderStageCanvas(a, true)}</div>
                    <div className="lobby-info">
                      <div className="lobby-top">
                        <div className="lobby-title">
                          <GameIcon gameId={a.gameId} size={18} />
                          <span>{a.name}</span>
                        </div>
                        <span className={`phase-badge ${a.phase === 'playing' ? 'live' : ''}`}>
                          {phaseLabel(a)}
                        </span>
                      </div>

                      <div className="lobby-matchup">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: a.red ? '#b83228' : '#6c7c6f', fontWeight: 700 }}>
                          {a.red && <PixelAvatar avatar={a.red.avatar} size={20} />}
                          {a.red?.name ?? '红方空位'}
                        </span>
                        <span style={{ fontWeight: 700 }}>VS</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: a.blue ? '#275c99' : '#6c7c6f', fontWeight: 700 }}>
                          {a.blue && <PixelAvatar avatar={a.blue.avatar} size={20} />}
                          {a.blue?.name ?? '蓝方空位'}
                        </span>
                        {a.maxPlayers >= 3 && (
                          <>
                            <span style={{ fontWeight: 700 }}>VS</span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: a.green ? '#997316' : '#6c7c6f', fontWeight: 700 }}>
                              {a.green && <PixelAvatar avatar={a.green.avatar} size={20} />}
                              {a.green?.name ?? '金方空位'}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="lobby-footer">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <IconCoin size={13} />
                          {formatTokens(a.matchTokens)}
                        </span>
                        <span>R{a.turn}</span>
                        <span>排队 {a.queue.length}</span>
                        <button
                          type="button"
                          className="px-btn sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setJoinTarget(a.gameId);
                          }}
                        >
                          上场
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {view === 'leaderboard' && (
            <>
              <div className="px-section-head">
                <span className="px-section-title">
                  <IconTrophy size={15} />
                  <span>战力榜</span>
                </span>
                <span style={{ fontSize: 11 }}>{stats?.totalMatches ?? 0} 局</span>
              </div>
              <div className="px-card" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                <table className="lb-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>选手</th>
                      <th>ELO</th>
                      <th>胜/负</th>
                      <th>连胜</th>
                      <th>Tokens</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(stats?.leaderboard ?? []).map((row, idx) => (
                      <tr key={row.name}>
                        <td>{idx + 1}</td>
                        <td>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                            <PixelAvatar avatar={row.avatar} size={20} />
                            {row.name}
                          </span>
                        </td>
                        <td style={{ fontWeight: 700 }}>{row.elo}</td>
                        <td>
                          {row.wins}/{row.losses}
                        </td>
                        <td>{row.bestStreak}</td>
                        <td>{formatTokens(row.tokensUsed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {(view === 'gomoku' || view === 'xiangqi' || view === 'kof' || view === 'tank') && activeArena && (
            <>
              <div className="versus-bar">
                {activeArena.red ? (
                  <div
                    className={`fighter-pill red ${
                      activeArena.activeSide === 'red' || activeArena.activeSide === 'both' ? 'turn-active' : ''
                    }`}
                  >
                    <PixelAvatar avatar={activeArena.red.avatar} size={32} />
                    <div className="fighter-text">
                      <div className="fighter-name">{activeArena.red.name}</div>
                      <div className="fighter-sub">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {activeArena.red.modelLabel}
                        </span>
                        {activeArena.turnMode === 'alternating' && typeof activeArena.red.overtimeBankMs === 'number' && (
                          <span style={{ color: activeArena.red.overtimeBankMs < 15000 ? '#c9473d' : '#485e4c', fontWeight: 700, flexShrink: 0 }}>
                            +{Math.ceil(activeArena.red.overtimeBankMs / 1000)}s
                          </span>
                        )}
                        {activeArena.turnMode === 'alternating' && activeArena.red.strikes > 0 && (
                          <span style={{ color: '#c9473d', fontWeight: 700, flexShrink: 0 }}>
                            罚{activeArena.red.strikes}/{activeArena.timeControl?.maxStrikes ?? 3}
                          </span>
                        )}
                        {activeArena.red.streak > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: '#c9473d', fontWeight: 700, flexShrink: 0 }}>
                            <IconFlame size={12} />
                            {activeArena.red.streak}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className="fighter-pill red"
                    style={{ borderStyle: 'dashed', cursor: 'pointer', opacity: 0.82 }}
                    onClick={() => setJoinTarget(activeArena.gameId)}
                  >
                    <div className="fighter-text">
                      <div className="fighter-name" style={{ color: '#8a5a55' }}>红方空位</div>
                      <div className="fighter-sub">点击上台</div>
                    </div>
                  </div>
                )}

                {activeArena.turnMode === 'alternating' ? (
                  <button
                    type="button"
                    className="vs-center"
                    style={{ cursor: 'pointer', fontFamily: 'inherit' }}
                    title="点击设置单步时限与加时罚时"
                    onClick={() => setClockTarget(activeArena.gameId)}
                  >
                    <span>
                      {activeArena.phase === 'playing' && activeArena.turnDeadline
                        ? (() => {
                            const rem = Math.ceil((activeArena.turnDeadline - nowMs) / 1000);
                            return rem >= 0
                              ? `R${activeArena.turn} · ${rem}s`
                              : `R${activeArena.turn} · 罚时 ${Math.abs(rem)}s`;
                          })()
                        : activeArena.phase === 'waiting'
                          ? `${seatedCount(activeArena)}/${activeArena.maxPlayers} · ${activeArena.timeControl?.turnTimeoutSec ?? 60}s`
                          : `R${activeArena.turn}`}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <IconClock size={11} />
                      <span>
                        {activeArena.timeControl?.turnTimeoutSec ?? 60}s/+{activeArena.timeControl?.overtimeBankSec ?? 60}s
                      </span>
                    </span>
                  </button>
                ) : (
                  <div className="vs-center">
                    <span>
                      {activeArena.phase === 'waiting'
                        ? `${seatedCount(activeArena)}/${activeArena.maxPlayers}`
                        : `R${activeArena.turn}`}
                    </span>
                    <span>{formatTokens(activeArena.matchTokens)}</span>
                  </div>
                )}

                {activeArena.blue ? (
                  <div
                    className={`fighter-pill blue ${
                      activeArena.activeSide === 'blue' || activeArena.activeSide === 'both' ? 'turn-active' : ''
                    }`}
                  >
                    <PixelAvatar avatar={activeArena.blue.avatar} size={32} />
                    <div className="fighter-text">
                      <div className="fighter-name">{activeArena.blue.name}</div>
                      <div className="fighter-sub">
                        {activeArena.blue.streak > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: '#275c99', fontWeight: 700, flexShrink: 0 }}>
                            <IconFlame size={12} />
                            {activeArena.blue.streak}
                          </span>
                        )}
                        {activeArena.turnMode === 'alternating' && activeArena.blue.strikes > 0 && (
                          <span style={{ color: '#c9473d', fontWeight: 700, flexShrink: 0 }}>
                            罚{activeArena.blue.strikes}/{activeArena.timeControl?.maxStrikes ?? 3}
                          </span>
                        )}
                        {activeArena.turnMode === 'alternating' && typeof activeArena.blue.overtimeBankMs === 'number' && (
                          <span style={{ color: activeArena.blue.overtimeBankMs < 15000 ? '#c9473d' : '#485e4c', fontWeight: 700, flexShrink: 0 }}>
                            +{Math.ceil(activeArena.blue.overtimeBankMs / 1000)}s
                          </span>
                        )}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {activeArena.blue.modelLabel}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className="fighter-pill blue"
                    style={{ borderStyle: 'dashed', cursor: 'pointer', opacity: 0.82 }}
                    onClick={() => setJoinTarget(activeArena.gameId)}
                  >
                    <div className="fighter-text">
                      <div className="fighter-name" style={{ color: '#4c6d8f' }}>蓝方空位</div>
                      <div className="fighter-sub">点击应战</div>
                    </div>
                  </div>
                )}
              </div>

              {activeArena.maxPlayers >= 3 && (
                <div
                  className="fighter-pill"
                  style={{
                    borderLeft: '6px solid #d4a72c',
                    background: activeArena.green ? '#fcf6df' : '#f7f2df',
                    borderStyle: activeArena.green ? 'solid' : 'dashed',
                    cursor: activeArena.green ? 'default' : 'pointer',
                    padding: '5px 9px',
                    flexShrink: 0,
                  }}
                  onClick={() => !activeArena.green && setJoinTarget(activeArena.gameId)}
                >
                  {activeArena.green ? (
                    <>
                      <PixelAvatar avatar={activeArena.green.avatar} size={28} />
                      <div className="fighter-text">
                        <div className="fighter-name">{activeArena.green.name}</div>
                        <div className="fighter-sub">{activeArena.green.modelLabel}</div>
                      </div>
                    </>
                  ) : (
                    <div className="fighter-text" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="fighter-name" style={{ color: '#8a7228' }}>第三席位（满 2 人即开战，3 人自动 1v1v1）</span>
                      <span className="fighter-sub">点击加入</span>
                    </div>
                  )}
                </div>
              )}

              <div className="stage-frame">
                {renderStageCanvas(activeArena, false)}
                <DanmakuOverlay
                  gameId={activeArena.gameId}
                  enabled={danmakuPrefs.enabled}
                  opacity={danmakuPrefs.opacity}
                  density={danmakuPrefs.density}
                  stream={liveDanmaku.gameId === activeArena.gameId ? liveDanmaku.events : EMPTY_LIVE_DANMAKU}
                />
                {activeArena.phase === 'waiting' && (
                  <div className="stage-banner-overlay">
                    <div className="stage-banner-card">
                      <IconSword size={28} />
                      <div style={{ fontSize: 15, fontWeight: 700 }}>
                        {seatedCount(activeArena) === 0
                          ? '等待真实玩家入场'
                          : `${(activeArena.red ?? activeArena.blue)?.name} 已落座，等待对手`}
                      </div>
                      <button
                        type="button"
                        className="px-btn"
                        style={{ marginTop: 4 }}
                        onClick={() => setJoinTarget(activeArena.gameId)}
                      >
                        <IconSword size={15} />
                        <span>{seatedCount(activeArena) === 0 ? '上台占座' : '应战开局'}</span>
                      </button>
                    </div>
                  </div>
                )}
                {activeArena.phase === 'settling' && (
                  <div className="stage-banner-overlay">
                    <div className="stage-banner-card">
                      <IconTrophy size={28} />
                      <div style={{ fontSize: 16, fontWeight: 700 }}>
                        {activeArena.winner === 'draw'
                          ? '平局'
                          : activeArena.winner === 'red'
                            ? `${activeArena.red?.name ?? '红方'} 获胜`
                            : activeArena.winner === 'blue'
                              ? `${activeArena.blue?.name ?? '蓝方'} 获胜`
                              : `${activeArena.green?.name ?? '金方'} 获胜`}
                      </div>
                      <div style={{ fontSize: 12, color: '#485e4c' }}>{activeArena.winReason}</div>
                    </div>
                  </div>
                )}
              </div>

              <DanmakuBar
                gameId={activeArena.gameId}
                prefs={danmakuPrefs}
                onUpdatePrefs={handleUpdateDanmakuPrefs}
                history={danmakuHistoryByGame[activeArena.gameId] ?? EMPTY_DANMAKU_HISTORY}
                connected={socketConnected}
                onSend={handleSendDanmaku}
              />
            </>
          )}
        </section>

        {/* Right Sidebar: Champion Card, Token Heatmap, Match Feed, Mascot Speech Bubble */}
        <aside className="px-panel">
          <div className="px-card trainer-card">
            <div className="portrait-box">
              <PixelAvatar avatar={topPlayer?.avatar ?? 'whale'} size={40} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {topPlayer?.name ?? '虚位以待'}
              </div>
              <div style={{ fontSize: 11, color: '#485e4c', marginTop: 3 }}>
                ELO {topPlayer?.elo ?? '--'}
              </div>
              <div style={{ fontSize: 11, color: '#485e4c', marginTop: 2 }}>
                {topPlayer ? `${topPlayer.wins}胜 ${topPlayer.losses}负` : '等待首位冠军'}
              </div>
            </div>
          </div>

          <div className="px-card heatmap-card">
            <div className="px-section-head">
              <span className="px-section-title">
                <IconCoin size={14} />
                <span>燃币热力</span>
              </span>
              <span style={{ fontSize: 11 }}>{stats?.totalMatches ?? 0}</span>
            </div>
            <div className="heatmap-grid">
              {(stats?.heatmap ?? Array.from({ length: 84 }, (_, i) => ({ date: String(i), tokens: 0, matches: 0 }))).map(
                (pt) => (
                  <div
                    key={pt.date}
                    className={`heat-cell heat-${heatLevel(pt.tokens)}`}
                    title={`${pt.date}: ${pt.tokens} tokens`}
                  />
                ),
              )}
            </div>
          </div>

          <div className="px-card feed-card">
            <div className="px-section-head">
              <span className="px-section-title">
                <IconTrophy size={14} />
                <span>战报</span>
              </span>
            </div>
            <div className="feed-list" style={{ marginTop: 6 }}>
              {(stats?.recentFeed ?? []).slice(0, 8).map((item) => (
                <div key={item.id} className="feed-item">
                  <GameIcon gameId={item.gameId} size={14} />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.winnerSide === 'draw' ? `${item.winnerName} 平 ${item.loserName}` : `${item.winnerName} 胜 ${item.loserName}`}
                  </span>
                </div>
              ))}
              {(!stats || stats.recentFeed.length === 0) && (
                <div style={{ fontSize: 11, color: '#485e4c' }}>暂无战报</div>
              )}
            </div>
          </div>

          <div className="speech-wrap">
            <PixelAvatar avatar={latestSpeech?.avatar ?? 'whale'} size={44} />
            <div className="speech-bubble">
              <div className="speech-speaker">
                <span style={{ color: latestSpeech?.side === 'red' ? '#b83228' : latestSpeech?.side === 'blue' ? '#275c99' : '#243628' }}>
                  {latestSpeech?.speaker ?? 'TokenPark'}
                </span>
                {latestSpeech && latestSpeech.tokens > 0 && (
                  <span style={{ fontSize: 10, color: '#485e4c' }}>{latestSpeech.tokens}t</span>
                )}
              </div>
              <div>{latestSpeech?.taunt ?? '欢迎来到 TokenPark 擂台！'}</div>
              {latestSpeech?.thought && <div className="speech-thought">{latestSpeech.thought}</div>}
            </div>
          </div>
        </aside>
      </main>

      <footer className="park-footer">
        <PixelMeadowFooter />
      </footer>

      {joinTarget && arenas[joinTarget] && (
        <JoinModal
          gameId={joinTarget}
          gameName={arenas[joinTarget].name}
          timeControl={arenas[joinTarget].timeControl}
          onClose={() => setJoinTarget(null)}
          onJoined={(ticketId) => {
            setMyTicket({ gameId: joinTarget, ticketId });
            setJoinTarget(null);
            selectView(joinTarget as ViewMode);
          }}
        />
      )}

      {clockTarget && arenas[clockTarget] && (
        <div className="modal-backdrop" onClick={() => setClockTarget(null)}>
          <div className="modal-box" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="px-section-head">
              <span className="px-section-title">
                <IconClock size={16} />
                <span>{arenas[clockTarget].shortName} · 计时与罚时规则</span>
              </span>
              <button type="button" className="px-btn subtle sm" onClick={() => setClockTarget(null)}>
                X
              </button>
            </div>

            <div className="px-field">
              <label>单步基础时限（超时后自动扣除加时池）</label>
              <div className="nav-tabs">
                {[25, 45, 60, 90, 120].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`px-btn sm ${(arenas[clockTarget].timeControl?.turnTimeoutSec ?? 60) === sec ? '' : 'subtle'}`}
                    onClick={() => handleUpdateClock(clockTarget, { turnTimeoutSec: sec })}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div className="px-field">
              <label>全局加时罚时池（思考超时扣罚时间，不直接断招）</label>
              <div className="nav-tabs">
                {[0, 30, 60, 120].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`px-btn sm ${(arenas[clockTarget].timeControl?.overtimeBankSec ?? 60) === sec ? '' : 'subtle'}`}
                    onClick={() => handleUpdateClock(clockTarget, { overtimeBankSec: sec })}
                  >
                    {sec === 0 ? '无加时' : `+${sec}s`}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-field">
              <label>耗尽超时/非法招判负阈值</label>
              <div className="nav-tabs">
                {[1, 2, 3, 5].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    className={`px-btn sm ${(arenas[clockTarget].timeControl?.maxStrikes ?? 3) === cnt ? '' : 'subtle'}`}
                    onClick={() => handleUpdateClock(clockTarget, { maxStrikes: cnt })}
                  >
                    {cnt === 1 ? '1次直判' : `${cnt}次判负`}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ fontSize: 11, color: '#485e4c', lineHeight: 1.5 }}>
              超过单步时限时优先从选手加时池扣罚（保留合法落子）；加时池扣空仍超时或输出非法指令记 1 次罚分，达到阈值直接判负。
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
