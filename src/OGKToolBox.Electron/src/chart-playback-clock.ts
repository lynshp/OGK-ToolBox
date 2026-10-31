export type ChartPlaybackClock = {
  position: number;
  anchor: number;
  anchorMs: number;
  playing: boolean;
  rate: number;
  useMedia: boolean;
};

/** With an audio track, media time is authoritative even while it is buffering. */
export function chartPlaybackPosition(clock: ChartPlaybackClock, duration: number, media: { currentTime: number } | null, now: number): number {
  if (!clock.playing) return clock.position;
  const seconds = clock.useMedia && media
    ? media.currentTime
    : clock.anchor + (now - clock.anchorMs) / 1000 * clock.rate;
  return Math.max(0, Math.min(duration, seconds));
}
