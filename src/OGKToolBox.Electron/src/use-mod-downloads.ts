import { useEffect, useRef, useState } from "react";
import type { PackageProgress } from "./bridge";

const terminal = (progress: PackageProgress) => ["completed", "cancelled", "error"].includes(progress.phase);
type DownloadScope = {
  root: string;
  active: boolean;
  downloads: Record<string, PackageProgress>;
  settled: Set<string>;
  refreshing: Set<string>;
};

export function useModDownloads(root: string, activeDownloads: PackageProgress[] | undefined, onChanged: () => Promise<void>, onDownloadStarted?: (progress: PackageProgress) => void) {
  const [downloads, setDownloads] = useState<Record<string, PackageProgress>>({});
  const scopeRef = useRef<DownloadScope>({ root, active: true, downloads: {}, settled: new Set(), refreshing: new Set() });
  const callbacks = useRef({ root, onChanged, onDownloadStarted });
  callbacks.current = { root, onChanged, onDownloadStarted };
  const isCurrent = (scope: DownloadScope) => scope.active && scopeRef.current === scope && callbacks.current.root === scope.root;
  const publish = (scope: DownloadScope, next: Record<string, PackageProgress>) => {
    if (!isCurrent(scope)) return;
    scope.downloads = next;
    setDownloads(next);
  };
  const apply = (scope: DownloadScope, progress: PackageProgress) => {
    if (!isCurrent(scope) || progress.kind !== "mod" || scope.settled.has(progress.downloadId)) return;
    if (scope.downloads[progress.id]?.downloadId !== progress.downloadId) return;
    if (scope.downloads[progress.id].phase === "cancelling" && !terminal(progress)) return;
    if (!terminal(progress)) { publish(scope, { ...scope.downloads, [progress.id]: progress }); return; }
    scope.settled.add(progress.downloadId);
    const next = { ...scope.downloads };
    if (progress.phase === "error") next[progress.id] = progress;
    else delete next[progress.id];
    publish(scope, next);
    if (progress.phase === "completed") {
      // Both progress and invoke completion use this path; refresh actual configuration once.
      scope.refreshing.add(progress.id);
      void callbacks.current.onChanged().catch(error => {
        if (isCurrent(scope)) publish(scope, { ...scope.downloads, [progress.id]: { ...progress, phase: "error", message: `安装已完成，但读取配置失败：${error instanceof Error ? error.message : String(error)}` } });
      }).finally(() => scope.refreshing.delete(progress.id));
    }
  };
  useEffect(() => {
    const scope: DownloadScope = { root, active: true, downloads: {}, settled: new Set(), refreshing: new Set() };
    scopeRef.current = scope;
    publish(scope, {});
    return () => { scope.active = false; };
  }, [root]);
  useEffect(() => {
    const scope = scopeRef.current;
    for (const progress of activeDownloads ?? []) {
      if (progress.kind !== "mod" || scope.settled.has(progress.downloadId)) continue;
      if (!scope.downloads[progress.id] && !terminal(progress)) publish(scope, { ...scope.downloads, [progress.id]: progress });
      else apply(scope, progress);
    }
  }, [root, activeDownloads]);
  useEffect(() => window.ogk.onPackageProgress(progress => apply(scopeRef.current, progress)), [root]);
  const startDownload = (mod: any) => {
    const scope = scopeRef.current;
    if (!mod?.remote || !scope.root || !isCurrent(scope)) return;
    const id = mod.remote.id;
    const previous = scope.downloads[id];
    if (scope.refreshing.has(id) || (previous && !terminal(previous))) return;
    const downloadId = `mod-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const initial: PackageProgress = { downloadId, kind: "mod", id, phase: "downloading", received: 0, total: mod.remote.size, percent: 0, speed: 0, message: "准备下载…" };
    publish(scope, { ...scope.downloads, [id]: initial });
    callbacks.current.onDownloadStarted?.(initial);
    void window.ogk.downloadPackage({ downloadId, kind: "mod", id, root: scope.root })
      .then(() => apply(scope, { ...initial, phase: "completed", percent: 100 }))
      .catch(error => {
        const message = error instanceof Error ? error.message : "Mod 下载或安装失败。";
        apply(scope, { ...initial, phase: message.includes("下载已取消") ? "cancelled" : "error", error: message, message });
      });
  };
  const cancelDownload = (downloadId: string) => {
    const scope = scopeRef.current;
    const progress = Object.values(scope.downloads).find(item => item.downloadId === downloadId);
    if (!isCurrent(scope) || !progress || terminal(progress) || progress.phase === "cancelling") return;
    publish(scope, { ...scope.downloads, [progress.id]: { ...progress, phase: "cancelling", speed: 0, message: "正在取消…" } });
    window.ogk.cancelPackage(downloadId);
  };
  return { downloads, startDownload, cancelDownload };
}
