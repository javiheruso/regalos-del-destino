# Regalos del Destino

**Version 2.0.0 (V2 release).** Prepared locally; publication and physical-device
review remain pending and require explicit authorization.

Party contest web app with the P0–P5 functional base, the P6 graphic pack, the
P7-approved visual design, and the V2 two-phase expansion. It spins gift-related
actions, drives turns/rounds/timer, plays a single host voice with sequential
comments, and mixes authorized ambient music with sound effects.
React + TypeScript + Vite, IndexedDB persistence, and an offline service worker.
No backend, accounts, sync, or payments.

V2 expands the frozen catalog to 20 actions, adds a discovery/conquest split with
per-action weights (setup-only, never shown during play), a mandatory collective
opening that pauses the timer, positional turn-direction and skip effects, a
monotonic round-progress counter measured in consumed effective turns (the game
screen shows effective slots per player, never an active player), and a single
global gift-freeze counter measured in effective turns. A final-stretch delta
adds one-time last-round/last-turn/last-minute warnings, a final-stretch comment
pool that alternates with the generic comments, centralized courtesy margins and
terminal-only automatic closing (normal and lost turns wait for `SIGUIENTE
JUGADOR`, with a repeat exception). It integrates 10 new action images, 11 V2 audio action mains (10 new
plus the Venganza replacement), 50 new specific comments, a collective-opening
narration, a replacement intro, a replacement final narration, 3 event warnings,
10 final-stretch comments, and the authorized attention cue. The approved images,
the CSS-only game-show system, the 216 narration MP3s and the nine authorized
non-narration files are integrated. The typed manifest is the audio contract.

The UI ships in Spanish (product requirement). Code, comments, and docs are in
English.

## Quick path

```bash
npm install
npm run dev          # local dev server
```

Quality gates:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
git diff --check
```

Build for a GitHub Pages project sub-path (the service worker and media resolve
against `BASE_URL`):

```bash
VITE_BASE=/regalos-del-destino/ npm run build
npm run preview
```

## What is implemented

| Area | Status |
|---|---|
| Domain engine | Weighted discovery/conquest selection with a uniform fallback, 20 frozen factory IDs, explicit effects, positional turn order with skip/reverse, monotonic round-progress math, global freeze counter, timer policy, completion modes, sequential comment cursors. |
| Phases | 40% discovery / 60% conquest split, deferred collective opening with its own **Continuar** control, timer paused during the opening, background music silenced then resumed, authorized attention cue. |
| Screens | Welcome, playable game with a single vertical roller, segment/direction/freeze badges, opening panel, break-shield decision, finish screen, pause overlay. |
| Controls | `GIRAR` and `SIGUIENTE JUGADOR` follow the control matrix; `rompe-escudo` uses an explicit human decision; double clicks and late callbacks are ignored through guarded transitions and turn tokens. |
| Editor | Create/edit/delete custom actions, activate/deactivate, reorder, restore factory defaults, image/audio upload with preview, quota errors. Phases/freeze and per-segment weights are edited here only. Previews read the shared object-URL map so they never hold a revoked URL. |
| Persistence | IndexedDB for settings, actions, blobs, and coherent game snapshots. Records use schema v3; v1 and v2 settings/actions/snapshots migrate conservatively (phases off, new actions inactive, v2 per-player counts dropped while preserving effective progress). Blob assets are validated on load, and unreferenced ones are pruned on a safe settings save. Recovery offers resume/discard and restores paused. |
| Audio | One logical voice, real intro/final/main/opening narration, one-time final-stretch warnings, spin + specific + generic/finalStretch sequential comments, cancellation tokens, error/blocked handling, and an explicit **Reactivar audio** path after an autoplay block. Ambient welcome/background/finish music, spin/reveal/opening/lock/skip/respin effects, soft scene fades, presenter ducking and pause/recovery handling. |
| Final stretch | Up to three one-time warnings (last round, last turn, last minute) at safe turn boundaries, a discreet **Recta final** badge, generic/finalStretch alternation from the first warning, centralized courtesy margins, terminal-only automatic closing (normal and lost turns wait for the `SIGUIENTE JUGADOR` accelerator) and the `Vuelve a girar` exception. |
| Resources | Typed manifest v2 (20 actions + UI artwork + 216 narration refs + events/finalStretch pools + phases/opening + SFX map) validated with Zod, base-URL resolution, local overrides, visible visual fallbacks. |
| Visual design | Approved stage artwork and CSS-only game-show system: blue/purple lighting, gold marquee frames with bulbs, magenta accents, dimensional green/red buttons, and a single vertical roller with `object-fit: contain`. |
| Offline | `vite-plugin-pwa` precaches HTML/JS/CSS/JSON/SVG/WebP/PNG/MP3: all 216 narrations plus the nine non-narration files. |

## Architecture

Dependency direction points inward. The engine is deterministic given an
injected random value and real elapsed time.

```
src/
  domain/       pure rules: catalog, selection, turns, timer, cursors, editing
  engine/       reducer + phases + controls (no React, DOM, or storage)
  persistence/  IndexedDB repositories, snapshot helpers, quota errors
  resources/    typed manifest, validation, base-URL resolution, fallbacks
  audio/        VoicePort + music/SFX ports, presenter, ambient director, HTML adapters
  ui/           screens, components, CSS variables
  app/          wiring hooks: audio driver, timer, assets, snapshot persistence
  App.tsx       game wiring and screen selection
```

## Media integration (P6)

The approved graphic pack v2 is integrated. The app ships 14 real assets and a
single vertical roller; no provisional action SVGs remain.

| Asset group | Files | Spec |
|---|---|---|
| Action cards (V1) | `public/media/images/actions/<id>.webp` | 9 remaining original cards, 1448×1086 lossless WebP with alpha |
| Action cards (V2) | `public/media/images/actions/<id>.webp` | 10 new cards + `intercambia-otros` replacement, 1536×1024 (3:2) lossy VP8, displayed with `object-fit: contain` |
| Brand mark | `public/media/images/ui/logo.png` | 1536×1024 true PNG, RGBA |
| Screens | `public/media/images/ui/bienvenida.webp`, `escenario.webp`, `final.webp` | 1672×941 WebP |

Sources: `recursos/regalos-del-destino-graficos-v2.zip` and
`recursos/regalos-del-destino-graficos-ampliacion-v2.zip` (validated extraction).
The shipped `logo.png` was re-encoded from the pack's WebP payload to a true PNG
so the `.png` URL is served with the correct MIME type; transparency is
preserved.

### Narration audio

The validated delivery `/tmp/opencode/regalos-del-destino-locuciones.zip`
(`unzip -t` clean) was copied byte-for-byte under `public/media/audio/`, keeping
its `audio/...` structure. The outer `recursos/regalos-del-destino_audios.zip`
contains unrelated data and was never extracted into the repository.

| Asset group | Files | Manifest refs |
|---|---:|---|
| Intro / final | 1 + 1 | `audio/intro.mp3`, `audio/final.mp3` (V2 intro replaces the V1 intro; the final-stretch pack replaces the final narration in place) |
| Action mains | 20 | `audio/actions/<factory-id>.mp3` (V2 replaces the `intercambia-otros` main with the “Venganza” take) |
| Spin comments | 40 | `audio/spin/01.mp3` … `40.mp3` |
| Wait comments | 40 | `audio/wait/01.mp3` … `40.mp3` |
| Specific comments | 100 | `audio/specific/<factory-id>/01.mp3` … `05.mp3` |
| Collective opening | 1 | `audio/events/apertura-colectiva.mp3` |
| Final-stretch warnings | 3 | `audio/events/ultima-ronda.mp3`, `ultimo-turno.mp3`, `ultimo-minuto.mp3` |
| Final-stretch comments | 10 | `audio/final-stretch/01.mp3` … `10.mp3` |

All 216 narration files are 44.1 kHz 128 kbps MP3. `ffprobe`/`ffmpeg` full
decode was run during the readiness review with 0 errors. The final-stretch pack
`recursos/regalos-del-destino-audios-recta-final.zip` was validated and copied
byte-for-byte (13 new files plus the replacement `final.mp3`). Human content
review of the V2 and final-stretch assets is still pending.

### Ambient music and effects

The authorized pack `recursos/regalos-del-destino-ambientacion.zip` was validated
with `unzip -t` and extracted byte-for-byte, preserving its top-level folders
under `public/media/`. V2 adds the explicitly authorized ninth non-narration file
`audio/sfx/attention.mp3`, used once before the collective opening. There are
three music tracks and six effects (nine non-narration files in total). `ffmpeg`
decoded the original eight with 0 errors.

| Asset group | Files | Manifest refs | Duration |
|---|---:|---|---:|
| Welcome music | 1 | `music/welcome.mp3` | 25.05 s |
| Game background | 1 | `music/background.mp3` | 120.03 s (loop) |
| Finish music | 1 | `music/finish.mp3` | 15.05 s |
| Spin / reveal | 1 + 1 | `sfx/spin.mp3`, `sfx/reveal.mp3` | 5.00 s / 1.00 s |
| Action cues | 3 | `sfx/lock.mp3`, `sfx/skip.mp3`, `sfx/respin.mp3` | 1.00 s / 1.48 s / 1.00 s |
| Opening attention | 1 | `audio/sfx/attention.mp3` | 3.00 s |

The original eight are 44.1 kHz stereo MP3; `background.mp3` (1.92 MB) is the
largest and stays below the 5 MB per-file precache cap.

```json
"music": {
  "welcome": "music/welcome.mp3",
  "background": "music/background.mp3",
  "finish": "music/finish.mp3"
},
"sfx": {
  "spin": "sfx/spin.mp3",
  "reveal": "sfx/reveal.mp3",
  "opening": "audio/sfx/attention.mp3",
  "actions": {
    "bloquea-regalo": "sfx/lock.mp3",
    "pierdes-turno": "sfx/skip.mp3",
    "vuelve-girar": "sfx/respin.mp3"
  }
}
```

Behavior follows explicit scene and cue mappings, never filenames. Welcome music
plays on the welcome screen; `background` loops for the whole match and is never
restarted per turn; `finish` takes over at the end. Scene transitions fade out
the old track and fade in the new one. The spin cue fires on the spin, reveal on
the result, opening before the collective opening, and lock/skip/respin when the
corresponding action becomes executable; each cue fires at most once per turn.
The presenter voice always wins: music and effects duck to 35 % of their
configured volume while it speaks and recover afterwards. The collective opening
pauses the timer, silences only the background music, fires the attention cue,
plays the opening narration, and resumes music and timer when the organizer
continues. Pause pauses music and stops effects, resume continues the same
background, and a recovered game stays silent until explicit resume.

Volumes are persistent: presenter 100 %, music 25 % and effects 45 % by default,
with independent sliders in settings and in the game.

The manifest declares the decorative UI artwork in an optional `ui` block:

```json
"ui": {
  "logo": "images/ui/logo.png",
  "welcome": "images/ui/bienvenida.webp",
  "stage": "images/ui/escenario.webp",
  "finish": "images/ui/final.webp"
}
```

`resolveUiMedia()` resolves those refs against `BASE_URL`. Missing UI refs fall
back to CSS-only art, so a corrupt or absent manifest never blocks play. If the
welcome artwork itself fails to load, the HTML title is revealed instead of an
unnamed screen. Audio refs are resolved the same way through `resolveMediaUrl()`.

### Replace future assets

1. Keep the factory action IDs, types and order in the domain catalog.
2. Drop the new file under `public/media/images/...` (or `audio/...`) and update
   the matching manifest ref only.
3. Keep the list order stable: spin, wait and specific lists are sequential, not
   random, and the manifest is the explicit contract.
4. Do not edit the engine behavior: it follows the action `type` and `effect`,
   never filenames. Media is resolved from the manifest only.

Verification: `tests/resources/manifest.test.ts` parses the shipped manifest,
checks the 1:1 ID/order mapping for all 20 factory actions, asserts the V1 image
dimensions/alpha and the accepted V2 3:2 format, verifies the logo is a real RGBA
PNG, confirms the three UI WebPs are 1672×941, checks the 216 narration refs
(including the collective opening, the three final-stretch warnings and the ten
final-stretch comments) against the files on disk, and checks the nine
non-narration refs, MP3 containers, size cap and precache glob.

## V2 two-phase gameplay

The first 40 % of the governing progress metric is **Descubrimiento**; the rest
is **Conquista**. Selection uses the per-action discovery/conquest weights; only
active actions with a positive weight in the current segment are eligible and
the roller is built from that same eligible list. Weights are relative and never
shown during play. Disabling phases restores the V1 uniform draw with no opening.

At the boundary the transition is deferred until the current turn resolves. The
game then enters **Apertura colectiva**: the timer is paused, only the background
music is silenced, the authorized attention cue fires, the opening narration
plays (with visible Spanish text as fallback), and the organizer confirms with
**Continuar** or **Continuar sin voz**. Conquest begins only after that
confirmation.

Turn order is positional and has no per-player quotas. `Cambio de sentido`
reverses direction only; from P9 it goes to P8 even if P8 already played, and it
never changes round progress. `Salta al siguiente` consumes the next positional
seat (the played and skipped slots both count toward progress/rounds; the skipped
slot is not played). The game screen never shows an active player: it shows only
the in-round progress of effective slots, which is monotonic and independent of
direction and skip. `Congelado` freezes a physical gift and tracks only a single
global counter of played effective turns: it does not decrement on its own
activating turn, on `Vuelve a girar` extra spins, or on skipped slots, and the
gift thaws only when the final turn completes. A new freeze replaces the counter.
`Rompe el escudo` clears it only after an explicit human confirmation.

Preset/action data migrated from V1 keeps phases disabled and appends the ten new
actions inactive; if V1 settings exist without a saved actions record, the boot
path seeds the 20-action catalog with the ten new actions inactive so the draw
pool remains the original ten.

## Final stretch and automatic close

The final stretch is announced once per match with up to three one-time warnings:
last round (displayed round reaches the configured final round), last turn (one
resolved slot remains) and last minute (final 60 seconds of a timed mode).
Combined mode applies both round- and time-based warnings. Warnings start only at
the safe `awaiting-spin` boundary, use the single voice channel so they never
overlap the main narration, and are skipped silently if missing or blocked. A
discreet **Recta final** badge appears after the first delivered warning, and
delivered warnings persist in the snapshot so they never replay.

From the first warning onward, the periodic waiting comment alternates
sequentially between the generic `wait` list and the new `finalStretch` list
(generic first), each with its own cursor. This swaps the source of one periodic
comment; it never adds a second locution per interval. Secondary comments are
omitted for the final action of the match.

Normal and lost actions keep their last action visible and, when they do not end
the match, wait indefinitely for `SIGUIENTE JUGADOR`; they never close on their
own. Only the final action of the match auto-closes, after its courtesy margin
counted from the end of the main narration: 2 s, 10 s, 15 s or 25 s depending on
the factory action (10 s for custom actions). On the terminal action both game
controls stay disabled, so the close cannot be advanced manually. For
non-terminal turns the accelerator exists only after the main narration ends,
so it can never cut it. If the match clock reaches zero
while that action waits, the turn closes immediately once the margin has already
elapsed; an expiry inside the margin still honors the remaining margin. On the
terminal close the app finishes instead of advancing, plays the replacement final
narration once, switches to the finish music and shows the finish screen.
Secondary comments are omitted for the final action. `Vuelve a girar` is exempt
and goes back to `spin-again` when time remains. Pause clears the courtesy timer;
resume and recovery start a fresh margin. The courtesy durations live in
`src/domain/finalStretch.ts`.

## Screenshots

Real captures from a local production preview (`dist/`) using the cached
headless Chromium over the DevTools Protocol. No composite or fabricated images.
These files live under the local, git-ignored `artifacts/` directory:

| File | Viewport |
|---|---|
| `artifacts/screenshots/welcome-1920x1080.png` | 16:9 TV welcome |
| `artifacts/screenshots/game-result-1920x1080.png` | stopped roller result |
| `artifacts/screenshots/game-spinning-1920x1080.png` | mid-spin vertical strip |
| `artifacts/screenshots/finish-1920x1080.png` | finish screen |
| `artifacts/screenshots/welcome-mobile-390x844.png` | mobile welcome |
| `artifacts/screenshots/game-result-mobile-390x844.png` | mobile result |

The capture run reported no page errors and no failed requests. The welcome and
result captures were regenerated after the mobile-title and accessible-result
fixes.

## Decisions and assumptions

| Topic | Decision |
|---|---|
| Time expiry mid-turn | Treated as the reviewable technical assumption from `PROJECT_SPEC.md` §6: close immediately while waiting to spin, mark `pendingEnd` during spin/narration/action. A normal or lost turn then waits for the manual advance; the terminal action closes at its courtesy margin, or immediately if the clock expires after that margin already elapsed. A repeat result does not start another spin after time expires. |
| Pause scope | Pause is available while waiting to spin, executing an action, and after a repeat result. It is disabled during the spin animation and main narration to avoid freezing media mid-flight. The clock is real elapsed active time and excludes intro/pause. |
| Timer | Driven by real elapsed time; ticks only refresh the display, so background-tab throttling does not corrupt the clock. |
| Audio fallback | Missing/blocked/undecodable audio never blocks play. During the intro and main narration a visible **Continuar sin voz** button lets the organizer move on if a primary locution never resolves. After an autoplay block the game shows **Reactivar audio**, which replays the blocked primary from a user gesture. **EMPEZAR PARTIDA** primes the voice and ambient elements synchronously from the click, so the intro, narration, music and effects are allowed to start. Comment cursors advance only after the browser confirms playback started, so a blocked or failed comment is retried instead of skipped. Ambient music and effects duck under the presenter and recover afterwards; both follow pause, resume, restart and recovery. |
| Spin comment window | Exactly one spin comment per spin. The shipped comments last 1.20–2.40 s, shorter than the 5 s animation, so no second comment starts and no overlap occurs. Result main narration still preempts any active spin comment. |
| Final stretch | Warnings are one-time, delivered only at `awaiting-spin` and never overlap a main narration. Normal and lost turns wait for `SIGUIENTE JUGADOR`; only the final action auto-closes, counting its courtesy margin from the end of the main narration. `SIGUIENTE JUGADOR` only exists afterwards, so it cannot cut the narration; the terminal action disables it and closes only through the timer. The repeat action is exempt, and the final action schedules no secondary comments and jumps straight to the final narration, finish music and finish screen. |
| Reduced motion | When `prefers-reduced-motion: reduce` is requested, the spin result is shown immediately instead of waiting the full animation duration; the result is never hidden. The spin phase closes immediately, so any spin comment started in that tick is stopped by the result (no overlap). |
| Accessible result | The roller's result image is decorative; the action name and description live in the polite live caption, so screen readers announce the result once. The spinning strip is ordered to land on the action the engine already preselected, without changing the selection or transition. |
| Quality gates | ESLint, `tsc -b`, Vitest, production build, and `git diff --check`. |

## Storage and privacy

Everything is local to the browser: IndexedDB stores settings, action edits,
custom blobs, and the recoverable snapshot. Custom assets are device-local and
are not shared. The browser may evict data; the UI surfaces quota/unavailable
errors and keeps the game usable.

## Testing

`npm run test` (Vitest) exercises:

- action catalog/selection, turn/round math, timer policy, completion modes,
  active-name validation and the single-start guard;
- reducer transitions, control matrix, double-click/stale-event idempotency,
  repeat spins, round limits, pause, audio-blocked state and recovery;
- V2 engine rules: weighted per-segment selection, 40% boundary, deferred
  collective opening, timer pause, positional direction reversal (P9 → P8 with
  15 players), skip-slot accounting, round progress independent of direction and
  skip, the global freeze counter (activating turn/extra spin/skip excluded,
  last-turn thaw), freeze replacement, `rompe-escudo` human decision, and
  opening restore;
- domain turn-order and phase math, weight totals, and the V1/v2 → current
  migration (settings/actions/snapshot, Venganza rename, inactive new actions,
  dropped per-player counts, and the “V1 settings + no actions record” seed);
- sequential comment cursors and list independence;
- final-stretch rules: courtesy margins per factory action, warning due/flags
  normalization, one-time last-round/last-turn/last-minute detection, combined
  mode, and the engine’s final-action detection;
- final-stretch audio: one-time warning playback, chained warnings,
  generic/finalStretch alternation (generic first), independent cursors,
  restored alternation, empty-pool fallback, blocked-warning retry and
  final-stretch activation in the audio driver;
- terminal-only courtesy auto-close: exact short/long margins, normal and lost
  turns held for the manual advance, the final action in rounds/first/time
  modes, post-courtesy clock expiry, repeat exception, pause/resume, ignored
  manual advance and disabled persistence;
- start-confirmed cursors: blocked/error plays do not advance or skip, a
  confirmed start does, and cancellation before/after start behaves correctly;
- audio priority, no overlap, specific→generic sequencing, cancellation,
  blocked/error outcomes, explicit reactivation, audio unlock on the EMPEZAR
  gesture, blocked intro/main continuity, opening narration and music silencing;
- IndexedDB CRUD, versioned record validation, corrupt-data fallback, snapshot
  save/restore, quota error mapping and snapshot save failures;
- settings persistence for presenter, music and effect volume changes during play;
- ambient scene mapping (welcome → looping background → finish), no restart per
  turn, fades, pause/resume, recovery silence, ducking, explicit SFX cue mapping
  (including the opening attention cue) and once-per-turn cue firing;
- manifest validation, base-URL resolution, fallbacks and reduced-motion timing;
- the nine non-narration manifest refs, files, containers, 5 MB cap and MP3
  precache glob;
- shipped media inventory: 1:1 action IDs/order for 20 actions, V1 image
  dimensions/alpha plus the accepted V2 3:2 format, true-PNG logo, 1672×941 UI
  artwork, and the 216 narration refs (20 mains, 40 spin, 40 wait, 100 specific,
  3 final-stretch warnings, 10 final-stretch comments, intro, final and opening)
  checked against existing non-empty MP3 files under the 5 MB precache cap;
- integration of the shipped audio contract with the engine: spin → main →
  specific → wait, next-player cancellation, volume changes, late-callback
  rejection, ascending 40-item spin cursors and the final narration;
- welcome/game/editor/recovery component behavior, V2 badges, the opening panel,
  the break-shield decision, the roller result and description, artwork props,
  modal focus trap/Escape, and editor upload/delete/reorder flows;
- welcome artwork failure falling back to the HTML title (also visible on
  `<=720px`), the result being announced once via the live caption while the
  artwork is decorative, and the spinning strip ending on the preselected
  action;
- App-level paused recovery that does not auto-spin, keeps the welcome start
  blocked while the recovery dialog is open, and preserves the original ten
  active actions after a V1 migration.

These are automated checks only. Real TV/mobile hardware is not exercised by the
test suite. Human content review of the V2 narration and the offline session are
not part of the suite; see Pending after the V2.0.0 release.

## Pending after the V2.0.0 release

- V2 media is integrated. Human listening/content review of the 64 generated V2
  audio files and the 14 final-stretch files (13 new plus the replacement final)
  is still pending; the readiness review only validated container, decode,
  duration and technical integrity.
- Real TV/mobile hardware review is still pending. The V2 3:2 action cards are
  letterboxed inside the 4:3 roller with `object-fit: contain`; verify the final
  look on physical devices.
- The V1 narration MP3s are normalized to mode `0644`; V2 and final-stretch files
  were copied byte-for-byte and normalized to `0644`. The final-stretch pack adds
  roughly 1.3 MB to the precache; measure the final size on the next P7 run.
- Publication/deploy remains pending and requires explicit authorization.
- The read-only V2 release audit passed typecheck, lint, tests, production builds
  and `git diff --check`. This release preparation resolves its packaging/version
  findings: version `2.0.0`, the changelog, and the ignore rules for local source
  packages and review artifacts.
