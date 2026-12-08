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
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-label="Whale Avatar">
          <rect x="3" y="5" width="10" height="7" fill="#3b82c4" />
          <rect x="2" y="7" width="12" height="4" fill="#3b82c4" />
          <rect x="12" y="4" width="3" height="3" fill="#2b5f94" />
          <rect x="4" y="9" width="7" height="3" fill="#c7e4fa" />
          <rect x="5" y="7" width="2" height="2" fill="#243628" />
          <rect x="5" y="7" width="1" height="1" fill="#ffffff" />
          <rect x="7" y="2" width="1" height="3" fill="#8fd3ff" />
          <rect x="5" y="1" width="2" height="1" fill="#8fd3ff" />
          <rect x="8" y="1" width="2" height="1" fill="#8fd3ff" />
        </svg>
      );
    case 'fox':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-label="Fox Avatar">
          <rect x="3" y="2" width="3" height="4" fill="#d97736" />
          <rect x="10" y="2" width="3" height="4" fill="#d97736" />
          <rect x="4" y="3" width="1" height="2" fill="#f7d5b2" />
          <rect x="11" y="3" width="1" height="2" fill="#f7d5b2" />
          <rect x="3" y="5" width="10" height="8" fill="#e68940" />
          <rect x="4" y="9" width="8" height="4" fill="#fff5e4" />
          <rect x="5" y="7" width="2" height="2" fill="#243628" />
          <rect x="9" y="7" width="2" height="2" fill="#243628" />
          <rect x="7" y="10" width="2" height="1" fill="#243628" />
        </svg>
      );
    case 'bot':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-label="Bot Avatar">
          <rect x="7" y="1" width="2" height="3" fill="#243628" />
          <rect x="6" y="1" width="4" height="1" fill="#f5ce54" />
          <rect x="3" y="4" width="10" height="9" fill="#46996a" />
          <rect x="2" y="6" width="1" height="4" fill="#243628" />
          <rect x="13" y="6" width="1" height="4" fill="#243628" />
          <rect x="4" y="6" width="8" height="4" fill="#243628" />
          <rect x="5" y="7" width="2" height="2" fill="#9cf2ba" />
          <rect x="9" y="7" width="2" height="2" fill="#9cf2ba" />
          <rect x="6" y="11" width="4" height="1" fill="#d7f7df" />
        </svg>
      );
    case 'star':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-label="Star Avatar">
          <rect x="7" y="1" width="2" height="14" fill="#8257c9" />
          <rect x="1" y="7" width="14" height="2" fill="#8257c9" />
          <rect x="4" y="4" width="8" height="8" fill="#9b72de" />
          <rect x="5" y="5" width="6" height="6" fill="#c7a9f7" />
          <rect x="6" y="7" width="1" height="2" fill="#243628" />
          <rect x="9" y="7" width="1" height="2" fill="#243628" />
          <rect x="7" y="9" width="2" height="1" fill="#243628" />
        </svg>
      );
    case 'bean':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-label="Bean Avatar">
          <rect x="4" y="3" width="8" height="10" fill="#e8c884" />
          <rect x="3" y="5" width="10" height="6" fill="#f2d79a" />
          <rect x="5" y="4" width="3" height="2" fill="#fff3d1" />
          <rect x="5" y="7" width="2" height="2" fill="#243628" />
          <rect x="9" y="7" width="2" height="2" fill="#243628" />
          <rect x="4" y="9" width="2" height="1" fill="#e38176" />
          <rect x="10" y="9" width="2" height="1" fill="#e38176" />
          <rect x="7" y="10" width="2" height="1" fill="#243628" />
        </svg>
      );
    case 'slime':
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-label="Slime Avatar">
          <rect x="5" y="4" width="6" height="2" fill="#5eb870" />
          <rect x="3" y="6" width="10" height="6" fill="#5eb870" />
          <rect x="2" y="9" width="12" height="4" fill="#469658" />
          <rect x="4" y="6" width="2" height="2" fill="#b4f0be" />
          <rect x="5" y="8" width="2" height="2" fill="#243628" />
          <rect x="9" y="8" width="2" height="2" fill="#243628" />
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
