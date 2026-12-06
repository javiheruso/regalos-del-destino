# PROJECT_SPEC.md — Regalos del Destino

**Version:** 0.1 · Functional implementation base  
**Status:** agreed requirements and implemented audio/visual integration; physical-device review and publication remain pending.

## Product and scope

A reusable, neutral television-game-show web app for physical gift exchanges. It controls turns, rounds, time and spoken prompts; participants resolve physical exchanges themselves. No backend, accounts, payments, betting, digital gifts, inventory tracking, sync, themed packs, weighted probabilities, or undo. Ambient music and a fixed set of sound effects are an explicitly authorized exception; no additional music or effects are in scope.

Use React, TypeScript, Vite and CSS. UI copy is Spanish. Persist settings, custom resources and recoverable games in IndexedDB. Browser-native audio/animation and a service worker provide offline use after first load. Resources must work under a GitHub Pages subpath.

## Physical rules

Each player begins with one wrapped gift and always keeps exactly one. A steal is an obligatory exchange. The physical totem protects one gift until its holder's next turn or another player gains the block; protected gifts cannot move or be stolen. Collective passes skip the protected player. Impossible actions lose the turn; only “Vuelve a girar” repeats a draw. The app does not track gifts, open/closed state or the totem.

## Factory actions

Factory action IDs are stable and behavior follows explicit `type`, never editable names or position.

| ID | Name | Type |
|---|---|---|
| `cambia-regalo` | Cambia tu regalo | normal |
| `todos-derecha` | Todos a la derecha | normal |
| `todos-izquierda` | Todos a la izquierda | normal |
| `abre-regalo` | Abre tu regalo | normal |
| `roba-abierto` | Roba un regalo abierto | normal |
| `roba-cerrado` | Roba un regalo cerrado | normal |
| `bloquea-regalo` | Bloquea tu regalo | normal |
| `intercambia-otros` | Intercambia los regalos de otras dos personas | normal |
| `vuelve-girar` | Vuelve a girar | repeat-turn |
| `pierdes-turno` | Pierdes turno | lose-turn |

Select uniformly among active actions. Consecutive equal results are allowed. Lists of comments are sequential, not random.

## Control panel

Configure at least 2 players, at least 1 round, positive duration and end mode (`rounds`, `time`, or first reached). Defaults: 16 players, 3 rounds, 30 minutes, rounds mode. Spin duration defaults to 5 seconds; specific and generic comment intervals default to 5 and 12 seconds. Enable comments independently and adjust presenter, music and effects volume. Defaults are presenter 100%, music 25% and effects 45%.

Actions can be created, edited, deleted, reordered, activated or restored. They support optional name, description, image and main audio; custom actions default to normal. Accept PNG/JPEG/WebP and browser-compatible audio (MP3 preferred); validate failures and quota errors visibly. Missing media must use a visual fallback or no audio without blocking play. Do not start with zero active actions. Rule/action edits must not alter a running game; volume can change during play.

## Game state and controls

Welcome has no spin. A single explicit **EMPEZAR PARTIDA** starts the intro once; game controls are locked until it ends or fails gracefully, then timer and spin become available. First player and round are 1.

The game has a single vertical roller, never a circular wheel. Choose the result before animation; the animation only represents it. Preload images, preserve proportions, keep the selected result visible until confirmation or an allowed repeat spin.

| State | Spin | Next player |
|---|---:|---:|
| Welcome / intro | No | No |
| Awaiting spin | Yes | No |
| Spinning | No | No |
| Main narration | No | No |
| Executing normal or lost action | No | Yes |
| Repeat spin | Yes | No |
| Paused / finished | No | No |

Only **SIGUIENTE JUGADOR** confirms a turn. Repeat-spin does not advance counters. The last confirmed player of a round advances or finishes; no round beyond the configured total. Guard double clicks, transitions and late callbacks.

For time expiration, use elapsed active time excluding intro and pause. If time expires while awaiting a normal spin, finish immediately. During spin, narration or action, mark a pending finish and let the active turn finish. If the result repeats spin, finish after its main narration rather than starting another spin. This is a reviewable technical assumption.

## Audio

Use one logical voice channel. Intro, main action and final have priority over comments. On spin, start animation and the next spin comment if enabled. At result, cancel spin commentary if needed and play the main narration. Then play an action-specific comment after 5 seconds if applicable; generic comments repeat every 12 seconds after the previous audio. Starting the next turn or a repeat cancels secondary audio and old timers. Repeat and lost-turn actions may have specific comments but no periodic generic comments.

Each spin, generic and per-action specific list has a stable independent cursor. Advance only when playback starts successfully and wrap only after the entire list. Reset cursors for a new game, not rounds. Missing lists are skipped. Pause must pause audio/timers/clock. Errors, autoplay restrictions and stale callbacks must never leave controls locked; provide a re-interaction path when audio is blocked.

Ambient music uses three tracks: welcome on the welcome screen, a looping background during the match (never restarted per turn), and finish at the end, with soft fades between scenes. Sound effects mark the spin, the result reveal, and the block/skip/repeat actions. The presenter voice always has priority; music and effects duck softly while it speaks and recover afterwards. Music and effects follow pause, resume, restart, recovery and autoplay restrictions.

## Media contract and visual design

Keep a typed manifest under `public/media/` and resolve paths through `BASE_URL`. Declare only files that exist; never infer behavior from filenames. The manifest declares the three music tracks and the explicit spin/reveal/action SFX mapping. Future assets use stable factory IDs and manifest references. P0–P5 use local simple visual placeholders and explicit missing-audio handling; do not fabricate binary audio. The final images, 142 narrations and authorized ambient pack are integrated in P6 without engine changes.

Use the provisional neutral, bright game-show palette: background `#151826`, panel `#24283A`, blue `#2F6BFF`, purple `#7A3CFF`, turquoise `#19C7C1`, gold `#FFC83D`, white `#FFFFFF`, alert `#FF4D5A`, success `#38D67A`. Keep contrast, keyboard focus and reduced-motion support. Do not finalize styling before the visual reference arrives.

## Persistence and recovery

Persist settings, action overrides/custom actions, Blob resources, counters and coherent game snapshots in IndexedDB. Offer resume or discard for a recoverable game; never auto-spin, auto-play intro or final after reload. A recovered match is paused until explicit resume. If reloaded during animation/narration, retain the already chosen result safely. Validate/version stored data and fall back safely for corrupt data. Custom files remain device-local.

## Phases and quality gates

- **P0:** inspect repository/instructions and create the implementation plan without overwriting existing work.
- **P1:** scaffold, pure state engine, draws, timer policy and unit tests.
- **P2:** control panel/editor and persistence.
- **P3:** welcome, playable game, vertical animation and finish.
- **P4:** audio sequencing, priority and cancellation with test doubles.
- **P5:** recovery, manifest, provisional assets, offline/base-path support and integration tests.
- **P6:** final images, 142 narrations and the authorized ambient music/SFX pack; physical-device playback remains pending.
- **P7:** final visual reference, real devices, review and publication; requires authorization.

For P1–P5, test state transitions, double clicks, repeat spins, round/time limits, sequential comments/cancellation/audio failures, action editing/persistence and reload recovery. Run lint, typecheck, tests, build and `git diff --check`. Do not claim TV/mobile hardware or live offline testing without actually running it.
