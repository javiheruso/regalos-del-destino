# IMPLEMENTATION_PLAN.md — Regalos del Destino

**Scope:** functional base P0–P5, plus the P6 graphic integration and the P7-approved visual design.
**Status of this document:** P0 architecture review, updated after the P6/P7 graphic integration, the P6 narration-audio integration and the authorized ambient-music/SFX integration (§19).
**Source of truth:** `PROJECT_SPEC.md` (v0.1). This plan must not silently replace agreed requirements.

## 1. Quick path (what happens next)

1. Approve this plan (or the minor decisions listed in §8).
2. P1: scaffold React + TypeScript + Vite, build the pure domain engine and state machine, add unit tests.
3. P2–P5 in order: persistence and editor, playable screens, audio engine, recovery/offline/deploy.
4. Run quality gates after every phase: `lint`, `typecheck`, `test`, `build`, `git diff --check`.

No code, no dependency installs, and no Git initialization were performed during P0.

## 2. Repository and environment inspection (P0)

| Area | Finding |
|---|---|
| Directory contents | `PROJECT_SPEC.md`, `PROMPT_OPENCODE.md`, and two Windows sidecar files (`*.md:Zone.Identifier`). |
| Git | **Not a Git repository.** No branch, no commits, no remote. Not initialized (per P0 instruction). |
| AGENTS.md | **Absent** in the project root. Global user instructions exist but are not project-specific. |
| Existing application code | None. No `package.json`, no `src/`, no build config. |
| Dependencies | None installed. |
| `PROJECT_CONTEXT.md` | Absent. |
| Tooling available | Node `v22.22.1`, npm `9.2.0`, git `2.53.0`. `pnpm` not installed. |
| Sidecar files | `*.md:Zone.Identifier` are Windows download markers (contain `ZoneId=3`). Harmless; exclude from version control later. |
| Conflicts with existing work | None detected; the directory is effectively empty of project code. |

**Blockers:** none for planning. Git history cannot be recorded because the repository is not initialized; this is documented as state, not resolved.

## 3. Target architecture

Layered, dependency direction points inward: UI depends on engine; engine depends on domain; persistence, audio, and resources are injected ports.

| Layer | Responsibility | Must not |
|---|---|---|
| `domain/` | Pure rules: action catalog, uniform selection, turn/round math, timer policy, completion rules, comment cursors | Touch DOM, React, IndexedDB, or audio |
| `engine/` | State machine (reducer + events + guarded transitions), derives effects | Contain React or browser APIs |
| `persistence/` | IndexedDB repositories, schema/versioning, recoverable snapshot | Leak storage shapes into UI |
| `resources/` | Manifest loading/validation, asset resolution against base URL, fallbacks | Infer behavior from filenames |
| `audio/` | Single voice channel, priority, sequential comments, cancellation tokens, ambient music scenes, ducking, one-shot SFX channel | Allow overlapping voices, restart music per turn, or leave stale callbacks |
| `ui/` | Screens and presentational components, CSS variables, accessibility | Own game rules |
| `app/` | Wiring, providers, hooks, effect dispatch | Instantiate business rules |

**Data flow:** UI dispatches intents → engine validates and produces a new state + effect list → app executes effects (persist snapshot, play audio, schedule timers) → audio/persistence report back through events. The engine is deterministic given an injected random source and clock.

## 4. Proposed directory layout

```text
regalos-del-destino/
├── public/
│   ├── media/
│   │   ├── manifest.json
│   │   ├── images/actions/<id>.webp
│   │   ├── audio/intro.mp3
│   │   ├── audio/final.mp3
│   │   ├── audio/actions/<id>.mp3
│   │   ├── audio/spin/01.mp3 … 40.mp3
│   │   ├── audio/wait/01.mp3 … 40.mp3
│   │   ├── audio/specific/<id>/01.mp3 … 05.mp3
│   │   ├── music/                # welcome, background, finish
│   │   └── sfx/                  # spin, reveal, lock, skip, respin
│   └── icons/
├── src/
│   ├── domain/                  # pure rules (no browser APIs)
│   ├── engine/                  # state machine reducer, events, effects
│   ├── persistence/             # IndexedDB schema + repositories + snapshot
│   ├── resources/               # manifest validator + resolver + fallbacks
│   ├── audio/                   # audio service + scheduler + doubles contract
│   ├── ui/
│   │   ├── screens/             # Welcome, Game, ControlPanel, ActionEditor, Finish
│   │   ├── components/
│   │   └── styles/
│   ├── app/                     # providers, wiring, hooks
│   ├── main.tsx
│   └── vite-env.d.ts
├── tests/                       # unit, integration, E2E helpers, test doubles
├── index.html
├── vite.config.ts
├── tsconfig.json / tsconfig.node.json
├── package.json
├── README.md                    # created in P1
├── AGENTS.md                    # created in P1 (project-specific, preserves global rules)
└── IMPLEMENTATION_PLAN.md
```

## 5. Domain and state model

### 5.1 Game states and control matrix

The control matrix mirrors `PROJECT_SPEC.md` §6.

| State | GIRAR | SIGUIENTE JUGADOR | Notes |
|---|---|---|---|
| `welcome` / `intro` | No | No | Intro plays once; timer starts after intro resolves. |
| `awaiting-spin` | Yes | No | Selection enabled. |
| `spinning` | No | No | Result is pre-chosen before animation. |
| `narrating-main` | No | No | Main narration has priority over comments. |
| `executing-action` | No | Yes | Covers normal action, lost turn, and impossible action. |
| `spin-again` | Yes | No | Same player and round; no counters change. |
| `paused` | No | No | Clock frozen; audio and comment timers suspended. |
| `finished` | No | No | No new spins. |

### 5.2 Core rules to encode (from spec §3, §5, §6)

- Only `SIGUIENTE JUGADOR` confirms a turn.
- 4 players × 3 rounds = 12 confirmed turns; `Vuelve a girar` adds zero; there is no round 4.
- Turn is lost (not re-spun) when an action cannot run.
- Completion modes: `rounds`, `time`, `first` (combined). First limit reached wins.
- Timer uses real active elapsed time, excluding intro and pause; do not trust tick counts. Clamp display to `00:00`.
- Time-expiry policy: if awaiting a normal spin → finish immediately; during spin/narration/action → set `pendingEnd` and close after the confirmed turn; if the result is spin-again → do not start another spin, close after main narration.
- Double clicks and late events must be idempotent (guarded transitions + turn tokens).

### 5.3 Injectable seams (testability)

- `RandomSource` (default `Math.random`, deterministic test double for uniform-selection tests).
- `Clock` (monotonic elapsed provider, deterministic test double).
- `AudioService` and `Repository` ports implemented by real adapters and by test doubles.

## 6. Persistence model

IndexedDB is used for everything non-trivial; `localStorage` is not used for large data.

| Store | Contents |
|---|---|
| `settings` (singleton) | Player/round/duration/completion-mode, spin/comment delays, toggles, volumes. |
| `actions` | Factory overrides (name, description, image/audio refs, active flag, type, order) and fully custom actions. |
| `assets` | Blobs for custom images/audio, keyed by asset id. |
| `game` (singleton snapshot) | Coherent recoverable game state. |
| `meta` | Schema version and migration bookkeeping. |

**Snapshot rules:** persist counters, current state, pending-end flag, comment cursors, and the already-chosen result *before* the spin animation. On reload, a recoverable game is offered as *resume* or *discard*; it never auto-spins, auto-plays intro/final, or re-rolls. The recovered game is paused until explicit resume. Custom assets are device-local; no sync/export in MVP.

**Quota/error handling:** surface storage errors to the user, never leave the game blocked; treat eviction and unavailable IndexedDB as recoverable conditions with visible fallbacks.

## 7. Media manifest and resource contract

- `public/media/manifest.json` is typed and validated at load. Behavior is never inferred from filenames.
- The manifest declares only files that actually exist: actions (id, type, order, image ref, main audio ref), `spin[]`, `wait[]`, per-action `specific[]`, `intro`, `final`, the `music` scene refs and an explicit `sfx` cue map.
- Asset URLs resolve against `import.meta.env.BASE_URL` so GitHub Pages sub-paths work.
- Factory action IDs are stable constants and never change; new custom actions default to `normal`.
- Local personalization overrides factory defaults; "restore defaults" removes only the relevant personalization.
- Missing resources: show a visual fallback with the action name and continue without audio; never block play.
- P0–P5 ship only local placeholders; placeholder binaries must not be fabricated to look like real media. Final images and 142 narrations arrive in P6.

## 8. Minor technical decisions (documented, no scope change)

| Decision | Choice | Rationale / alternative |
|---|---|---|
| Language/build | React + TypeScript + Vite | Mandated by spec. |
| Package manager | npm with committed lockfile | Only npm is installed; deterministic installs. |
| State management | `useReducer` + React Context | Pure engine reducer; avoids Redux/Zustand overhead. Alternative: Zustand if complexity grows. |
| Styling | Plain CSS with CSS variables; CSS Modules for components | Matches spec palette; no UI framework. |
| Routing | None (screen state inside the engine) | Single-page flow; avoids router dependency. |
| IndexedDB access | `idb` thin wrapper behind a repository port | Less boilerplate, ~1 KB; swappable for raw IndexedDB. |
| Manifest validation | `zod` (runtime schema) in the resources layer | Clear errors for a contract that must not drift; isolated to one module. Alternative: hand-written guards. |
| Audio playback | `HTMLAudioElement`-backed channels for voice, music and SFX; timer-based fades and ducking | Reliable `ended`/error handling, simple cancellation and no new dependency. |
| Vertical ticker animation | CSS transform driven by a `requestAnimationFrame` timeline | Result is pre-chosen; animation is representation only. Honor `prefers-reduced-motion` by jumping to the result while keeping it visible. |
| PWA/offline | `vite-plugin-pwa` (Workbox) | Correct precache and base-path handling. Alternative: hand-written service worker. |
| Quality tooling | ESLint (flat) + Prettier + `tsc --noEmit` + Vitest | Standard, zero runtime cost. |
| Test doubles | Injected `RandomSource`, `Clock`, `AudioService`, `Repository` | Enables deterministic unit tests and audio behavior verification without real files. |

## 9. Assumptions (separate from agreed requirements)

1. Time-expiry mid-turn policy (spec §6) is treated as a **reviewable technical assumption**, not an approved rule.
2. P0–P5 use placeholder/local resources only; the 142 final narrations are integrated in P6.
3. Audience is a single organizer device; no multi-device sync, accounts, or sharing.
4. Action selection is equally probable across active actions; no weighted probabilities.
5. Defaults: 16 players, 3 rounds, 30 min, `rounds` mode; spin 5 s, specific 5 s, generic 12 s.
6. Browser target is modern evergreen browsers (current Chrome/Edge/Firefox/Safari); no legacy support.
7. The GitHub Pages project path is expected to be `/<repo>/`; the exact repo name is confirmed at deploy time (P5).
8. Player names are not required in the MVP.
9. Custom images are PNG/JPEG/WebP and custom audio is browser-decodable with MP3 preferred; decode failures are validated and surfaced.
10. Factory action IDs are frozen constants.

## 10. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Audio autoplay/format restrictions | Intro or narration blocked | Unlock on EMPEZAR interaction; visible re-interaction prompt; graceful continue without audio. |
| IndexedDB quota/eviction | Lost custom assets or snapshot | Validate writes, surface quota errors, treat storage failure as recoverable, document limits. |
| Service-worker stale cache / base-path errors | Broken offline or 404 assets | `vite-plugin-pwa` precache with `BASE_URL`-relative URLs; verify base-path build in P5. |
| Background-tab timer throttling | Wrong displayed time | Drive time from real elapsed (`Clock`), ticks only refresh the display. |
| Race conditions (double click, late callbacks) | Double spins/advances | Guarded reducer transitions + per-turn cancellation tokens; tests assert idempotency. |
| Manifest drift | Declared-but-missing files | Runtime validation; only declare existing files; fallbacks. |
| Large media beyond precache limits | Offline fetch failures | Precache configurable; exclude oversized optional media; document first-load requirement. |
| Reduced-motion / TV readability | Accessibility gaps | Result shown without animation; visible focus, contrast, keyboard support. |
| No real TV/mobile hardware | Unverified physical UX | Deferred to P7; document as pending, never claim verified. |
| Repository not initialized | No version history / rollback | Documented as state; initialization requires explicit authorization. |

## 11. Testing strategy

| Level | Focus | Tooling |
|---|---|---|
| Unit (domain) | Uniform selection over active actions, 4×3=12 math, no round 4, spin-again no increment, timer completion policies, cursor cycling | Vitest, seeded `RandomSource`, fake `Clock` |
| Engine | State transitions, control matrix, guards, idempotency on double click/late events | Vitest |
| Persistence | CRUD, snapshot recovery, resume/discard, quota-error path | Vitest + `fake-indexeddb` |
| Audio | Priority preemption, sequential lists, no overlap, cancellation on advance/pause, error/ended without lock | Vitest + audio test doubles |
| UI/component | Control-panel validation, editor CRUD/reorder/restore, button enable/disable matrix, accessibility | React Testing Library |
| Integration | Welcome → game → finish flows, reload recovery | Vitest/RTL, local browser |
| E2E (optional/local) | Full flow, offline after first load, base-path deploy | Playwright (if available); documented, not fabricated |

**Quality gate per phase:** `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, `git diff --check`. Record real commands and results; never mark an unrun check as passed.

## 12. Acceptance criteria

Mapped to `PROJECT_SPEC.md` §12. Each is a checklist item, verified by the named tests.

- [ ] Welcome allows no spins; one EMPEZAR press plays intro or handles its absence and starts correctly.
- [ ] 4 players × 3 rounds = 12 confirmed turns; spin-again adds zero; no round 4; impossible action and lost turn require manual confirmation.
- [ ] Buttons follow the state matrix; double click creates neither a second spin nor two advances; final result matches image and narration.
- [ ] Clock excludes intro and pause; time/rounds/combined modes pass, including expiry during spin, wait, and spin-again.
- [ ] Comment lists traverse all items before repeating, with per-action cursors; round changes do not reset; voices never overlap; cancellations on advance/pause/error fire no stale events.
- [ ] Editor create/edit/delete/disable/reorder/restore, asset persistence, quota failure, and zero-active-actions are covered; a running game cannot change rules unexpectedly.
- [ ] Reload keeps config and coherent progress without duplicating turn/spin; offline works after initial prep; visible fallbacks when images/audio are missing.
- [ ] Unit and integration tests pass; `lint`, `typecheck`, `test`, `build`, `git diff --check` clean; 1920×1080 and mobile-width UI checked; physical TV/mobile testing recorded as pending.

## 13. Phase plan P0–P5 (execution order)

### P0 — Architecture review and plan (this phase)
- **Deliverable:** `IMPLEMENTATION_PLAN.md`; specification validated; environment/Git/dependency inspection recorded.
- **Exit:** plan reviewed; minor decisions acknowledged; no code, no installs, no repository initialization.

### P1 — Scaffold, domain engine, state machine, tests
- Scaffold Vite + React + TS; strict `tsconfig`; ESLint/Prettier; Vitest; `README.md` and project `AGENTS.md` (preserving existing instructions).
- Implement `domain/` (catalog with frozen IDs, uniform selection, turn/round, timer policy, completion, cursors) and `engine/` reducer with guards and effect descriptors.
- Unit tests for §11 domain and engine rows.
- **Exit:** deterministic engine tests pass; no UI required yet.

### P2 — Control panel, action editor, persistence
- Implement `persistence/` (IndexedDB schema, repositories, snapshot) and the control panel + action editor UI (create/edit/delete/disable/reorder/restore, image/audio validation, previews, quota errors).
- Tests with `fake-indexeddb` and RTL; editing is blocked or applied-to-new-game during a running match.
- **Exit:** editor and persistence acceptance items pass.

### P3 — Welcome, game, animation, finish
- Implement `Welcome`, `Game`, `Finish` screens, the single vertical ticker (result pre-chosen, reduced-motion aware), the two buttons and control matrix, and the completion screens.
- **Exit:** full playable flow up to audio (audio stubbed via doubles); state-matrix and double-click tests pass.

### P4 — Audio engine, sequences, priorities, cancellation
- Implement `audio/` service and scheduler: single voice channel, main/intro/final priority, sequential comment lists with cursors, 5 s/12 s scheduling, per-turn cancellation, SFX channel, volume, autoplay unlock, error/ended handling.
- Verify with audio doubles (no real files, no empty placeholder binaries presented as real).
- **Exit:** audio behavior acceptance items pass with doubles.

### P5 — Recovery, manifest, placeholders, offline, deploy, integrated tests
- Implement reload recovery (resume/discard, paused-on-restore, no auto re-spin), typed manifest validation and base-path resource resolution, local placeholder assets with fallbacks, and service-worker offline.
- Local base-path build verification; integration/E2E (if Playwright available); document commands and results.
- **Exit:** §12 checklists pass with real commands; physical device tests remain documented as pending (P7).

## 14. Out of scope (not executed)

- **P6:** the final images and UI artwork are integrated (see §17); the 142 narration MP3s are integrated and validated (see §18); the authorized ambient music and eight effects are integrated (see §19). Physical-device playback remains pending.
- **P7:** the approved visual design is applied in CSS (see §17); real TV/mobile device testing, review and publication remain out of scope until explicitly authorized.
- Backend, accounts, sync, gift/totem tracking, betting, paid services, themed packs, weighted probabilities, undo turn. Ambient music and the eight delivered effects are the authorized exception documented in §19; no extra music or SFX is allowed.

## 15. Decisions requiring approval

No scope-changing decision is proposed. The only item flagged for explicit confirmation before implementation is the **time-expiry mid-turn policy** (spec §6), carried as a reviewable assumption in §9.1. The minor decisions in §8 are documented and can proceed unless objected to.

## 16. Next recommended step

Approve this plan, then begin **P1** by scaffolding the project and implementing the pure domain engine plus state machine with unit tests, before any UI or audio work.

## 17. P6/P7 graphic integration update

**Outcome:** the approved graphic pack v2 and the reference aesthetic are
integrated. The app renders the real welcome, stage and finish artwork, a single
vertical roller, gold marquee frames with CSS bulbs, and dimensional green/red
contest buttons. Engine, rules, persistence and audio sequencing were not
changed.

### Inventory and manifest

| Item | Decision |
|---|---|
| Source | `recursos/regalos-del-destino-graficos-v2.zip`; validated extraction before copying. |
| Action cards | 10 WebPs at `public/media/images/actions/<id>.webp` (1448×1086, alpha), one per frozen factory ID. |
| Brand mark | `public/media/images/ui/logo.png` (1536×1024 true PNG RGBA). The pack delivered a WebP payload under a `.png` name; it was re-encoded to a real PNG so the MIME type matches. |
| Screens | `bienvenida.webp`, `escenario.webp`, `final.webp` at 1672×941. |
| Manifest | Existing schema extended with an optional `ui` block (`logo`, `welcome`, `stage`, `finish`). Audio and `specific` stay null/empty. |
| Provisional art | The 10 action SVGs were removed; no action reference points to `.svg`. |

### Visual system (CSS only)

- Backgrounds: full-bleed `bienvenida`, `escenario` and `final` with a dark
  scrim for legibility.
- Frames: gold rails and CSS bulb rings (masked radial pattern) on the welcome,
  finish and pause panels; the action cards keep their own approved bulb frame.
- Lighting: blue/purple stage gradients, magenta accents, spotlight vignettes.
- Buttons: green dimensional **play** style for start/advance/new game, red
  dimensional **spin** style for GIRAR; both remain independent and follow the
  existing enablement matrix.
- Roller: one 4:3 vertical window; the strip scrolls and decelerates, then shows
  a single complete result image with its editable name/description. The
  reference's ambiguous multi-reel treatment was intentionally not copied.
- Accessibility: visible gold focus, `prefers-reduced-motion` disables animation
  and the engine skips the spin delay, mobile layout stacks controls.

### Evidence

- Real screenshots (no fabrication) under `artifacts/screenshots/`:
  welcome, stopped result, mid-spin, finish at 1920×1080; welcome and result at
  390×844. Captured from the production `dist/` preview with cached headless
  Chromium over the DevTools Protocol; the run reported no page errors and no
  failed requests.
- `npm run lint`, `npm run typecheck`, `npm run test` (177 tests), `npm run build`,
  `VITE_BASE=/regalos-del-destino/ npm run build`, and `git diff --check` are
  recorded as run in the delivery report for this change.

### Honest limitations

- Narration audio is covered by the later P6 audio integration (§18); this
  graphic report keeps only the visual scope.
- Screenshots are browser captures, not physical TV/mobile hardware review.
- Offline behavior is verified at precache-generation level only; after the
  audio integration the precache is about 22.1 MiB, so the first load is
  media-heavy.
- Publication/deploy remains pending and requires explicit authorization.

### Substituting future assets

Drop the replacement at the same manifest path (or update the ref), keep the
factory ID/type/order, and follow the explicit manifest contract. No engine or
rule change is required. The shipped inventory checks live in
`tests/resources/manifest.test.ts`.

## 18. P6 narration audio integration

**Outcome:** the 142 delivered MP3s are integrated without engine, rule or
graphic changes. The manifest is the contract; behavior is still driven by the
factory `type`, never by filenames.

### Source and integrity

| Item | Result |
|---|---|
| Deliverable | `/tmp/opencode/regalos-del-destino-locuciones.zip`; `unzip -t` passed, exactly 142 MP3. |
| Outer archive | `recursos/regalos-del-destino_audios.zip` contains unrelated data; it was **not** extracted or copied into the repository. |
| Destination | Byte-for-byte copy under `public/media/audio/`, preserving `audio/...` structure. |
| Codec | MP3, 44.1 kHz, mono, 128 kbps for all 142 files. |
| ffmpeg decode | Full decode of all 142 files: **0 errors**. |
| Browser decode | Local Chromium `decodeAudioData`: **142 / 142 decoded**; playback started on intro, spin and main samples with the autoplay policy relaxed. |
| Largest file | `audio/intro.mp3` (705,140 bytes), below the 5 MB per-file precache cap. |

Full per-file durations and evidence: `artifacts/audio-integration-report.md`.

### Manifest contract

- `intro`: `audio/intro.mp3`; `final`: `audio/final.mp3`.
- Each of the 10 factory actions: `audio/actions/<id>.mp3` and exactly five
  `audio/specific/<id>/01.mp3` … `05.mp3`.
- `spin`: `audio/spin/01.mp3` … `40.mp3`; `wait`: `audio/wait/01.mp3` … `40.mp3`.
- At that stage `sfx` stayed empty because no music or effects had been delivered. §19 adds the authorized eight non-narration resources.
- IDs, types, order, image refs and the `ui` block are unchanged.

### Sequencing and duration findings

| Category | Files | Min | Max | Mean |
|---|---:|---:|---:|---:|
| Action mains | 10 | 3.92 s | 6.08 s | 4.80 s |
| Spin comments | 40 | 1.20 s | 2.40 s | 1.72 s |
| Wait comments | 40 | 1.44 s | 3.28 s | 2.12 s |
| Specific comments | 50 | 1.20 s | 3.44 s | 2.35 s |
| Intro / final | 1 / 1 | 44.00 s | 15.84 s | — |

The 5 s spin animation is longer than every spin comment (max 2.40 s), leaving
at least 2.60 s of margin. Exactly one spin comment plays per spin, so nothing
re-starts early or overlaps; the result main narration still cancels an active
spin comment. Waiting comments use sequential cursors and never overlap: a
generic comment is scheduled only after the previous one ends. Repeat and lost
turn actions play specific comments but no periodic generic comments. Every
comment cursor moves only after the browser confirms that playback started, so a
blocked or failed play retries the same item instead of skipping it; secondary
comments never gate the game.

### Offline and precache

Both `npm run build` and `VITE_BASE=/regalos-del-destino/ npm run build`
generated 166 precache entries (~22.1 MiB), including all 142 MP3s (confirmed in
`dist/sw.js`). Workbox URLs are scope-relative, so they resolve under the
sub-path. The 5 MB per-file cap was kept; the largest narration is 0.7 MB.

Offline was exercised from the root production build in headless Chromium, not
only inferred from the precache. The service worker activated and controlled the
page; after `setOffline(true)` and a reload, the welcome screen rendered from the
precache and the manifest loaded with 10 actions. A real narration,
`media/audio/spin/01.mp3`, downloaded (23,030 bytes) and played offline
(`currentTime` advanced, `workerStart` ≈ 89.9 ms, so the service worker handled
the request); `audio/intro.mp3` (705,140 bytes) also loaded and played. The full
per-step evidence lives in `artifacts/audio-integration-report.md`.

### Tests and gates

- `tests/resources/manifest.test.ts` validates the 142 declared refs, exact
  category counts, file existence, non-empty ID3 MP3 containers, the 5 MB cap,
  no undeclared audio and unchanged factory IDs/types/order/graphics.
- `tests/integration/audioTurnFlow.test.ts` drives the shipped manifest through
  spin → main → specific → wait, next-player cancellation, volume changes,
  late-callback rejection, ascending spin cursors and the final narration.
- `tests/audio/presenter.test.ts` covers the start-confirmed cursor contract:
  blocked/error plays do not advance, a confirmed start does, cancellation
  before/after start, generic/specific retry, and continuity after failures.
- App/hook tests cover audio unlock on the EMPEZAR gesture and blocked
  intro/main continuity (the game still advances).
- `npm run lint`, `npm run typecheck`, `npm run test` (197 tests), `npm run build`,
  `VITE_BASE=/regalos-del-destino/ npm run build` and `git diff --check` passed.

### Incidents and pending tasks

- Comment cursors previously advanced on selection; they now advance only after
  the browser confirms playback started.
- `EMPEZAR PARTIDA` unlocks the shared voice element synchronously from the
  gesture; a visible **Continuar sin voz** path remains during intro/main
  narration.
- All 142 MP3s were normalized to `0644`; bytes were verified unchanged.
- Headless Chromium did not enforce the autoplay block in the gesture test even
  without a user gesture, so strict-policy and physical-device unlock remain
  pending. Offline was verified headlessly, not on physical hardware.
- Reduced motion closes the spin phase immediately, so a spin comment started in
  that tick is stopped at once. This is the existing reduced-motion contract; no
  overlap occurs, but the comment is effectively inaudible.
- Physical TV/mobile review and publication remain pending and require explicit
  authorization.

## 19. Authorized ambient music and effects

**Outcome:** the eight delivered non-narration resources are integrated without
changing the engine, rules, probabilities, timings, 142 narrations or graphics.

### Source and integrity

| Item | Result |
|---|---|
| Source | `recursos/regalos-del-destino-ambientacion.zip`; `unzip -t` passed, exactly 8 MP3 files. |
| Structure | Copied byte-for-byte under `public/media/music/` (3 tracks) and `public/media/sfx/` (5 cues), preserving the archive's top-level folders under `public/media`. |
| Codec | MP3, 44.1 kHz, stereo, ~128–137 kbps. `ffmpeg` full decode: 8 / 8 with 0 errors. |
| Durations | welcome 25.05 s, background 120.03 s, finish 15.05 s; spin 5.00 s, reveal/lock/respin 1.00 s, skip 1.48 s. |
| Large file | `background.mp3` is 1.92 MB, below the 5 MB per-file precache cap. |

### Manifest contract

- `music.welcome`, `music.background`, `music.finish` map to the three tracks.
- `sfx.spin` and `sfx.reveal` map the two match cues.
- `sfx.actions` maps `bloquea-regalo` → lock, `pierdes-turno` → skip and
  `vuelve-girar` → respin. Other actions stay silent. No filename drives
  behavior.

### Playback behavior

- Welcome music plays on the welcome screen. The game uses `background` with
  `loop = true`; scene changes only occur between welcome, game and finish, so
  turns never restart it. Finish replaces the background at the end.
- Scene changes fade out the outgoing track and fade in the incoming track
  (`AMBIENT_FADE_MS = 700`).
- Spin cues on entering the spin, reveal on the result, and the action cue when
  the action becomes executable. Each cue is keyed by turn token and fires once,
  including across pause/resume renders.
- The presenter reports voice activity. Music and effects duck to
  `DUCK_FACTOR = 0.35` of the user volume and recover when the voice stops.
- Pause pauses music and stops effects; resume continues the same background.
  A recovered game stays silent while paused and starts only after explicit
  resume. `stopAll()` silences both channels while the recovery dialog owns the
  UI.
- The first explicit interaction unlocks both media elements. Unlocking never
  interrupts a track that is already playing (token-guarded silent prime).
- Volumes are persistent and default to presenter 1.0, music 0.25 and effects
  0.45. Music and effects have separate sliders in settings and in the game.

### Tests and gates

- `tests/audio/director.test.ts` covers scene mapping, loop, fade durations,
  no restart per turn/scene, pause/resume, recovery silence, volumes, ducking,
  explicit cue mapping and paused silence.
- `tests/audio/presenter.test.ts` covers voice-activity duck/recover events.
- `tests/app/hooks.test.tsx` covers phase→scene mapping, recovery stop and
  once-per-turn effect cues.
- `tests/resources/manifest.test.ts` covers the eight manifest refs, file
  presence/containers, the 5 MB cap and the MP3 precache glob.
- UI, domain, reducer and persistence tests cover the three volumes, defaults
  and the music-volume default for older stored settings.
- Real Chromium decoded all eight files through `decodeAudioData` and verified
  welcome → looping background → ducking → reveal → finish behavior, including
  continued background time across a turn. Evidence: local headless Chromium
  151 run against the production preview.
- `npm run lint`, `npm run typecheck`, `npm run test` (225 tests),
  `npm run build`, `VITE_BASE=/regalos-del-destino/ npm run build` and
  `git diff --check` passed. Both builds report 174 precache entries
  (~24.75 MiB), including all eight new MP3s.

### Honest limitations

- Physical TV/mobile speakers were not exercised; the browser run is headless.
- Autoplay is handled by the first-interaction unlock path, but strict-policy
  behavior still needs physical-device confirmation.

---

## V2 addendum — two-phase expansion (implemented locally)

This addendum records the V2 work completed after the V1 P6 ambient-audio phase.
It does not replace the earlier sections; it supersedes the uniform-draw-only
assumptions where they conflict.

### Scope delivered

- 20 frozen factory actions. The original ten keep their IDs/order; the ten new
  IDs are appended at orders 10–19. `intercambia-otros` is renamed to **Venganza**
  without changing its ID, mechanic, order, or media paths.
- Explicit `effect` (`none`, `reverse-direction`, `skip-next`, `freeze`,
  `break-shield`) and per-segment `weights` on every action. The six
  physical-only new actions stay `effect: none`.
- Two-segment match: discovery (40%) and conquest (60%), with the boundary
  computed from resolved slots, active time, or the further-progressing metric
  (first mode). Weighted selection normalizes over active actions with positive
  weight in the current segment; phases disabled keep the V1 uniform draw.
- Deferred collective opening: never cuts a spin/narration/action; pauses the
  timer; silences only the background music; fires the authorized attention cue;
  plays the opening narration with a visible text/continue fallback; begins
  conquest only on confirmation.
- Turn-order semantics: `Cambio de sentido` reverses direction only; `Salta al
  siguiente` consumes the next eligible player's slot; per-player confirmed
  counts, min-count round display, and completion rules; no effect mutates the
  round counter incorrectly.
- Global gift-freeze counter: one `activeFreeze { remaining }` with no target
  gift/owner/totem. It decrements on each subsequent completed effective turn,
  never on the activating turn, extra spins, or skipped slots. The gift stays
  frozen through the last turn's resolution. A new freeze replaces and resets it.
  `Rompe el escudo` clears it only on explicit human confirmation.
- Persistence schema v2 with in-memory v1 migrations. Migrated V1 settings keep
  phases off; V1 actions append the ten new factory actions inactive; V1
  snapshots keep their frozen ten-action list and derive per-player counts. The
  “V1 settings + no actions record” boot gap is fixed by seeding the 20-action
  catalog with the ten new actions inactive.
- Manifest v2: 20 actions, Venganza name, `phases.opening`, `sfx.opening`
  (attention), unchanged music and existing SFX mappings. The shipped manifest
  declares only files that exist.
- Media integrated from `recursos/`: 10 new action cards plus the Venganza
  replacement, 10 new action mains plus the Venganza replacement, 50 new specific
  comments, the collective-opening narration, the replacement intro, and the
  authorized `audio/sfx/attention.mp3`. No media was generated; no new music was
  added.
- UI: phase toggle, freeze-duration input, per-action weight table with totals,
  read-only effects and locked effect-bearing types, segment/direction/global
  freeze badges, opening panel with **Continuar**, and the break-shield decision.
  Weights are never shown during play.
- Audio: primary opening narration, background-music silencing/resume, attention
  cue, and blocked/missing continuity that never locks the game.

### Accepted decisions applied

- A1 Model A turn-slot accounting.
- A2/A3/A4 global effective-turn gift freeze with no target; human `rompe-escudo`.
- A5 direction reversal only.
- A6 opening confirmation, timer paused, background music only.
- A7 weights never shown during play.
- A8 conservative V1 migration (phases off, new actions inactive, no-actions seed).
- A9 physical-only new actions stay `effect: none`; no gift manager.
- A10 uniform selection when phases are disabled.
- B2 resolved by authorizing the attention cue as the ninth non-narration file.
- B3 resolved by accepting the 1536×1024 (3:2) V2 pack with `object-fit: contain`.
- B12 resolved by the no-actions seed above.

### Tests and gates

New/extended coverage: `tests/domain/turnOrder.test.ts`,
`tests/domain/phases.test.ts`, weighted selection and catalog tests,
V2 reducer states, freeze/direction/skip/opening/restore tests, v1→v2
persistence migrations, the app-level no-actions migration regression, manifest v2
inventory (203 narrations, nine non-narration), V2 UI badges/opening/break-shield,
opening narration and music silencing, plus the existing audio/persistence/UI
suites. `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`,
`VITE_BASE=/regalos-del-destino/ npm run build` and `git diff --check` were run
locally. Physical-device, human media review and publication remain pending.
