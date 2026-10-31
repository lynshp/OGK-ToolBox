import { useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { loadGameCardAssets, type GameCardAssets } from "./player-game-card-renderer";

export type BestCardStyle = "compact" | "game";
const storageKey = "ogk-player-best-card-style";

export function usePlayerBestStyle(scroller: RefObject<HTMLDivElement | null>, active: boolean, identity: string) {
  const [style, setStyle] = useState<BestCardStyle>(() => {
    try { return localStorage.getItem(storageKey) === "game" ? "game" : "compact"; } catch { return "compact"; }
  });
  const [assets, setAssets] = useState<GameCardAssets | null>(null), [preparing, setPreparing] = useState(false), [error, setError] = useState("");
  const mounted = useRef(true), revision = useRef(0), transition = useRef<ViewTransition | null>(null), fallback = useRef<Animation | null>(null);
  const covers = useRef(new Map<string, string>());
  const requestedStyle = useRef(style);
  const prepare = async () => {
    const loaded = await loadGameCardAssets();
    if (mounted.current) setAssets(loaded);
    return loaded;
  };
  const cancelTransition = () => {
    transition.current?.skipTransition(); transition.current = null;
    fallback.current?.cancel(); fallback.current = null;
    document.documentElement.classList.remove("player-best-transition");
    scroller.current?.classList.remove("is-style-transition");
  };
  useEffect(() => {
    mounted.current = true;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => { if (document.hidden || preference.matches) cancelTransition(); };
    preference.addEventListener("change", stop); document.addEventListener("visibilitychange", stop);
    return () => {
      mounted.current = false; revision.current++; cancelTransition();
      preference.removeEventListener("change", stop); document.removeEventListener("visibilitychange", stop);
    };
  }, []);
  useEffect(() => {
    revision.current++; cancelTransition(); setPreparing(false); setError(""); covers.current.clear();
    requestedStyle.current = style;
    if (!active) return;
    let cancelled = false;
    // Prepare once after the initial records have painted. A persisted game
    // selection starts immediately; the compact default can wait for idle time.
    const load = () => { if (!cancelled) void prepare().catch(() => {
      if (!cancelled && mounted.current && style === "game") setError("选曲卡片资源加载失败，请切换后重试。");
    }); };
    const idle = style === "compact" ? requestIdleCallback(load, { timeout: 1500 }) : null;
    if (idle === null) load();
    return () => { cancelled = true; if (idle !== null) cancelIdleCallback(idle); };
  }, [active, identity]);
  useEffect(() => { try { localStorage.setItem(storageKey, style); } catch {} }, [style]);

  const select = async (next: BestCardStyle) => {
    const ticket = ++revision.current;
    requestedStyle.current = next;
    setError("");
    if (next === style && !(next === "game" && !assets)) { setPreparing(false); cancelTransition(); return; }
    if (next === "game" && !assets) {
      setPreparing(true);
      try { await prepare(); }
      catch { if (mounted.current && ticket === revision.current) { requestedStyle.current = style; setError("选曲卡片资源加载失败，请重试。"); setPreparing(false); } return; }
      if (!mounted.current || ticket !== revision.current) return;
    }
    setPreparing(false); cancelTransition();
    const list = scroller.current;
    // Keep already visible artwork in the incoming snapshot while the shared
    // thumbnail bridge reconnects; do not flash placeholder covers mid-fade.
    for (const node of list?.querySelectorAll<HTMLElement>("[data-best-entry]") ?? []) {
      const image = node.querySelector<HTMLImageElement>(".player-best-cover img,.player-game-card-jacket img");
      if (image?.complete && image.naturalWidth && node.dataset.bestEntry) covers.current.set(node.dataset.bestEntry, image.src);
    }
    const top = list?.getBoundingClientRect().top ?? 0;
    const anchor = Array.from(list?.querySelectorAll<HTMLElement>("[data-best-entry]") ?? []).find(node => node.getBoundingClientRect().bottom > top + 1);
    const key = anchor?.dataset.bestEntry, rect = anchor?.getBoundingClientRect();
    const offset = rect ? rect.top - top : 0, previousTop = list?.scrollTop ?? 0;
    const update = () => {
      if (!mounted.current || ticket !== revision.current) return;
      flushSync(() => setStyle(next));
      if (list && previousTop === 0) list.scrollTop = 0;
      else if (list && key) {
        const replacement = Array.from(list.querySelectorAll<HTMLElement>("[data-best-entry]")).find(node => node.dataset.bestEntry === key);
        if (replacement) {
          const replacementRect = replacement.getBoundingClientRect();
          // If a chart is partly above the viewport, retain its visible fraction
          // rather than an offset that could hide the shorter incoming card.
          const targetOffset = offset < 0 && rect?.height ? offset * replacementRect.height / rect.height : offset;
          const desired = list.scrollTop + replacementRect.top - list.getBoundingClientRect().top - targetOffset;
          list.scrollTop = Math.max(previousTop >= 180 ? 180 : 0, desired);
        }
      }
    };
    if (!list || document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { update(); return; }
    if (typeof document.startViewTransition === "function") {
      list.classList.add("is-style-transition"); document.documentElement.classList.add("player-best-transition");
      try {
        const running = document.startViewTransition(update); transition.current = running;
        void running.ready.catch(() => {});
        void running.finished.catch(() => {}).finally(() => {
          if (transition.current === running) {
            transition.current = null; list.classList.remove("is-style-transition"); document.documentElement.classList.remove("player-best-transition");
          }
        });
      } catch { cancelTransition(); update(); }
    } else {
      update(); fallback.current = list.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 240, easing: "cubic-bezier(.22,1,.36,1)" });
    }
  };
  return { style, assets, covers: covers.current, preparing, error, toggle: () => void select(requestedStyle.current === "game" ? "compact" : "game") };
}
