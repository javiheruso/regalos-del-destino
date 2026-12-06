import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  prefersReducedMotion,
  spinAnimationDelayMs,
} from '../../src/app/motion';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reduced motion', () => {
  it('waits the configured duration when motion is allowed', () => {
    expect(spinAnimationDelayMs(5000, false)).toBe(5000);
    expect(spinAnimationDelayMs(-10, false)).toBe(0);
  });

  it('does not wait the spin duration when reduced motion is requested', () => {
    expect(spinAnimationDelayMs(5000, true)).toBe(0);
  });

  it('reads the media query and survives a missing matchMedia', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(prefersReducedMotion()).toBe(true);

    vi.stubGlobal('matchMedia', undefined);
    expect(prefersReducedMotion()).toBe(false);
  });
});
