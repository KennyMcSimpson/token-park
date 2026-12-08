import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  computeEloDelta,
  type AvatarId,
  type FeedItem,
  type HeatmapPoint,
  type LeaderboardRow,
  type Side,
} from '@token-park/shared';

export interface MatchRecordInput {
  id: string;
  gameId: string;
  gameName: string;
  red: { name: string; modelLabel: string; avatar: AvatarId; tokensUsed: number; streak: number };
  blue: { name: string; modelLabel: string; avatar: AvatarId; tokensUsed: number; streak: number };
  winnerSide: Side | 'draw';
  winReason: string;
  totalTokens: number;
}

export class ParkDatabase {
  private db: DatabaseSync;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, 'token-park.db');
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS players (
        name TEXT PRIMARY KEY,
        model_label TEXT NOT NULL,
        avatar TEXT NOT NULL,
        elo INTEGER NOT NULL DEFAULT 1200,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        draws INTEGER NOT NULL DEFAULT 0,
        best_streak INTEGER NOT NULL DEFAULT 0,
        tokens_used INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        game_id TEXT NOT NULL,
        game_name TEXT NOT NULL,
        red_name TEXT NOT NULL,
        blue_name TEXT NOT NULL,
        winner_side TEXT NOT NULL,
        win_reason TEXT NOT NULL,
        tokens INTEGER NOT NULL DEFAULT 0,
        finished_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS daily_tokens (
        date TEXT PRIMARY KEY,
        tokens INTEGER NOT NULL DEFAULT 0,
        matches INTEGER NOT NULL DEFAULT 0
      );
    `);
  }

  private ensurePlayer(name: string, modelLabel: string, avatar: AvatarId): LeaderboardRow {
    const existing = this.db
      .prepare('SELECT * FROM players WHERE name = ?')
      .get(name) as Record<string, unknown> | undefined;

    if (existing) {
      return {
        name: String(existing.name),
        modelLabel: String(existing.model_label),
        avatar: existing.avatar as AvatarId,
        elo: Number(existing.elo),
        wins: Number(existing.wins),
        losses: Number(existing.losses),
        draws: Number(existing.draws),
        bestStreak: Number(existing.best_streak),
        tokensUsed: Number(existing.tokens_used),
      };
    }

    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO players (name, model_label, avatar, elo, wins, losses, draws, best_streak, tokens_used, updated_at)
         VALUES (?, ?, ?, 1200, 0, 0, 0, 0, 0, ?)`,
      )
      .run(name, modelLabel, avatar, now);

    return {
      name,
      modelLabel,
      avatar,
      elo: 1200,
      wins: 0,
      losses: 0,
      draws: 0,
      bestStreak: 0,
      tokensUsed: 0,
    };
  }

  recordMatch(input: MatchRecordInput): void {
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);

    const redRow = this.ensurePlayer(input.red.name, input.red.modelLabel, input.red.avatar);
    const blueRow = this.ensurePlayer(input.blue.name, input.blue.modelLabel, input.blue.avatar);

    let redElo = redRow.elo;
    let blueElo = blueRow.elo;
    let redWins = redRow.wins;
    let redLosses = redRow.losses;
    let redDraws = redRow.draws;
    let blueWins = blueRow.wins;
    let blueLosses = blueRow.losses;
    let blueDraws = blueRow.draws;

    if (input.winnerSide === 'red') {
      const { winnerDelta, loserDelta } = computeEloDelta(redRow.elo, blueRow.elo, false);
      redElo += winnerDelta;
      blueElo = Math.max(800, blueElo + loserDelta);
      redWins += 1;
      blueLosses += 1;
    } else if (input.winnerSide === 'blue') {
      const { winnerDelta, loserDelta } = computeEloDelta(blueRow.elo, redRow.elo, false);
      blueElo += winnerDelta;
      redElo = Math.max(800, redElo + loserDelta);
      blueWins += 1;
      redLosses += 1;
    } else {
      const { winnerDelta, loserDelta } = computeEloDelta(redRow.elo, blueRow.elo, true);
      redElo += winnerDelta;
      blueElo += loserDelta;
      redDraws += 1;
      blueDraws += 1;
    }

    const updatePlayer = this.db.prepare(
      `UPDATE players
       SET model_label = ?, avatar = ?, elo = ?, wins = ?, losses = ?, draws = ?, best_streak = ?, tokens_used = ?, updated_at = ?
       WHERE name = ?`,
    );

    updatePlayer.run(
      input.red.modelLabel,
      input.red.avatar,
      redElo,
      redWins,
      redLosses,
      redDraws,
      Math.max(redRow.bestStreak, input.red.streak),
      redRow.tokensUsed + input.red.tokensUsed,
      now,
      input.red.name,
    );

    updatePlayer.run(
      input.blue.modelLabel,
      input.blue.avatar,
      blueElo,
      blueWins,
      blueLosses,
      blueDraws,
      Math.max(blueRow.bestStreak, input.blue.streak),
      blueRow.tokensUsed + input.blue.tokensUsed,
      now,
      input.blue.name,
    );

    this.db
      .prepare(
        `INSERT OR REPLACE INTO matches (id, game_id, game_name, red_name, blue_name, winner_side, win_reason, tokens, finished_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.gameId,
        input.gameName,
        input.red.name,
        input.blue.name,
        input.winnerSide,
        input.winReason,
        input.totalTokens,
        now,
      );

    this.db
      .prepare(
        `INSERT INTO daily_tokens (date, tokens, matches) VALUES (?, ?, 1)
         ON CONFLICT(date) DO UPDATE SET tokens = tokens + excluded.tokens, matches = matches + 1`,
      )
      .run(today, input.totalTokens);
  }

  getTotals(): { totalTokens: number; totalMatches: number } {
    const row = this.db
      .prepare('SELECT COALESCE(SUM(tokens), 0) AS tokens, COALESCE(SUM(matches), 0) AS matches FROM daily_tokens')
      .get() as Record<string, unknown>;
    return {
      totalTokens: Number(row?.tokens ?? 0),
      totalMatches: Number(row?.matches ?? 0),
    };
  }

  getLeaderboard(limit = 12): LeaderboardRow[] {
    const rows = this.db
      .prepare(
        `SELECT name, model_label, avatar, elo, wins, losses, draws, best_streak, tokens_used
         FROM players
         ORDER BY elo DESC, wins DESC
         LIMIT ?`,
      )
      .all(limit) as Record<string, unknown>[];

    return rows.map((r) => ({
      name: String(r.name),
      modelLabel: String(r.model_label),
      avatar: r.avatar as AvatarId,
      elo: Number(r.elo),
      wins: Number(r.wins),
      losses: Number(r.losses),
      draws: Number(r.draws),
      bestStreak: Number(r.best_streak),
      tokensUsed: Number(r.tokens_used),
    }));
  }

  getHeatmap(days = 84): HeatmapPoint[] {
    const map = new Map<string, { tokens: number; matches: number }>();
    const rows = this.db
      .prepare('SELECT date, tokens, matches FROM daily_tokens ORDER BY date DESC LIMIT ?')
      .all(days) as Record<string, unknown>[];
    for (const r of rows) {
      map.set(String(r.date), { tokens: Number(r.tokens), matches: Number(r.matches) });
    }

    const result: HeatmapPoint[] = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setUTCDate(now.getUTCDate() - i);
      const key = d.toISOString().slice(0, 10);
      const found = map.get(key);
      result.push({
        date: key,
        tokens: found?.tokens ?? 0,
        matches: found?.matches ?? 0,
      });
    }
    return result;
  }

  getRecentFeed(limit = 10): FeedItem[] {
    const rows = this.db
      .prepare(
        `SELECT id, game_id, game_name, red_name, blue_name, winner_side, win_reason, tokens, finished_at
         FROM matches
         ORDER BY finished_at DESC
         LIMIT ?`,
      )
      .all(limit) as Record<string, unknown>[];

    return rows.map((r) => {
      const winnerSide = r.winner_side as Side | 'draw';
      const redName = String(r.red_name);
      const blueName = String(r.blue_name);
      return {
        id: String(r.id),
        gameId: String(r.game_id),
        gameName: String(r.game_name),
        winnerName: winnerSide === 'blue' ? blueName : redName,
        loserName: winnerSide === 'blue' ? redName : blueName,
        winnerSide,
        winReason: String(r.win_reason),
        tokens: Number(r.tokens),
        timestamp: Number(r.finished_at),
      };
    });
  }

  close(): void {
    this.db.close();
  }
}
