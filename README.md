# Regalos del Destino

Party contest web app with the P0–P5 functional base, the P6 graphic pack, and
the P7-approved visual design. It spins gift-related actions, drives
turns/rounds/timer, plays a single host voice with sequential comments, and
mixes authorized ambient music with eight sound effects.
React + TypeScript + Vite, IndexedDB persistence, and an offline service worker.
No backend, accounts, sync, or payments.

The approved images, the CSS-only game-show system, the 142 delivered
narration MP3s and the eight authorized ambient/SFX files are integrated. The
typed manifest is the audio contract: intro, final, 10 action mains, 40 spin, 40
wait and 5 specific comments per factory ID, plus three music tracks and five
effect cues.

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
| Domain engine | Uniform action selection, frozen factory IDs, turn/round math, timer policy, completion modes, sequential comment cursors. |
| Screens | Welcome, playable game with a single vertical roller, finish screen, pause overlay. |
| Controls | `GIRAR` and `SIGUIENTE JUGADOR` follow the control matrix; double clicks and late callbacks are ignored through guarded transitions and turn tokens. |
| Editor | Create/edit/delete custom actions, activate/deactivate, reorder, restore factory defaults, image/audio upload with preview, quota errors. Previews read the shared object-URL map so they never hold a revoked URL. |
| Persistence | IndexedDB for settings, actions, blobs, and coherent game snapshots. Settings, action and snapshot records are wrapped in a version envelope and validated before use; corrupt data falls back safely. Blob assets are validated on load, and unreferenced ones are pruned on a safe settings save. Recovery offers resume/discard and restores paused. |
| Audio | One logical voice, real intro/final/main narration, spin + specific + generic sequential comments, cancellation tokens, error/blocked handling, and an explicit **Reactivar audio** path after an autoplay block. Ambient welcome/background/finish music, one-shot spin/reveal/lock/skip/respin effects, soft scene fades, presenter ducking and pause/recovery handling. |
| Resources | Typed manifest (actions + UI artwork + 142 narration refs) validated with Zod, base-URL resolution, local overrides, visible visual fallbacks. |
| Visual design | Approved stage artwork and CSS-only game-show system: blue/purple lighting, gold marquee frames with bulbs, magenta accents, dimensional green/red buttons, and a single vertical roller. |
| Offline | `vite-plugin-pwa` precaches HTML/JS/CSS/JSON/SVG/WebP/PNG/MP3: all 142 narrations plus the eight ambient/SFX files. |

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
| Action cards | `public/media/images/actions/<id>.webp` | 10 factory IDs, 1448×1086 lossless WebP with alpha |
| Brand mark | `public/media/images/ui/logo.png` | 1536×1024 true PNG, RGBA |
| Screens | `public/media/images/ui/bienvenida.webp`, `escenario.webp`, `final.webp` | 1672×941 WebP |

Source: `recursos/regalos-del-destino-graficos-v2.zip` (validated extraction).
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
| Intro / final | 1 + 1 | `audio/intro.mp3`, `audio/final.mp3` |
| Action mains | 10 | `audio/actions/<factory-id>.mp3` |
| Spin comments | 40 | `audio/spin/01.mp3` … `40.mp3` |
| Wait comments | 40 | `audio/wait/01.mp3` … `40.mp3` |
| Specific comments | 50 | `audio/specific/<factory-id>/01.mp3` … `05.mp3` |

All 142 files are 44.1 kHz mono 128 kbps MP3. `ffprobe`/`ffmpeg` full decode
reported 0 errors, and headless Chromium decoded all 142 through Web Audio and
started playback on real samples. The longest spin comment (2.40 s) is shorter
than the 5 s spin animation, so one comment per spin never overlaps; main
narration keeps priority and cancels an active comment. Durations and evidence
are in `artifacts/audio-integration-report.md`.

### Ambient music and effects

The authorized pack `recursos/regalos-del-destino-ambientacion.zip` was validated
with `unzip -t` and extracted byte-for-byte, preserving its top-level folders
under `public/media/`. It contains exactly the eight approved resources: three
music tracks and five effects. `ffmpeg` decoded all eight with 0 errors, and
headless Chromium decoded them again through `decodeAudioData`.

| Asset group | Files | Manifest refs | Duration |
|---|---:|---|---:|
| Welcome music | 1 | `music/welcome.mp3` | 25.05 s |
| Game background | 1 | `music/background.mp3` | 120.03 s (loop) |
| Finish music | 1 | `music/finish.mp3` | 15.05 s |
| Spin / reveal | 1 + 1 | `sfx/spin.mp3`, `sfx/reveal.mp3` | 5.00 s / 1.00 s |
| Action cues | 3 | `sfx/lock.mp3`, `sfx/skip.mp3`, `sfx/respin.mp3` | 1.00 s / 1.48 s / 1.00 s |

All eight are 44.1 kHz stereo MP3. `background.mp3` (1.92 MB) is the largest and
stays below the 5 MB per-file precache cap.

```json
"music": {
  "welcome": "music/welcome.mp3",
  "background": "music/background.mp3",
  "finish": "music/finish.mp3"
},
"sfx": {
  "spin": "sfx/spin.mp3",
  "reveal": "sfx/reveal.mp3",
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
the result, and lock/skip/respin when the corresponding action becomes
executable; each cue fires at most once per turn. The presenter voice always
wins: music and effects duck to 35 % of their configured volume while it speaks
and recover afterwards. Pause pauses music and stops effects, resume continues
the same background, and a recovered game stays silent until explicit resume.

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
4. Do not edit the engine: behavior follows the action `type`, never filenames.

Verification: `tests/resources/manifest.test.ts` parses the shipped manifest,
checks the 1:1 ID/order mapping, asserts action dimensions and alpha, verifies
the logo is a real RGBA PNG, confirms the three UI WebPs are 1672×941, checks
the 142 narration refs against the files on disk, and checks the eight
ambient/SFX refs, MP3 containers, size cap and precache glob.

## Screenshots

Real captures from a local production preview (`dist/`) using the cached
headless Chromium over the DevTools Protocol. No composite or fabricated images:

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
| Time expiry mid-turn | Treated as the reviewable technical assumption from `PROJECT_SPEC.md` §6: close immediately while waiting to spin, mark `pendingEnd` during spin/narration/action, and close after the confirmed turn. A repeat result does not start another spin after time expires. |
| Pause scope | Pause is available while waiting to spin, executing an action, and after a repeat result. It is disabled during the spin animation and main narration to avoid freezing media mid-flight. The clock is real elapsed active time and excludes intro/pause. |
| Timer | Driven by real elapsed time; ticks only refresh the display, so background-tab throttling does not corrupt the clock. |
| Audio fallback | Missing/blocked/undecodable audio never blocks play. During the intro and main narration a visible **Continuar sin voz** button lets the organizer move on if a primary locution never resolves. After an autoplay block the game shows **Reactivar audio**, which replays the blocked primary from a user gesture. **EMPEZAR PARTIDA** primes the voice and ambient elements synchronously from the click, so the intro, narration, music and effects are allowed to start. Comment cursors advance only after the browser confirms playback started, so a blocked or failed comment is retried instead of skipped. Ambient music and effects duck under the presenter and recover afterwards; both follow pause, resume, restart and recovery. |
| Spin comment window | Exactly one spin comment per spin. The shipped comments last 1.20–2.40 s, shorter than the 5 s animation, so no second comment starts and no overlap occurs. Result main narration still preempts any active spin comment. |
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
- sequential comment cursors and list independence;
- start-confirmed cursors: blocked/error plays do not advance or skip, a
  confirmed start does, and cancellation before/after start behaves correctly;
- audio priority, no overlap, specific→generic sequencing, cancellation,
  blocked/error outcomes, explicit reactivation, audio unlock on the EMPEZAR
  gesture, and blocked intro/main continuity;
- IndexedDB CRUD, versioned record validation, corrupt-data fallback, snapshot
  save/restore, quota error mapping and snapshot save failures;
- settings persistence for presenter, music and effect volume changes during play;
- ambient scene mapping (welcome → looping background → finish), no restart per
  turn, fades, pause/resume, recovery silence, ducking, explicit SFX cue mapping
  and once-per-turn cue firing;
- manifest validation, base-URL resolution, fallbacks and reduced-motion timing;
- the eight ambient/SFX manifest refs, files, containers, 5 MB cap and MP3
  precache glob;
- real Chromium decode of all eight ambient files, welcome → looping background
  → ducking → reveal → finish, and continued background time across a turn;
- shipped media inventory: 1:1 action IDs/order, action WebP dimensions and
  alpha, true-PNG logo, 1672×941 UI artwork, and the 142 narration refs
  (exactly 10 mains, 40 spin, 40 wait, 50 specific, intro and final) checked
  against existing non-empty MP3 files under the 5 MB precache cap;
- integration of the shipped audio contract with the engine: spin → main →
  specific → wait, next-player cancellation, volume changes, late-callback
  rejection, ascending 40-item spin cursors and the final narration;
- welcome/game/editor/recovery component behavior, the roller result and
  description, artwork props, modal focus trap/Escape, and editor
  upload/delete/reorder flows;
- welcome artwork failure falling back to the HTML title (also visible on
  `<=720px`), the result being announced once via the live caption while the
  artwork is decorative, and the spinning strip ending on the preselected
  action;
- App-level paused recovery that does not auto-spin and keeps the welcome start
  blocked while the recovery dialog is open.

These are automated checks only. Real TV/mobile hardware is not exercised by the
test suite. The offline session was run manually against the production build,
not by the suite; see Pending P6–P7.

## Pending P6–P7

- Narration audio is integrated. Offline playback was verified from the root
  production build in headless Chromium: the service worker activated and
  controlled the page, the app booted and loaded the manifest after going
  offline, and `audio/spin/01.mp3` (and `audio/intro.mp3`) downloaded and played
  from the precache. Physical TV/mobile playback and strict autoplay-policy
  unlock are still pending; headless Chromium did not enforce the autoplay block
  in this environment.
- Real TV/mobile hardware review is still pending. Screenshots cover 1920×1080
  and 390×844 in headless Chromium, not physical devices.
- The 142 narration MP3s are normalized to mode `0644`; bytes and paths were left
  unchanged. The current precache is about 24.75 MiB (174 entries, including all
  142 narrations and eight ambient/SFX MP3s), so the first load is media-heavy
  and offline is guaranteed only after that first load.
- Publication/deploy remains pending and requires explicit authorization.
