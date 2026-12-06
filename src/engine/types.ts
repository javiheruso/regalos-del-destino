import type { ActionDefinition, ActionType } from '../domain/actions';
import type { SessionConfig } from '../domain/session';

export type Phase =
  | 'welcome'
  | 'intro'
  | 'awaiting-spin'
  | 'spinning'
  | 'narrating-main'
  | 'executing-action'
  | 'spin-again'
  | 'finished';

export interface GameResult {
  actionId: string;
  actionName: string;
  actionType: ActionType;
  image: string | null;
  audio: string | null;
  specific: string[];
  turnToken: number;
}

export interface GameState {
  phase: Phase;
  config: SessionConfig;
  /** Immutable snapshot of the action list taken when the game starts. */
  actions: ActionDefinition[];
  round: number;
  player: number;
  confirmedTurns: number;
  elapsedActiveMs: number;
  result: GameResult | null;
  /** Set when the clock reaches zero in the middle of a turn. */
  pendingEnd: boolean;
  paused: boolean;
  /** True after the browser refuses to autoplay primary audio. */
  audioBlocked: boolean;
  /** Increments on every spin/advance to invalidate stale async callbacks. */
  turnToken: number;
  error: string | null;
}

export type GameEvent =
  | { type: 'START_GAME'; config: SessionConfig; actions: ActionDefinition[] }
  | { type: 'INTRO_COMPLETE' }
  | { type: 'SPIN_REQUESTED'; random: number }
  | { type: 'SPIN_ANIMATION_ENDED'; turnToken: number }
  | { type: 'MAIN_NARRATION_ENDED'; turnToken: number }
  | { type: 'ADVANCE_TURN' }
  | { type: 'TICK'; deltaMs: number }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'SET_VOICE_VOLUME'; volume: number }
  | { type: 'SET_MUSIC_VOLUME'; volume: number }
  | { type: 'SET_SFX_VOLUME'; volume: number }
  | { type: 'AUDIO_BLOCKED'; message: string }
  | { type: 'AUDIO_REACTIVATED' }
  | { type: 'RESTORE'; state: GameState }
  | { type: 'NEW_GAME' }
  | { type: 'NOTE_ERROR'; message: string };

export interface Controls {
  canSpin: boolean;
  canAdvance: boolean;
  canPause: boolean;
}
