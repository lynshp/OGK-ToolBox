import { useLayoutEffect, type RefObject } from "react";

export const playerRecordFocusEvent = "ogk-player-record-focus";

// Only expansion introduces cards. Ordinary scrolling and window resizing do
// not replay entrances; layout measurements are batched before animations.
export function usePlayerBestReveal(host: RefObject<HTMLDivElement | null>, game: boolean) {
  useLayoutEffect(() => {
    const list = host.current;
    if (!list) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const animations = new Map<HTMLElement, Animation>();
    const introduced = new Set<HTMLElement>();
    let queued = false, generation = 0;
    const snapshot = () => {
      const viewport = list.getBoundingClientRect();
      const visible = new Set<HTMLElement>(), columns = new Map<HTMLElement, number>();
      const entries: { node: HTMLElement; group: HTMLElement; index: number }[] = [];
      for (const group of list.querySelectorAll<HTMLElement>(".player-best-list")) {
        columns.set(group, getComputedStyle(group).gridTemplateColumns.split(" ").length);
        Array.from(group.children).forEach((child, index) => {
          const node = child as HTMLElement, rect = node.getBoundingClientRect();
          entries.push({ node, group, index });
          if (rect.bottom > viewport.top && rect.top < viewport.bottom) visible.add(node);
        });
      }
      return { visible, columns, entries };
    };
    let previous: ReturnType<typeof snapshot> | null = null;
    const cancel = () => {
      generation++; queued = false;
      for (const animation of animations.values()) animation.cancel();
      animations.clear(); introduced.clear(); previous = null;
    };
    const reveal = () => {
      if (!previous || reduced.matches || document.hidden) return;
      const current = snapshot(), before = previous;
      previous = current;
      const entering = current.entries.filter(({ node, group, index }) => {
        if (!current.visible.has(node) || introduced.has(node)) return false;
        const oldColumns = before.columns.get(group) ?? 1, newColumns = current.columns.get(group) ?? 1;
        return !before.visible.has(node) || newColumns > oldColumns && index % newColumns >= oldColumns;
      });
      entering.forEach(({ node }, index) => {
        introduced.add(node);
        const animation = node.animate([
          { opacity: 0 },
          { opacity: 1 }
        ], { duration: 220, delay: Math.min(index, 4) * 18, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" });
        animations.set(node, animation);
        animation.onfinish = () => animations.delete(node);
      });
    };
    const onFocus = (event: Event) => {
      const { from, to } = (event as CustomEvent<{ from: number; to: number }>).detail;
      if (to <= from || reduced.matches || document.hidden) { cancel(); return; }
      // The focus controller dispatches before writing its new layout, so this
      // captures the cards/columns visible at the start of the expansion.
      if (!previous) previous = snapshot();
      if (!queued) {
        queued = true;
        const scheduled = generation;
        // Focus updates run inside rAF. Sample their final layout in the same
        // frame's microtask, so a new column never paints before its entrance.
        queueMicrotask(() => {
          if (scheduled !== generation) return;
          queued = false; reveal();
        });
      }
    };
    list.addEventListener(playerRecordFocusEvent, onFocus);
    reduced.addEventListener("change", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      cancel(); list.removeEventListener(playerRecordFocusEvent, onFocus);
      reduced.removeEventListener("change", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [host, game]);
}
