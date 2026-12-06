/**
 * Pure helpers for keeping IndexedDB Blob assets in sync with action refs.
 *
 * An asset is safe to delete only when no current setting, live game action or
 * selected result still references it.
 */
import type { ActionDefinition } from '../domain/actions';

const ASSET_PREFIX = 'asset:';

export function assetIdFromRef(ref: string | null | undefined): string | null {
  if (!ref || !ref.startsWith(ASSET_PREFIX)) return null;
  const id = ref.slice(ASSET_PREFIX.length).trim();
  return id.length > 0 ? id : null;
}

export function collectReferencedAssetIds(
  actions: readonly ActionDefinition[],
  extraRefs: readonly (string | null | undefined)[] = [],
): Set<string> {
  const ids = new Set<string>();
  const add = (ref: string | null | undefined) => {
    const id = assetIdFromRef(ref);
    if (id) ids.add(id);
  };
  for (const action of actions) {
    add(action.image);
    add(action.audio);
    for (const ref of action.specific) add(ref);
  }
  for (const ref of extraRefs) add(ref);
  return ids;
}

export function unreferencedAssetIds(
  assets: readonly { id: string }[],
  referencedIds: ReadonlySet<string>,
): string[] {
  return assets
    .map((asset) => asset.id)
    .filter((id) => !referencedIds.has(id));
}
