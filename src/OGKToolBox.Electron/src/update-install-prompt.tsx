import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { UpdateStatus } from "./update-models";

/** Keep the update choice available regardless of the current page. */
export function UpdateInstallPrompt() {
  const [status, setStatus] = useState<UpdateStatus>();
  const [dismissedVersion, setDismissedVersion] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const later = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLElement>(null);
  const version = status?.availableVersion;
  const open = status?.state === "ready" && !!version && dismissedVersion !== version;

  useEffect(() => {
    let active = true;
    let received = false;
    const stop = window.ogk.onUpdateStatus(value => {
      received = true;
      if (active) setStatus(value);
    });
    void window.ogk.getUpdateStatus().then(value => {
      if (active && !received) setStatus(value);
    }).catch(() => { /* The status subscription will report the next update. */ });
    return () => { active = false; stop(); };
  }, []);

  useEffect(() => {
    if (!open) return;
    setBusy(false); setError("");
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    later.current?.focus();
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, [open, version]);

  if (!open) return null;
  const dismiss = () => { if (!busy) setDismissedVersion(version); };
  const install = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try { await window.ogk.installUpdate(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "安装更新失败，请重试。"); setBusy(false); }
  };
  const keyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(); }
    if (event.key === "Tab") {
      const buttons = [...(host.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
      if (!buttons.length) { event.preventDefault(); return; }
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };
  return createPortal(<div className="confirm-backdrop" role="presentation" onKeyDown={keyDown}>
    <section ref={host} className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="update-install-title" aria-describedby="update-install-description">
      <h2 id="update-install-title">新版本已就绪</h2>
      <p id="update-install-description">新版本 {version} 已下载并校验。现在安装会关闭工具箱，安装完成后自动重新打开。请先保存正在编辑的内容。</p>
      {error && <p role="alert">{error}</p>}
      <div><button ref={later} type="button" disabled={busy} onClick={dismiss}>暂不安装</button>
        <button type="button" className="primary" disabled={busy} onClick={() => void install()}>{busy ? "正在安装…" : "现在安装"}</button></div>
    </section>
  </div>, document.querySelector(".app")!);
}
