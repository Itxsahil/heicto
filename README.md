# MYTHOS: The Fallen Kingdom

An open-world mythological soulslike RPG, in early development on the `game` branch.

**Status:** Phase 1, the playable vertical slice. See [docs/GAME_PLAN.md](docs/GAME_PLAN.md) for the engine
choice, architecture, roadmap and an honest checklist of what works.

## Play it locally

```bash
npm install
npm run dev
```

Then open http://localhost:5173 on a computer, or on your phone on the same network (`npm run dev -- --host`).

## Controls

| Action | Keyboard and mouse | Gamepad |
|---|---|---|
| Move / look | WASD / mouse (click to capture) | Left / right stick |
| Light / heavy attack | Left click / F | RB / RT |
| Block / parry | Right click or C / Q | LB / LT |
| Roll / sprint | Space / hold Shift | B / click left stick |
| Lock on | Tab, T or middle click | Click right stick |
| Flask / use | R / E | X / A |
| Pause / inventory / journal | Esc / I / J | Start / Back |

Phones and tablets get on-screen controls: left side moves, right side looks.

## Test and build

```bash
npm test           # headless gameplay tests
npm run typecheck
npm run build      # production build in dist/
```
