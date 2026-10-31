import type { ScanProgress } from "./bridge";

export function BootLoadingScreen({ progress, label, details, needsDirectory, error, onRetry, onQuickEnter }: {
  progress: number; label: string; details: ScanProgress | null; needsDirectory: boolean;
  error?: string; onRetry?(): void; onQuickEnter(): void;
}) {
  const firstIndexing = label === "正在扫描工具与资源" || label === "正在准备扫描" || details?.phase === "枚举资源";
  const percent = Math.round(Math.max(0, Math.min(100, details?.overallTotal ? details.overallPercent : progress)));
  const directoryTitle = label === "索引加载失败" ? "无法加载资源索引" : "选择游戏目录";
  const directoryDescription = label === "索引加载失败" ? "点击“重试加载”将重新扫描并建立资源清单。也可以重新选择游戏目录。" : "请选择 package 或包含它的上层文件夹，软件会自动查找游戏目录。";
  const phaseTitle = ({ "发现数据包": "发现数据包", "建立资源文件清单": "建立资源文件清单", "建立元数据清单": "建立元数据清单", "枚举资源": "读取资源文件", "读取元数据": "读取元数据", "更新索引": "写入本地索引", "完成": "索引加载完成" } as Record<string, string>)[details?.phase ?? label] ?? (details?.phase ?? label);
  const count = details?.overallTotal ? `已处理 ${details.overallCompleted.toLocaleString()} / ${details.overallTotal.toLocaleString()} 项` : details?.total ? `当前阶段 ${details.completed.toLocaleString()} / ${details.total.toLocaleString()} 项` : details?.phase?.includes("清单") ? `已发现 ${details.completed.toLocaleString()} 个文件` : "正在准备文件清单…";
  const determinate = Boolean(details?.overallTotal || details?.total);
  return <div className="boot-loading-screen" role="status" aria-live="polite"><div className="boot-loading-content">
    <strong>OGKToolBox</strong>
    {!needsDirectory && <>
      <div className="boot-loader-row"><div className="boot-loader-grid" aria-hidden="true">{"LOADING".split("").map((letter, index) => <div key={`${letter}-${index}`} className="boot-loader-cube" style={{ animationDelay: `${index * .2}s` }}><div className="boot-loader-face boot-loader-face-front">{letter}</div><div className="boot-loader-face boot-loader-face-back"/><div className="boot-loader-face boot-loader-face-right"/><div className="boot-loader-face boot-loader-face-left"/><div className="boot-loader-face boot-loader-face-top"/><div className="boot-loader-face boot-loader-face-bottom"/></div>)}</div><span className="boot-loading-percent" aria-label={`索引加载进度 ${percent}%`}>{determinate ? `${percent}%` : "…"}</span></div>
      <progress className="boot-progress" max={100} value={determinate ? percent : undefined} aria-label="索引加载进度"/>
      <div className="boot-progress-meta"><span>{count}</span><b>{phaseTitle}</b></div>
      {details?.currentItem && <code className="boot-current-file" title={details.currentItem}>当前文件：{details.currentItem}</code>}
    </>}
    <h1>{needsDirectory ? directoryTitle : phaseTitle}</h1>
    <p>{needsDirectory ? directoryDescription : firstIndexing ? "初次加载可能需要几分钟" : "正在读取资源与建立索引，完成后将自动进入主界面"}</p>
    {needsDirectory && error && <pre className="boot-error-details" role="alert">{error}</pre>}
    {needsDirectory && error && onRetry && <button type="button" className="boot-directory-action" onClick={onRetry}>重试加载</button>}
    {needsDirectory && <button type="button" className="boot-directory-action" onClick={() => window.dispatchEvent(new Event("ogk:choose-game-directory"))}>选择游戏目录</button>}
    <div className="boot-quick-entry"><button type="button" onClick={onQuickEnter}>快速进入</button><small>资源将在后台继续加载，优先准备 SegaTools 与 Mod 配置</small></div>
  </div></div>;
}
