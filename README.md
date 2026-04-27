# Gravity Dash

Gravity-flip endless runner. Hold to flip gravity, dodge obstacles, collect orbs, climb the leaderboard. Features biome rotation, daily challenges, achievements, and procedural audio.

A Vibe Jam 2026 entry, extracted from `tommyato-website` into a standalone repo. Deployed to Firebase Hosting at https://gravity-dash.web.app/.

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173/
```

## Build

```bash
npm run build    # produces dist/index.html (single-file bundle)
```

The build uses `vite-plugin-singlefile` so the output is a single self-contained HTML file. CrazyGames packaging depends on this shape.

## Deploy

```bash
npm run deploy   # vite build + firebase deploy --only hosting
```

Requires `firebase login` and access to the `tommyato-deployments` project. The hosting site is `gravity-dash` (serves at `https://gravity-dash.web.app/`).

## Where things live

- `src/index.html` — minimal HTML shell, imports `main.ts`.
- `src/style.css` — page chrome and overlay styles.
- `src/main.ts` — game entry: boot, main loop, world, player, audio, leaderboard, achievements, daily challenge, harness, CrazyGames SDK, sitelock.

The game ships a `?_harness=1` deterministic test mode for CI invariants and a `?daily=YYYY-MM-DD` mode for daily-challenge URLs.

## Backend

Leaderboard API lives at `https://api.tommyato.com/games/gravity-dash/leaderboards/*` (served by `ghosts-server`, a separate repo).

## Plan

Full extraction plan: `tommyato-state/plans/gravity-dash-extraction-plan.md` in the tommyato monorepo.
