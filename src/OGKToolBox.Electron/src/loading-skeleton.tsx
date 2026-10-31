import "./loading-skeleton.css";

type SkeletonKind = "music" | "packages" | "player" | "configuration";

/** Non-interactive placeholders: loading is not an empty result. */
export function LoadingSkeleton({ kind, label }: { kind: SkeletonKind; label: string }) {
  return <div className={`loading-skeleton loading-skeleton-${kind}`} role="status" aria-label={label} aria-busy="true">
    <span className="skeleton-status">{label}</span>
    <div className="skeleton-layout" aria-hidden="true">
      <div className="surface skeleton-list">
        <div className="skeleton-toolbar"><i className="skeleton-block skeleton-wide"/><i className="skeleton-block skeleton-short"/></div>
        {Array.from({ length: kind === "player" ? 4 : 6 }, (_, index) => <div className="skeleton-row" key={index}>
          <i className="skeleton-block skeleton-cover"/>
          <div className="skeleton-copy"><i className="skeleton-block skeleton-wide"/><i className="skeleton-block skeleton-short"/></div>
          <i className="skeleton-block skeleton-value"/>
        </div>)}
      </div>
      <div className="surface skeleton-inspector"><i className="skeleton-block skeleton-art"/><i className="skeleton-block skeleton-wide"/><i className="skeleton-block skeleton-short"/>
        {Array.from({ length: 3 }, (_, index) => <i className="skeleton-block skeleton-detail" key={index}/>)}
      </div>
    </div>
  </div>;
}
