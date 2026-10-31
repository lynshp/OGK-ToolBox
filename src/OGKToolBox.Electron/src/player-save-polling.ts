/** Do not deliver full score snapshots through the bridge under chart playback. */
export function startPlayerSavePolling(reload: () => Promise<void>): () => void {
  let pending = false, stopped = false;
  const refresh = async () => {
    if (pending || stopped || document.querySelector(".chart-player")) return;
    pending = true;
    try { await reload(); }
    catch { /* The context exposes errors while retaining its last snapshot. */ }
    finally { pending = false; }
  };
  void refresh();
  const timer = setInterval(() => {
    if (document.visibilityState === "visible") void refresh();
  }, 5000);
  return () => { stopped = true; clearInterval(timer); };
}
