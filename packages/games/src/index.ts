import type { GamePlugin } from '@token-park/shared';
import { gomokuPlugin } from './gomoku.js';
import { xiangqiPlugin } from './xiangqi.js';
import { kofPlugin } from './kof.js';

export * from './gomoku.js';
export * from './xiangqi.js';
export * from './kof.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const GAME_PLUGINS: GamePlugin<any, any>[] = [
  gomokuPlugin,
  xiangqiPlugin,
  kofPlugin,
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getGamePlugin(gameId: string): GamePlugin<any, any> | undefined {
  return GAME_PLUGINS.find((g) => g.id === gameId);
}
