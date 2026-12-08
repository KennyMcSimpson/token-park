import { describe, expect, it } from 'vitest';
import {
  DANMAKU_COLORS,
  DANMAKU_DEFAULT_NICKNAME,
  DANMAKU_HISTORY_LIMIT,
  DANMAKU_MAX_NICKNAME_LENGTH,
  DANMAKU_MAX_TEXT_LENGTH,
  DANMAKU_MODES,
  sanitizeDanmakuText,
  type DanmakuHistoryPayload,
  type DanmakuMessage,
  type DanmakuSendAck,
} from '@token-park/shared';
import {
  attachDanmakuSocketHandlers,
  DanmakuHub,
  isLoopbackIp,
  isPrivateOrLoopbackIp,
  MAX_RAW_NICKNAME_LENGTH,
  MAX_RAW_TEXT_LENGTH,
  normalizeIp,
  parseTrustProxyEnv,
  resolveClientIp,
  type DanmakuBroadcaster,
  type DanmakuSocketLike,
  type ResolveClientIpOptions,
} from '../src/danmaku.js';

function createClock(initial = 10_000) {
  let now = initial;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
    set: (value: number) => {
      now = value;
    },
  };
}

function hasLoneSurrogate(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = str.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe('sanitizeDanmakuText', () => {
  it('strips ASCII control chars, zero-width chars, and bidi overrides', () => {
    const dirty = 'Hello\u0000\u0007\u001B\u007F\u009F\u200B\u200F\u202E\u2060\u2066\u2069\u3164\uFEFF\uFFA0World';
    expect(sanitizeDanmakuText(dirty, 50)).toBe('HelloWorld');
  });

  it('collapses newlines, tabs, and repeated whitespace', () => {
    expect(sanitizeDanmakuText('  好棋\r\n\t  太强了   \n  666  ', 50)).toBe('好棋 太强了 666');
  });

  it('truncates safely along Unicode code points without splitting surrogate pairs', () => {
    const emojis = '🔥'.repeat(60);
    const truncated = sanitizeDanmakuText(emojis, DANMAKU_MAX_TEXT_LENGTH);
    expect(Array.from(truncated)).toHaveLength(DANMAKU_MAX_TEXT_LENGTH);
    expect(hasLoneSurrogate(truncated)).toBe(false);

    const mixed = `${'a'.repeat(49)}🚀🌟`;
    const mixedTruncated = sanitizeDanmakuText(mixed, DANMAKU_MAX_TEXT_LENGTH);
    expect(Array.from(mixedTruncated)).toHaveLength(DANMAKU_MAX_TEXT_LENGTH);
    expect(mixedTruncated.endsWith('🚀')).toBe(true);
    expect(hasLoneSurrogate(mixedTruncated)).toBe(false);
  });

  it('returns empty string for non-string, invisible-only, or non-positive maxLen inputs', () => {
    expect(sanitizeDanmakuText(null, 50)).toBe('');
    expect(sanitizeDanmakuText(undefined, 50)).toBe('');
    expect(sanitizeDanmakuText(12345, 50)).toBe('');
    expect(sanitizeDanmakuText({ text: 'hi' }, 50)).toBe('');
    expect(sanitizeDanmakuText('   \t\r\n\u200B\u202E\uFEFF  ', 50)).toBe('');
    expect(sanitizeDanmakuText('valid', 0)).toBe('');
    expect(sanitizeDanmakuText('valid', -5)).toBe('');
  });

  it('strips extended invisible format/filler characters, variation selectors, tags, and lone surrogates', () => {
    const invisibleSamples = [
      '\u00AD',
      '\u034F',
      '\u061C',
      '\u180E',
      '\u2061',
      '\u2800',
      '\uFE0F',
      '\u{E0001}',
      '\uD800',
      '\uDC00',
    ];
    for (const ch of invisibleSamples) {
      expect(sanitizeDanmakuText(ch, 50)).toBe('');
      expect(sanitizeDanmakuText(`  ${ch}  `, 50)).toBe('');
    }
    expect(sanitizeDanmakuText('666\u00AD', 50)).toBe('666');
    expect(sanitizeDanmakuText('hi\uD800world', 50)).toBe('hiworld');
  });

  it('collapses Zalgo combining marks and strips leading/enclosing combining marks', () => {
    const zalgoA = `A${'\u0300'.repeat(49)}`;
    const sanitizedA = sanitizeDanmakuText(zalgoA, DANMAKU_MAX_TEXT_LENGTH);
    expect(Array.from(sanitizedA).length).toBeLessThanOrEqual(2);
    expect(sanitizedA).toBe('\u00C0\u0300');

    const zalgoX = `X${'\u0300'.repeat(49)}`;
    expect(sanitizeDanmakuText(zalgoX, DANMAKU_MAX_TEXT_LENGTH)).toBe('X\u0300');

    expect(sanitizeDanmakuText('\u0300\u0301hello', 50)).toBe('hello');
    expect(sanitizeDanmakuText('A\u20DD', 50)).toBe('A');
  });
});

describe('normalizeIp, IP classifiers, parseTrustProxyEnv, and resolveClientIp', () => {
  it('normalizes whitespace, brackets, IPv4-mapped IPv6, IPv4:port, and empty values', () => {
    expect(normalizeIp(' 203.0.113.42 ')).toBe('203.0.113.42');
    expect(normalizeIp('[::1]')).toBe('::1');
    expect(normalizeIp(' [::1]:54321 ')).toBe('::1');
    expect(normalizeIp('::ffff:203.0.113.5')).toBe('203.0.113.5');
    expect(normalizeIp('::FFFF:203.0.113.5')).toBe('203.0.113.5');
    expect(normalizeIp('[::ffff:203.0.113.5]')).toBe('203.0.113.5');
    expect(normalizeIp('0:0:0:0:0:ffff:127.0.0.1')).toBe('127.0.0.1');
    expect(normalizeIp('203.0.113.5:44321')).toBe('203.0.113.5');
    expect(normalizeIp('2001:DB8::1')).toBe('2001:db8::1');
    expect(normalizeIp('0:0:0:0:0:0:0:1')).toBe('::1');
    expect(normalizeIp(undefined)).toBe('unknown');
    expect(normalizeIp('   ')).toBe('unknown');
    expect(normalizeIp('[]')).toBe('unknown');
  });

  it('classifies loopback and private IPv4/IPv6 ranges accurately', () => {
    expect(isLoopbackIp('127.0.0.1')).toBe(true);
    expect(isLoopbackIp('::1')).toBe(true);
    expect(isLoopbackIp('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackIp('203.0.113.5')).toBe(false);

    for (const priv of [
      '127.0.0.1',
      '::1',
      '10.0.0.1',
      '192.168.1.50',
      '172.16.0.1',
      '172.31.255.254',
      '::ffff:10.1.2.3',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'febf::1',
    ]) {
      expect(isPrivateOrLoopbackIp(priv)).toBe(true);
    }

    for (const pub of ['172.15.0.1', '172.32.0.1', '203.0.113.5', '2001:db8::1', 'fc::1', 'fec0::1', 'unknown']) {
      expect(isPrivateOrLoopbackIp(pub)).toBe(false);
    }
  });

  it('reads socket.handshake.address and ignores spoofable x-forwarded-for headers on direct connections', () => {
    const socket = {
      handshake: {
        address: ' 203.0.113.42 ',
        headers: { 'x-forwarded-for': '1.1.1.1', 'x-real-ip': '2.2.2.2' },
      },
    };
    expect(resolveClientIp(socket)).toBe('203.0.113.42');

    // IPv4-mapped direct external peer also ignores spoofed headers and normalizes to IPv4
    expect(
      resolveClientIp({
        handshake: {
          address: '::ffff:203.0.113.5',
          headers: { 'x-forwarded-for': '1.1.1.1' },
        },
      }),
    ).toBe('203.0.113.5');
  });

  it('falls back to unknown when address is missing or blank', () => {
    expect(resolveClientIp({ handshake: {} })).toBe('unknown');
    expect(resolveClientIp({ handshake: { address: '   ' } })).toBe('unknown');
  });

  it('auto-trusts rightmost proxy-appended x-forwarded-for and x-real-ip only on loopback peers', () => {
    // Client spoofed 1.1.1.1; local Nginx appended 203.0.113.5
    expect(
      resolveClientIp({
        handshake: {
          address: '127.0.0.1',
          headers: { 'x-forwarded-for': '1.1.1.1, ::ffff:203.0.113.5' },
        },
      }),
    ).toBe('203.0.113.5');

    // Dual-stack IPv4-mapped loopback ::ffff:127.0.0.1 and IPv6 ::1 are recognized as loopback
    expect(
      resolveClientIp({
        handshake: {
          address: '::ffff:127.0.0.1',
          headers: { 'x-forwarded-for': ['9.9.9.9, 198.51.100.7'] },
        },
      }),
    ).toBe('198.51.100.7');

    // Falls back to x-real-ip when x-forwarded-for is absent or empty
    expect(
      resolveClientIp({
        handshake: {
          address: '::1',
          headers: { 'x-forwarded-for': ' , ', 'x-real-ip': '::ffff:198.51.100.8' },
        },
      }),
    ).toBe('198.51.100.8');

    // trustProxy: false disables header trust even on loopback
    expect(
      resolveClientIp(
        {
          handshake: {
            address: '127.0.0.1',
            headers: { 'x-forwarded-for': '203.0.113.5', 'x-real-ip': '203.0.113.6' },
          },
        },
        { trustProxy: false },
      ),
    ).toBe('127.0.0.1');

    // trustedProxyHops: 2 selects parts[len - 2]
    expect(
      resolveClientIp(
        {
          handshake: {
            address: '10.0.0.2',
            headers: { 'x-forwarded-for': 'spoofed, 198.51.100.22, 10.0.0.1' },
          },
        },
        { trustProxy: true, trustedProxyHops: 2 },
      ),
    ).toBe('198.51.100.22');
  });

  it('parses TRUST_PROXY and TRUST_PROXY_HOPS environment variables safely', () => {
    expect(parseTrustProxyEnv({})).toEqual({ trustProxy: 'auto' });
    expect(parseTrustProxyEnv({ TRUST_PROXY: '0' })).toEqual({ trustProxy: false });
    expect(parseTrustProxyEnv({ TRUST_PROXY: 'false' })).toEqual({ trustProxy: false });
    expect(parseTrustProxyEnv({ TRUST_PROXY: 'true' })).toEqual({ trustProxy: true });
    expect(parseTrustProxyEnv({ TRUST_PROXY: '1' })).toEqual({ trustProxy: true });
    expect(parseTrustProxyEnv({ TRUST_PROXY: '2' })).toEqual({
      trustProxy: true,
      trustedProxyHops: 2,
    });
    expect(parseTrustProxyEnv({ TRUST_PROXY: 'true', TRUST_PROXY_HOPS: '3' })).toEqual({
      trustProxy: true,
      trustedProxyHops: 3,
    });
    expect(parseTrustProxyEnv({ TRUST_PROXY: 'invalid' })).toEqual({ trustProxy: 'auto' });
  });
});

describe('DanmakuHub validation and normalization', () => {
  it('accepts valid submission with authoritative id/timestamp and default nickname', () => {
    const clock = createClock(1_700_000_000_000);
    const hub = new DanmakuHub(['gomoku', 'kof'], { clock: clock.now });

    const res = hub.submit({
      socketId: 'sock-1',
      ip: '198.51.100.1',
      inArenaRoom: true,
      payload: {
        id: 'forged_id',
        timestamp: 123,
        gameId: 'gomoku',
        text: '  绝杀！\n好棋  ',
      },
    });

    expect(res.ok).toBe(true);
    expect(res.message).toBeDefined();
    expect(res.message!.id).toMatch(/^dm_[0-9a-f]{12}$/);
    expect(res.message!.id).not.toBe('forged_id');
    expect(res.message!.timestamp).toBe(1_700_000_000_000);
    expect(res.message!.gameId).toBe('gomoku');
    expect(res.message!.text).toBe('绝杀！ 好棋');
    expect(res.message!.nickname).toBe(DANMAKU_DEFAULT_NICKNAME);
    expect(res.message!.color).toBe('white');
    expect(res.message!.mode).toBe('scroll');
  });

  it('preserves allowlisted colors/modes and falls back invalid values to white/scroll', () => {
    const clock = createClock(10_000);
    const hub = new DanmakuHub(['gomoku'], {
      clock: clock.now,
      socketCooldownMs: 0,
      socketWindowMax: 50,
      ipWindowMax: 50,
      arenaWindowMax: 50,
    });

    for (let i = 0; i < DANMAKU_COLORS.length; i += 1) {
      const color = DANMAKU_COLORS[i];
      const mode = DANMAKU_MODES[i % DANMAKU_MODES.length];
      const res = hub.submit({
        socketId: 'sock-1',
        ip: '198.51.100.2',
        inArenaRoom: true,
        payload: {
          gameId: 'gomoku',
          text: `msg-${i}`,
          nickname: '  特级大师  ',
          color,
          mode,
        },
      });
      expect(res.ok).toBe(true);
      expect(res.message!.color).toBe(color);
      expect(res.message!.mode).toBe(mode);
      expect(res.message!.nickname).toBe('特级大师');
    }

    const fallbackRes = hub.submit({
      socketId: 'sock-1',
      ip: '198.51.100.2',
      inArenaRoom: true,
      payload: {
        gameId: 'gomoku',
        text: 'fallback test',
        nickname: '\u200B\u202E   ',
        color: '#ff0000',
        mode: 'center',
      },
    });
    expect(fallbackRes.ok).toBe(true);
    expect(fallbackRes.message!.nickname).toBe(DANMAKU_DEFAULT_NICKNAME);
    expect(fallbackRes.message!.color).toBe('white');
    expect(fallbackRes.message!.mode).toBe('scroll');

    const longNickRes = hub.submit({
      socketId: 'sock-1',
      ip: '198.51.100.2',
      inArenaRoom: true,
      payload: {
        gameId: 'gomoku',
        text: 'A'.repeat(80),
        nickname: '🌟'.repeat(30),
      },
    });
    expect(longNickRes.ok).toBe(true);
    expect(Array.from(longNickRes.message!.text)).toHaveLength(DANMAKU_MAX_TEXT_LENGTH);
    expect(Array.from(longNickRes.message!.nickname)).toHaveLength(DANMAKU_MAX_NICKNAME_LENGTH);
  });

  it('rejects malformed payloads, invalid gameId, non-room sockets, and empty text without consuming quota', () => {
    const clock = createClock(10_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now });

    for (const badPayload of [null, undefined, 'hello', 42, true, ['gomoku']]) {
      expect(
        hub.submit({ socketId: 's-payload', ip: '1.2.3.4', inArenaRoom: true, payload: badPayload }),
      ).toEqual({ ok: false, error: '弹幕参数格式错误' });
    }

    for (const badGameId of [undefined, 123, 'unknown', 'constructor', '__proto__']) {
      expect(
        hub.submit({
          socketId: 's-game',
          ip: '1.2.3.4',
          inArenaRoom: true,
          payload: { gameId: badGameId, text: 'hi' },
        }),
      ).toEqual({ ok: false, error: '无效的擂台房间' });
    }

    expect(
      hub.submit({
        socketId: 's1',
        ip: '1.2.3.4',
        inArenaRoom: false,
        payload: { gameId: 'gomoku', text: 'hi' },
      }),
    ).toEqual({ ok: false, error: '请先进入该擂台再发送弹幕' });

    expect(
      hub.submit({
        socketId: 's1',
        ip: '1.2.3.4',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: ' \r\n\t\u200B\u202E\uFEFF ' },
      }),
    ).toEqual({ ok: false, error: '弹幕内容不能为空' });

    expect(hub.getHistory('gomoku')).toEqual([]);

    // Immediately submitting a valid message succeeds (failed validations below reject-flood cap did not consume send quota)
    const okRes = hub.submit({
      socketId: 's1',
      ip: '1.2.3.4',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: '正常弹幕' },
    });
    expect(okRes.ok).toBe(true);
  });

  it('enforces raw text/nickname hard length limits and per-socket reject-rate guard before sanitization', () => {
    const clock = createClock(10_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now });

    // Non-string text rejected immediately
    expect(
      hub.submit({
        socketId: 's-raw-1',
        ip: '198.51.100.30',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 12345 },
      }),
    ).toEqual({ ok: false, error: '弹幕内容不能为空' });

    // Oversized raw payloads (including 100KB ASCII and 100KB invisible chars) rejected with '弹幕内容过长'
    expect(
      hub.submit({
        socketId: 's-raw-1',
        ip: '198.51.100.30',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'a'.repeat(100_000) },
      }),
    ).toEqual({ ok: false, error: '弹幕内容过长' });

    expect(
      hub.submit({
        socketId: 's-raw-1',
        ip: '198.51.100.30',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: '\u200B'.repeat(100_000) },
      }),
    ).toEqual({ ok: false, error: '弹幕内容过长' });

    expect(
      hub.submit({
        socketId: 's-raw-1',
        ip: '198.51.100.30',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'a'.repeat(MAX_RAW_TEXT_LENGTH + 1) },
      }),
    ).toEqual({ ok: false, error: '弹幕内容过长' });

    // Oversized raw nickname rejected with '昵称过长'
    expect(
      hub.submit({
        socketId: 's-raw-1',
        ip: '198.51.100.30',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'ok', nickname: 'n'.repeat(MAX_RAW_NICKNAME_LENGTH + 1) },
      }),
    ).toEqual({ ok: false, error: '昵称过长' });

    // Exact boundary lengths are allowed and truncated safely to display caps
    const boundaryOk = hub.submit({
      socketId: 's-boundary',
      ip: '198.51.100.31',
      inArenaRoom: true,
      payload: {
        gameId: 'gomoku',
        text: 'a'.repeat(MAX_RAW_TEXT_LENGTH),
        nickname: 'n'.repeat(MAX_RAW_NICKNAME_LENGTH),
      },
    });
    expect(boundaryOk.ok).toBe(true);
    expect(boundaryOk.message!.text).toHaveLength(DANMAKU_MAX_TEXT_LENGTH);
    expect(boundaryOk.message!.nickname).toHaveLength(DANMAKU_MAX_NICKNAME_LENGTH);

    // 12 rapid invalid submissions trigger per-socket reject-rate guard
    for (let i = 0; i < 12; i += 1) {
      const res = hub.submit({
        socketId: 's-spam',
        ip: '198.51.100.32',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: '\u200B'.repeat(100_000) },
      });
      expect(res).toEqual({ ok: false, error: '弹幕内容过长' });
    }

    clock.advance(2_000); // 8000ms remaining in 10s reject window
    const throttled = hub.submit({
      socketId: 's-spam',
      ip: '198.51.100.32',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'valid text now blocked by reject guard' },
    });
    expect(throttled).toEqual({
      ok: false,
      error: '操作过于频繁，请稍后再试',
      retryAfterMs: 8_000,
    });

    // Different socket is unaffected
    expect(
      hub.submit({
        socketId: 's-clean',
        ip: '198.51.100.33',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'clean socket ok' },
      }).ok,
    ).toBe(true);

    // After 10s reject window expires, s-spam can send again
    clock.advance(8_000);
    expect(
      hub.submit({
        socketId: 's-spam',
        ip: '198.51.100.32',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'recovered' },
      }).ok,
    ).toBe(true);
  });
});

describe('DanmakuHub ring buffer and arena isolation', () => {
  it('retains strictly the last 40 messages in chronological order and isolates arenas', () => {
    const clock = createClock(1_000);
    const hub = new DanmakuHub(['gomoku', 'kof'], {
      clock: clock.now,
      socketCooldownMs: 0,
      socketWindowMax: 100,
      ipWindowMax: 100,
      arenaWindowMax: 100,
    });

    for (let i = 1; i <= 50; i += 1) {
      clock.advance(10);
      const res = hub.submit({
        socketId: 's-gomoku',
        ip: '10.1.1.1',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: `gomoku-${i}` },
      });
      expect(res.ok).toBe(true);
    }

    const kofRes = hub.submit({
      socketId: 's-kof',
      ip: '10.1.1.2',
      inArenaRoom: true,
      payload: { gameId: 'kof', text: 'KO!' },
    });
    expect(kofRes.ok).toBe(true);

    const gomokuHistory = hub.getHistory('gomoku');
    expect(gomokuHistory).toHaveLength(DANMAKU_HISTORY_LIMIT);
    expect(gomokuHistory[0].text).toBe('gomoku-11');
    expect(gomokuHistory[gomokuHistory.length - 1].text).toBe('gomoku-50');
    for (let i = 1; i < gomokuHistory.length; i += 1) {
      expect(gomokuHistory[i].timestamp).toBeGreaterThan(gomokuHistory[i - 1].timestamp);
    }

    // Per-arena isolation and unknown game fallback
    const kofHistory = hub.getHistory('kof');
    expect(kofHistory).toHaveLength(1);
    expect(kofHistory[0].text).toBe('KO!');
    expect(hub.getHistory('nonexistent')).toEqual([]);

    // Returned array is a shallow copy
    gomokuHistory.pop();
    expect(hub.getHistory('gomoku')).toHaveLength(DANMAKU_HISTORY_LIMIT);
  });
});

describe('DanmakuHub rate limits', () => {
  it('enforces per-socket cooldown (1500ms) with accurate retryAfterMs and minimum 100ms floor', () => {
    const clock = createClock(10_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now });

    expect(
      hub.submit({
        socketId: 's1',
        ip: '10.0.0.1',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'first' },
      }).ok,
    ).toBe(true);

    clock.advance(500);
    const tooFast = hub.submit({
      socketId: 's1',
      ip: '10.0.0.1',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'second' },
    });
    expect(tooFast).toEqual({
      ok: false,
      error: '发送太快，请稍候再发',
      retryAfterMs: 1000,
    });

    // Near boundary (< 100ms remaining) rounds up to >= 100ms
    clock.advance(950); // 1450ms elapsed -> 50ms remaining
    const nearEnd = hub.submit({
      socketId: 's1',
      ip: '10.0.0.1',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'second' },
    });
    expect(nearEnd).toEqual({
      ok: false,
      error: '发送太快，请稍候再发',
      retryAfterMs: 100,
    });

    // Exactly at 1500ms -> accepted (prior failed attempts did not reset cooldown)
    clock.advance(50);
    const accepted = hub.submit({
      socketId: 's1',
      ip: '10.0.0.1',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'second' },
    });
    expect(accepted.ok).toBe(true);
  });

  it('rejects duplicate text within 8s case-insensitively without blocking different text', () => {
    const clock = createClock(20_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now });

    expect(
      hub.submit({
        socketId: 's1',
        ip: '10.0.0.1',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'GG WP' },
      }).ok,
    ).toBe(true);

    // Past 1.5s socket cooldown, within 8s duplicate guard
    clock.advance(2_000);
    const dup = hub.submit({
      socketId: 's1',
      ip: '10.0.0.1',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: '  gg   wp  ' },
    });
    expect(dup).toEqual({
      ok: false,
      error: '请勿重复刷屏',
      retryAfterMs: 6000,
    });

    // Different text succeeds immediately (duplicate rejection was not recorded)
    const diff = hub.submit({
      socketId: 's1',
      ip: '10.0.0.1',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'Nice move!' },
    });
    expect(diff.ok).toBe(true);

    // Repeating the latest text after full 8s succeeds
    clock.advance(8_000);
    const afterWindow = hub.submit({
      socketId: 's1',
      ip: '10.0.0.1',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'nice move!' },
    });
    expect(afterWindow.ok).toBe(true);
  });

  it('catches duplicate text disguised with invisible format chars like soft hyphen (666 vs 666\\u00AD)', () => {
    const clock = createClock(30_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now });

    expect(
      hub.submit({
        socketId: 's-dup',
        ip: '10.0.0.5',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: '666' },
      }).ok,
    ).toBe(true);

    clock.advance(2_000);
    const disguisedDup = hub.submit({
      socketId: 's-dup',
      ip: '10.0.0.5',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: '666\u00AD' },
    });
    expect(disguisedDup).toEqual({
      ok: false,
      error: '请勿重复刷屏',
      retryAfterMs: 6_000,
    });
  });

  it('shares per-IP quota across IPv4 and IPv4-mapped IPv6 forms of the same address', () => {
    const clock = createClock(10_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now, ipWindowMax: 2 });

    expect(
      hub.submit({
        socketId: 'v4-sock',
        ip: '203.0.113.5',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'first' },
      }).ok,
    ).toBe(true);

    expect(
      hub.submit({
        socketId: 'v6-mapped-sock',
        ip: '::ffff:203.0.113.5',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'second' },
      }).ok,
    ).toBe(true);

    const blocked = hub.submit({
      socketId: 'v6-mapped-sock-2',
      ip: '::FFFF:203.0.113.5',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'third' },
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toBe('当前网络发送过于频繁，请稍后再试');
  });

  it('enforces per-socket sliding window (5 messages / 15s)', () => {
    const clock = createClock(0);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now });

    // Send 5 distinct messages at t = 0, 2000, 4000, 6000, 8000
    for (let i = 0; i < 5; i += 1) {
      clock.set(i * 2_000);
      const res = hub.submit({
        socketId: 's1',
        ip: '10.0.0.1',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: `msg-${i}` },
      });
      expect(res.ok).toBe(true);
    }

    // At t = 10_000 (past 1.5s cooldown), 6th message hits 5/15s window; oldest is at t=0 -> 5000ms left
    clock.set(10_000);
    const blocked = hub.submit({
      socketId: 's1',
      ip: '10.0.0.1',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'msg-5' },
    });
    expect(blocked).toEqual({
      ok: false,
      error: '弹幕频率过高，请稍后再试',
      retryAfterMs: 5000,
    });

    // At t = 15_000, the t=0 entry expires -> accepted
    clock.set(15_000);
    const unblocked = hub.submit({
      socketId: 's1',
      ip: '10.0.0.1',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'msg-5' },
    });
    expect(unblocked.ok).toBe(true);
  });

  it('enforces per-IP sliding window across distinct sockets (15 messages / 15s)', () => {
    const clock = createClock(1_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now });

    for (let i = 0; i < 15; i += 1) {
      const res = hub.submit({
        socketId: `sock-${i}`,
        ip: '198.51.100.9',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: `ip-msg-${i}` },
      });
      expect(res.ok).toBe(true);
    }

    clock.advance(1_000); // t = 2_000; oldest IP timestamp at t = 1_000 -> 14_000ms left
    const ipBlocked = hub.submit({
      socketId: 'sock-15',
      ip: '198.51.100.9',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'ip-msg-15' },
    });
    expect(ipBlocked).toEqual({
      ok: false,
      error: '当前网络发送过于频繁，请稍后再试',
      retryAfterMs: 14_000,
    });

    // Another IP is unaffected
    const otherIp = hub.submit({
      socketId: 'sock-other',
      ip: '198.51.100.10',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'other-ip' },
    });
    expect(otherIp.ok).toBe(true);

    // After 15s from t = 1_000 (t = 16_000), original IP can send again
    clock.set(16_000);
    const recovered = hub.submit({
      socketId: 'sock-15',
      ip: '198.51.100.9',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'ip-msg-15' },
    });
    expect(recovered.ok).toBe(true);
  });

  it('enforces per-arena global burst throttle (30 messages / 5s) independently per arena', () => {
    const clock = createClock(5_000);
    const hub = new DanmakuHub(['gomoku', 'kof'], { clock: clock.now });

    for (let i = 0; i < 30; i += 1) {
      const res = hub.submit({
        socketId: `burst-sock-${i}`,
        ip: `203.0.113.${i + 1}`,
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: `burst-${i}` },
      });
      expect(res.ok).toBe(true);
    }

    clock.advance(1_000); // t = 6_000; oldest arena timestamp at t = 5_000 -> 4000ms left
    const throttled = hub.submit({
      socketId: 'burst-sock-30',
      ip: '203.0.113.99',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'burst-30' },
    });
    expect(throttled).toEqual({
      ok: false,
      error: '擂台弹幕太火爆啦，请稍后再试',
      retryAfterMs: 4000,
    });

    // Another arena is not throttled
    const kofAllowed = hub.submit({
      socketId: 'burst-sock-kof',
      ip: '203.0.113.100',
      inArenaRoom: true,
      payload: { gameId: 'kof', text: 'kof-ok' },
    });
    expect(kofAllowed.ok).toBe(true);

    // After 5s window expires (t = 10_000), gomoku accepts again
    clock.set(10_000);
    const resumed = hub.submit({
      socketId: 'burst-sock-30',
      ip: '203.0.113.99',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'burst-30' },
    });
    expect(resumed.ok).toBe(true);
  });
});

describe('DanmakuHub cleanup and memory bounds', () => {
  it('clears per-socket state on handleDisconnect without bypassing per-IP limits', () => {
    const clock = createClock(10_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now, ipWindowMax: 2 });

    expect(
      hub.submit({
        socketId: 's1',
        ip: '198.51.100.55',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'hello' },
      }).ok,
    ).toBe(true);

    // Still in cooldown before disconnect
    expect(
      hub.submit({
        socketId: 's1',
        ip: '198.51.100.55',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'hello' },
      }).ok,
    ).toBe(false);

    // Disconnect clears per-socket cooldown/duplicate state
    hub.handleDisconnect('s1');
    expect(
      hub.submit({
        socketId: 's1',
        ip: '198.51.100.55',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'hello' },
      }).ok,
    ).toBe(true);

    // Disconnect again cannot bypass per-IP limit (2/15s already consumed)
    hub.handleDisconnect('s1');
    const ipBlocked = hub.submit({
      socketId: 's1',
      ip: '198.51.100.55',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'third' },
    });
    expect(ipBlocked.ok).toBe(false);
    expect(ipBlocked.error).toBe('当前网络发送过于频繁，请稍后再试');
  });

  it('prunes expired buckets via pruneExpired and lazily prunes stale IP buckets above 500 entries', () => {
    const clock = createClock(0);
    const hub = new DanmakuHub(['gomoku'], {
      clock: clock.now,
      arenaWindowMax: 1_000,
    });

    for (let i = 0; i < 505; i += 1) {
      const res = hub.submit({
        socketId: `many-sock-${i}`,
        ip: `10.0.${Math.floor(i / 256)}.${i % 256}`,
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: `m-${i}` },
      });
      expect(res.ok).toBe(true);
    }

    const internal = hub as unknown as {
      ipBuckets: Map<string, number[]>;
      arenaBuckets: Map<string, number[]>;
      socketState: Map<string, unknown>;
    };
    expect(internal.ipBuckets.size).toBe(505);

    // Advance past all sliding windows (15s) and send 1 more message -> lazy prune cleans stale IP/socket buckets
    clock.advance(20_000);
    const triggerRes = hub.submit({
      socketId: 'fresh-sock',
      ip: '192.0.2.1',
      inArenaRoom: true,
      payload: { gameId: 'gomoku', text: 'fresh' },
    });
    expect(triggerRes.ok).toBe(true);
    expect(internal.ipBuckets.size).toBe(1);
    expect(internal.socketState.size).toBe(1);

    // Active buckets are preserved when pruneExpired runs before expiry
    hub.pruneExpired(clock.now() + 1_000);
    expect(internal.ipBuckets.size).toBe(1);
    expect(internal.arenaBuckets.size).toBe(1);
    expect(internal.socketState.size).toBe(1);

    // Explicit pruneExpired after all windows expire removes remaining buckets
    hub.pruneExpired(clock.now() + 20_000);
    expect(internal.ipBuckets.size).toBe(0);
    expect(internal.arenaBuckets.size).toBe(0);
    expect(internal.socketState.size).toBe(0);
  });

  it('cleans rejectBuckets on handleDisconnect and pruneExpired without tracking accepted messages', () => {
    const clock = createClock(10_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now });
    const internal = hub as unknown as { rejectBuckets: Map<string, number[]> };

    // Accepted messages do NOT populate rejectBuckets
    expect(
      hub.submit({
        socketId: 'good-sock',
        ip: '198.51.100.70',
        inArenaRoom: true,
        payload: { gameId: 'gomoku', text: 'good' },
      }).ok,
    ).toBe(true);
    expect(internal.rejectBuckets.size).toBe(0);

    // Rejected messages populate rejectBuckets
    hub.submit({
      socketId: 'bad-sock-1',
      ip: '198.51.100.71',
      inArenaRoom: true,
      payload: null,
    });
    hub.submit({
      socketId: 'bad-sock-2',
      ip: '198.51.100.72',
      inArenaRoom: true,
      payload: null,
    });
    expect(internal.rejectBuckets.size).toBe(2);

    // handleDisconnect removes only that socket's reject bucket
    hub.handleDisconnect('bad-sock-1');
    expect(internal.rejectBuckets.has('bad-sock-1')).toBe(false);
    expect(internal.rejectBuckets.has('bad-sock-2')).toBe(true);

    // pruneExpired removes expired reject buckets after 10s
    hub.pruneExpired(clock.now() + 10_000);
    expect(internal.rejectBuckets.size).toBe(0);
  });
});

interface RecordedEvent {
  event: string;
  args: unknown[];
}

interface MockSocket extends DanmakuSocketLike {
  emitted: RecordedEvent[];
  trigger(event: string, ...args: unknown[]): void;
}

function createMockSocketHarness(
  danmakuHub: DanmakuHub,
  proxyIpOptions?: ResolveClientIpOptions,
) {
  const sockets = new Map<string, MockSocket>();
  const roomMembers = new Map<string, Set<string>>();
  const trace: string[] = [];

  const io: DanmakuBroadcaster = {
    to(room: string) {
      return {
        emit(event: string, ...args: unknown[]) {
          trace.push(`io.to(${room}).emit(${event})`);
          const memberIds = roomMembers.get(room);
          if (!memberIds) return;
          for (const id of memberIds) {
            const member = sockets.get(id);
            if (member) {
              member.emitted.push({ event, args });
              trace.push(`deliver:${id}:${event}`);
            }
          }
        },
      };
    },
  };

  function connectSocket(
    id: string,
    handshake: DanmakuSocketLike['handshake'] = { address: '203.0.113.10' },
  ): MockSocket {
    const rooms = new Set<string>(['lobby']);
    const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
    const emitted: RecordedEvent[] = [];

    const addRoom = (room: string) => {
      rooms.add(room);
      let members = roomMembers.get(room);
      if (!members) {
        members = new Set();
        roomMembers.set(room, members);
      }
      members.add(id);
    };

    const removeRoom = (room: string) => {
      rooms.delete(room);
      roomMembers.get(room)?.delete(id);
    };

    addRoom('lobby');

    const socket: MockSocket = {
      id,
      rooms,
      handshake,
      emitted,
      join(room: string) {
        addRoom(room);
      },
      leave(room: string) {
        removeRoom(room);
      },
      emit(event: string, ...args: unknown[]) {
        emitted.push({ event, args });
        trace.push(`socket:${id}.emit(${event})`);
      },
      on(event: string, listener: (...args: unknown[]) => void) {
        const list = listeners.get(event) ?? [];
        list.push(listener);
        listeners.set(event, list);
      },
      trigger(event: string, ...args: unknown[]) {
        const list = listeners.get(event) ?? [];
        for (const fn of list) {
          fn(...args);
        }
        if (event === 'disconnect') {
          for (const room of Array.from(rooms)) {
            removeRoom(room);
          }
          sockets.delete(id);
        }
      },
    };

    sockets.set(id, socket);
    attachDanmakuSocketHandlers({ io, socket, danmakuHub, proxyIpOptions });
    return socket;
  }

  return { io, trace, connectSocket };
}

describe('attachDanmakuSocketHandlers integration', () => {
  it('delivers danmaku:history on watch:arena, enforces room isolation, and invokes ack strictly BEFORE danmaku:new broadcast', () => {
    const clock = createClock(100_000);
    const hub = new DanmakuHub(['gomoku', 'kof'], { clock: clock.now });
    const harness = createMockSocketHarness(hub);

    const gomokuSender = harness.connectSocket('s-gomoku-1', { address: '203.0.113.1' });
    const gomokuWatcher = harness.connectSocket('s-gomoku-2', { address: '203.0.113.2' });
    const kofWatcher = harness.connectSocket('s-kof-1', { address: '203.0.113.3' });
    const lobbyWatcher = harness.connectSocket('s-lobby-1', { address: '203.0.113.4' });

    gomokuSender.trigger('watch:arena', 'gomoku');
    gomokuWatcher.trigger('watch:arena', 'gomoku');
    kofWatcher.trigger('watch:arena', 'kof');

    // Initial watch:arena emits empty danmaku:history for each arena
    expect(gomokuSender.emitted).toEqual([
      { event: 'danmaku:history', args: [{ gameId: 'gomoku', items: [] }] },
    ]);
    expect(kofWatcher.emitted).toEqual([
      { event: 'danmaku:history', args: [{ gameId: 'kof', items: [] }] },
    ]);
    expect(lobbyWatcher.emitted).toEqual([]);

    // Send danmaku in gomoku and record ordering between ack and broadcast
    harness.trace.length = 0;
    let ackResponse: DanmakuSendAck | undefined;
    gomokuSender.trigger(
      'danmaku:send',
      { gameId: 'gomoku', text: '绝杀好棋！', nickname: '棋圣', color: 'gold', mode: 'top' },
      (res: DanmakuSendAck) => {
        harness.trace.push('ack:s-gomoku-1');
        ackResponse = res;
      },
    );

    expect(ackResponse?.ok).toBe(true);
    const sentMsg = ackResponse!.message!;
    expect(sentMsg.gameId).toBe('gomoku');
    expect(sentMsg.text).toBe('绝杀好棋！');

    // Verify ack was invoked strictly BEFORE io.to('arena:gomoku').emit('danmaku:new', ...)
    const ackIdx = harness.trace.indexOf('ack:s-gomoku-1');
    const broadcastIdx = harness.trace.indexOf('io.to(arena:gomoku).emit(danmaku:new)');
    expect(ackIdx).toBeGreaterThanOrEqual(0);
    expect(broadcastIdx).toBeGreaterThan(ackIdx);

    // Room isolation: both gomoku sockets received danmaku:new; kof and lobby received NOTHING
    const gomoku1New = gomokuSender.emitted.filter((e) => e.event === 'danmaku:new');
    const gomoku2New = gomokuWatcher.emitted.filter((e) => e.event === 'danmaku:new');
    const kofNew = kofWatcher.emitted.filter((e) => e.event === 'danmaku:new');
    const lobbyNew = lobbyWatcher.emitted.filter((e) => e.event === 'danmaku:new');
    expect(gomoku1New).toHaveLength(1);
    expect(gomoku2New).toHaveLength(1);
    expect(gomoku1New[0].args[0]).toEqual(sentMsg);
    expect(kofNew).toHaveLength(0);
    expect(lobbyNew).toHaveLength(0);

    // Lobby socket cannot send to gomoku
    let lobbyAck: DanmakuSendAck | undefined;
    lobbyWatcher.trigger(
      'danmaku:send',
      { gameId: 'gomoku', text: '偷渡弹幕' },
      (res: DanmakuSendAck) => {
        lobbyAck = res;
      },
    );
    expect(lobbyAck).toEqual({ ok: false, error: '请先进入该擂台再发送弹幕' });

    // Late joiner switching into gomoku receives danmaku:history containing sentMsg
    kofWatcher.emitted.length = 0;
    kofWatcher.trigger('watch:arena', 'gomoku');
    expect(kofWatcher.rooms.has('arena:kof')).toBe(false);
    expect(kofWatcher.rooms.has('arena:gomoku')).toBe(true);
    expect(kofWatcher.emitted).toHaveLength(1);
    const historyEvent = kofWatcher.emitted[0].args[0] as DanmakuHistoryPayload;
    expect(historyEvent.gameId).toBe('gomoku');
    expect(historyEvent.items).toEqual([sentMsg]);
  });

  it('handles malformed/null payloads, missing ack, non-function ack, and throwing ack safely', () => {
    const clock = createClock(100_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now, socketCooldownMs: 0 });
    const harness = createMockSocketHarness(hub);

    const sock = harness.connectSocket('s-edge', { address: '203.0.113.20' });
    const watcher = harness.connectSocket('s-watch', { address: '203.0.113.21' });
    sock.trigger('watch:arena', 'gomoku');
    watcher.trigger('watch:arena', 'gomoku');

    // Malformed/null payloads with ack
    const malformedResponses: DanmakuSendAck[] = [];
    for (const bad of [null, undefined, 'bad', ['arr']]) {
      sock.trigger('danmaku:send', bad, (res: DanmakuSendAck) => malformedResponses.push(res));
    }
    expect(malformedResponses).toHaveLength(4);
    for (const r of malformedResponses) {
      expect(r).toEqual({ ok: false, error: '弹幕参数格式错误' });
    }

    // Missing ack and non-function ack still broadcast valid messages without throwing
    expect(() => {
      sock.trigger('danmaku:send', { gameId: 'gomoku', text: 'no-ack-msg' });
      sock.trigger('danmaku:send', { gameId: 'gomoku', text: 'non-fn-ack-msg' }, 'not-a-fn');
    }).not.toThrow();

    // Throwing ack callback is isolated and MUST NOT prevent danmaku:new broadcast
    expect(() => {
      sock.trigger('danmaku:send', { gameId: 'gomoku', text: 'throwing-ack-msg' }, () => {
        throw new Error('broken ack callback');
      });
    }).not.toThrow();

    const receivedTexts = watcher.emitted
      .filter((e) => e.event === 'danmaku:new')
      .map((e) => (e.args[0] as DanmakuMessage).text);
    expect(receivedTexts).toEqual(['no-ack-msg', 'non-fn-ack-msg', 'throwing-ack-msg']);
  });

  it('cleans per-socket state on disconnect while preserving per-IP limits across reconnects behind a loopback proxy', () => {
    const clock = createClock(100_000);
    const hub = new DanmakuHub(['gomoku'], { clock: clock.now, ipWindowMax: 2 });
    const harness = createMockSocketHarness(hub, { trustProxy: 'auto' });

    const proxyHandshake = {
      address: '::ffff:127.0.0.1',
      headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.88' },
    };

    const s1 = harness.connectSocket('s-disc-1', proxyHandshake);
    s1.trigger('watch:arena', 'gomoku');

    let res1: DanmakuSendAck | undefined;
    s1.trigger('danmaku:send', { gameId: 'gomoku', text: 'first' }, (r: DanmakuSendAck) => {
      res1 = r;
    });
    expect(res1?.ok).toBe(true);

    // Same socket is in 1.5s cooldown
    let resCooldown: DanmakuSendAck | undefined;
    s1.trigger('danmaku:send', { gameId: 'gomoku', text: 'second' }, (r: DanmakuSendAck) => {
      resCooldown = r;
    });
    expect(resCooldown?.ok).toBe(false);
    expect(resCooldown?.error).toBe('发送太快，请稍候再发');

    // Disconnect clears per-socket cooldown; reconnecting with same resolved IP (even with different spoofed left XFF) consumes 2nd IP slot
    s1.trigger('disconnect');
    const s2 = harness.connectSocket('s-disc-2', {
      address: '127.0.0.1',
      headers: { 'x-forwarded-for': '9.9.9.9, ::ffff:198.51.100.88' },
    });
    s2.trigger('watch:arena', 'gomoku');

    let res2: DanmakuSendAck | undefined;
    s2.trigger('danmaku:send', { gameId: 'gomoku', text: 'second' }, (r: DanmakuSendAck) => {
      res2 = r;
    });
    expect(res2?.ok).toBe(true);

    // Disconnect and reconnect a 3rd time -> still blocked by per-IP limit (2/15s)
    s2.trigger('disconnect');
    const s3 = harness.connectSocket('s-disc-3', {
      address: '::1',
      headers: { 'x-real-ip': '198.51.100.88' },
    });
    s3.trigger('watch:arena', 'gomoku');

    let res3: DanmakuSendAck | undefined;
    s3.trigger('danmaku:send', { gameId: 'gomoku', text: 'third' }, (r: DanmakuSendAck) => {
      res3 = r;
    });
    expect(res3?.ok).toBe(false);
    expect(res3?.error).toBe('当前网络发送过于频繁，请稍后再试');
  });
});
