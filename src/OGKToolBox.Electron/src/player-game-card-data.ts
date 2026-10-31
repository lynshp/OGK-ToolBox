import type { PlayerScore } from "./player-save-models";
import type { RatingChart, RatingGroup } from "./player-rating";

const technicalGrades = ["D", "C", "B", "BB", "BBB", "A", "AA", "AAA", "S", "SS", "SSS", "SSS+"];
// Verified against the 1.50 TechnicalRankIDEnum table. A recorded rank is
// authoritative; absent ranks may use these actual game thresholds.
const technicalThresholds = [0, 500000, 700000, 750000, 800000, 850000, 900000, 940000, 970000, 990000, 1000000, 1007500];
export function gameTechnicalGrade(score: PlayerScore) {
  if (score.techScoreRank !== undefined) return technicalGrades[score.techScoreRank - 1] ?? "—";
  for (let index = technicalThresholds.length - 1; index >= 0; index--) if (score.techScore >= technicalThresholds[index]) return technicalGrades[index];
  return "—";
}
export const gameBattleRanks = ["—", "不可", "可", "良", "優", "秀", "極", "極＋", "極＋＋", "極３", "極４", "極５"];
export function gameCardData(entry: RatingChart, group: RatingGroup, rank: number) {
  const score = entry.score, battleRank = score.battleScoreRank;
  const chart = entry.music.charts?.find(chart => chart.difficulty === score.difficulty);
  return {
    title: entry.music.title, artist: entry.music.artist || "—", difficulty: score.difficulty,
    designer: chart?.creator?.trim() || "—",
    bpm: chart?.mainBpm !== undefined && Number.isFinite(chart.mainBpm) && chart.mainBpm > 0 ? Math.trunc(chart.mainBpm).toLocaleString("en-US") : undefined,
    constant: entry.constant.toFixed(1), rank, contribution: `+${(entry.rate1000 / group.limit / 1000).toFixed(5)}`,
    battle: score.battleScore === undefined ? undefined : score.battleScore.toLocaleString("en-US"),
    technical: score.techScore.toLocaleString("en-US"),
    overDamage: score.maxOverKill === undefined ? undefined : (score.maxOverKill / 100).toFixed(2),
    battleRank: battleRank === undefined ? "—" : gameBattleRanks[battleRank] ?? "—",
    battleImage: battleRank !== undefined && battleRank >= 2 && battleRank <= 11
      ? ["Usually", "Good", "Great", "Excellent", "Unbelievable"][Math.min(4, battleRank - 2)] : undefined,
    grade: gameTechnicalGrade(score), fullBell: score.fullBell,
    fullCombo: score.allBreak ? "AB" : score.fullCombo ? "FC" : undefined,
    platinum: group.id === "platinum" ? {
      score: score.platinumScore?.toLocaleString("en-US"),
      maximum: entry.music.rating?.charts.find(chart => chart.difficulty === score.difficulty)?.platinumMax?.toLocaleString("en-US"),
      stars: entry.stars,
      starPattern: score.platinumScoreStar !== undefined && score.platinumScoreStar >= 0 && score.platinumScoreStar <= 6 ? score.platinumScoreStar : entry.stars
    } : undefined
  };
}
export type GameCardData = ReturnType<typeof gameCardData>;
