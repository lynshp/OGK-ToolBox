/** The chart/audio stay frame-driven; only the native timeline HUD is rate-limited. */
export function createChartPlaybackUIUpdater() {
  let nextTimelineUpdate = 0;
  return (timeline: HTMLInputElement | null, label: HTMLElement | null, seconds: number, duration: number, text: string, playing: boolean, now: number, activeElement: Element | null): void => {
    if (timeline && activeElement !== timeline && (!playing || now >= nextTimelineUpdate)) {
      nextTimelineUpdate = now + 1000 / 30;
      const value = Math.round(seconds * 1000) / 1000;
      if (Number(timeline.value) !== value) timeline.value = String(value);
      const percent = duration > 0 ? Math.max(0, Math.min(100, seconds / duration * 100)) : 0;
      const progress = `${percent.toFixed(4)}%`;
      if (timeline.style.getPropertyValue("--timeline-progress") !== progress) timeline.style.setProperty("--timeline-progress", progress);
    }
    // Text is displayed to tenths: rewriting identical text at 60 Hz creates
    // needless nodes, style invalidations and accessibility updates.
    if (label && label.textContent !== text) label.textContent = text;
  };
}
