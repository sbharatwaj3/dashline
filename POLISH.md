# Dashline: polish report

Run against [POLISH-PLAYBOOK.md](POLISH-PLAYBOOK.md). Grades are the reviewer's own, from screenshots and bot runs. Nobody else has played this version yet.

## Identity

- **World:** a sewing table. You are a needle, and the buttons have come loose. Every dash is a stitch, and every button you catch stays sewn to the felt
- **Palette:** raspberry felt `#a11c4f`, plum ink `#3a0c22`, cream card `#fff3e0`, birch `#e9c18d`, cutting mat `#0f5256`, plus thread in your own colour
- **Type:** Chango for names and numbers, Grandstander for reading
- **Menu:** a round birch hoop with a live game inside it, beside a card of wound bobbins. Play is a big button, the sewing kind
- **HUD:** a strip across the cutting mat. Time is a tape measure, lives are spare needles standing in a row
- **Characters:** buttons, poppers, pins, thimbles, pincushions, magnets and buckles. Bosses are denim patches held by a brass button
- **Never:** glow, neon, navy, slanted panels. That was the old look, and Parry had it too

## Before and after

![Before](docs/polish/before.jpg)
![After](docs/polish/after.jpg)
![On a phone](docs/polish/after-phone.jpg)

| | Clarity | Looks | Feel | Uniqueness |
|---|---|---|---|---|
| Before | 7 | 7 | 6 | 3 |
| After | 9 | 9 | 8 | 10 |

| Screen | Clarity | Looks | Feel | Unique | Why |
|---|---|---|---|---|---|
| Title | 9 | 9 | 8 | 10 | One obvious Play, and the hoop shows what the game is |
| Arena | 8 | 9 | 9 | 10 | Live things have shadows, sewn-down ones lie flat and dim, so they never mix |
| Boss | 8 | 8 | 8 | 9 | The next number glows. Busy for a moment when a round breaks |
| Results | 9 | 9 | 9 | 9 | What broke you, how far off the next medal was, and a picture of your stitching |
| Campaign | 9 | 9 | 8 | 9 | Sewn buttons are done, dashed rings are waiting |
| Daily, Endless, Weekly, Boss rush | 9 | 8 | 8 | 8 | One card, one button |
| Practice, Settings, Profile, Stats, Help | 8 | 8 | 8 | 8 | Cream cards; switches are snap fasteners |
| Versus | 8 | 8 | 8 | 8 | Two threads, two colours |

## Difficulty, measured with human-like bots

Bots with human reactions, trackpad travel time, aim error and lapses (`src/core/human.ts`), 150 runs a stage.

| | Before | After |
|---|---|---|
| New player survives a Monday daily (median) | 7 seconds | 22 seconds or more |
| New player wins at least bronze, best of three tries | 2 % of single tries | 20 days of 28 |
| Regular player, stage 1 to stage 20 | jumps between 88 % and 0 % | 100 % down to 77 % |
| Biggest drop into the next stage, regular | 52 points | 14 points |
| Skilled player's best of three is Unbroken | 1 day in 28 | 3 days in 28, about 1 in 10 |

## What changed and why

- **One touch no longer ends the run.** You carry two spare needles, and every 15 in a chain wins one back. That single rule was why a new player lasted 7 seconds.
- **Kinder aim.** The assist is a little wider, and wider still on the keyboard, where aim snaps to eight directions. It can be turned off.
- **An even campaign.** Goals, mixes and three bosses were retuned so no stage is a wall.
- **Next try at once.** Play again, and the restart key, skip the opening card.
- **How close you were.** Results show a tape measure toward the next medal or star, and it lights up when you nearly had it. The next medal is always on screen during a run.
- **Losses are explained.** "A thimble ran you down", then one tip.
- **Trackpad.** Point, then click or press Space. Help and the first lesson say so.
- **A whole new look.** Everything in the identity list above is new. Old saves keep working: thread colours and stitches replace the old trail colours and shapes one for one.

## Checks

| Check | Result |
|---|---|
| Tests | 356 of 356, including new human-like bots |
| Real browser check (`npm run e2e`) | 62 of 62: mouse, touch, keyboard, gamepad, every screen in and out, offline, reload, broken save |
| Frame gap while playing | 16.7 ms median, 17 ms at the 95th percentile. 0.8 ms of work a frame |
| Click to dash | 15 ms median, 17 ms worst |
| Console errors | none |

The very first load in a fresh browser hitches for about a second while Chrome warms up. The old version did this too (about 0.3 s less).

## Try by hand

1. **Trackpad:** play one daily with point and tap, then one with point and Space. Which feels better? Does the assist help or fight you?
2. **Sound:** the chain should climb in pitch. The sounds were not redesigned to match the cloth.
3. **Taste:** is the raspberry too strong after ten minutes?
4. **Stages 5, 10, 15, 20:** do the bosses feel fair?
5. **Lights out** (stage 12): can you always see what broke you?
