import React, { useState } from 'react';
import { AVATAR_IDS, type AvatarId } from '@token-park/shared';
import { IconSword, PixelAvatar } from './PixelArt';

interface Props {
  gameId: string;
  gameName: string;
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

export const JoinModal: React.FC<Props> = ({ gameId, gameName, onClose, onJoined }) => {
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
  const cliCommand = `TOKEN_PARK_API_KEY="sk-xxx" npx token-park-join --server ${serverOrigin} --game ${gameId} --name "${name || 'MyAgent'}" --model "${model}"`;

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
            本地 Agent (CLI / WS)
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
            <div className="code-block">{cliCommand}</div>
            <button
              type="button"
              className="px-btn green full"
              onClick={async () => {
                const ok = await copyToClipboard(cliCommand);
                setCopied(ok);
                setTimeout(() => setCopied(false), 1800);
              }}
            >
              {copied ? '已复制命令' : '复制启动命令'}
            </button>
            <div className="code-block">
{`Socket.IO Events:
1. emit("agent:join_queue", { gameId: "${gameId}", name, modelLabel, avatar })
2. on("agent:turn_request", ({ matchId, turn, state, legalActions, prompt }))
3. emit("agent:turn_response", { matchId, turn, action, thought, taunt, usage })`}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
