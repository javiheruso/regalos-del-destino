import { useEffect, useRef } from 'react';
import type { Dispatch } from 'react';
import type { AmbientDirector, AmbientScene } from '../audio/director';
import type { AudioPresenter } from '../audio/presenter';
import type { ActionDefinition } from '../domain/actions';
import {
  dueFinalStretchWarnings,
  finalStretchActive,
  type FinalStretchWarning,
} from '../domain/finalStretch';
import {
  durationMs as configDurationMs,
  remainingMs as remainingActiveMs,
  totalTurns,
  type SessionConfig,
} from '../domain/session';
import { turnEndsMatch } from '../engine/reducer';
import type { GameEvent, GameState, Phase } from '../engine/types';
import type { MediaManifest } from '../resources/manifest';
import { prefersReducedMotion, spinAnimationDelayMs } from './motion';

interface UseAudioDriverArgs {
  presenter: AudioPresenter;
  director: AmbientDirector;
  state: GameState;
  dispatch: Dispatch<GameEvent>;
  manifest: MediaManifest;
  baseUrl: string;
  assetUrls: Record<string, string>;
  enabled: boolean;
}

interface WarningLoopState {
  token: number;
  active: boolean;
  cancelled: boolean;
}

/**
 * Gap between the authorized attention cue and the opening narration, so the
 * alarm is clearly heard before the presenter speaks.
 */
export const OPENING_ATTENTION_DELAY_MS = 1000;

function sceneForPhase(phase: Phase): AmbientScene {
  if (phase === 'welcome') return 'welcome';
  if (phase === 'finished') return 'finish';
  // The collective opening keeps the game scene but silences its music.
  return 'game';
}

function actionForResult(state: GameState): ActionDefinition | null {
  const result = state.result;
  if (!result) return null;
  const known = state.actions.find((action) => action.id === result.actionId);
  if (known) return known;
  return {
    id: result.actionId,
    name: result.actionName,
    description: '',
    type: result.actionType,
    effect: result.actionEffect,
    weights: { discovery: 1, conquest: 1 },
    order: 0,
    active: true,
    isFactory: false,
    image: result.image,
    audio: result.audio,
    specific: result.specific,
  };
}

function warningRef(
  manifest: MediaManifest,
  warning: FinalStretchWarning,
): string | null {
  switch (warning) {
    case 'lastRound':
      return manifest.events.lastRound;
    case 'lastTurn':
      return manifest.events.lastTurn;
    case 'lastMinute':
      return manifest.events.lastMinute;
    default:
      return null;
  }
}

function warningContext(state: GameState) {
  const config: SessionConfig = state.config;
  return {
    completionMode: config.completionMode,
    round: state.round,
    rounds: config.rounds,
    confirmedTurns: state.confirmedTurns,
    totalTurns: totalTurns(config),
    remainingMs: remainingActiveMs(config, state.elapsedActiveMs),
    durationMs: configDurationMs(config),
  };
}

/**
 * Bridges the pure engine to the audio presenter. All side effects are keyed by
 * phase + turn token, so TICKs and unrelated renders never restart audio.
 */
export function useAudioDriver({
  presenter,
  director,
  state,
  dispatch,
  manifest,
  baseUrl,
  assetUrls,
  enabled,
}: UseAudioDriverArgs): void {
  const stateRef = useRef(state);
  const lastKey = useRef('');
  const finalToken = useRef<number | null>(null);
  const playedSfx = useRef<Set<string>>(new Set());
  const warningLoop = useRef<WarningLoopState>({
    token: -1,
    active: false,
    cancelled: true,
  });

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    presenter.updateMedia(manifest, baseUrl, assetUrls);
    director.updateMedia(manifest, baseUrl, assetUrls);
  }, [presenter, director, manifest, baseUrl, assetUrls]);

  useEffect(() => {
    presenter.updateConfig(state.config);
    director.updateConfig(state.config);
  }, [presenter, director, state.config]);

  // Ambient scenes change only between welcome / game / finish, so the looping
  // background is never restarted by a turn, spin or narration change. The
  // collective opening silences (and later resumes) only the background music.
  useEffect(() => {
    if (!enabled) {
      director.stopAll();
      return;
    }
    director.setPaused(state.paused);
    director.setMusicSilenced(state.phase === 'collective-opening');
    director.setScene(sceneForPhase(state.phase));
  }, [director, enabled, state.phase, state.paused]);

  // Each cue fires at most once per turn, even across pause/resume renders.
  useEffect(() => {
    if (!enabled || state.paused) return;
    const resultActionId = state.result?.actionId ?? null;
    const playOnce = (
      key: string,
      cue: 'spin' | 'reveal' | 'opening' | 'action',
      actionId?: string,
    ) => {
      if (playedSfx.current.has(key)) return;
      playedSfx.current.add(key);
      director.playSfx(cue, actionId);
    };
    switch (state.phase) {
      case 'spinning':
        playOnce(`${state.turnToken}:spin`, 'spin');
        return;
      case 'narrating-main':
        playOnce(`${state.turnToken}:reveal`, 'reveal');
        return;
      case 'collective-opening':
        // A restored opening never replays the attention alarm: the organizer
        // sees the panel and confirms explicitly.
        if (state.openingRestored) return;
        // Authorized one-shot attention cue immediately before the opening.
        playOnce(`${state.turnToken}:opening`, 'opening');
        return;
      case 'executing-action':
      case 'spin-again':
        if (resultActionId) {
          playOnce(
            `${state.turnToken}:action:${resultActionId}`,
            'action',
            resultActionId,
          );
        }
        return;
      case 'welcome':
        playedSfx.current.clear();
        return;
      default:
        return;
    }
  }, [
    director,
    enabled,
    state.paused,
    state.phase,
    state.turnToken,
    state.openingRestored,
    state.result?.actionId,
  ]);

  const dueWarnings =
    enabled && !state.paused && state.phase === 'awaiting-spin'
      ? dueFinalStretchWarnings(state.finalStretchWarnings, warningContext(state))
      : [];
  // Changes only when a warning threshold is crossed or a warning is delivered,
  // so the warning loop is not restarted by every timer tick.
  const dueWarningsKey = dueWarnings.join(',');

  useEffect(() => {
    if (!enabled) return;
    const key = `${state.phase}:${state.turnToken}:${state.paused}`;
    if (lastKey.current === key) return;
    lastKey.current = key;

    const current = stateRef.current;
    const phase = current.phase;
    const turnToken = current.turnToken;

    if (current.paused) {
      presenter.pause();
      return;
    }

    switch (phase) {
      case 'welcome': {
        presenter.cancelTurn();
        presenter.resetCursors();
        return;
      }
      case 'intro': {
        let cancelled = false;
        const run = presenter.beginTurn(turnToken);
        void presenter.playIntro(run).then((outcome) => {
          if (cancelled) return;
          if (outcome === 'blocked') {
            dispatch({
              type: 'AUDIO_BLOCKED',
              message:
                'El navegador bloqueó el audio. La partida continuará sin voz.',
            });
          }
          dispatch({ type: 'INTRO_COMPLETE' });
        });
        return () => {
          cancelled = true;
        };
      }
      case 'awaiting-spin': {
        presenter.cancelTurn();
        return;
      }
      case 'spinning': {
        let cancelled = false;
        const run = presenter.beginTurn(turnToken);
        presenter.playSpinComment(run);
        const delay = spinAnimationDelayMs(
          current.config.spinDurationMs,
          prefersReducedMotion(),
        );
        const timer = window.setTimeout(() => {
          if (!cancelled) {
            dispatch({ type: 'SPIN_ANIMATION_ENDED', turnToken });
          }
        }, delay);
        return () => {
          cancelled = true;
          window.clearTimeout(timer);
        };
      }
      case 'narrating-main': {
        const action = actionForResult(current);
        if (!action) return;
        let cancelled = false;
        const run = presenter.beginTurn(turnToken);
        void presenter.playMain(run, action).then((outcome) => {
          if (cancelled) return;
          if (outcome === 'blocked') {
            dispatch({
              type: 'AUDIO_BLOCKED',
              message:
                'El navegador bloqueó la locución. Puedes seguir jugando sin voz.',
            });
          }
          dispatch({ type: 'MAIN_NARRATION_ENDED', turnToken });
        });
        return () => {
          cancelled = true;
        };
      }
      case 'collective-opening': {
        // A restored opening shows its visible text and waits for explicit
        // confirmation; it never replays the narration or alarm again.
        if (current.openingRestored) {
          presenter.cancelTurn();
          return;
        }
        // Sequence: background music is already silenced by the scene effect,
        // the attention cue started in the cue effect, then wait one second
        // before the primary narration. The panel only ends on explicit
        // confirmation: audio finishing, failing or being blocked never
        // advances the game on its own.
        let cancelled = false;
        const timer = window.setTimeout(() => {
          if (cancelled) return;
          const run = presenter.beginTurn(turnToken);
          void presenter.playPhaseOpening(run).then((outcome) => {
            if (cancelled) return;
            if (outcome === 'blocked') {
              dispatch({
                type: 'AUDIO_BLOCKED',
                message:
                  'El navegador bloqueó la apertura. Puedes continuar sin voz.',
              });
            }
          });
        }, OPENING_ATTENTION_DELAY_MS);
        return () => {
          cancelled = true;
          window.clearTimeout(timer);
          presenter.cancelTurn();
        };
      }
      case 'executing-action':
      case 'spin-again': {
        if (current.pendingEnd) return;
        // The final action ends the match automatically after the courtesy
        // margin, so it must not schedule any secondary comments.
        if (phase === 'executing-action' && turnEndsMatch(current)) return;
        const action = actionForResult(current);
        if (!action) return;
        const run = presenter.getActiveRunId() || presenter.beginTurn(turnToken);
        void presenter.scheduleWaiting(
          run,
          action,
          finalStretchActive(current.finalStretchWarnings),
        );
        return;
      }
      case 'finished': {
        if (finalToken.current === turnToken) return;
        finalToken.current = turnToken;
        const run = presenter.beginTurn(turnToken);
        void presenter.playFinal(run);
        return;
      }
      default:
        return;
    }
  }, [presenter, state.phase, state.turnToken, state.paused, enabled, dispatch]);

  // One-time final-stretch warnings. This effect is intentionally declared
  // after the phase driver so the safe-point `cancelTurn()` runs first on the
  // same commit. Warnings only start at `awaiting-spin`, use the single voice
  // channel and are retried at the next boundary if the browser blocked them.
  // A local `handled` set keeps a chained warning from replaying while its
  // acknowledgement is still propagating.
  useEffect(() => {
    if (!enabled || state.paused || state.phase !== 'awaiting-spin') {
      warningLoop.current.cancelled = true;
      warningLoop.current.active = false;
      return;
    }
    const current = stateRef.current;
    const due = dueFinalStretchWarnings(
      current.finalStretchWarnings,
      warningContext(current),
    );
    if (due.length === 0) return;
    if (
      warningLoop.current.active &&
      warningLoop.current.token === state.turnToken
    ) {
      return;
    }

    // A previous loop (if any) must never keep delivering after a new token.
    warningLoop.current.cancelled = true;
    const token = state.turnToken;
    const loop: WarningLoopState = { token, active: true, cancelled: false };
    warningLoop.current = loop;
    const handled = new Set<FinalStretchWarning>();

    void (async () => {
      const runId = presenter.beginTurn(token);
      while (!loop.cancelled) {
        const latest = stateRef.current;
        const pending = dueFinalStretchWarnings(
          latest.finalStretchWarnings,
          warningContext(latest),
        ).find((warning) => !handled.has(warning));
        if (!pending) break;
        handled.add(pending);
        await presenter.playEventWarning(
          runId,
          warningRef(manifest, pending),
          () => {
            // Mark on confirmed start so the alternation activates from the
            // first warning while a chained warning is still playing.
            if (loop.cancelled) return;
            dispatch({
              type: 'FINAL_STRETCH_WARNING_PLAYED',
              warning: pending,
            });
          },
        );
        if (loop.cancelled) break;
      }
      if (warningLoop.current === loop) loop.active = false;
    })();
  }, [
    presenter,
    enabled,
    state.phase,
    state.turnToken,
    state.paused,
    dueWarningsKey,
    manifest,
    dispatch,
  ]);
}
