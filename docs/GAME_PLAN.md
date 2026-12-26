# MYTHOS: The Fallen Kingdom — production plan

This is the living plan for the game: engine choice, architecture, folder layout, tools, roadmap and the
Phase 1 checklist. The checklist is kept honest. A box is only ticked when the feature exists **and** has a
test or has been run.

---

## 1. Engine choice

**Chosen: Three.js (WebGL) + TypeScript, built with Vite. Native shells later: Capacitor for Android and iOS,
Tauri (or Electron) for Windows.**

### Why not Unreal Engine 5 or Unity (the brief's first picks)

The brief prefers Unreal 5 or Unity. Both are excellent choices for the final AAA target, but neither could be
used for this first milestone:

- The work happens on a headless Linux cloud machine with no GPU and no display. The Unreal and Unity editors
  can't run there, and installing them needs accounts, licence acceptance and tens of gigabytes of downloads.
- Without the editor nothing could be built or tested, and the brief's own rules forbid claiming features
  that were never run.

Godot 4 was the next candidate (it can run headless and exports to Windows, Android and iOS), but it isn't
installed here either and pulling its binary from outside a package registry needs the owner's go-ahead.

### Why Three.js + TypeScript works for the vertical slice

- **Testable here.** All gameplay code (combat, AI, boss, quests, inventory, saves) is plain TypeScript with
  no WebGL or DOM inside it, so it runs in headless tests. The whole game loop is simulated for minutes at a
  time in CI.
- **Runs everywhere today.** The same build plays in a desktop browser (Windows, macOS, Linux), Android
  Chrome and iOS Safari, with keyboard and mouse, gamepad and touch controls.
- **Path to stores.** Capacitor wraps the web build as an Android or iOS app; Tauri wraps it as a Windows app.
- **Original assets by construction.** Characters, environments, music and sound are all generated in code,
  so there is nothing to license.

### The honest trade-off

A browser engine can't reach Unreal 5's realistic, cinematic look (Nanite, Lumen, film-quality characters).
The slice uses a stylised, low-poly look with fog, dynamic shadows, tone mapping and bloom instead.

**Recommendation:** treat this codebase as the gameplay prototype and design spec. If the target stays
"realistic AAA", plan a move to **Unity** (best balance for PC + mobile) or **Unreal 5** (PC-first, highest
fidelity) once there is a team, a GPU workstation and art budget. The gameplay modules here map one-to-one onto
engine components (see section 2), and their tests describe the exact behaviour to rebuild.

---

## 2. Architecture

The simulation (`src/core`, `src/entities`, `src/ai`, `src/combat`, `src/items`, `src/quests`, `src/save`,
`src/world`) knows nothing about rendering, audio or the DOM. The shell (`src/app`, `src/view`, `src/audio`,
`src/ui`, `src/input`) reads the simulation's state each frame and listens to its events.

```
   Input devices ──► InputFrame ──► Game.update(dt) ──► EventBus ──► Audio, UI, Quests, Saves
   (keys, mouse,                    │                             
    touch, pad)                     ▼                             
                             Player, Enemies, Combat,             
                             World, Quests, Inventory             
                                    │                             
                                    ▼                             
                           View (Three.js scene) ◄── reads state every frame
```

The game runs a fixed 60 Hz step. Rendering runs at the display's rate.

| # | System (from the brief) | Where | Phase 1 status |
|---|---|---|---|
| 1 | Character controller | `src/entities/Player.ts` | Done: walk, sprint, dodge roll and backstep with i-frames, block, parry, combo, flask |
| 2 | Camera controller | `src/view/ThirdPersonCamera.ts` | Done: orbit, lock-on, terrain avoidance, shake |
| 3 | Combat system | `src/combat/` | Done: hit arcs, poise and stagger, block, guard break, parry, critical riposte |
| 4 | Weapon system | `src/combat/moves.ts`, `src/items/` | One weapon (longsword moveset). More in Phase 2 |
| 5 | Enemy AI | `src/ai/ThrallBrain.ts` | Done: patrol, notice, chase, circle, attack tokens, leash |
| 6 | Boss AI | `src/ai/KingBrain.ts` | Done: intro, two phases, roar, guard, four attacks, chain combo |
| 7 | Inventory manager | `src/items/Inventory.ts` | Done: slots, stacks, sort, rarity |
| 8 | Equipment manager | `src/items/Inventory.ts` | Weapon and ring slots. Armour slots in Phase 2 |
| 9 | Character progression | `src/entities/Progression.ts` | Vitality, Endurance, Strength, levelling at sanctuaries |
| 10 | Quest manager | `src/quests/` | Done: event-driven objectives, optional objectives, rewards, journal |
| 11 | Dialogue manager | — | Phase 2 |
| 12 | NPC relationships | — | Phase 4 |
| 13 | Factions | — | Phase 3 |
| 14 | Companion AI | — | Phase 4 |
| 15 | World simulation | `src/world/` | Terrain, forest, lake, ruins, courtyard. Weather and day/night in Phase 3 |
| 16 | Audio manager | `src/audio/` | Synthesised sound effects and adaptive music |
| 17 | Save / load | `src/save/SaveSystem.ts` | Done: autosave, manual save, checksum, backup copy |
| 18 | Checkpoints | `src/core/Game.ts` | Sanctuary rest and respawn, death remnant |
| 19 | Multiplayer networking | — | Phase 6. Needs a server (see section 7) |
| 20 | UI manager | `src/ui/` | Title, HUD, pause, inventory, journal, level up, settings |
| 21 | Settings and accessibility | `src/app/settings.ts` | Volumes, sensitivity, invert, graphics preset, text size, shake |

---

## 3. Directory structure

```
.
├── index.html              # page shell
├── package.json
├── vite.config.ts          # build + test config
├── docs/
│   └── GAME_PLAN.md        # this file
├── src/
│   ├── main.ts             # browser entry point
│   ├── app/                # the shell: boot, loop, menus flow, settings
│   ├── core/               # Game (the simulation), events, math
│   ├── entities/           # Actor, Player, Enemy, progression
│   ├── ai/                 # enemy and boss brains
│   ├── combat/             # moves, hit resolution, stamina and health
│   ├── items/              # item database and inventory
│   ├── quests/             # quest data and quest manager
│   ├── save/               # save system
│   ├── world/              # layout, terrain, props
│   ├── view/               # Three.js: characters, world, camera, effects
│   ├── audio/              # sound effects and music, generated in code
│   ├── input/              # keyboard/mouse, touch, gamepad
│   └── ui/                 # HUD and menus (DOM) and styles
└── tests/                  # headless gameplay tests (Vitest)
```

---

## 4. Tools and dependencies

- Node.js 20 or newer, npm
- `three` (rendering), `vite` (dev server and build), `typescript`, `vitest` (tests),
  `vite-plugin-singlefile` (one-file build)
- Later phases: Capacitor + Android Studio + Xcode (mobile stores), Tauri + Rust (Windows app), a game server
  (Colyseus or Nakama) for multiplayer

Commands:

```bash
npm install
npm run dev        # play at http://localhost:5173
npm test           # headless gameplay tests
npm run typecheck
npm run build      # production build in dist/
npm run build:single  # one self-contained dist/index.html (Three.js 0.187.0 loads from jsDelivr)
```

Three.js is pinned to an exact version (0.187.0) so the bundled build and the one-file build use the same code.

---

## 5. Roadmap

| Phase | Goal | Notes |
|---|---|---|
| 0 Pre-production | Engine, architecture, layout, checklist | This document |
| 1 Vertical slice | One region edge, one enemy type, one boss, one weapon, one quest, one sanctuary, save and respawn | In progress, see section 6 |
| 2 Core RPG | Character creation, six classes, armour slots, more weapons and movesets, skill tree, dialogue, crafting, magic and mana | Character creator needs a modular character mesh |
| 3 World expansion | Eldoria, Frozen Crown, Ashen Lands, Sunken Kingdom, Divine Realm; streaming chunks; day/night; weather; mounts; factions | Needs terrain streaming and LOD |
| 4 Story and companions | Main story, side quests, choices, relationships, spirit companions, five endings | Writing pass + choice tracker in saves |
| 5 Bosses and enemies | Fallen God, Blood Empress, Abyssal Dragon, Eternal Wraith, The Devourer; more enemy families | Flying-boss camera work for the dragon |
| 6 Multiplayer | Accounts, sessions, co-op summons, invasions, 1v1/2v2 arenas, ranked, leaderboards | Authoritative server required |
| 7 Polish | Animation, effects, cinematics, optimisation, accessibility, remapping | Possible engine move here (section 1) |
| 8 Test and release | Windows, Android, iOS builds, device matrix, balance | Store accounts required |

---

## 6. Phase 1 checklist

Legend: [x] done and tested, [~] done but only checked by building it (not seen on a screen yet), [ ] not done.

### Gameplay (all covered by headless tests in `tests/`)
- [x] Third-person movement: walk, sprint (drains stamina), camera-relative
- [x] Dodge roll with invincibility frames, backstep when standing still
- [x] Light attack three-hit combo, heavy attack, input buffering
- [x] Block (stamina cost, chip damage, guard break) and parry (window, critical riposte)
- [x] Lock-on targeting
- [x] Health, stamina, poise and stagger
- [x] One enemy type: Hollow Thrall (patrol, notice, chase, circle, attack, leash, attack tokens)
- [x] One boss: The Forgotten King (intro, two phases, roar, guard stance, sweep, overhead, thrust, stomp)
- [x] Boss arena with fog gate that holds the player during the fight
- [x] One weapon: Pilgrim's Longsword
- [x] Basic inventory with rarity, stacking, sorting, equipping a ring
- [x] Ember Flask healing (3 charges, refilled at rest)
- [x] One quest with required and optional objectives and a reward, plus a journal
- [x] One sanctuary: kindle, rest, refill, respawn enemies, level up, save
- [x] Death, respawn and a recoverable aether remnant (lost if you die again first)
- [x] Save and load with a checksum and a backup copy
- [x] Ten-minute random-input soak test

### Presentation (built, type-checked, and driven headlessly by `tests/view.test.ts`; nobody has looked at it on a screen yet)
- [~] Terrain, forest, lake, chapel ruins, courtyard, fog gate, sky, shadows, fireflies, sanctuary flame
- [~] Procedural characters with animation (player, thrall, king), attack tells (glowing blades and eyes, red ring before the stomp)
- [~] Third-person camera with lock-on, terrain avoidance and shake
- [~] Sound effects with 3D positioning, ambient wind, and adaptive music (explore, sanctuary, boss phase 1 and 2, victory), all generated in code
- [~] Title screen, story intro, HUD (health, stamina, compass, objective, flask, aether, boss bar), pause, inventory, character, journal, level up, settings, controls, victory screen
- [~] Keyboard and mouse (with a drag-to-look fallback when the mouse can't be captured), gamepad, touch controls
- [x] Boss balance check: a careful bot wins at level 1, a button-masher loses, an imperfect player sometimes wins (`tests/balance.test.ts`)

### Update 2 (after the first playtest)
- [x] Random worlds: every new game and every deeper level is generated from a seed (terrain shape, ridges, path, chapel, lake, spring, braziers, camps, courtyard). Tested on many seeds for walkability and layout (`tests/levels.test.ts`).
- [x] Depths: beating the King opens a rift to the next level, with stronger enemies and the same character.
- [x] Healing in the world (`tests/healing.test.ts`): life motes dropped by enemies, winning health back by hitting soon after being hit, ember braziers (plus the "Embers in the Dark" side quest that adds a flask charge), a healing spring, kill streaks, Ember Shards.
- [~] More sound: death (fall, heartbeat, lament), respawn, hurt and death sounds, healing, braziers, fire crackle, spring bubbles, low-health heartbeat, out of breath, lock-on, level change, forest birds.
- [x] Look sensitivity: separate mouse, touch and gamepad speeds, vertical ratio, smoothing, a gamepad response curve, values shown on the sliders, reset button.
- [~] More realistic look: generated PBR textures (ground, bark, stone, rock, steel, cloth, leather, skin, leaves, water ripples), sky-based image lighting, leaf-card trees and conifers, wind-blown grass and leaves, sculpted rocks, a reflective lake, and characters rebuilt with a shaped torso, layered plate armour, gauntlets, boots, a draped cape and a great helm for the King.

### Update 3 (after the second playtest)
- [x] Minimap in the top-right corner that turns with the camera, plus a full map of the depth (M, D-pad up, or a tap on the minimap). It shows the sanctuary, braziers lit and unlit, the spring, the boss courtyard or rift, unread inscriptions, the satchel, your lost Aether, health motes and enemies within 40 m. Marker logic is tested in `tests/map.test.ts`.
- [x] A different boss for each depth, cycling after the third: the Forgotten King (greatsword), the Blood Empress (rapier, fast chained combos, a dash and a blood nova) and the Eternal Wraith (scythe, vanishes and reappears behind you, calls shades). Each has its own sky, fog, light, banners and drifting embers, petals or ghost lights. Win rates for scripted careful, human-like and greedy players are checked in `tests/balance.test.ts`.
- [x] Boss weapons no longer block you: only the boss's body collides, the King's body was slimmed to his real width, bosses hold the blade low between attacks, and your lunge stops at the body, not short of it.
- [~] Further realism: an Ultra preset, ambient occlusion, half-resolution bloom, depth of field (Ultra), a film-style colour grade with vignette and grain, multisampled high-precision rendering, 4K shadows on Ultra, cloth sheen, skin sheen and clear-coated armour. Built and type-checked; not yet seen on a real GPU.

### How realistic can this get?
Red Dead Redemption 2 took roughly 2,000 people about eight years, with photo-scanned assets, motion capture and a custom engine. Getting near that needs:
- Unreal Engine 5 (Lumen lighting, Nanite geometry, MetaHuman characters) on a capable PC or Mac, not this cloud machine;
- licensed photoreal assets (Quixel Megascans is free inside Unreal; Fab and similar stores for the rest);
- artists for characters and weapons, and motion capture or licensed animation packs.

This web build has a ceiling. It can reach a good-looking, moody stylised-real game, roughly the look of a strong indie title, if real sculpted models and scanned textures are dropped in later. It can't reach Rockstar's level of characters, animation or lighting, and it won't claim to.

### Where the art comes from
Every texture, model, sound and note of music is generated by this project's own code at start-up. No outside asset files are used, so there is nothing to license. Asset sites (Poly Haven and similar) aren't reachable from the build machine, and the only candidate character models found in the npm registry were brand-new single-author packages, so they weren't used.

The honest limit: characters are still built from shaped parts, not sculpted and rigged by an artist. For truly realistic people and monsters, the next step is real models (artist-made, or CC0 packs such as Quaternius or Kenney for a stylised look) loaded as glTF. The rig and animation code would then drive those skeletons instead.

---

## 7. Not built yet, and what it needs

- **Multiplayer and PvP:** an authoritative game server (Colyseus or Nakama), hosting, player accounts and
  anti-cheat. None of this exists yet, and the game never pretends otherwise: there are no multiplayer
  buttons in the menus.
- **Store builds:** an Apple developer account and a Mac with Xcode for iOS; a Google Play developer account
  and Android Studio for Android; code signing for Windows.
- **Realistic AAA visuals:** a modern engine (section 1), artists or licensed asset packs, and a GPU
  workstation.
- **Voice acting and orchestral recordings:** the slice uses synthesised audio.
