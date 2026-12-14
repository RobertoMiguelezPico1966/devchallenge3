import { TICK_RATE } from "./constants.js";

/**
 * Contrarreloj mode tuning. The whole match lasts this long, measured in
 * authoritative server ticks from the first `playing` tick.
 */
export const TIME_MODE_DURATION_SECONDS = 180;
export const TIME_MODE_DURATION_TICKS = TIME_MODE_DURATION_SECONDS * TICK_RATE;

/**
 * Render a remaining-tick count as `mm:ss`. The last partial second still shows
 * `00:01`, and the clock is clamped so it can never run past `00:00`.
 */
export function formatRemainingTime(remainingTicks: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingTicks / TICK_RATE));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
