export function formatRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  return format(totalSeconds);
}

export function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  return format(totalSeconds);
}

function format(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function modeLabel(mode: 'rounds' | 'time' | 'first'): string {
  switch (mode) {
    case 'rounds':
      return 'Rondas';
    case 'time':
      return 'Tiempo';
    case 'first':
      return 'Lo que ocurra primero';
  }
}
