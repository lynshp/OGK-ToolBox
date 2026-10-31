import type { LibrarySection } from "./models";

export const backgroundLibrarySections: readonly LibrarySection[] = ["music", "cards", "characters", "diagnostics"];

/** Share section results across navigation; keep only one local metadata read in flight. */
export function startLibrarySectionQueue({ sections, prefix, read, cancel, loaded, failed, priority, paused }: {
  sections: readonly LibrarySection[];
  prefix: string;
  read(kind: LibrarySection, requestId: string): Promise<any[]>;
  cancel(requestId: string): void;
  loaded(kind: LibrarySection, items: any[]): void;
  failed(kind: LibrarySection, error: unknown): void;
  priority(): readonly LibrarySection[];
  paused?(): boolean;
}): () => void {
  const remaining = [...sections];
  let stopped = false, activeRequest: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined, wake: (() => void) | undefined;
  void (async () => {
    while (!stopped && remaining.length) {
      if (paused?.()) {
        await new Promise<void>(resolve => { wake = resolve; timer = setTimeout(resolve, 250); });
        timer = undefined; wake = undefined;
        continue;
      }
      const next = priority().find(kind => remaining.includes(kind)) ?? remaining[0];
      remaining.splice(remaining.indexOf(next), 1);
      const requestId = `${prefix}\u001f${next}`;
      activeRequest = requestId;
      try {
        const items = await read(next, requestId);
        if (!stopped) loaded(next, items);
      } catch (error) {
        if (!stopped) failed(next, error);
      } finally { activeRequest = undefined; }
    }
  })();
  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    wake?.();
    if (activeRequest) cancel(activeRequest);
  };
}
