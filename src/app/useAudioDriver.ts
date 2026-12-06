import { useEffect, useRef } from 'react';
import type { Dispatch } from 'react';
import type { AmbientDirector, AmbientScene } from '../audio/director';
import type { AudioPresenter } from '../audio/presenter';
import type { ActionDefinition } from '../domain/actions';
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

function sceneForPhase(phase: Phase): AmbientScene {
  if (phase === 'welcome') return 'welcome';
  if (phase === 'finished') return 'finish';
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
    order: 0,
    active: true,
    isFactory: false,
    image: result.image,
    audio: result.audio,
    specific: result.specific,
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
  // background is never restarted by a turn, spin or narration change.
  useEffect(() => {
    if (!enabled) {
      director.stopAll();
      return;
    }
    director.setPaused(state.paused);
    director.setScene(sceneForPhase(state.phase));
  }, [director, enabled, state.phase, state.paused]);

  // Each cue fires at most once per turn, even across pause/resume renders.
  useEffect(() => {
    if (!enabled || state.paused) return;
    const resultActionId = state.result?.actionId ?? null;
    const playOnce = (key: string, cue: 'spin' | 'reveal' | 'action', actionId?: string) => {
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
  }, [director, enabled, state.paused, state.phase, state.turnToken, state.result?.actionId]);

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
      case 'executing-action':
      case 'spin-again': {
        if (current.pendingEnd) return;
        const action = actionForResult(current);
        if (!action) return;
        const run = presenter.getActiveRunId() || presenter.beginTurn(turnToken);
        void presenter.scheduleWaiting(run, action);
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
}
