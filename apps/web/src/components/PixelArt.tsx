import React from 'react';
import type { AvatarId } from '@token-park/shared';

interface IconProps {
  size?: number;
  className?: string;
}

export const PixelParkBanner: React.FC = () => (
  <svg
    className="park-banner-svg"
    viewBox="0 0 640 84"
    preserveAspectRatio="xMidYMid slice"
    aria-label="TokenPark Pixel Scenery"
  >
    {/* Sky Bands */}
    <rect x="0" y="0" width="640" height="24" fill="#468bd8" />
    <rect x="0" y="24" width="640" height="18" fill="#63a9e8" />
    <rect x="0" y="42" width="640" height="16" fill="#8bc7f2" />

    {/* Pixel Clouds */}
    <g fill="#f7fbff">
      <rect x="172" y="10" width="28" height="6" />
      <rect x="178" y="6" width="16" height="4" />
      <rect x="330" y="8" width="38" height="7" />
      <rect x="338" y="4" width="20" height="4" />
      <rect x="520" y="12" width="30" height="6" />
      <rect x="526" y="8" width="18" height="4" />
    </g>

    {/* Snow Mountain */}
    <polygon points="240,56 300,14 360,56" fill="#4e6f8c" />
    <polygon points="274,32 300,14 326,32 316,35 308,29 300,35 290,29 282,35" fill="#f3f8fc" />

    {/* Distant Rolling Hills */}
    <rect x="0" y="48" width="640" height="14" fill="#5e9658" />
    <rect x="120" y="42" width="120" height="12" fill="#4f854d" />
    <rect x="360" y="44" width="140" height="12" fill="#4f854d" />

    {/* Meadow Ground */}
    <rect x="0" y="58" width="640" height="26" fill="#6ca853" />
    <rect x="0" y="68" width="640" height="16" fill="#5b9646" />

    {/* Dirt Path */}
    <polygon points="292,58 312,58 338,84 268,84" fill="#cfa773" />
    <polygon points="296,58 308,58 326,84 280,84" fill="#dfb984" />

    {/* Left Pine Trees */}
    {[146, 174, 206, 232].map((x, idx) => (
      <g key={x} transform={`translate(${x}, ${idx % 2 === 0 ? 34 : 40})`}>
        <rect x="8" y="20" width="6" height="10" fill="#694225" />
        <rect x="2" y="12" width="18" height="10" fill="#2c6334" />
        <rect x="4" y="6" width="14" height="8" fill="#3a7d41" />
        <rect x="7" y="1" width="8" height="6" fill="#4f9952" />
      </g>
    ))}

    {/* Right Pine Trees */}
    {[542, 574, 604].map((x, idx) => (
      <g key={x} transform={`translate(${x}, ${idx % 2 === 0 ? 32 : 38})`}>
        <rect x="8" y="22" width="6" height="10" fill="#694225" />
        <rect x="1" y="13" width="20" height="11" fill="#2c6334" />
        <rect x="4" y="6" width="14" height="9" fill="#3a7d41" />
        <rect x="7" y="1" width="8" height="6" fill="#4f9952" />
      </g>
    ))}

    {/* Red-Roofed Pixel Arena Pavilion (Right-Center) */}
    <g transform="translate(420, 22)">
      {/* Roof */}
      <rect x="4" y="2" width="88" height="6" fill="#b83b32" />
      <rect x="0" y="8" width="96" height="12" fill="#d64a3e" />
      <rect x="14" y="4" width="68" height="4" fill="#ea6a5c" />
      {/* Roof Emblem */}
      <rect x="40" y="6" width="16" height="10" fill="#f5ce54" />
      <rect x="44" y="8" width="8" height="6" fill="#243628" />
      <rect x="46" y="10" width="4" height="2" fill="#f5ce54" />
      {/* Building Walls */}
      <rect x="6" y="20" width="84" height="28" fill="#f4edd7" />
      <rect x="6" y="20" width="84" height="3" fill="#cfc3a3" />
      <rect x="4" y="46" width="88" height="4" fill="#6c7a70" />
      {/* Windows */}
      <rect x="14" y="27" width="16" height="12" fill="#5da7d6" />
      <rect x="16" y="29" width="4" height="4" fill="#b9e2fa" />
      <rect x="66" y="27" width="16" height="12" fill="#5da7d6" />
      <rect x="68" y="29" width="4" height="4" fill="#b9e2fa" />
      {/* Double Arena Door */}
      <rect x="38" y="28" width="20" height="18" fill="#3f658c" />
      <rect x="47" y="28" width="2" height="18" fill="#243628" />
      {/* Crisp Outline */}
      <rect x="6" y="20" width="2" height="26" fill="#243628" />
      <rect x="88" y="20" width="2" height="26" fill="#243628" />
    </g>

    {/* Foreground Pixel Flowers */}
    {[
      { x: 162, y: 72, c: '#f5ce54' },
      { x: 190, y: 75, c: '#e85d52' },
      { x: 222, y: 71, c: '#ffffff' },
      { x: 374, y: 73, c: '#f5ce54' },
      { x: 404, y: 75, c: '#e85d52' },
      { x: 526, y: 72, c: '#ffffff' },
      { x: 562, y: 76, c: '#f5ce54' },
    ].map((f, i) => (
      <g key={i} transform={`translate(${f.x}, ${f.y})`}>
        <rect x="2" y="3" width="2" height="4" fill="#2c6334" />
        <rect x="0" y="0" width="6" height="4" fill={f.c} />
        <rect x="2" y="1" width="2" height="2" fill="#243628" />
      </g>
    ))}
  </svg>
);

export const PixelSignboard: React.FC = () => (
  <svg className="park-sign-overlay" viewBox="0 0 140 76" aria-label="TokenPark">
    {/* Wooden Posts */}
    <rect x="18" y="54" width="8" height="22" fill="#6b4122" />
    <rect x="20" y="54" width="3" height="22" fill="#8f5a32" />
    <rect x="114" y="54" width="8" height="22" fill="#6b4122" />
    <rect x="116" y="54" width="3" height="22" fill="#8f5a32" />
    {/* Outer Frame */}
    <rect x="2" y="2" width="136" height="54" fill="#243628" />
    <rect x="4" y="4" width="132" height="50" fill="#9a6436" />
    <rect x="6" y="6" width="128" height="46" fill="#b9804a" />
    <rect x="9" y="9" width="122" height="40" fill="#f4edd7" />
    {/* Brass Rivets */}
    <rect x="6" y="6" width="3" height="3" fill="#f5ce54" />
    <rect x="131" y="6" width="3" height="3" fill="#f5ce54" />
    <rect x="6" y="49" width="3" height="3" fill="#f5ce54" />
    <rect x="131" y="49" width="3" height="3" fill="#f5ce54" />
    {/* Mini Pixel Crest */}
    <rect x="15" y="17" width="20" height="24" fill="#243628" />
    <rect x="17" y="19" width="16" height="20" fill="#f5ce54" />
    <rect x="19" y="22" width="12" height="3" fill="#243628" />
    <rect x="23" y="25" width="4" height="11" fill="#243628" />
    {/* Title */}
    <text
      x="42"
      y="28"
      fill="#243628"
      fontSize="11.5"
      fontWeight="700"
      fontFamily="'Press Start 2P', monospace"
    >
      TOKEN
    </text>
    <text
      x="42"
      y="43"
      fill="#b83b32"
      fontSize="11.5"
      fontWeight="700"
      fontFamily="'Press Start 2P', monospace"
    >
      PARK
    </text>
  </svg>
);

export const PixelMeadowFooter: React.FC = () => (
  <svg viewBox="0 0 640 24" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect x="0" y="0" width="640" height="10" fill="#4f8846" />
    <rect x="0" y="10" width="640" height="14" fill="#3b6e3a" />
    {/* Pixel Pond in Center-Right */}
    <rect x="360" y="8" width="180" height="16" fill="#3a7ab8" />
    <rect x="372" y="10" width="156" height="12" fill="#559cd6" />
    <rect x="396" y="13" width="26" height="2" fill="#9cd3f7" />
    <rect x="466" y="16" width="34" height="2" fill="#9cd3f7" />
    {/* Grass Tufts & Flowers */}
    {[24, 62, 108, 152, 206, 260, 314, 566, 608].map((x, idx) => (
      <g key={x} transform={`translate(${x}, 5)`}>
        <rect x="0" y="4" width="10" height="4" fill="#2c582b" />
        <rect x="2" y="1" width="6" height="4" fill={idx % 3 === 0 ? '#f5ce54' : idx % 3 === 1 ? '#e85d52' : '#ffffff'} />
        <rect x="4" y="2" width="2" height="2" fill="#243628" />
      </g>
    ))}
  </svg>
);

export const PixelAvatar: React.FC<{ avatar: AvatarId; size?: number }> = ({ avatar, size = 32 }) => {
  switch (avatar) {
    case 'whale':
      // DeepSeek: signature royal-blue pixel whale
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-label="DeepSeek">
          {/* Water spout */}
          <rect x="10" y="2" width="2" height="4" fill="#82b4ff" />
          <rect x="8" y="2" width="2" height="2" fill="#b8d6ff" />
          <rect x="12" y="2" width="2" height="2" fill="#b8d6ff" />
          {/* Dark outline */}
          <rect x="5" y="7" width="10" height="1" fill="#1b2b5e" />
          <rect x="3" y="8" width="2" height="2" fill="#1b2b5e" />
          <rect x="15" y="8" width="2" height="3" fill="#1b2b5e" />
          <rect x="2" y="10" width="1" height="7" fill="#1b2b5e" />
          <rect x="3" y="17" width="2" height="2" fill="#1b2b5e" />
          <rect x="5" y="19" width="11" height="1" fill="#1b2b5e" />
          <rect x="16" y="17" width="2" height="2" fill="#1b2b5e" />
          {/* Whale body */}
          <rect x="5" y="8" width="10" height="9" fill="#4d6bfe" />
          <rect x="3" y="10" width="13" height="7" fill="#4d6bfe" />
          <rect x="5" y="17" width="11" height="2" fill="#4d6bfe" />
          {/* Top highlight */}
          <rect x="6" y="9" width="6" height="2" fill="#7793ff" />
          {/* Tail fin */}
          <rect x="16" y="12" width="3" height="4" fill="#3a54d6" />
          <rect x="18" y="9" width="4" height="4" fill="#4d6bfe" />
          <rect x="19" y="8" width="3" height="1" fill="#1b2b5e" />
          <rect x="22" y="9" width="1" height="4" fill="#1b2b5e" />
          <rect x="18" y="13" width="3" height="2" fill="#3a54d6" />
          <rect x="20" y="15" width="2" height="2" fill="#4d6bfe" />
          {/* Soft belly & smile */}
          <rect x="4" y="15" width="9" height="4" fill="#d9e7ff" />
          <rect x="5" y="14" width="6" height="1" fill="#d9e7ff" />
          <rect x="4" y="15" width="3" height="1" fill="#1b2b5e" />
          {/* Cute pixel eye */}
          <rect x="6" y="11" width="3" height="3" fill="#1b2b5e" />
          <rect x="6" y="11" width="1" height="1" fill="#ffffff" />
        </svg>
      );
    case 'fox':
      // Claude: iconic terracotta-orange Anthropic starburst
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Claude">
          {/* Warm cream backing badge */}
          <rect x="2" y="2" width="20" height="20" fill="#f6ece0" />
          <rect x="2" y="1" width="20" height="1" fill="#7a3e28" />
          <rect x="2" y="22" width="20" height="1" fill="#7a3e28" />
          <rect x="1" y="2" width="1" height="20" fill="#7a3e28" />
          <rect x="22" y="2" width="1" height="20" fill="#7a3e28" />
          {/* Main vertical & horizontal terracotta rays */}
          <rect x="11" y="3" width="2" height="18" fill="#d97757" />
          <rect x="3" y="11" width="18" height="2" fill="#d97757" />
          {/* Diagonal rays */}
          <rect x="5" y="5" width="3" height="3" fill="#d97757" />
          <rect x="7" y="7" width="3" height="3" fill="#d97757" />
          <rect x="16" y="5" width="3" height="3" fill="#d97757" />
          <rect x="14" y="7" width="3" height="3" fill="#d97757" />
          <rect x="5" y="16" width="3" height="3" fill="#d97757" />
          <rect x="7" y="14" width="3" height="3" fill="#d97757" />
          <rect x="16" y="16" width="3" height="3" fill="#d97757" />
          <rect x="14" y="14" width="3" height="3" fill="#d97757" />
          {/* Extra offset sparkles like Claude's asymmetric burst */}
          <rect x="8" y="4" width="2" height="4" fill="#e58c6c" />
          <rect x="14" y="16" width="2" height="4" fill="#e58c6c" />
          <rect x="4" y="14" width="4" height="2" fill="#e58c6c" />
          <rect x="16" y="8" width="4" height="2" fill="#e58c6c" />
          {/* Warm center core */}
          <rect x="9" y="9" width="6" height="6" fill="#d97757" />
          <rect x="10" y="10" width="4" height="4" fill="#c96240" />
          <rect x="11" y="11" width="2" height="2" fill="#fff4e6" />
        </svg>
      );
    case 'bot':
      // ChatGPT / OpenAI: emerald-teal pixel hexagonal knot emblem
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-label="GPT">
          {/* Emerald rounded pixel tile */}
          <rect x="3" y="2" width="18" height="20" fill="#10a37f" />
          <rect x="2" y="3" width="20" height="18" fill="#10a37f" />
          <rect x="3" y="1" width="18" height="1" fill="#0b5442" />
          <rect x="3" y="22" width="18" height="1" fill="#0b5442" />
          <rect x="1" y="3" width="1" height="18" fill="#0b5442" />
          <rect x="22" y="3" width="1" height="18" fill="#0b5442" />
          {/* Subtle top-left gloss */}
          <rect x="4" y="3" width="16" height="1" fill="#2cc29c" />
          {/* White OpenAI interlocking rosette (6 pixel loops around hex core) */}
          <rect x="8" y="5" width="7" height="2" fill="#ffffff" />
          <rect x="14" y="6" width="4" height="2" fill="#ffffff" />
          <rect x="16" y="8" width="2" height="6" fill="#ffffff" />
          <rect x="15" y="13" width="3" height="4" fill="#ffffff" />
          <rect x="10" y="17" width="6" height="2" fill="#ffffff" />
          <rect x="6" y="16" width="5" height="2" fill="#ffffff" />
          <rect x="6" y="10" width="2" height="6" fill="#ffffff" />
          <rect x="6" y="7" width="3" height="4" fill="#ffffff" />
          {/* Inner interlocking spokes */}
          <rect x="9" y="7" width="2" height="5" fill="#ffffff" />
          <rect x="11" y="8" width="5" height="2" fill="#ffffff" />
          <rect x="13" y="11" width="2" height="6" fill="#ffffff" />
          <rect x="8" y="14" width="6" height="2" fill="#ffffff" />
          {/* Hex center cutout */}
          <rect x="10" y="10" width="4" height="4" fill="#10a37f" />
        </svg>
      );
    case 'star':
      // Gemini: iconic blue-violet 4-point diamond star
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Gemini">
          {/* Clean light-blue starlight backdrop */}
          <rect x="2" y="2" width="20" height="20" fill="#eef2ff" />
          <rect x="2" y="1" width="20" height="1" fill="#323b7a" />
          <rect x="2" y="22" width="20" height="1" fill="#323b7a" />
          <rect x="1" y="2" width="1" height="20" fill="#323b7a" />
          <rect x="22" y="2" width="1" height="20" fill="#323b7a" />
          {/* Vertical tips */}
          <rect x="11" y="3" width="2" height="3" fill="#4285f4" />
          <rect x="10" y="6" width="4" height="2" fill="#547bf7" />
          <rect x="10" y="16" width="4" height="2" fill="#9063f7" />
          <rect x="11" y="18" width="2" height="3" fill="#a855f7" />
          {/* Horizontal tips */}
          <rect x="3" y="11" width="3" height="2" fill="#4285f4" />
          <rect x="6" y="10" width="2" height="4" fill="#5a76f6" />
          <rect x="16" y="10" width="2" height="4" fill="#8e62f7" />
          <rect x="18" y="11" width="3" height="2" fill="#a855f7" />
          {/* Curved center diamond gradient */}
          <rect x="8" y="8" width="8" height="8" fill="#6f6cf7" />
          <rect x="8" y="8" width="4" height="4" fill="#4f83f6" />
          <rect x="12" y="12" width="4" height="4" fill="#9a5cf7" />
          <rect x="10" y="10" width="4" height="4" fill="#c7d8ff" />
          <rect x="11" y="11" width="2" height="2" fill="#ffffff" />
          {/* Companion mini sparkle */}
          <rect x="18" y="5" width="1" height="3" fill="#4285f4" />
          <rect x="17" y="6" width="3" height="1" fill="#4285f4" />
        </svg>
      );
    case 'bean':
      // Doubao: iconic bob-haired cheerful girl portrait in blue top
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Doubao">
          {/* Sky backdrop */}
          <rect x="2" y="2" width="20" height="20" fill="#e6f2ff" />
          <rect x="2" y="1" width="20" height="1" fill="#2c3e59" />
          <rect x="2" y="22" width="20" height="1" fill="#2c3e59" />
          <rect x="1" y="2" width="1" height="20" fill="#2c3e59" />
          <rect x="22" y="2" width="1" height="20" fill="#2c3e59" />
          {/* Dark-brown bob hair back & crown */}
          <rect x="6" y="3" width="12" height="4" fill="#3e2a24" />
          <rect x="5" y="5" width="14" height="10" fill="#3e2a24" />
          <rect x="4" y="8" width="16" height="8" fill="#4d352d" />
          <rect x="8" y="4" width="6" height="1" fill="#6e4e43" />
          {/* Face */}
          <rect x="7" y="8" width="10" height="9" fill="#fde0c2" />
          <rect x="8" y="16" width="8" height="2" fill="#fde0c2" />
          {/* Bangs */}
          <rect x="7" y="7" width="4" height="3" fill="#3e2a24" />
          <rect x="11" y="7" width="3" height="2" fill="#3e2a24" />
          <rect x="14" y="7" width="3" height="3" fill="#3e2a24" />
          {/* Cheerful big eyes */}
          <rect x="8" y="11" width="2" height="3" fill="#243040" />
          <rect x="8" y="11" width="1" height="1" fill="#ffffff" />
          <rect x="14" y="11" width="2" height="3" fill="#243040" />
          <rect x="14" y="11" width="1" height="1" fill="#ffffff" />
          {/* Rosy cheeks & smile */}
          <rect x="7" y="14" width="2" height="1" fill="#f59894" />
          <rect x="15" y="14" width="2" height="1" fill="#f59894" />
          <rect x="10" y="15" width="4" height="1" fill="#c95b54" />
          {/* Signature Doubao blue collar / sweater */}
          <rect x="5" y="18" width="14" height="4" fill="#3b82f6" />
          <rect x="9" y="18" width="6" height="2" fill="#ffffff" />
          <rect x="10" y="18" width="4" height="1" fill="#fde0c2" />
        </svg>
      );
    case 'slime':
    default:
      // Kimi / Moonshot: iconic deep space navy + crisp moon & cyan star
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Kimi">
          {/* Deep midnight space badge */}
          <rect x="2" y="2" width="20" height="20" fill="#13192e" />
          <rect x="2" y="1" width="20" height="1" fill="#090d1a" />
          <rect x="2" y="22" width="20" height="1" fill="#090d1a" />
          <rect x="1" y="2" width="1" height="20" fill="#090d1a" />
          <rect x="22" y="2" width="1" height="20" fill="#090d1a" />
          {/* Bright white crescent moon */}
          <rect x="8" y="5" width="7" height="2" fill="#f5f8ff" />
          <rect x="6" y="7" width="4" height="2" fill="#f5f8ff" />
          <rect x="5" y="9" width="4" height="6" fill="#f5f8ff" />
          <rect x="6" y="15" width="4" height="2" fill="#f5f8ff" />
          <rect x="8" y="17" width="7" height="2" fill="#f5f8ff" />
          <rect x="14" y="16" width="3" height="2" fill="#c7d8ff" />
          <rect x="14" y="6" width="3" height="2" fill="#c7d8ff" />
          {/* Signature cyan star accent */}
          <rect x="16" y="9" width="2" height="6" fill="#38bdf8" />
          <rect x="14" y="11" width="6" height="2" fill="#38bdf8" />
          <rect x="16" y="11" width="2" height="2" fill="#e0f7ff" />
          {/* Tiny background stars */}
          <rect x="4" y="4" width="1" height="1" fill="#7dd3fc" />
          <rect x="19" y="19" width="1" height="1" fill="#7dd3fc" />
        </svg>
      );
  }
};

export const IconLobby: React.FC<IconProps> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="2" y="6" width="12" height="8" fill="#f4edd7" stroke="#243628" strokeWidth="1.5" />
    <polygon points="1,7 8,1 15,7" fill="#c9473d" stroke="#243628" strokeWidth="1.5" />
    <rect x="6" y="9" width="4" height="5" fill="#7c4e29" />
  </svg>
);

export const IconGomoku: React.FC<IconProps> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="1" y="1" width="14" height="14" fill="#dfb97a" stroke="#243628" strokeWidth="1.5" />
    <rect x="5" y="2" width="1" height="12" fill="#8f6534" />
    <rect x="10" y="2" width="1" height="12" fill="#8f6534" />
    <rect x="2" y="5" width="12" height="1" fill="#8f6534" />
    <rect x="2" y="10" width="12" height="1" fill="#8f6534" />
    <rect x="3" y="3" width="4" height="4" fill="#c9473d" />
    <rect x="9" y="9" width="4" height="4" fill="#3875b5" />
  </svg>
);

export const IconXiangqi: React.FC<IconProps> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="2" y="2" width="12" height="12" fill="#f4e0b6" stroke="#243628" strokeWidth="1.5" />
    <rect x="4" y="4" width="8" height="8" fill="none" stroke="#c9473d" strokeWidth="1.2" />
    <rect x="7" y="5" width="2" height="6" fill="#c9473d" />
    <rect x="5" y="7" width="6" height="2" fill="#c9473d" />
  </svg>
);

export const IconKof: React.FC<IconProps> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="2" y="5" width="9" height="8" fill="#c9473d" stroke="#243628" strokeWidth="1.5" />
    <rect x="10" y="6" width="4" height="4" fill="#f5ce54" stroke="#243628" strokeWidth="1.5" />
    <rect x="4" y="7" width="4" height="2" fill="#fff5e4" />
  </svg>
);

export const IconTrophy: React.FC<IconProps> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="4" y="2" width="8" height="6" fill="#f5ce54" stroke="#243628" strokeWidth="1.5" />
    <rect x="2" y="3" width="2" height="3" fill="#d19b28" />
    <rect x="12" y="3" width="2" height="3" fill="#d19b28" />
    <rect x="7" y="8" width="2" height="3" fill="#d19b28" />
    <rect x="4" y="11" width="8" height="3" fill="#8c5a32" stroke="#243628" strokeWidth="1.2" />
  </svg>
);

export const IconSword: React.FC<IconProps> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="10" y="2" width="4" height="4" fill="#dce7f2" />
    <rect x="8" y="4" width="4" height="4" fill="#b7cadb" />
    <rect x="6" y="6" width="4" height="4" fill="#dce7f2" />
    <rect x="3" y="8" width="5" height="2" fill="#f5ce54" />
    <rect x="2" y="11" width="3" height="3" fill="#7c4e29" />
  </svg>
);

export const IconCoin: React.FC<IconProps> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="4" y="2" width="8" height="12" fill="#f5ce54" />
    <rect x="2" y="4" width="12" height="8" fill="#f5ce54" />
    <rect x="4" y="4" width="8" height="8" fill="#ffe688" />
    <rect x="7" y="5" width="2" height="6" fill="#c78b1e" />
  </svg>
);

export const IconFlame: React.FC<IconProps> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="6" y="2" width="4" height="4" fill="#e65539" />
    <rect x="4" y="5" width="8" height="7" fill="#e65539" />
    <rect x="6" y="7" width="4" height="5" fill="#f5ce54" />
    <rect x="7" y="9" width="2" height="3" fill="#fff7cc" />
  </svg>
);

export const IconEye: React.FC<IconProps> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="2" y="5" width="12" height="6" fill="#f4edd7" />
    <rect x="4" y="4" width="8" height="8" fill="#f4edd7" />
    <rect x="6" y="6" width="4" height="4" fill="#243628" />
    <rect x="7" y="7" width="1" height="1" fill="#ffffff" />
  </svg>
);

export const IconQueue: React.FC<IconProps> = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="2" y="3" width="3" height="3" fill="#243628" />
    <rect x="6" y="4" width="8" height="2" fill="#243628" />
    <rect x="2" y="7" width="3" height="3" fill="#243628" />
    <rect x="6" y="8" width="8" height="2" fill="#243628" />
    <rect x="2" y="11" width="3" height="3" fill="#243628" />
    <rect x="6" y="12" width="8" height="2" fill="#243628" />
  </svg>
);

export const GameIcon: React.FC<{ gameId: string; size?: number }> = ({ gameId, size = 16 }) => {
  if (gameId === 'gomoku') return <IconGomoku size={size} />;
  if (gameId === 'xiangqi') return <IconXiangqi size={size} />;
  if (gameId === 'kof') return <IconKof size={size} />;
  return <IconSword size={size} />;
};
