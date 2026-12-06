/**
 * Reduced-motion helpers.
 *
 * The spinner animation is representation only: the result is chosen before it
 * starts. When the user asked for reduced motion we must not hold the game for
 * the full animation duration; the result is still shown immediately after.
 */

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** Returns the animation delay the game should wait before showing the result. */
export function spinAnimationDelayMs(
  spinDurationMs: number,
  reducedMotion: boolean,
): number {
  if (reducedMotion) return 0;
  return Math.max(0, spinDurationMs);
}
