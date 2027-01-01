# Dashline

A fast browser game about one move. You are a needle, and the buttons have come loose. Aim, dash, stitch, keep the chain.

![Dashline](docs/polish/after.jpg)

## Install and play

You need [Node](https://nodejs.org) 22.12 or newer (20.19 also works). Get this folder (clone it or unzip it), open a terminal inside it, and run one line.

### Windows (PowerShell)

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

### Mac and Linux

```sh
sh install.sh
```

### Launch

From any folder, type:

```
dashline
```

It builds the game if needed, starts it on a free port on your own computer and opens your browser. Press Ctrl+C to stop.

- `npm install -g .` also works if you would rather install by hand. The first launch then does the building.
- No terminal? Double-click `Dashline.bat` (Windows), `Dashline.command` (Mac) or `Dashline.desktop` (Linux; you may need to right-click and allow launching first).
- Dashline always tries port 47470 first, because browsers keep saves per address. If another program has that port, the next free one is used and your saves from the usual address will not show there.
- The command runs the game from this folder, so keep the folder. If you move it, run the install line again.
- To remove the command: `npm uninstall -g dashline`

## How to play

Your dash stitches down everything it goes through. Hit something and the dash comes back at once. Miss and you wait on the felt for 0.6 seconds. After a stitch, time slows for up to 0.6 seconds so you can pick the next line. A touch breaks your needle. You carry two spares, and every 15 in a chain wins one back.

| | Aim | Dash | Pause |
| --- | --- | --- | --- |
| Trackpad | point | click or Space | P or Esc |
| Mouse | point | click | P or Esc |
| Keyboard | arrows or WASD | Space | P or Esc |
| Touch | drag from the needle | let go | Pause button |
| Gamepad | stick | A | Start |

All keys can be changed in Settings. In Versus, player 1 uses the mouse or WASD and Space; player 2 uses the arrows and Enter.

**What you face.** Buttons roll at you. Poppers come apart in two. Pins flash, then rush down the marked lane. Thimbles only give way from behind. Pincushions shoot slow beads you can dash through for points. Magnets bend your dash. Buckles have one open side.

**Medals.** Bronze 150,000, silver 400,000, gold 650,000. Unbroken needs 800,000, a 40 chain and no broken needles.

**Modes.** Daily (one arena per date, 3 tries), Campaign (20 stages, 4 bosses), Endless, Weekly, Boss rush, Versus, Practice, Archive.

Everything is saved in your browser on your own device. The game makes no network calls while it runs.

## For developers

```
npm run dev         start the dev server
npm run check       typecheck, lint, all tests, production build
npm run build       make the static dist/ folder (works from any host or sub-folder)
npm run tune        bots of different skill play many days; prints chains, scores and medals (needs Node 22.18+)
```

Layout:

- `src/core` is the whole game with no browser code: fixed 120 Hz steps, enemies, waves, scoring, days, saves. Same seed and same dashes always give the same run.
- `src/render` draws the world on a canvas. `src/audio` makes every sound with Web Audio. `src/ui` holds the screens and input.
- `tests` has property tests, unit tests, screen tests and a launcher test.

### Add an enemy

Say you want a "spinner".

1. `src/core/types.ts`: add `'spinner'` to `EnemyKind` and to `SPAWN_KINDS`.
2. `src/core/constants.ts`: give it a `RADIUS`, a `SPEED` and a `COST` (how much of a wave it uses up).
3. `src/core/scoring.ts`: give it points in `BASE`.
4. `src/core/enemies.ts`: add a `case` in `updateEnemy` for how it moves. If it can only be cut from some sides, add a rule in `isOpen`.
5. `src/render/look.ts`: add a color to both palettes. `src/render/shapes.ts`: add a `case` that draws it. The shape should say what it does.
6. `src/ui/screens.ts` and `src/ui/screens-more.ts`: add its name and its line in Help.
7. `src/core/modes.ts`: add a weight in `WEEK` to let it into the daily (this changes existing days), or use it in `src/core/campaign.ts` only.

TypeScript will point at every spot you miss. Then run `npm run check`; the bot tests confirm that every day is still survivable.

## Credits

Game, art, sound and code are original. The two fonts, Kanit and Barlow, are used under the SIL Open Font License and are bundled with the build.
