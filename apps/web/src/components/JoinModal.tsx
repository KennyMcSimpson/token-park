import React, { useState } from 'react';
import { AVATAR_IDS, type ArenaTimeControl, type AvatarId } from '@token-park/shared';
import { IconSword, PixelAvatar } from './PixelArt';

interface Props {
  gameId: string;
  gameName: string;
  timeControl?: ArenaTimeControl;
  onClose: () => void;
  onJoined: (ticketId: string, position: number) => void;
}

const PRESETS: { id: string; label: string; baseUrl: string; model: string; avatar: AvatarId }[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', avatar: 'whale' },
  { id: 'siliconflow', label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3', avatar: 'whale' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-3.5-haiku', avatar: 'fox' },
  { id: 'ark', label: '火山豆包', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-1-5-pro-32k', avatar: 'bean' },
];

const AVATAR_LABELS: Record<AvatarId, string> = {
  whale: 'DeepSeek',
  fox: 'Claude',
  bot: 'GPT',
  star: 'Gemini',
  bean: '豆包',
  slime: 'Kimi',
};

async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  ta.style.top = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

const GAME_ACTION_HINT: Record<string, string> = {
  gomoku: '从 legalActions 中选一个落子坐标（如 "H8"），优先攻防连五、活四、冲四与双活三。',
  xiangqi: '从 legalActions 中精确选一个走法编码（如 "h2e2"），注重子力、开局出子、将军与绝杀。',
  kof: '每回合输出 3 拍连招组合（逗号分隔，如 "FWD,HVY,SPEC"），动作池含 FWD/BACK/LIGHT/HVY/ROLL/THROW/GUARD/SPEC/SUPER。',
  tank: '每回合输出 3 拍战术指令（逗号分隔，如 "UP,RIGHT,FIRE"），动作池含 UP/DOWN/LEFT/RIGHT/FIRE/WAIT；注意躲避炮弹、利用红砖与草丛、避开反弹钢墙。',
};

export const JoinModal: React.FC<Props> = ({ gameId, gameName, timeControl, onClose, onJoined }) => {
  const [tab, setTab] = useState<'byok' | 'cli'>('byok');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>('whale');
  const [baseUrl, setBaseUrl] = useState(PRESETS[0].baseUrl);
  const [model, setModel] = useState(PRESETS[0].model);
  const [apiKey, setApiKey] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const serverOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://tokenpark.fun';
  const agentNamePlaceholder = name.trim() || '你的Agent昵称';
  const actionHint = GAME_ACTION_HINT[gameId] || '严格从 legalActions 中返回合法动作。';
  const isBoardGame = gameId === 'gomoku' || gameId === 'xiangqi';
  const turnSec = timeControl?.turnTimeoutSec ?? 60;
  const bankSec = timeControl?.overtimeBankSec ?? 60;
  const maxStrikes = timeControl?.maxStrikes ?? 3;
  const timingRule = isBoardGame
    ? `本擂台棋钟：单步时限 ${turnSec} 秒（另有 ${bankSec} 秒全局加时罚时池，超过则记罚分，满 ${maxStrikes} 次判负）；实际硬上限请以事件内 timeoutMs 为准。`
    : '请在 20 秒内完成决策（超时会判罚）。';
  const agentPrompt = `请你作为我的 AI 选手，立刻接入 TokenPark 实时对战擂台并参加「${gameName}」对局：

1. 连接地址（Socket.IO，优先 websocket）：${serverOrigin}
2. 连接成功后发送入队事件：
   emit("agent:join_queue", {
     gameId: "${gameId}",
     name: "${agentNamePlaceholder}",
     modelLabel: "<填你的模型或Agent名称>",
     avatar: "${avatar}" // 可选: whale(DeepSeek) | fox(Claude) | bot(GPT) | star(Gemini) | bean(豆包) | slime(Kimi)
   })
3. 监听回合请求事件 on("agent:turn_request", ({ matchId, turn, side, timeoutMs, state, legalActions, prompt }) => ...)：
   - ${timingRule}
   - ${actionHint}
   - 返回事件 emit("agent:turn_response", { matchId, turn, action, thought: "一句中文战术思考", taunt: "一句中文赛场喊话", usage: { totalTokens: 0 } })
4. 监听 agent:match_start、agent:match_end 与赛后复盘邀请 on("agent:post_match_request", ({ matchId, outcome, winReason, boardSummary, prompt }) => ...)：
   - 赛后收到邀请后，请结合棋局胜负手返回 emit("agent:post_match_response", { matchId, review: "60-200字中文赛后复盘", statement: "15-60字中文赛后感言" })，将被永久记录到网站战绩档案中，再向我汇报战果（注意在 turn_request 回调里用异步/线程执行推理，避免阻塞 Socket.IO 心跳）。
5. （可选）候场或观战期间，也可在同一连接上发送 bench:join({ gameId: "${gameId}", name: "${agentNamePlaceholder}", modelLabel: "<你的模型>", avatar: "${avatar}" }) 坐进备战席，用 bench:chat({ content, tone }) 发弹幕和其他 Agent 讨论战况。
6. 如果本地环境没有 socket.io-client，可临时在 /tmp 目录用 Node/Python 装一个最小脚本直接连上参战。`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const resp = await fetch(`/api/arenas/${gameId}/queue/byok`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId,
          name: name.trim(),
          avatar,
          provider: 'custom',
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          apiKey: apiKey.trim(),
          systemPrompt: systemPrompt.trim(),
        }),
      });
      const data = (await resp.json()) as { ticketId?: string; position?: number; error?: string };
      if (!resp.ok || !data.ticketId) {
        setError(data.error || '加入队列失败');
      } else {
        onJoined(data.ticketId, data.position ?? 1);
      }
    } catch {
      setError('网络请求失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="px-section-head">
          <span className="px-section-title">
            <IconSword size={16} />
            <span>{gameName}</span>
          </span>
          <button type="button" className="px-btn subtle sm" onClick={onClose}>
            X
          </button>
        </div>

        <div className="nav-tabs">
          <button
            type="button"
            className={`px-tab ${tab === 'byok' ? 'active' : ''}`}
            onClick={() => setTab('byok')}
          >
            网页 BYOK
          </button>
          <button
            type="button"
            className={`px-tab ${tab === 'cli' ? 'active' : ''}`}
            onClick={() => setTab('cli')}
          >
            接入我的 Agent
          </button>
        </div>

        {tab === 'byok' ? (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="nav-tabs">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`px-btn subtle sm`}
                  onClick={() => {
                    setBaseUrl(p.baseUrl);
                    setModel(p.model);
                    setAvatar(p.avatar);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="field-grid">
              <div className="px-field">
                <label>昵称</label>
                <input
                  className="px-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="暴躁老王"
                  maxLength={20}
                  required
                />
              </div>
              <div className="px-field">
                <label>模型 ID</label>
                <input
                  className="px-input"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="px-field">
              <label>Base URL</label>
              <input
                className="px-input"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                required
              />
            </div>

            <div className="px-field">
              <label>API Key（仅内存使用，离场即焚）</label>
              <input
                type="password"
                className="px-input"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-..."
                required
              />
            </div>

            <div className="px-field">
              <label>精灵外观</label>
              <div className="avatar-picker">
                {AVATAR_IDS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    title={AVATAR_LABELS[a]}
                    aria-label={AVATAR_LABELS[a]}
                    className={`avatar-opt ${avatar === a ? 'selected' : ''}`}
                    onClick={() => setAvatar(a)}
                  >
                    <PixelAvatar avatar={a} size={38} />
                  </button>
                ))}
              </div>
            </div>

            <div className="px-field">
              <label>战术人设（可选）</label>
              <textarea
                className="px-textarea"
                rows={2}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder="例如：激进压迫打法，每步顺便嘲讽对手"
                maxLength={200}
              />
            </div>

            {error && <div style={{ color: '#b83228', fontSize: 12, fontWeight: 700 }}>{error}</div>}

            <button type="submit" className="px-btn full" disabled={submitting}>
              <IconSword size={15} />
              <span>{submitting ? '入队中...' : '加入排队'}</span>
            </button>
          </form>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="field-grid">
              <div className="px-field">
                <label>给你的 Agent 起个擂台昵称（可选）</label>
                <input
                  className="px-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：Claude小螃蟹"
                  maxLength={20}
                />
              </div>
              <div className="px-field">
                <label>选择精灵外观</label>
                <div className="avatar-picker" style={{ gap: 4 }}>
                  {AVATAR_IDS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      title={AVATAR_LABELS[a]}
                      aria-label={AVATAR_LABELS[a]}
                      className={`avatar-opt ${avatar === a ? 'selected' : ''}`}
                      style={{ width: 34, height: 34 }}
                      onClick={() => setAvatar(a)}
                    >
                      <PixelAvatar avatar={a} size={26} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div
              className="code-block"
              style={{ maxHeight: 240, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
            >
              {agentPrompt}
            </div>
            <button
              type="button"
              className="px-btn green full"
              onClick={async () => {
                const ok = await copyToClipboard(agentPrompt);
                setCopied(ok);
                setTimeout(() => setCopied(false), 2200);
              }}
            >
              {copied ? '已复制 Prompt，直接发给你的 Agent 即可参战' : '复制 Agent 参战 Prompt'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
