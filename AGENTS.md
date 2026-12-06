# AGENTS.md — Regalos del Destino

Project-specific guidance. Keep global user rules and this file intact.

## Commands

- `npm run dev` — local Vite server.
- `npm run lint` — ESLint flat config.
- `npm run typecheck` — `tsc -b` (strict, no emit).
- `npm run test` — Vitest (jsdom; persistence tests use node env).
- `npm run build` — typecheck + production build + PWA precache.
- `VITE_BASE=/<repo>/ npm run build` — GitHub Pages sub-path build.

Run lint, typecheck, tests, build, and `git diff --check` after changes.

## Boundaries

- Frontend only: no backend, accounts, sync, payments, betting, themed packs,
  gift/totem tracking, or undo. Weighted action selection is allowed only through
  the two configured phases (discovery/conquest) and is never shown during play.
  The authorized three music tracks and six sound effects (nine non-narration
  files) are the only non-narration audio; in particular `audio/sfx/attention.mp3`
  is the only authorized opening cue. Do not add more music or SFX.
- The authorized narration contract is 216 files: the existing packs plus the
  final-stretch `events` warnings (3), the `finalStretch` comments (10) and the
  replacement `audio/final.mp3`. These are narration only; keep the nine
  non-narration files unchanged.
- The app never tracks gift identity, open/closed state, ownership, or totem
  possession. `congelado`/`rompe-escudo` drive only a single global freeze
  counter measured in effective turns; it has no target gift or player.
- Keep layers separated: `domain`/`engine` are pure; only `persistence`,
  `resources`, `audio`, `ui`, and `app` touch browser APIs/React.
- Factory action IDs are frozen. Behavior follows the explicit `type` and
  `effect`, never the editable name or list position.
- Resolve media through `BASE_URL` and the typed manifest; never infer behavior
  from filenames.
- No fabricated audio or placeholder binaries that look like real narration.

## Conventions

- UI copy is Spanish; code, comments, docs, commit messages are English.
- Tests live in `tests/` and must cover behavior changes, especially state
  transitions, audio cancellation, persistence, and recovery.
- Do not commit, push, or deploy without explicit authorization.
