import { useLayoutEffect, type RefObject } from "react";

// Fixed desktop sizes: the default window fits four game cards in overview,
// five when expanded, or five compact cards in overview. Wider windows gain
// columns instead of enlarging cards.
export function usePlayerBestCardSize(host: RefObject<HTMLDivElement | null>, game: boolean) {
  useLayoutEffect(() => {
    const list = host.current;
    if (!list) return;
    const body = list.closest<HTMLElement>(".player-results-body") ?? list.parentElement;
    if (!body) return;
    const measure = () => {
      const bodyStyle = getComputedStyle(body), listStyle = getComputedStyle(list);
      const aside = Number.parseFloat(bodyStyle.getPropertyValue("--player-best-aside-reserve")) || 0;
      const gutter = list.offsetWidth - list.clientWidth;
      const padding = Number.parseFloat(listStyle.paddingLeft) + Number.parseFloat(listStyle.paddingRight);
      const available = Math.max(1, body.clientWidth - aside - gutter - padding);
      const narrow = !game && available <= 380, gap = game ? 18 : narrow ? 8 : 12;
      // Reserve the original overlay's 6px overhang at its actual display scale.
      const overhangRatio = game ? 6 / 278 : 0;
      const width = Math.min(game ? 200 : 160, Math.floor(available / (1 + overhangRatio) * 1000) / 1000);
      const columns = Math.max(1, Math.floor((available - width * overhangRatio + gap) / (width + gap)));
      list.style.setProperty("--player-best-card-width", `${width}px`);
      list.style.setProperty("--player-best-card-gap", `${gap}px`);
      list.style.setProperty("--player-game-card-overhang", `${width * overhangRatio}px`);
      list.classList.toggle("is-narrow-cards", narrow);
      list.dataset.overviewColumns = String(columns);
    };
    measure();
    let previousWidth = body.getBoundingClientRect().width;
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width ?? 0;
      if (Math.abs(width - previousWidth) < .01) return;
      previousWidth = width; measure();
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, [host, game]);
}
