import { useEffect, useRef } from 'react';
import type { SessionConfig } from '../domain/session';
import type { GameRepository } from '../persistence/types';

interface UseSettingsPersistenceArgs {
  repository: GameRepository;
  config: SessionConfig;
  enabled: boolean;
  onError: (error: unknown) => void;
}

const SAVE_DELAY_MS = 250;

/**
 * Persists settings changes made while a game is running, such as the voice or
 * SFX volume sliders. Debounced so dragging a slider does not write constantly.
 */
export function useSettingsPersistence({
  repository,
  config,
  enabled,
  onError,
}: UseSettingsPersistenceArgs): void {
  const previous = useRef<SessionConfig | null>(null);

  useEffect(() => {
    const prior = previous.current;
    previous.current = config;
    if (!enabled || prior === null || prior === config) return;

    const timer = window.setTimeout(() => {
      void repository.saveSettings(config).catch(onError);
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [repository, config, enabled, onError]);
}
