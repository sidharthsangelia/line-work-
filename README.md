# Linework

A minimalist transit-building puzzle for the browser. Draw metro lines between stations, keep passengers moving, and grow a network across ten cities with real-world waterways.

## Develop

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # type-check + production bundle in dist/
npm run sim     # headless smoke test: a bot plays every city
```

Works with mouse and touch. On phones, held upright, the city grows tall instead of wide; pinch to zoom and hold a station to remove a stop.

## Deploy

Static site, so Vercel picks it up with zero config (`vercel.json` included). Run `npx vercel` or import the repo in the Vercel dashboard.

## Layout

- `src/game/sim.ts`: simulation (stations, lines, trains, routing, weeks, upgrades). DOM-free.
- `src/game/render.ts`: Canvas 2D renderer and camera.
- `src/game/input.ts`: drag interactions (draw/extend/loop/insert, trains, resources).
- `src/game/cities.ts`: city maps (rivers + seas) and per-city tuning.
- `src/main.ts`: menu, HUD, modals, game loop. `src/audio.ts`: synthesized sound.
