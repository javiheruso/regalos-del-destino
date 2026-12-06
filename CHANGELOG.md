# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.0] - 2026-12-06

V2 release prepared locally. Publication, physical-device review and human
media review remain pending and require explicit authorization.

### Added

- Two-phase match model: a fixed 40% discovery / 60% conquest split with
  per-action, per-segment weights. Weights are setup-only, normalized over the
  eligible active actions, and never shown during play. Disabling phases
  restores the V1 uniform draw with no opening.
- Twenty-action factory catalog: the original ten IDs keep their order, and ten
  V2 actions are appended at orders 10–19 with frozen IDs and explicit effects.
  `intercambia-otros` keeps its ID and mechanic with the visible name
  **Venganza**.
- Deferred collective opening at the phase boundary: it waits for the current
  turn to resolve, pauses the timer, silences only the background music, plays
  the authorized attention cue, and requires an explicit **Continuar** /
  **Continuar sin voz** before conquest begins.
- Positional turn order with no per-player quotas. `Cambio de sentido` reverses
  direction only, and `Salta al siguiente` consumes the next positional seat.
  Round progress counts consumed effective slots (played, lost and skipped) and
  is monotonic and independent of direction and skip. The game screen shows
  round progress as effective slots per player instead of an active player.
- Single global gift-freeze counter measured in effective turns (default 3,
  configurable 1–10). It does not decrement on the activating turn, on extra
  `Vuelve a girar` spins or on skipped slots, and a new freeze replaces it.
  `Rompe el escudo` clears the counter only after an explicit human decision.
- Final-stretch support: up to three one-time warnings (last round, last turn,
  last minute) at safe `awaiting-spin` boundaries, a **Recta final** badge, and
  sequential generic/`finalStretch` comment alternation with independent
  cursors.
- Centralized courtesy margins with terminal-only automatic close. Normal and
  lost turns wait indefinitely for `SIGUIENTE JUGADOR`; the final action of the
  match auto-closes after its margin with both controls disabled, and the
  repeat spin is exempt.
- Manifest v2 with 20 action entries, narration pools, `events` and
  `finalStretch` pools, optional opening narration, and an explicit music/SFX
  map, validated at runtime and resolved through `BASE_URL`.
- Media integration: ten new action cards plus the `intercambia-otros`
  replacement, 216 narration MP3s (20 action mains, 100 specific comments, 40
  spin, 40 wait, 10 final-stretch comments, 3 event warnings, intro, final and
  opening), and the nine authorized non-narration files including
  `audio/sfx/attention.mp3`.
- Offline precache of all 216 narrations and the nine non-narration files.

### Changed

- Persistence schema v3. Version 1 and version 2 records remain loadable through
  explicit migrations. Version 2 snapshots drop per-player resolved counts while
  preserving the resolved-slot total, clamp the positional seat and recompute
  the displayed round.
- Migrated V1 settings keep phases disabled and append the ten new factory
  actions inactive. If V1 settings exist without a saved actions record, the
  boot path seeds the 20-action catalog with the ten new actions inactive.
- Package version raised from `0.1.0` to `2.0.0`.
- `README.md`, `PROJECT_SPEC.md` and `AGENTS.md` document the V2 release and the
  positional effective-turn progress model.

### Fixed

- The welcome/control-panel phases-off notice now depends on the active
  configuration instead of the one-shot migration flag, so it stays visible.
- Action weights are validated as integers in 0–100 and the freeze duration is
  clamped to 1–10 at save, start and load.
- The control dock stays centered and only the terminal action of the match
  auto-closes; normal and lost turns require `SIGUIENTE JUGADOR`.
