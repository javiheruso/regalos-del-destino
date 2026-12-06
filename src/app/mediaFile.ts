import type { AssetKind } from '../persistence/types';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function detectAssetKind(mime: string): AssetKind | null {
  if (IMAGE_TYPES.includes(mime)) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  return null;
}

export function mimeError(mime: string, kind: AssetKind): string | null {
  if (kind === 'image' && !IMAGE_TYPES.includes(mime)) {
    return 'Formato de imagen no admitido. Usa PNG, JPEG o WebP.';
  }
  if (kind === 'audio' && !mime.startsWith('audio/')) {
    return 'Formato de audio no admitido. Usa un archivo que el navegador pueda reproducir (MP3 preferente).';
  }
  return null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(onTimeout());
      }
    }, ms);
    promise.then(
      (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(onTimeout());
        }
      },
    );
  });
}

/**
 * Validates MIME type and, in a real browser, that the file decodes.
 * A decode timeout is treated as "unknown" (accept) rather than blocking the
 * organizer on slow devices; playback errors are still handled at runtime.
 */
export async function validateMediaFile(
  file: File,
  kind: AssetKind,
): Promise<string | null> {
  const mime = mimeError(file.type, kind);
  if (mime) return mime;
  if (file.size === 0) return 'El archivo está vacío.';

  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  const url = URL.createObjectURL(file);
  try {
    if (kind === 'image') {
      const result = await withTimeout<boolean>(
        new Promise<boolean>((resolve) => {
          const image = new Image();
          image.onload = () => resolve(true);
          image.onerror = () => resolve(false);
          image.src = url;
        }),
        5000,
        () => true,
      );
      return result ? null : 'No se pudo decodificar la imagen.';
    }

    const result = await withTimeout<boolean>(
      new Promise<boolean>((resolve) => {
        const audio = new Audio();
        audio.onloadedmetadata = () => resolve(true);
        audio.onerror = () => resolve(false);
        audio.src = url;
      }),
      5000,
      () => true,
    );
    return result ? null : 'No se pudo decodificar el audio.';
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function newAssetId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}
