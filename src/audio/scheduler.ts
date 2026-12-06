import type { Scheduler } from './types';

export const browserScheduler: Scheduler = {
  setTimeout(callback, ms) {
    return globalThis.setTimeout(callback, ms) as unknown as number;
  },
  clearTimeout(id) {
    globalThis.clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
  },
};
