# Linework

**[Play it free in your browser](https://linework.thesidharth.com)**. No sign-up, no ads, no download.

A minimalist transit-building puzzle. Draw metro lines between stations, keep passengers moving, and grow a network across eighteen cities with real-world waterways.

![A Linework network spreading across a city](docs/play.gif)

- **Daily Line:** one map a day, the same for everyone, with one scored attempt and a streak to keep.
- **Challenge a friend:** send a link, and they get the same stations and passengers you did.
- **Map posters:** save your finished network as a transit map, station names included.
- **Eighteen cities, eighteen rules:** Mumbai floods, Istanbul has ferries, Berlin starts behind a wall, Venice has tides, Dubai never stops growing and Chongqing's monorails can't run too long.
- **Landmarks:** airports that fill up every morning, universities packed before class, and hospitals worth double.
- **Modes:** Normal, Endless, Extreme, Blitz (six minutes on the clock), Brutal (stations overflow twice as fast), Chaos (a city event every couple of days), Fog (find stations as you build) and World Tour (three cities in a row, with a perk between each).
- **Trains:** locomotives, expresses, bullet trains that only stop at interchanges, double-deckers and maglevs that ignore the weather.
- **A city that pushes back:** stadium matches, heavy rain, closed stations, VIPs in a hurry and tour groups of four.
- **Twenty puzzles:** small maps with one goal and a gold time to beat, from easy to hard.
- **Weekly twist:** a new rule for everyone, every week.
- **Map maker:** draw your own rivers, or load a real place from OpenStreetMap, then share it as a link.
- **Timelapse:** watch your network grow and save it as a video.
- **Your way:** four colour themes (one colour-blind friendly), medals, achievements, a sandbox, keyboard play and offline play.
- **Music synthesized as you play**, with a voice for each line.
- **Pick up where you left off:** closing the tab doesn't lose your run.

<img src="docs/poster.png" alt="A map poster made from a finished run" width="420">

## Add your own city

The quickest way is the map maker in the game's menu: draw it, play it, share the link.

To add one to the game itself, cities are plain data in `src/game/cities.ts`. Copy an entry, then sketch the rivers and seas as points in a 2000 × 1300 frame, with `[0, 0]` in the middle. Set the starting lines, trains and crossings, run `npm run sim` to check a bot can play it, and open a pull request.

## Develop

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # type-check + production bundle in dist/
npm run sim     # self-checks, then a bot plays every city
npm run puzzles # solve every puzzle again, after changing one
npm run dda     # check the difficulty engine helps weak players and pushes strong ones
```

Works with mouse and touch. On phones, held upright, the city grows tall instead of wide; pinch to zoom and hold a station to remove a stop.

## Deploy

Static site, so Vercel picks it up with zero config (`vercel.json` included). Run `npx vercel` or import the repo in the Vercel dashboard.

Live at https://linework.thesidharth.com. If the domain changes, update the share-preview tags in `index.html`. The preview image is `public/og.png`.

## Layout

- `src/game/sim.ts`: simulation (stations, lines, trains, routing, weeks, upgrades). DOM-free.
- `src/game/render.ts`: Canvas 2D renderer and camera.
- `src/game/input.ts`: drag interactions (draw/extend/loop/insert, trains, resources).
- `src/game/cities.ts`: city maps (rivers + seas) and per-city tuning.
- `src/game/twists.ts`: city events, city rules and weekly twists.
- `src/game/puzzles.ts`, `src/game/custom.ts`, `src/game/themes.ts`: puzzles, player-made maps, colour themes.
- `src/progress.ts`: medals, train styles and achievements.
- `src/daily.ts`, `src/share.ts`, `src/save.ts`: the Daily Line, challenge links, and saved runs.
- `src/ui/`: dialogs, tutorial, map maker, posters and timelapses.
- `public/sw.js`: offline play.
- `src/main.ts`: menu, HUD, modals, game loop. `src/audio.ts`: synthesized sound.

If a change makes the same seed play differently (spawning, difficulty, city data), bump `RULES` in `src/game/sim.ts`. Old challenge links then warn that scores may not compare, and unfinished runs are discarded.

## License

[MIT](LICENSE)
