# Ten Apples (working title)

Drag a box around apples that add up to 10. 

```
npm install
npm run dev            # local dev server (also reachable on your LAN for phone testing)
npm run build          # production build -> dist/
npm run build:single   # one self-contained HTML file -> dist-single/index.html
```

## Architecture (built so new features slot in later)

| Folder | What it is | Extend it by… |
|---|---|---|
| `src/core/` | **Pure, deterministic engine.** No DOM. `createGame`, `applyMove`, `replay`, `hasAnyMove`. Seeded RNG. | Running the same code on the server to verify scores and run multiplayer. |
| `src/core/modes.ts` | Modes are config presets (`rows`, `cols`, `target`, `timeLimitMs`, `seed`, `generator`). | Adding an entry. Board variants and time controls need no engine changes. |
| `src/core/board.ts` | Pluggable board generators: `library` (MVP, curated boards in `boardLibrary.ts`), `solvable`, `random`. All modes use `BOARD_SOURCE` in `modes.ts`. | Adding a generator id and pointing `BOARD_SOURCE` at it. |
| `scripts/build-library.py` | Validates a boards file (one 170-digit board per line) and regenerates `boardMeta.ts` (count/version, in the bundle), `boardLibrary.ts` (all boards; server + preview only) and `public/boards/<version>/<n>.txt` (100-board chunks the game fetches on demand, cached forever). Order is preserved so daily indices never change. | `python3 scripts/build-library.py <file>` |
| `src/core/boardStore.ts` | Browser board loading: `ensureBoard(config)` before creating a game; `prefetchBoard` warms the cache. | |
| `bench/` | Board benchmark (`npx tsx bench/compare.ts`): greedy score, opening moves, digit mix. | Use it to tune a future generator against the library. |
| `src/skins/` | Skins are **pure data** (colours, fruit shape, font). The renderer reads only the active skin. | Adding an entry to `SKINS`. Set `requires: "skin:<id>"` to make it paid. |
| `src/commerce/entitlements.ts` | The game only ever asks `ent.has("…")`. | Swapping `LocalEntitlements` for a backend-synced store. |
| `src/commerce/catalog.ts` | Products = price + list of entitlements they grant. `DevPaymentProvider` grants instantly. | Adding a `StripePaymentProvider` (Checkout, then a webhook writes the grants to the DB). |
| `src/ads/adService.ts` | All ads go through named slots. A single `ads:removed` check turns all of them off. Never shown during play; interstitials rate-limited. | Plugging a real `AdNetwork` (AdinPlay, Google Ad Manager…). |
| `src/render/` | Canvas renderer. Rotates the board on portrait screens so apples stay big on phones. | New effects; skin-specific sprites. |
| `src/input/` | Pointer events, near-miss snapping (`snap.ts`) and fast-drag overshoot rescue (`overshoot.ts`). Tolerances live in `src/config.ts`. | Keyboard or accessibility input. |
| `src/ui/` | Screens, sound and haptics, generative music (`music.ts`), local stats, replay viewer (`replayScreen.ts`). | |
| `src/replay/` | Replays = config + moves. `format.ts` (compact encode/decode + `verifyReplay`), `player.ts` (seekable timeline), `store.ts` (`ReplaySource`: local today, leaderboard server later). Share links use `#replay=<code>`. | Implement `ReplaySource` against the server for leaderboard runs. |

### Entitlement ids
- `ads:removed`: no ads, ever
- `skin:<id>`: may equip that skin

The example product `supporter_midnight` grants `skin:midnight` + `ads:removed`.

### Rules for keeping this extensible
1. Never trust client scores. Ranked and daily submissions send `{config, moves}`; the server calls `replay()`.
2. Never hard-code a colour outside a skin.
3. Never check "did they buy X". Check entitlements.
4. Never call an ad SDK directly. Go through `AdService`.
5. Native app-store builds must sell digital goods via Apple/Google IAP; on the web, Stripe is fine.

## Next (days 2–7)
- Day 2: feel pass on real phones (drag tolerance, animation timing, sound)
- Day 3: share card polish, daily results history; `dailyNumber()` launch date in `modes.ts`
- Days 4–5: multiplayer server (Node + WebSockets) importing `src/core` directly
- Day 6: Supabase auth, Elo ratings, leaderboards, server-side `replay()` verification
- Day 7: deploy, analytics, error tracking
