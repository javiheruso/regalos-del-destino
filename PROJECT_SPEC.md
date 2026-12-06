# PROJECT_SPEC.md — Regalos del Destino

**Version:** 2.0.0 · V2 release — positional turn order with effective-turn round progress
**Status:** V2.0.0, including the authorized final-stretch delta, is implemented and quality-gated locally (domain, engine, persistence, manifest, resources, UI, audio, tests). Round progress is measured in consumed effective turns, never by an active player. Physical-device review, human media content review and publication remain pending and require explicit authorization.

## Product and scope

A reusable, neutral television-game-show web app for physical gift exchanges. It controls turns, rounds, time, phases and spoken prompts; participants resolve physical exchanges themselves. No backend, accounts, payments, betting, digital gifts, inventory tracking, sync, themed packs, or undo. Weighted action selection is allowed only through the two configured game phases (discovery/conquest); it is not a betting or slot-machine mechanic, and weights are never displayed during play. The app does not track gift identity, open/closed state, ownership, physical totem possession, or any shield inventory. It tracks only abstract turn-order status (direction, current positional seat, consumed effective slots) and the single global freeze counter needed to resolve turns deterministically. The three authorized music tracks and six sound effects (nine non-narration files) are the only non-narration audio; V2 adds narration only.

Use React, TypeScript, Vite and CSS. UI copy is Spanish. Persist settings, custom resources and recoverable games in IndexedDB. Browser-native audio/animation and a service worker provide offline use after first load. Resources must work under a GitHub Pages subpath.

## Physical rules

Each player begins with one wrapped gift and always keeps exactly one. A steal is an obligatory exchange. The physical totem protects one gift until its holder's next turn or another player gains the block; protected gifts cannot move or be stolen. Collective passes skip the protected player. Impossible actions lose the turn; only “Vuelve a girar” repeats a draw. The app does not track gifts, open/closed state or the totem.

Turn order has a direction, clockwise by default. Seats are visited positionally: there are no per-player quotas. `Cambio de sentido` reverses the direction of subsequent turns; it does not change the physical meaning of “Todos a la derecha” or “Todos a la izquierda”, which remain organizer-resolved physical actions. Reversing direction never changes round progress, and it never skips a seat because that player already acted: with a reverse direction, P9 is followed by P8 even if P8 already played.

`Salta al siguiente` skips the next positional seat in the current direction. The skipped player loses that slot; the app does not draw an action for them, but the slot counts toward round progress exactly like a played slot. This is distinct from `Pierdes turno`, which resolves the current player's own turn as a loss.

`Congelado` freezes a **gift**, not a player's turn. The frozen player keeps participating and takes normal turns; their gift cannot be moved or exchanged while the freeze is active. The app does not know which gift is frozen, who owns it, or where any totem is. It manages only a single **global freeze counter**: at most one active freeze exists, the duration is measured in **effective turns**, defaults to 3, and is configurable. The counter decrements by one when each **subsequent played effective turn is completed by any player**. It does not decrement on the activating turn (`Congelado`'s own turn), on additional `Vuelve a girar` spins, or on skipped turns (`Salta al siguiente`'s skipped slot), because those are not played effective turns; a skipped slot still counts toward round progress. The gift remains frozen throughout the resolution of the last turn and thaws only when that turn completes, so it never thaws at the start of a turn. A new `Congelado` replaces the previous freeze and resets the counter. `Rompe el escudo` offers a human decision to cancel the digital counter; removing the physical totem and the optional gift exchange are organizer actions outside the app.

At the 40% boundary the app announces a mandatory collective opening. Participants physically open all pending gifts at that moment, including gifts that are frozen or otherwise protected; opening a gift does not change ownership and does not cancel the freeze counter by itself. The app does not track which gifts are opened. The game timer is paused during the collective opening and resumes when conquest begins. Conquest begins only after the organizer confirms the opening; that confirmation never cuts a spin, narration, or action already in progress.

The app still does not track gift identity, open/closed state, ownership, or physical totem possession. The freeze is a plain global counter with no target and no abstract shield marker; `Rompe el escudo` only lets the organizer clear that counter when the physical freeze is actually removed.

## Factory actions

Factory action IDs are stable and behavior follows the explicit `type` and `effect`, never editable names or position. The original ten IDs keep their order; the ten V2 IDs are appended at orders 10–19. `intercambia-otros` keeps its ID and mechanic but its visible name is **Venganza**.

| # | ID | Name | Type | Effect | Discovery weight | Conquest weight |
|---:|---|---|---|---|---:|---:|
| 0 | `cambia-regalo` | Cambia tu regalo | normal | none | 10 | 7 |
| 1 | `todos-derecha` | Todos a la derecha | normal | none | 6 | 4 |
| 2 | `todos-izquierda` | Todos a la izquierda | normal | none | 6 | 4 |
| 3 | `abre-regalo` | Abre tu regalo | normal | none | 15 | 0 |
| 4 | `roba-abierto` | Roba un regalo abierto | normal | none | 6 | 12 |
| 5 | `roba-cerrado` | Roba un regalo cerrado | normal | none | 6 | 0 |
| 6 | `bloquea-regalo` | Bloquea tu regalo | normal | none | 4 | 6 |
| 7 | `intercambia-otros` | Venganza | normal | none | 4 | 7 |
| 8 | `vuelve-girar` | Vuelve a girar | repeat | none | 5 | 4 |
| 9 | `pierdes-turno` | Pierdes turno | lose | none | 2 | 2 |
| 10 | `cambio-sentido` | Cambio de sentido | normal | reverse-direction | 3 | 5 |
| 11 | `salta-siguiente` | Salta al siguiente | normal | skip-next | 3 | 5 |
| 12 | `duelo` | Duelo | normal | none | 7 | 9 |
| 13 | `triple-cambio` | Triple cambio | normal | none | 5 | 7 |
| 14 | `publico-decide` | El público decide | normal | none | 5 | 6 |
| 15 | `terremoto` | Terremoto | normal | none | 5 | 5 |
| 16 | `congelado` | Congelado | normal | freeze | 3 | 5 |
| 17 | `rompe-escudo` | Rompe el escudo | normal | break-shield | 1 | 4 |
| 18 | `poder-decidir` | El poder de decidir | normal | none | 2 | 4 |
| 19 | `efecto-domino` | Efecto dominó | normal | none | 2 | 4 |

The supplied defaults sum to 100 in each segment. The six physical-only new actions (`duelo`, `triple-cambio`, `publico-decide`, `terremoto`, `poder-decidir`, `efecto-domino`) stay `effect: none`: the organizer resolves the physical rule and the narrator describes it.

## Selection

When phases are enabled, select one active action from the current segment using the configured per-action weights. Only active actions with a weight greater than zero in the current segment are eligible. Weights are relative and are normalized over the eligible actions; the engine must work when the sum is not 100. Consecutive equal results are allowed. If every active action has weight zero in an enabled segment, the configuration is invalid and the game must not start.

When phases are disabled, select uniformly among active actions, preserving V1 behavior. Weights are retained but ignored until phases are re-enabled.

Comment lists remain sequential per list, with independent cursors; they are never weighted or randomized. Once the final stretch is active, the periodic generic slot alternates between the generic `wait` list and the `finalStretch` list using independent cursors.

## Phases

The match uses a fixed 40% discovery / 60% conquest split. The boundary is the first point at or after 40%:

- `rounds`: `boundary = ceil(players × rounds × 0.40)` resolved slots;
- `time`: `boundaryMs = ceil(durationMinutes × 60,000 × 0.40)` active milliseconds;
- `first`: transition when `max(turns / totalTurns, elapsed / duration) ≥ 0.40`.

The transition is deferred until the current turn is resolved; no spin, narration, or action is cut. A repeat spin is part of the same turn. If the game ends on the same turn, the opening is not started. The collective opening is a primary presenter narration: it pauses the timer (it consumes no active time), silences only the existing background music, plays the authorized `audio/sfx/attention.mp3` one-shot cue, waits one second so the alarm is heard, and then starts the opening narration. It waits for an explicit **Continuar** / **Continuar sin voz** confirmation; the narration ending, failing, or being blocked never confirms the opening automatically, so the visible panel and continue path always remain. On confirmation the segment becomes conquest, the timer and background music resume, and the next player's turn begins; a restored opening resumes through that same single confirmation, without a second pause step. When phases are disabled there is no boundary, no opening, no segment badge, and selection is uniform.

## Final stretch and automatic close

The app announces the final stretch with up to three **one-time** warnings declared in the manifest `events` pool: `lastRound` when the displayed round reaches the configured final round, `lastTurn` when one resolved slot remains (rounds or combined mode), and `lastMinute` during the final 60 seconds (time or combined mode). Combined mode applies both round- and time-based warnings. Each warning plays at most once per match. Warnings start only at the `awaiting-spin` boundary, never during a main narration, and use the single presenter voice channel so they cannot overlap another voice. A missing ref is skipped; a blocked warning is retried at a later safe boundary. Delivered warnings are part of the snapshot, so they never replay after a pause or recovery.

Once any warning has been delivered, the periodic waiting comment alternates sequentially between the existing generic `wait` list and the new `finalStretch` list, starting with the generic list and keeping an independent cursor for each. The alternation substitutes one periodic comment for another; it never adds a second locution per interval. Before the first warning only the generic list plays. A visible, discreet **Recta final** badge appears once the first warning has been delivered.

Every normal or lost action enters `executing-action` after its main narration and keeps its last action visible. A normal or lost action that does not end the match waits **indefinitely** for `SIGUIENTE JUGADOR`; it never closes on its own, so the organizer controls when the next player starts. `SIGUIENTE JUGADOR` only exists after the main narration ends, so it can never interrupt it.

Only the **final action of the match** auto-closes, after its **courtesy margin** counted from the end of that narration: 2 s for Pierdes turno, Cambio de sentido, Salta al siguiente, Abre tu regalo, Bloquea tu regalo and Congelado; 10 s for Cambia tu regalo, Todos a la derecha, Todos a la izquierda, Roba un regalo abierto, Roba un regalo cerrado and Rompe el escudo; 15 s for Venganza, Triple cambio, Efecto dominó and El poder de decidir; 25 s for Duelo, El público decide and Terremoto. Custom actions use a neutral 10 s default. The terminal action closes only when its margin elapses; both game controls stay disabled meanwhile, so it cannot be advanced manually. If the match clock reaches zero while that action is waiting, the turn closes immediately once the margin has already elapsed; an expiry inside the margin still honors the remaining margin. `Vuelve a girar` is exempt: it returns to `spin-again` without consuming a turn, provided time remains or the mode has no time limit.

On that terminal close the app finishes instead of advancing to another player, plays the replacement final narration once, switches to the finish music and shows the finish screen directly. Secondary comments are omitted for the final action of the match. Pausing clears the courtesy timer; resuming, and recovering a paused match, starts a fresh margin. The courtesy durations live in one domain module and are never duplicated in the UI.

## Control panel

Configure at least 2 players, at least 1 round, positive duration and end mode (`rounds`, `time`, or first reached). Defaults: 16 players, 3 rounds, 30 minutes, rounds mode, phases enabled, freeze 3 effective turns. Spin duration defaults to 5 seconds; specific and generic comment intervals default to 5 and 12 seconds. Enable comments independently and adjust presenter, music and effects volume. Defaults are presenter 100%, music 25% and effects 45%.

A **Fases** section toggles the two-phase model (enabled by default for new games), sets the freeze duration in effective turns (positive integer, UI range 1–10), and shows two integer weight inputs per action (0–100) with discovery/conquest totals over active actions. An enabled segment with no positive-weight active action blocks saving with a visible error. When phases are disabled, the weight inputs are hidden and the panel states that a uniform draw will be used. Running games keep their captured configuration; edits apply to new games only.

Actions can be created, edited, deleted, reordered, activated or restored. They support optional name, description, image and main audio; custom actions default to type normal, effect none and weights 1/1. Factory effects are read-only and an effect-bearing factory action is locked to type normal. Accept PNG/JPEG/WebP and browser-compatible audio (MP3 preferred); validate failures and quota errors visibly. Missing media must use a visual fallback or no audio without blocking play. Do not start with zero active actions. Weight inputs and totals exist only in the control panel; the game screen never exposes probabilities.

## Game state and controls

Welcome has no spin. A single explicit **EMPEZAR PARTIDA** starts the intro once; game controls are locked until it ends or fails gracefully, then timer and spin become available. First player and round are 1.

The game has a single vertical roller, never a circular wheel. Choose the result before animation; the animation only represents it. The roller is built from the segment's eligible actions so the preselected result always appears in the strip. Preload images, preserve proportions with `object-fit: contain`, and keep the selected result visible until confirmation or an allowed repeat spin.

| State | Spin | Next player | Pause |
|---|---:|---:|---:|
| Welcome / intro | No | No | No |
| Collective opening | No | No | No |
| Awaiting spin | Yes | No | Yes |
| Spinning | No | No | No |
| Main narration | No | No | No |
| Executing normal or lost action | No | Yes | Yes |
| Executing terminal action | No | No | Yes |
| Repeat spin | Yes | No | Yes |
| Paused / finished | No | No | No |

Only `SIGUIENTE JUGADOR` confirms a non-terminal normal or lost turn. The final action of the match has no manual accelerator: its controls stay disabled and it closes only through the courtesy timer. For non-terminal turns the accelerator is available only after the main narration ends, so it can never cut it. The collective opening uses its own **Continuar** control; it ends the opening but does not advance turn progress, the positional seat, or the round. There is no frozen-turn state: a player whose gift is frozen still plays a normal turn, and `GIRAR` is never disabled by a freeze. During a `rompe-escudo` turn with an active freeze the game offers a human decision to clear the counter; the physical totem removal is outside the app.

A resolved turn slot is any effective slot consumed by turn resolution, including a normal action, a lost turn, and a skipped seat. Round progress counts every consumed effective slot, is monotonic, and is independent of direction and skip. With `players` seats, the in-round progress is `confirmedTurns % players` and the displayed round is `1 + floor(confirmedTurns / players)`, clamped to the configured total. Rounds and first mode finish once `players × rounds` slots are consumed; a skip that consumes two slots in one resolution advances progress by two and may complete the round. There are no per-player quotas, so the positional order never skips a player because they already played. The game screen does not show an active player; it shows only the current round progress (`effective slots / players`). A repeat spin consumes no slot and changes no counters; the current player keeps the turn until a normal or lost result is confirmed. Direction affects seat order only. Time expiry excludes intro, pause and the collective opening. If time expires while awaiting a spin, finish immediately; during spin/narration/action mark a pending end and finish after the confirmed turn; if the result repeats spin, finish after its main narration rather than starting another spin.

## Audio

Use one logical voice channel. Intro, main action, final, the collective opening and the final-stretch warnings have priority over comments. On spin, start animation and the next spin comment if enabled. At result, cancel spin commentary if needed and play the main narration. Then play an action-specific comment after 5 seconds if applicable; generic comments repeat every 12 seconds after the previous audio. Starting the next turn or a repeat cancels secondary audio and old timers. Repeat and lost-turn actions may have specific comments but no periodic generic comments. From the first delivered final-stretch warning the periodic generic slot alternates generic/finalStretch (generic first), each list with its own cursor; the final action of the match schedules no secondary comments.

Each spin, generic and per-action specific list has a stable independent cursor. Advance only when playback starts successfully and wrap only after the entire list. Reset cursors for a new game, not rounds. Missing lists are skipped. Pause must pause audio/timers/clock. Errors, autoplay restrictions and stale callbacks must never leave controls locked; provide a re-interaction path when audio is blocked. The opening uses the same blocked/missing/error continuity: the Spanish opening text and a visible continue path always remain available.

Ambient music uses three tracks: welcome on the welcome screen, a looping background during the match (never restarted per turn), and finish at the end, with soft fades between scenes. Sound effects mark the spin, the result reveal, the block/skip/repeat actions, and the collective-opening attention cue (`audio/sfx/attention.mp3`). The presenter voice always has priority; music and effects duck softly while it speaks and recover afterwards. Music and effects follow pause, resume, restart, recovery and autoplay restrictions. During the collective opening only the background music is silenced and then resumed; the effects channel stays available for the attention cue.

## Media contract and visual design

Keep a typed manifest under `public/media/` and resolve paths through `BASE_URL`. Declare only files that exist; never infer behavior from filenames. The manifest version is 2 and declares the 20 action entries (with the Venganza visible name), the existing narration lists, the new action narrations, the optional `phases.opening` narration, the explicit `events` pool (last round / last turn / last minute), the `finalStretch` comment list, the three music tracks and the explicit spin/reveal/opening/action SFX mapping. Weights and effects live in the domain model, not in the manifest. A version 1 manifest remains loadable with fallbacks: new actions have no media until declared, the opening is skipped with visible text, and the events/finalStretch pools default to empty. Missing media never blocks play.

Action art: the original nine remaining V1 cards are 1448×1086 lossless WebP with alpha; the V2 pack (ten new cards plus the `intercambia-otros` replacement) is 1536×1024 (3:2) lossy VP8 without alpha. The roller is 4:3 with `object-fit: contain`, so V2 cards letterbox without cropping. The V1 UI artwork (logo 1536×1024 RGBA PNG, 1672×941 WebP screens) is unchanged. Use the provisional neutral, bright game-show palette: background `#151826`, panel `#24283A`, blue `#2F6BFF`, purple `#7A3CFF`, turquoise `#19C7C1`, gold `#FFC83D`, white `#FFFFFF`, alert `#FF4D5A`, success `#38D67A`. Keep contrast, keyboard focus and reduced-motion support.

Audio inventory after the final-stretch delta: 20 action mains, 100 specific comments, 40 spin, 40 wait, 10 finalStretch, 3 event warnings, intro, final, 1 opening = 216 narration refs; 3 music + 6 SFX = 9 non-narration files. The new final narration replaces the previous one at `audio/final.mp3`; its manifest path is unchanged. No new music, and no SFX beyond the authorized attention cue.

## Persistence and recovery

Persist settings, action overrides/custom actions, Blob resources, counters and coherent game snapshots in IndexedDB. Stored records use schema version 3; version 1 and version 2 records remain loadable through explicit in-memory migrations. Snapshots also persist the delivered final-stretch warning flags and the generic/finalStretch alternation cursor; older version 2 snapshots default the flags to "not delivered" instead of being discarded. Version 2 snapshots still carried per-player resolved counts; they migrate by dropping those counts, preserving the resolved-slot total, clamping the positional seat and recomputing the round. Migrated V1 settings keep phases disabled and append the ten new factory actions inactive, so the saved draw behavior does not silently change. If V1 settings exist but no actions record was ever saved, the boot path seeds 20 factory actions with the ten new ones inactive, preserving the original ten active. Migrated snapshots keep their frozen 10-action list, reconstruct positional progress from the V1 total, and restore with direction clockwise, no freeze counter, no pending segment, and phases disabled. The `intercambia-otros` rename applies only when the stored name is still the old default; user edits are preserved.

Offer resume or discard for a recoverable game; never auto-spin, auto-play intro/opening/final after reload or re-roll. A recovered match is paused until explicit resume. A recovered final `executing-action` restarts its full courtesy margin when resumed; a recovered non-final action keeps waiting for `SIGUIENTE JUGADOR`. Delivered warnings are not replayed, while a warning that was due but not delivered may play at the next safe boundary. The pending automatic close never runs while the recovery dialog is open. A snapshot captured during the collective opening restores paused in that state with the visible opening text and the timer paused; its narration is not replayed automatically and the organizer must explicitly confirm before conquest. An active freeze restores as-is and is not decremented on restore. Validate/version stored data and fall back safely for corrupt data. Custom files remain device-local.

## Phases and quality gates

- **V2-P0:** proposal and spec delta.
- **V2-P1:** domain catalog, effects, weights, phase math, turn-order math, unit tests.
- **V2-P2:** engine phases, direction, skip, freeze, collective opening, reducer tests.
- **V2-P3:** persistence schema v2, v1 migrations, snapshot compatibility, tests.
- **V2-P4:** manifest v2, resource fallbacks, media inventory validation.
- **V2-P5:** UI for phases, weights, direction, the global freeze counter, opening; accessibility.
- **V2-P6:** new narration integration and audio continuity; no new music/SFX beyond the authorized attention cue.
- **V2-P7:** integration, quality gates, base-path/offline verification; physical-device review pending.
- **V2-P8 (final-stretch delta):** manifest `events`/`finalStretch` pools and 216-narration inventory, one-time last-round/last-turn/last-minute warnings with visual badge, generic/finalStretch sequential alternation, centralized courtesy margins, terminal-only automatic close (normal/lost turns wait for the accelerator), repeat exception, persistence defaults and coverage.

For every phase run `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, `VITE_BASE=/regalos-del-destino/ npm run build` and `git diff --check`. Do not claim physical device, human media review or publication verification without doing it.
