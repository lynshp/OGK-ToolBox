const textSelector = "button,input,select,textarea,h1,h2,h3,h4,p,b,strong,small,span,em,label,dt,dd,output,option,li";

/** Scale only when requested, and batch layout reads before any style writes. */
export function observeTextScaling(root: HTMLElement, factor: number): () => void {
  if (factor === 1) {
    for (const element of root.querySelectorAll<HTMLElement>("[data-ogk-text-base]")) {
      element.style.fontSize = element.dataset.ogkTextInlineSize ?? "";
      element.style.lineHeight = element.dataset.ogkTextInlineLine ?? "";
      for (const key of ["ogkTextBase", "ogkLineBase", "ogkTextFactor", "ogkTextInlineSize", "ogkTextInlineLine"]) delete element.dataset[key];
    }
    return () => {};
  }
  const apply = (elements: Iterable<HTMLElement>) => {
    const changes: Array<{ element: HTMLElement; size: number; line?: number }> = [];
    for (const element of elements) {
      if (!root.contains(element) || Number(element.dataset.ogkTextFactor) === factor) continue;
      let size = Number(element.dataset.ogkTextBase);
      let line = element.dataset.ogkLineBase === undefined ? undefined : Number(element.dataset.ogkLineBase);
      if (element.dataset.ogkTextBase === undefined) {
        const style = getComputedStyle(element);
        const inheritedFactor = Number(element.parentElement?.closest<HTMLElement>("[data-ogk-text-factor]")?.dataset.ogkTextFactor) || 1;
        size = Number.parseFloat(style.fontSize) / inheritedFactor;
        line = style.lineHeight.endsWith("px") ? Number.parseFloat(style.lineHeight) / inheritedFactor : undefined;
      }
      if (Number.isFinite(size) && size > 0) changes.push({ element, size, line });
    }
    for (const { element, size, line } of changes) {
      if (element.dataset.ogkTextBase === undefined) {
        element.dataset.ogkTextInlineSize = element.style.fontSize;
        element.dataset.ogkTextInlineLine = element.style.lineHeight;
      }
      element.dataset.ogkTextBase = String(size);
      if (line !== undefined) element.dataset.ogkLineBase = String(line);
      element.dataset.ogkTextFactor = String(factor);
      element.style.fontSize = `${size * factor}px`;
      if (line !== undefined) element.style.lineHeight = `${line * factor}px`;
    }
  };
  apply(root.querySelectorAll<HTMLElement>(textSelector));
  const pending = new Set<HTMLElement>();
  let frame = 0;
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (!(node instanceof HTMLElement)) continue;
      if (node.matches(textSelector)) pending.add(node);
      for (const element of node.querySelectorAll<HTMLElement>(textSelector)) pending.add(element);
    }
    if (!pending.size || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      apply(pending);
      pending.clear();
    });
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame); };
}
