export const isEndPull = (dx: number, dy: number) => dy < -7 && -dy > Math.abs(dx) * 1.25;
export function endPullOffset(dy: number, height: number) {
  const cap = Math.min(92, Math.max(0, height) * 0.14);
  return cap > 0 && dy < 0 ? -cap * (1 - Math.exp(dy / (2 * cap))) : 0;
}
