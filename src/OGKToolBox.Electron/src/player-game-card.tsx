import { useLayoutEffect, useMemo, useRef } from "react";
import { BundleThumbnail } from "./bundle-thumbnail";
import { difficultyNames } from "./player-save-context";
import type { RatingChart, RatingGroup } from "./player-rating";
import { gameCardData } from "./player-game-card-data";
import { gameCardAssetUrl, paintGameCard, type GameCardAssets } from "./player-game-card-renderer";
import "./player-game-card.css";

export function PlayerGameCard({ entry, group, rank, root, assets, cover }: { entry: RatingChart; group: RatingGroup; rank: number; root: string; assets: GameCardAssets; cover?: string }) {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const data = useMemo(() => gameCardData(entry, group, rank), [entry, group, rank]);
  useLayoutEffect(() => {
    const element = host.current!, artwork = canvas.current!;
    const paint = () => { paintGameCard(artwork, assets, data); artwork.dataset.rendered = "true"; };
    const rect = element.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < window.innerHeight) paint();
    else { artwork.width = 1; artwork.height = 1; delete artwork.dataset.rendered; }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) { if (artwork.dataset.rendered !== "true") paint(); }
        else { artwork.width = 1; artwork.height = 1; delete artwork.dataset.rendered; }
      }
    }, { root: element.closest(".player-best-scroll"), rootMargin: "300px 0px" });
    observer.observe(element); return () => observer.disconnect();
  }, [assets, data]);
  return <div ref={host} className="player-game-card" title={data.title} data-difficulty={data.difficulty} data-constant={data.constant} data-full-combo={data.fullCombo ?? ""} data-technical-grade={data.grade} data-battle-rank={data.battleRank} data-platinum-pattern={data.platinum?.starPattern}>
    <div className="player-game-card-base" aria-hidden="true"><img src={gameCardAssetUrl(`UI_SLC_MusicSelect_DF_${["Basic", "Advanced", "Expert", "Master", "Lunatic"][data.difficulty]}`)} alt="" draggable={false}/></div>
    <BundleThumbnail className="player-game-card-jacket" bundlePath={entry.music.jacket?.bundlePath} alt="" fallback="♫" cache={{ gameRoot: root, kind: "music" }} initialSrc={cover}/>
    <canvas ref={canvas} className="player-game-card-overlay" width={1} height={1} aria-hidden="true"/>
    <div className="player-game-card-description">
      <b>{data.title}</b><span>{difficultyNames[data.difficulty]} 定数 {data.constant}，第 {rank} 名</span>
      <dl><div><dt>战斗分</dt><dd>{data.battle ?? "—"}</dd></div><div><dt>技术分</dt><dd>{data.technical}</dd></div>
        <div><dt>OVER DAMAGE</dt><dd>{data.overDamage === undefined ? "—" : `${data.overDamage}%`}</dd></div>
        <div><dt>战斗评级</dt><dd>{data.battleRank}</dd></div><div><dt>成绩评级</dt><dd>{data.grade}</dd></div>
        <div><dt>Rating 贡献</dt><dd>{data.contribution}</dd></div>
        <div><dt>BPM</dt><dd>{data.bpm ?? "—"}</dd></div><div><dt>谱面作者</dt><dd>{data.designer}</dd></div>
        {data.platinum && <><div><dt>白金分</dt><dd>{data.platinum.score ?? "—"} / {data.platinum.maximum ?? "—"}</dd></div><div><dt>白金星级</dt><dd>{data.platinum.stars ?? "—"}</dd></div></>}
      </dl>
      {data.fullBell && <span aria-label="Full Bell 已达成">FULL BELL</span>}
      {data.fullCombo && <span aria-label={data.fullCombo === "AB" ? "All Break 已达成" : "Full Combo 已达成"}>{data.fullCombo === "AB" ? "ALL BREAK" : "FULL COMBO"}</span>}
    </div>
  </div>;
}
