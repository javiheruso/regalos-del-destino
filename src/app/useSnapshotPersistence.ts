import { useCallback, useEffect, useRef } from 'react';
import type { AudioPresenter } from '../audio/presenter';
import type { GameRepository } from '../persistence/types';
import { createSnapshot } from '../persistence/snapshot';
import type { GameState } from '../engine/types';

interface UseSnapshotPersistenceArgs {
  repository: GameRepository;
  presenter: AudioPresenter;
  state: GameState;
  enabled: boolean;
  onError: (error: unknown) => void;
}

/** Persists coherent snapshots on meaningful transitions and periodically. */
export function useSnapshotPersistence({
  repository,
  presenter,
  state,
  enabled,
  onError,
}: UseSnapshotPersistenceArgs): void {
  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const save = useCallback(async () => {
    const current = stateRef.current;
    if (current.phase === 'welcome') {
      await repository.clearSnapshot();
      return;
    }
    await repository.saveSnapshot(
      createSnapshot(current, presenter.getCursors()),
    );
  }, [repository, presenter]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => {
      void save().catch(onError);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [
    enabled,
    state.phase,
    state.turnToken,
    state.paused,
    state.pendingEnd,
    state.confirmedTurns,
    state.player,
    state.round,
    state.direction,
    state.activeFreeze,
    state.segment,
    state.pendingSegment,
    state.openingDone,
    state.finalStretchWarnings,
    state.config,
    save,
    onError,
  ]);

  useEffect(() => {
    if (!enabled || state.phase === 'welcome' || state.phase === 'finished') {
      return;
    }
    const interval = window.setInterval(() => {
      void save().catch(onError);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [enabled, state.phase, save, onError]);
}
