/** Derived metrics from contributor rows only (API-agnostic). */
export type AnalyticsSummaryStats = {
  commitsTotal: number;
  contributorCount: number;
  meanCommitsPerContributor: number;
  medianCommitsPerContributor: number;
  top1SharePercent: number;
  top5SharePercent: number;
  top10SharePercent: number;
  /** Rough density: commits / repo count across the scanned group/org. */
  estimatedCommitsPerRepo: number | null;
};

export function computeContributorSummary(
  rows: readonly { actor: string; count: number }[],
  reposTotal: number,
): AnalyticsSummaryStats {
  const sorted = [...rows].sort((a, b) => b.count - a.count);
  const commitsTotal = sorted.reduce((acc, x) => acc + x.count, 0);
  const n = sorted.length;
  const mean = n ? commitsTotal / n : 0;

  let medianCommitsPerContributor = 0;
  if (n > 0) {
    const asc = sorted.map((r) => r.count).sort((a, b) => a - b);
    const mid = Math.floor(asc.length / 2);
    medianCommitsPerContributor =
      asc.length % 2 === 1 ? asc[mid]! : (asc[mid - 1]! + asc[mid]!) / 2;
  }

  function cumulativeShare(upToInclusive: number): number {
    if (commitsTotal <= 0 || sorted.length === 0) {
      return 0;
    }
    let s = 0;
    const k = Math.min(upToInclusive, sorted.length);
    for (let i = 0; i < k; i++) {
      s += sorted[i]!.count;
    }
    return (s / commitsTotal) * 100;
  }

  const top1 = cumulativeShare(1);
  const top5 = cumulativeShare(5);
  const top10 = cumulativeShare(10);

  return {
    commitsTotal,
    contributorCount: n,
    meanCommitsPerContributor: mean,
    medianCommitsPerContributor,
    top1SharePercent: top1,
    top5SharePercent: top5,
    top10SharePercent: top10,
    estimatedCommitsPerRepo:
      reposTotal > 0 ? commitsTotal / reposTotal : null,
  };
}
