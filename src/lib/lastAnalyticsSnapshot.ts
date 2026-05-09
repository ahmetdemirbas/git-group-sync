import type { AnalyticsSummaryStats } from "./analyticsSummary";
import { computeContributorSummary } from "./analyticsSummary";
import type { ProviderKind } from "./settings";

const KEY = "ggs.analytics.lastSnapshot";

export type AnalyticsSnapshotRow = { actor: string; count: number };

export type { AnalyticsSummaryStats };

/** Persisted analytics result for reopen / JSON export parity */
export type AnalyticsSnapshotV1 = {
  schemaVersion: 1;
  savedAtIso: string;
  sinceDay: string;
  untilDay: string;
  provider: ProviderKind;
  groupPath: string;
  rows: AnalyticsSnapshotRow[];
  openedTotal: number;
  mergedTotal: number;
  reposSampled: number;
  reposTotal: number;
  summary?: AnalyticsSummaryStats;
};

export type AnalysisRunResult = {
  rows: AnalyticsSnapshotRow[];
  openedTotal: number;
  mergedTotal: number;
  reposSampled: number;
  reposTotal: number;
  summary: AnalyticsSummaryStats;
};

export function loadLastAnalyticsSnapshot(): AnalyticsSnapshotV1 | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as AnalyticsSnapshotV1;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.rows)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveLastAnalyticsSnapshot(s: AnalyticsSnapshotV1): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* quota */
  }
}

export function analyticsSnapshotToResult(s: AnalyticsSnapshotV1): AnalysisRunResult {
  return {
    rows: s.rows,
    openedTotal: s.openedTotal,
    mergedTotal: s.mergedTotal,
    reposSampled: s.reposSampled,
    reposTotal: s.reposTotal,
    summary: s.summary ?? computeContributorSummary(s.rows, s.reposTotal),
  };
}
