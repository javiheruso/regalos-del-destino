import type {
  ActionDefinition,
  ActionEffect,
  ActionType,
} from '../domain/actions';
import type { TurnDirection } from '../domain/turnOrder';
import type { SessionConfig } from '../domain/session';
import type {
  FinalStretchWarning,
  FinalStretchWarnings,
} from '../domain/finalStretch';

export type Phase =
  | 'welcome'
  | 'intro'
  | 'awaiting-spin'
  | 'spinning'
  | 'narrating-main'
  | 'executing-action'
  | 'collective-opening'
  | 'spin-again'
  | 'finished';

export type Segment = 'discovery' | 'conquest';

/** At most one global freeze counter; no target gift, owner, or totem. */
export interface ActiveFreeze {
  /** Effective turns left; starts at config.freezeTurns and never below 0. */
  remaining: number;
}

export interface GameResult {
  actionId: string;
  actionName: string;
  actionType: ActionType;
  actionEffect: ActionEffect;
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
  /** Internal positional seat (1-based); never shown as an active player. */
  player: number;
  /** Effective slots consumed so far, including skipped slots. */
  confirmedTurns: number;
  /** Abstract turn-order status; no gift identity is tracked. */
  direction: TurnDirection;
  activeFreeze: ActiveFreeze | null;
  segment: Segment;
  /** Non-null while a deferred transition to conquest is pending. */
  pendingSegment: Segment | null;
  openingDone: boolean;
  /** True when a restored opening must not auto-play its narration. */
  openingRestored: boolean;
  /** One-time final-stretch announcements already delivered this match. */
  finalStretchWarnings: FinalStretchWarnings;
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
  | { type: 'COLLECTIVE_OPENING_ENDED' }
  | { type: 'FINAL_STRETCH_WARNING_PLAYED'; warning: FinalStretchWarning }
  | {
      type: 'ADVANCE_TURN';
      breakFreeze?: boolean;
      /**
       * Set only by the courtesy timer. A terminal action ignores manual
       * advances so it can close exclusively after its margin.
       */
      automatic?: boolean;
    }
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
  /** True only while the collective opening waits for confirmation. */
  canEndOpening: boolean;
  /** True during a `rompe-escudo` turn with an active freeze. */
  canBreakFreeze: boolean;
  /**
   * True when the current executing action is the last one of the match. The
   * game closes it automatically after its courtesy margin, so no game control
   * may advance it manually.
   */
  terminal: boolean;
}
