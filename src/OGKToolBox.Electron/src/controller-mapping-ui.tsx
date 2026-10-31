import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactElement } from "react";
import type { ControllerCommandResult, ControllerSnapshot } from "./controller-models";
import { bindMappingTargets, hidUsageLabel, mappingActive, mappingAvailable, mappingPhysicalLabel } from "./controller-mapping";
import { MappingStepOverview, mappingGuideState } from "./controller-mapping-guide";

type Invoke = (task: () => Promise<ControllerCommandResult>) => Promise<ControllerCommandResult | undefined>;
export function useFirmwareMapping(snapshot: ControllerSnapshot, command: Invoke, connected: boolean) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [restoring, setRestoring] = useState(false);
  const live = useRef({ snapshot, command, connected });
  live.current = { snapshot, command, connected };
  const mounted = useRef(true);
  const foreground = useRef(true);
  const cancelled = useRef("");
  const submitting = useRef(false);
  const pendingRef = useRef(false);
  const stopCapture = useRef<(() => void) | undefined>(undefined);
  const cancelSession = (id: string) => {
    if (!id || cancelled.current === id) return;
    cancelled.current = id;
    stopCapture.current?.(); stopCapture.current = undefined;
    void window.ogk.controllerMappingCancel(id).catch(() => {});
  };
  useEffect(() => {
    mounted.current = true;
    const abandon = () => {
      foreground.current = false;
      const km = live.current.snapshot.keyMapping;
      if (km && !submitting.current && (km.phase === "Starting" || km.phase === "Editing")) cancelSession(km.sessionId);
    };
    const focus = () => { foreground.current = true; };
    const visibility = () => { if (document.hidden) abandon(); else foreground.current = document.hasFocus(); };
    window.addEventListener("blur", abandon); window.addEventListener("pagehide", abandon);
    window.addEventListener("focus", focus); document.addEventListener("visibilitychange", visibility);
    return () => {
      mounted.current = false; abandon(); stopCapture.current?.();
      window.removeEventListener("blur", abandon); window.removeEventListener("pagehide", abandon);
      window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  const km = snapshot.keyMapping;
  const id = km?.sessionId ?? "";
  const phase = km?.phase ?? "Idle";
  const available = connected && mappingAvailable(snapshot);
  useEffect(() => {
    if (phase === "Idle") { setRestoring(false); submitting.current = false; }
    if ((!available || !foreground.current || document.hidden) && (phase === "Starting" || phase === "Editing")) cancelSession(id);
  }, [available, phase, id]);
  useEffect(() => {
    if (!available || !id || !["Starting", "Editing", "Saving"].includes(phase)) return;
    let inFlight = false;
    const timer = window.setInterval(() => {
      if (inFlight || cancelled.current === id || live.current.snapshot.keyMapping?.sessionId !== id) return;
      inFlight = true;
      void window.ogk.controllerMappingRenew(id).then(result => {
        if (mounted.current && live.current.snapshot.keyMapping?.sessionId === id && (result.status === "Failed" || result.status === "Rejected")) {
          setError(result.message || "映射会话续租失败，等待设备结束会话。");
          if (live.current.snapshot.keyMapping?.phase !== "Saving") cancelSession(id); else cancelled.current = id;
        }
      }).catch(() => {
        if (mounted.current && live.current.snapshot.keyMapping?.sessionId === id) {
          setError("映射会话连接中断，等待设备自动结束会话。");
          if (live.current.snapshot.keyMapping.phase !== "Saving") cancelSession(id); else cancelled.current = id;
        }
      }).finally(() => { inFlight = false; });
    }, 400);
    return () => window.clearInterval(timer);
  }, [available, id, phase]);
  useEffect(() => {
    if (!available || !id || phase !== "Editing" || restoring || pending || cancelled.current === id) return;
    let targetQueue = Promise.resolve();
    const cleanup = bindMappingTargets(window, (usage, pressed) => {
      targetQueue = targetQueue.then(async () => {
        if (!mounted.current || cancelled.current === id || submitting.current || live.current.snapshot.keyMapping?.sessionId !== id || live.current.snapshot.keyMapping.phase !== "Editing") return;
        const result = await live.current.command(() => window.ogk.controllerMappingTarget(id, usage, pressed));
        if (mounted.current && live.current.snapshot.keyMapping?.sessionId === id && (!result || result.status === "Failed" || result.status === "Rejected")) {
          setError(result?.message || "目标输入未被确认，请重试。");
          cancelSession(id);
        }
      }).catch(() => {
        if (mounted.current && live.current.snapshot.keyMapping?.sessionId === id) {
          setError("目标输入发送失败，已停止学习。"); cancelSession(id);
        }
      });
    }, () => live.current.snapshot.keyMapping?.capturePhase === "Controller", event => !!(event.target as Element | null)?.closest?.(".firmware-mapping-panel"));
    stopCapture.current = cleanup;
    return () => { cleanup(); if (stopCapture.current === cleanup) stopCapture.current = undefined; };
  }, [available, id, phase, restoring, pending]);
  const perform = async (action: "start" | "defaults" | "finish" | "cancel") => {
    if (pendingRef.current) return;
    if ((action === "start" || action === "defaults") ? !available || !snapshot.canWrite || mappingActive(snapshot)
      : !id || (action === "finish" ? phase !== "Editing" || restoring : phase !== "Starting" && phase !== "Editing")) return;
    if (action === "finish" && (km?.capturePhase !== "Controller" || km.revision <= 0)) return;
    pendingRef.current = true; setPending(true); setError("");
    if (action === "start" || action === "defaults") { cancelled.current = ""; setRestoring(action === "defaults"); }
    else { submitting.current = action === "finish"; stopCapture.current?.(); stopCapture.current = undefined; }
    if (action === "cancel") cancelled.current = id;
    try {
      const result = await command(() => action === "start" || action === "defaults" ? window.ogk.controllerMappingStart(action === "defaults")
        : action === "finish" ? window.ogk.controllerMappingFinish(id) : window.ogk.controllerMappingCancel(id));
      const started = result?.snapshot.keyMapping;
      if ((action === "start" || action === "defaults") && (!mounted.current || !foreground.current || document.hidden) && started && (started.phase === "Starting" || started.phase === "Editing")) cancelSession(started.sessionId);
      if (!mounted.current) return;
      if (!result || result.status === "Failed" || result.status === "Rejected") {
        setError(result?.message || "映射操作未完成，请检查连接后重试。");
        submitting.current = false;
        if (action === "start" || action === "defaults") setRestoring(false);
      }
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : String(reason));
      submitting.current = false;
    } finally { pendingRef.current = false; if (mounted.current) setPending(false); }
  };
  return { pending, error, restoring, busy: pending || mappingActive(snapshot), perform };
}

export function FirmwareMappingControl({ snapshot, mapping }: { snapshot: ControllerSnapshot; mapping: ReturnType<typeof useFirmwareMapping> }): ReactElement | null {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!open && !mappingAvailable(snapshot)) return null;
  return <div className="firmware-mapping-control">
    {mappingAvailable(snapshot) && <button ref={trigger} type="button" className="controller-refresh firmware-mapping-trigger" aria-haspopup="dialog" aria-expanded={open} disabled={mapping.busy || !snapshot.canWrite} onClick={() => { setOpen(true); void mapping.perform("start"); }}>按键映射</button>}
    {open && createPortal(<FirmwareMappingPanel snapshot={snapshot} mapping={mapping} onClose={() => setOpen(false)} returnFocus={trigger.current} />, document.querySelector(".app") ?? document.body)}
  </div>;
}

export function FirmwareMappingPanel({ snapshot, mapping, onClose, returnFocus }: {
  snapshot: ControllerSnapshot; mapping: ReturnType<typeof useFirmwareMapping>; onClose: () => void; returnFocus?: HTMLButtonElement | null;
}): ReactElement {
  const dialog = useRef<HTMLDivElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const reposition = useRef<() => void>(() => {});
  const lastSelection = useRef({ sessionId: "", slot: -1 });
  const phase = snapshot.keyMapping?.phase ?? "Idle";
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const position = () => {
      const anchor = returnFocus?.getBoundingClientRect();
      if (!anchor) return;
      element.style.width = `${Math.min(440, window.innerWidth - 32)}px`;
      const box = element.getBoundingClientRect();
      element.style.left = `${Math.max(16, Math.min(anchor.right - box.width, window.innerWidth - box.width - 16))}px`;
      element.style.top = `${Math.max(16, Math.min(anchor.top - box.height - 10, window.innerHeight - box.height - 16))}px`;
    };
    reposition.current = position;
    element.showPopover(); position(); element.focus({ preventScroll: true });
    const observer = new ResizeObserver(position); observer.observe(element);
    window.addEventListener("resize", position); window.addEventListener("scroll", position, true);
    return () => {
      observer.disconnect(); window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true);
      element.hidePopover(); if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => { reposition.current(); });
  useEffect(() => {
    if (phase === "Editing" && !mapping.restoring) guide.current?.focus({ preventScroll: true });
  }, [phase, mapping.restoring]);
  const km = snapshot.keyMapping;
  const editing = phase === "Editing" && !mapping.restoring;
  const selected = km && km.slot >= 0 && km.slot < 10;
  if (lastSelection.current.sessionId !== km?.sessionId) lastSelection.current = { sessionId: km?.sessionId ?? "", slot: -1 };
  if (selected) lastSelection.current.slot = km.slot;
  const slot = lastSelection.current.slot;
  const target = slot >= 0 && km?.draft.length === 11 ? km.draft[slot] : undefined;
  const fault = mapping.error || km?.error;
  const state = mappingGuideState(snapshot, mapping.restoring, mapping.pending, Boolean(fault));
  return <div ref={dialog} popover="manual" role="dialog" tabIndex={-1} className={`confirm-dialog firmware-mapping-panel ${editing ? "is-editing" : ""}`} aria-labelledby="firmware-mapping-title" aria-modal="false" aria-busy={phase !== "Idle" && !editing || mapping.pending}>
    <header className="firmware-mapping-heading"><h2 id="firmware-mapping-title">固件按钮映射</h2>{phase !== "Editing" && <span className="firmware-mapping-phase">{({ Idle: "KM", Starting: "等待暂停", Saving: "验证中", Ending: "恢复输入" })[phase]}</span>}</header>
    <MappingStepOverview step={state.step} complete={state.complete} />
    <section ref={guide} className="firmware-mapping-guide" tabIndex={editing ? 0 : undefined} aria-label="映射目标捕获区域" data-guide-step={state.step + 1} data-guide-state={state.graphic}>
      <div key={`${phase}:${state.step}:${state.graphic}`} className="mapping-current-instruction" role="status" aria-live="polite"><h3>{state.title}</h3>{state.detail && <p>{state.detail}</p>}</div>
      {editing && slot >= 0 && !(state.step === 1) && <div className="mapping-selection-label"><b>{mappingPhysicalLabel(slot)}</b>{state.step === 3 && target !== undefined && <><span aria-hidden="true">→</span><b>{hidUsageLabel(target)}</b></>}</div>}
    </section>
    {editing && <small className="firmware-mapping-help" data-mapping-controls>切换窗口会取消未提交修改。</small>}
    {fault && <p className="controller-prompt-error firmware-mapping-message" role="alert">{fault}</p>}
    <footer className="firmware-mapping-actions" data-mapping-controls>
      {phase === "Idle" ? <><button type="button" className="controller-refresh" disabled={mapping.busy || !snapshot.canWrite || !mappingAvailable(snapshot)} onClick={() => void mapping.perform("start")}>重新映射</button><button type="button" className="controller-refresh" disabled={mapping.busy || !snapshot.canWrite || !mappingAvailable(snapshot)} onClick={() => void mapping.perform("defaults")}>恢复默认</button><button type="button" className="controller-refresh primary-action" disabled={mapping.pending} onClick={onClose}>关闭</button></>
        : <>{editing && state.ready && <button type="button" className="controller-refresh primary-action" disabled={mapping.pending} onClick={() => { void mapping.perform("finish"); onClose(); }}>完成映射</button>}{(phase === "Starting" || editing) && <button type="button" className="controller-refresh" disabled={mapping.pending} onClick={() => void mapping.perform("cancel")}>取消</button>}</>}
    </footer>
  </div>;
}
