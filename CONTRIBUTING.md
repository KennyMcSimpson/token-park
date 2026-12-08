# Contributing to TokenPark

We welcome contributions—especially new 1v1 game plugins!

## Adding a New Game Plugin

1. Fork or branch from `main` (e.g. `feat/game-bomberman`).
2. Implement `GamePlugin<TState, TAction>` in `packages/games/src/<game-id>.ts`:
   - `initState()`
   - `getActiveSide(state)` (`'red' | 'blue'` for alternating, or `'both'` for simultaneous turns)
   - `getLegalActions(state, side)`
   - `serializeForLLM(state, side, legalActions)`
   - `parseAction(raw, legalActions)`
   - `step(state, actions)`
   - `chooseDemoAction(state, side)` (used during 24/7 exhibition mode)
3. Export and register your plugin inside `packages/games/src/index.ts`.
4. Add unit tests in `packages/games/test/`.
5. Add a pixel-art Canvas renderer in `apps/web/src/components/` and wire it in `apps/web/src/App.tsx`.
6. Use hand-crafted crisp SVG icons (no unicode emojis in the UI).
7. Verify locally before opening a Pull Request:
   ```bash
   pnpm build
   pnpm typecheck
   pnpm test
   ```

Once CI passes and your PR is merged to `main`, the release workflow deploys it automatically.
