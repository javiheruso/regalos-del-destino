import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameRepository } from '../persistence/types';

export interface AssetUrlsState {
  urls: Record<string, string>;
  refresh: () => Promise<Record<string, string>>;
  error: string | null;
}

function canCreateObjectUrl(): boolean {
  return typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
}

/** Loads stored blobs into object URLs and revokes them on replacement/unmount. */
export function useAssetUrls(repository: GameRepository): AssetUrlsState {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const current = useRef<Record<string, string>>({});

  const revokeAll = useCallback((map: Record<string, string>) => {
    if (!canCreateObjectUrl()) return;
    for (const url of Object.values(map)) {
      URL.revokeObjectURL(url);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const assets = await repository.listAssets();
      revokeAll(current.current);
      const next: Record<string, string> = {};
      if (canCreateObjectUrl()) {
        for (const asset of assets) {
          next[asset.id] = URL.createObjectURL(asset.blob);
        }
      }
      current.current = next;
      setUrls(next);
      setError(null);
      return next;
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'No se pudieron cargar los recursos personalizados.',
      );
      return current.current;
    }
  }, [repository, revokeAll]);

  useEffect(() => {
    // Loading persisted blobs is an external data source, not derived state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    return () => {
      revokeAll(current.current);
      current.current = {};
    };
  }, [refresh, revokeAll]);

  return { urls, refresh, error };
}
