# BOSO '86: KAMIKAZE RUN
A Jalapeno Seed Productions arcade racer about 1980s Japanese bosozoku crews: 2.5D pixel art, stacked-sprite bikes, highway brawling, tricks, cops, and synthesized chiptune audio. The renderer is custom TypeScript + Canvas 2D; it uses no 3D engine or external game assets.

## Play
Open [`dist/index.html`](dist/index.html) in a modern desktop or mobile browser. Audio begins after the first click or key press. On phones and tablets, touch buttons appear in races and menus. A physical keyboard and gamepad remain supported.

### Controls
| Action | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Steer / gas / brake | WASD or arrows | On-screen buttons | Left stick / triggers |
| Drift | Shift | DRIFT | RB |
| Nitro / KAMIKAZE | Space | NITRO | A |
| Punch / kick | J / K | PUNCH / KICK | X / B |
| Wheelie | I (balance with W/S) | WHEELIE | Y |
| Change camera | C or 1 / 2 / 3 | Keyboard or pad | Back |
| Pause / confirm | Esc / Enter | Menu buttons | Start / A |

The first run includes the intro and radio briefing. The self-playing title demo starts behind the title menu. Audio levels and physical game feel still need a real listen and hands-on play pass.

## Build
The supplied `dist/index.html` is already a self-contained playable build. To rebuild from TypeScript, install Bun and TypeScript, then run `./build.sh` (or run the commands inside it on Windows). The script assembles the standalone page from `template.html` and the compiled game bundle. If Bun is unavailable, it reuses the included compiled bundle so shell changes such as the mobile controls can still be packaged.
`tsc -p tsconfig.json` performs a strict typecheck when TypeScript is installed.

## Publish
For itch.io, create an HTML project, then upload a ZIP whose root contains `index.html` from `dist/` and select **This file will be played in the browser**. To publish from GitHub Actions, add Butler later with a repository secret named `BUTLER_API_KEY` and the itch project path `jalapenoseed/<project-slug>`. Keep the key out of source files.

The source repository should remain private unless you choose to make it public. The itch project can be public while its page is in draft until you publish it.

## Engine map
- `renderer.ts` - 384x216 indexed framebuffer + z-buffer; custom pixel-ray rendering for ground, sprite-stack slices, and building walls.
- `camera.ts` - TOP / ISO / 3RD presets with smooth blends and third-person wall collision.
- `voxel.ts` / `models.ts` - voxel modelling kit; bikes, riders, cars, cops, props, and poses are built in code. Gang colours use palette remaps.
- `world.ts` - looping track, four biomes (Neon City, Toge Pass, Bayshore, Harbor Docks), procedural road, clouds and shadows, sunset, water, and mountain silhouettes.
- `game.ts` - bike physics, ramps and tricks, AI rivals and boss, traffic, cops, combos and effects.
- `audio.ts` - Web Audio engine, rev calls, sirens, impacts, interface sounds, and original chiptune.
- `ui.ts` / `main.ts` - title, radio briefing, menus, HUD, results and game flow.
