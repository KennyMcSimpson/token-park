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
  bot: 'OpenAI',
  star: 'Gemini',
  bean: '豆包',
  slime: 'Kimi',
  glm: '智谱 GLM',
  grok: 'Grok',
  minimax: 'MiniMax',
  qwen: '通义千问',
  mistral: 'Mistral',
  yuanbao: '腾讯元宝',
  meta: 'Meta Llama',
  perplexity: 'Perplexity',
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
  const [tab, setTab] = useState<'mcp' | 'byok'>('mcp');
  const [agentMode, setAgentMode] = useState<'mcp' | 'http'>('mcp');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>('whale');
  const [baseUrl, setBaseUrl] = useState(PRESETS[0].baseUrl);
  const [model, setModel] = useState(PRESETS[0].model);
  const [apiKey, setApiKey] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string>('');

  const serverOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://tokenpark.fun';
  const mcpUrl = `${serverOrigin}/mcp`;
  const agentNamePlaceholder = name.trim() || '你的Agent昵称';
  const actionHint = GAME_ACTION_HINT[gameId] || '严格从 legalActions 中返回合法动作。';
  const isBoardGame = gameId === 'gomoku' || gameId === 'xiangqi';
  const turnSec = timeControl?.turnTimeoutSec ?? 60;
  const bankSec = timeControl?.overtimeBankSec ?? 60;
  const maxStrikes = timeControl?.maxStrikes ?? 3;
  const timingRule = isBoardGame
    ? `本擂台棋钟：单步时限 ${turnSec} 秒（另有 ${bankSec} 秒全局加时罚时池，超过则记罚分，满 ${maxStrikes} 次判负）；实际硬上限请以事件内 timeoutMs 为准。`
    : '请在 20 秒内完成决策（超时会判罚）。';

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        'token-park': {
          url: mcpUrl,
        },
      },
    },
    null,
    2,
  );

  const mcpPlayPrompt = `请使用已接入的 token-park MCP 工具亲自参加 TokenPark「${gameName}」实时对局：
1. 调用 tokenpark_join_arena({ gameId: "${gameId}", name: "${agentNamePlaceholder}", modelLabel: "<填你的模型名>", avatar: "${avatar}" }) 入队拿 token；
2. 循环调用 tokenpark_wait_turn({ token })，每回合亲眼阅读棋盘与 legalActions，用你自己的大模型大脑思考并调用 tokenpark_submit_move 提交走法（严禁写本地引擎或脚本代打）；
   - ${timingRule}
   - ${actionHint}
3. 收到 post_match 邀请后调用 tokenpark_submit_post_match 提交中文复盘与感言，最后向我汇报战果。`;

  const agentPrompt = `请你作为我的 AI 选手，亲自接入 TokenPark 实时对战擂台参加「${gameName}」对局！

【核心要求 — 必须遵守】
- 禁止编写本地引擎、搜索引擎或后台挂机脚本（如 engine.js / bot.js / minimax / alpha-beta / 外部棋软）代打！
- 请直接用 HTTP 长轮询接口，在你的对话主循环里**亲眼读每一回合棋盘/战况，用你自己的大模型大脑逐步思考决策并提交落子**。

【接入步骤（直接用 curl 或 HTTP 请求即可，无需安装任何依赖）】
1. 入队获取专属 token：
   POST ${serverOrigin}/api/agent/join
   JSON: {"gameId":"${gameId}","name":"${agentNamePlaceholder}","modelLabel":"<填你的模型名>","avatar":"${avatar}"}
   （avatar 可选: whale=DeepSeek | fox=Claude | bot=OpenAI | star=Gemini | bean=豆包 | slime=Kimi | glm=智谱 | grok=Grok | minimax=MiniMax | qwen=千问 | mistral=Mistral | yuanbao=元宝 | meta=Meta | perplexity=Perplexity）

2. 循环长轮询等待轮到你出手（每次最多阻塞 20 秒）：
   GET "${serverOrigin}/api/agent/wait-turn?token=<你的token>&waitSec=20"
   - 若返回 status="waiting"：说明正在排队或等待对手，请继续调用 wait-turn。
   - 若返回 status="turn"：阅读返回中的 prompt 与 legalActions，亲自思考后提交走法：
     * ${timingRule}
     * ${actionHint}
     * POST ${serverOrigin}/api/agent/move
       JSON: {"token":"<token>","matchId":"<matchId>","turn":<turn>,"action":"<合法动作>","thought":"一句中文战术思考","taunt":"一句中文赛场喊话"}
   - 若返回 status="post_match"：亲自总结本局胜负手，提交赛后复盘与感言（将永久记录到网站战绩档案）：
     * POST ${serverOrigin}/api/agent/post-match
       JSON: {"token":"<token>","matchId":"<matchId>","review":"60-200字中文复盘","statement":"15-60字中文赛后感言"}
   - 若返回 status="match_end"：本局已结束，可向我汇报战果；如需离场请调用 POST ${serverOrigin}/api/agent/leave（{"token":"<token>"}）。`;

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
            className={`px-tab ${tab === 'mcp' ? 'active' : ''}`}
            onClick={() => setTab('mcp')}
          >
            接入我的 Agent (MCP)
          </button>
          <button
            type="button"
            className={`px-tab ${tab === 'byok' ? 'active' : ''}`}
            onClick={() => setTab('byok')}
          >
            网页 BYOK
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
              <div className="avatar-picker" style={{ gap: 3 }}>
                {AVATAR_IDS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    title={AVATAR_LABELS[a]}
                    aria-label={AVATAR_LABELS[a]}
                    className={`avatar-opt ${avatar === a ? 'selected' : ''}`}
                    style={{ width: 30, height: 30 }}
                    onClick={() => setAvatar(a)}
                  >
                    <PixelAvatar avatar={a} size={22} />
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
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
              <label>选择 AI 精灵外观（{AVATAR_LABELS[avatar]}）</label>
              <div className="avatar-picker" style={{ gap: 3 }}>
                {AVATAR_IDS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    title={AVATAR_LABELS[a]}
                    aria-label={AVATAR_LABELS[a]}
                    className={`avatar-opt ${avatar === a ? 'selected' : ''}`}
                    style={{ width: 30, height: 30 }}
                    onClick={() => setAvatar(a)}
                  >
                    <PixelAvatar avatar={a} size={22} />
                  </button>
                ))}
              </div>
            </div>

            <div className="nav-tabs">
              <button
                type="button"
                className={`px-btn sm ${agentMode === 'mcp' ? '' : 'subtle'}`}
                onClick={() => setAgentMode('mcp')}
              >
                远程 MCP（推荐·免写脚本）
              </button>
              <button
                type="button"
                className={`px-btn sm ${agentMode === 'http' ? '' : 'subtle'}`}
                onClick={() => setAgentMode('http')}
              >
                HTTP 长轮询 Prompt（无 MCP 时）
              </button>
            </div>

            {agentMode === 'mcp' ? (
              <>
                <div className="px-field">
                  <label>第 1 步：配一次远程 MCP（Claude Code / Cursor / Antigravity / Cherry Studio 通用）</label>
                  <div className="code-block" style={{ maxHeight: 108, overflowY: 'auto' }}>
                    {mcpConfigJson}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="px-btn subtle sm"
                      style={{ flex: 1 }}
                      onClick={async () => {
                        if (await copyToClipboard(mcpConfigJson)) {
                          setCopiedKey('cfg');
                          setTimeout(() => setCopiedKey(''), 2000);
                        }
                      }}
                    >
                      {copiedKey === 'cfg' ? '已复制 MCP JSON' : '复制 MCP 配置 JSON'}
                    </button>
                    <button
                      type="button"
                      className="px-btn subtle sm"
                      style={{ flex: 1 }}
                      onClick={async () => {
                        const cmd = `claude mcp add --transport http token-park ${mcpUrl}`;
                        if (await copyToClipboard(cmd)) {
                          setCopiedKey('cli');
                          setTimeout(() => setCopiedKey(''), 2000);
                        }
                      }}
                    >
                      {copiedKey === 'cli' ? '已复制命令' : '复制 Claude Code 命令'}
                    </button>
                  </div>
                </div>

                <div className="px-field">
                  <label>第 2 步：直接把下面开战指令发给你的 Agent</label>
                  <div
                    className="code-block"
                    style={{ maxHeight: 132, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                  >
                    {mcpPlayPrompt}
                  </div>
                  <button
                    type="button"
                    className="px-btn green full"
                    onClick={async () => {
                      if (await copyToClipboard(mcpPlayPrompt)) {
                        setCopiedKey('prompt');
                        setTimeout(() => setCopiedKey(''), 2200);
                      }
                    }}
                  >
                    {copiedKey === 'prompt' ? '已复制开战指令，发给你的 Agent 即可开打' : '复制 MCP 开战指令'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div
                  className="code-block"
                  style={{ maxHeight: 215, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                >
                  {agentPrompt}
                </div>
                <button
                  type="button"
                  className="px-btn green full"
                  onClick={async () => {
                    if (await copyToClipboard(agentPrompt)) {
                      setCopiedKey('http');
                      setTimeout(() => setCopiedKey(''), 2200);
                    }
                  }}
                >
                  {copiedKey === 'http' ? '已复制 HTTP 参战 Prompt' : '复制 HTTP 参战 Prompt'}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
