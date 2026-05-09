import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import pLimit from "p-limit";

import { useGroupProvider } from "../../hooks/useGroupProvider";
import { readStoredAnalyticsMainTab, writeStoredAnalyticsMainTab } from "../../lib/analyticsMainTab";
import {
  analyticsSnapshotToResult,
  loadLastAnalyticsSnapshot,
  saveLastAnalyticsSnapshot,
  type AnalysisRunResult,
  type AnalyticsSnapshotV1,
} from "../../lib/lastAnalyticsSnapshot";
import {
  loadAnalyticsNotifyHidden,
  persistAnalyticsNotifyHidden,
} from "../../lib/notifyPreference";
import {
  requestDesktopNotificationPermission,
  trySendDesktopNotification,
} from "../../lib/desktopNotify";
import { computeContributorSummary } from "../../lib/analyticsSummary";
import { loadUiSettings } from "../../lib/settings";
import type { GroupMemberInfo, RemoteRepoDescriptor } from "../../providers/types";

import { AnalyticsGuidePanel } from "./AnalyticsGuidePanel";
import { MemberPickSection } from "./MemberPickSection";

type AnalyzeVars = {
  sinceDay: string;
  untilDay: string;
  manualRaw: string;
  selectedMemberIds: string[];
  memberSnapshot: GroupMemberInfo[];
};

type RunAnalyzeInput = AnalyzeVars & { abortSignal: AbortSignal };

function isAbortError(e: unknown): boolean {
  return e instanceof DOMException && e.name === "AbortError";
}

function parseUserFilter(raw: string): Set<string> | null {
  const parts = raw
    .split(/[\s,;]+/g)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return null;
  }
  return new Set(parts.map((p) => p.toLowerCase()));
}

function composeActorFilter(vars: AnalyzeVars): Set<string> | null {
  const out = new Set<string>();
  for (const id of vars.selectedMemberIds) {
    const m = vars.memberSnapshot.find((x) => x.stableId === id);
    if (m) {
      for (const k of m.matchKeys) {
        out.add(k.toLowerCase());
      }
    }
  }
  const manual = parseUserFilter(vars.manualRaw);
  if (manual) {
    manual.forEach((k) => out.add(k.toLowerCase()));
  }
  if (out.size === 0) {
    return null;
  }
  return out;
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseDay(s: string): Date {
  const [y, m, d] = s.split("-").map((x) => Number.parseInt(x, 10));
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function startOfDayIso(day: string): string {
  const d = parseDay(day);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function endOfDayIso(day: string): string {
  const d = parseDay(day);
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

function daysAgo(n: number): string {
  return isoDay(new Date(Date.now() - n * 86_400_000));
}

function exportContributorsCsv(rows: { actor: string; count: number }[]) {
  const header = "actor,commits\n";
  const body = rows
    .map((r) => `"${r.actor.replace(/"/g, '""')}",${r.count}`)
    .join("\n");
  const blob = new Blob([header + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `git-group-sync-analytics-${isoDay(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportAnalyticsJson(snapshot: AnalyticsSnapshotV1) {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `git-group-sync-analytics-${isoDay(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function snapshotFromRun(vars: AnalyzeVars, result: AnalysisRunResult): AnalyticsSnapshotV1 {
  const snap = loadUiSettings();
  return {
    schemaVersion: 1,
    savedAtIso: new Date().toISOString(),
    sinceDay: vars.sinceDay,
    untilDay: vars.untilDay,
    provider: snap.provider,
    groupPath: snap.groupPath.trim(),
    rows: result.rows.map((r) => ({ ...r })),
    openedTotal: result.openedTotal,
    mergedTotal: result.mergedTotal,
    reposSampled: result.reposSampled,
    reposTotal: result.reposTotal,
    summary: result.summary,
  };
}

type MainTab = "analyze" | "guide";

export function AnalyticsPage() {
  const { t, i18n } = useTranslation();
  const settings = loadUiSettings();
  const gp = useGroupProvider();

  const [mainTab, setMainTabState] = useState<MainTab>(() => readStoredAnalyticsMainTab());

  function setMainTab(next: MainTab) {
    setMainTabState(next);
    writeStoredAnalyticsMainTab(next);
  }
  const [sinceDay, setSinceDay] = useState<string>(() => daysAgo(30));
  const [untilDay, setUntilDay] = useState<string>(() => isoDay(new Date()));
  const [usersRaw, setUsersRaw] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(() => new Set());
  const [tableSearch, setTableSearch] = useState("");

  const analysisAbortRef = useRef<AbortController | null>(null);
  const lastExportSnapshotRef = useRef<AnalyticsSnapshotV1 | null>(
    loadLastAnalyticsSnapshot(),
  );

  const [cachedResult, setCachedResult] = useState<AnalysisRunResult | null>(() => {
    const snap = loadLastAnalyticsSnapshot();
    return snap ? analyticsSnapshotToResult(snap) : null;
  });
  const [scanProgress, setScanProgress] = useState<
    | null
    | {
        phase: "listing_repos" | "commits" | "prs";
        current: number;
        total: number;
        caption: string;
      }
  >(null);
  const [notifyWhenHidden, setNotifyWhenHidden] = useState(() =>
    loadAnalyticsNotifyHidden(),
  );
  const [toast, setToast] = useState<string | null>(null);
  const [jsonExportable, setJsonExportable] = useState(
    () => loadLastAnalyticsSnapshot() !== null,
  );
  const [tableSort, setTableSort] = useState<
    | { key: "commits"; dir: "asc" | "desc" }
    | { key: "actor"; dir: "asc" | "desc" }
  >({ key: "commits", dir: "desc" });
  const lastAnalyzeRangeRef = useRef<{ sinceDay: string; untilDay: string } | null>(
    (() => {
      const s = loadLastAnalyticsSnapshot();
      return s ? { sinceDay: s.sinceDay, untilDay: s.untilDay } : null;
    })(),
  );

  const pctFmt = useMemo(
    () => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }),
    [i18n.language],
  );
  const nfInt = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);
  const nfDec = useMemo(
    () => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }),
    [i18n.language],
  );

  const dateOrderInvalid =
    parseDay(sinceDay).getTime() > parseDay(untilDay).getTime();

  const readyToAnalyze =
    Boolean(settings.groupPath.trim()) &&
    Boolean(gp.data) &&
    !gp.isLoading &&
    !dateOrderInvalid;

  const membersQuery = useQuery({
    queryKey: [
      "groupMembers",
      settings.provider,
      settings.groupPath,
      gp.data?.kind,
    ],
    queryFn: async () =>
      gp.data!.listGroupMembers(settings.groupPath.trim()),
    enabled: Boolean(gp.data && settings.groupPath.trim()),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const members = membersQuery.data ?? [];

  const filteredPickMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) {
      return members;
    }
    return members.filter((m) => {
      const lab = m.label.toLowerCase();
      const sub = (m.subtitle ?? "").toLowerCase();
      return (
        lab.includes(q) ||
        sub.includes(q) ||
        m.matchKeys.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [members, memberSearch]);

  function toggleMemberId(id: string) {
    setSelectedMemberIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function selectAllFilteredPick() {
    setSelectedMemberIds((prev) => {
      const next = new Set(prev);
      for (const m of filteredPickMembers) {
        next.add(m.stableId);
      }
      return next;
    });
  }

  function clearMemberSelection() {
    setSelectedMemberIds(new Set());
  }

  const analysis = useMutation<
    AnalysisRunResult,
    unknown,
    RunAnalyzeInput,
    unknown
  >({
    mutationFn: async (vars: RunAnalyzeInput) => {
      const { abortSignal, ...analyzeCore } = vars;
      const snapshot = loadUiSettings();
      const commitConc = Math.max(1, Math.min(24, snapshot.apiRepoConcurrency));
      const mrConc = Math.max(2, Math.min(12, Math.ceil(commitConc * 0.65)));
      const cli = gp.data ?? null;
      const gPath = snapshot.groupPath.trim();
      if (!cli || !gPath) {
        throw new Error(t("app.analytics_need_settings"));
      }
      if (
        parseDay(vars.sinceDay).getTime() > parseDay(vars.untilDay).getTime()
      ) {
        throw new Error(t("app.analytics_date_order_error"));
      }

      const actorFilter = composeActorFilter(analyzeCore);
      const sinceIso = startOfDayIso(vars.sinceDay);
      const untilIso = endOfDayIso(vars.untilDay);

      setScanProgress({
        phase: "listing_repos",
        current: 0,
        total: 1,
        caption: "",
      });

      const repos: RemoteRepoDescriptor[] = await cli.listRepos(gPath);
      if (abortSignal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const totalRepos = repos.length;
      setScanProgress({
        phase: "commits",
        current: 0,
        total: totalRepos,
        caption: "",
      });

      const commitMap = await cli.aggregateCommits(
        repos,
        sinceIso,
        untilIso,
        commitConc,
        {
          signal: abortSignal,
          onRepoComplete: ({ done, total, lastPath }) => {
            setScanProgress({
              phase: "commits",
              current: done,
              total,
              caption: lastPath,
            });
          },
        },
      );

      if (abortSignal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const rows = [...commitMap.entries()]
        .map(([actor, count]) => ({ actor, count }))
        .filter((r) => {
          if (!actorFilter) {
            return true;
          }
          const key = r.actor.trim().toLowerCase();
          return actorFilter.has(key);
        })
        .sort((a, b) => b.count - a.count);

      const sample = repos.slice(0, 24);
      const sampleTotal = sample.length;
      let prDone = 0;

      setScanProgress({
        phase: "prs",
        current: 0,
        total: sampleTotal,
        caption: "",
      });

      const lim = pLimit(mrConc);
      const mrParts = await Promise.all(
        sample.map((repo) =>
          lim(async () => {
            if (abortSignal.aborted) {
              return { opened: 0, merged: 0 };
            }
            try {
              return cli.mrPrStatsSample(
                repo,
                parseDay(vars.sinceDay),
                parseDay(vars.untilDay),
              );
            } catch {
              return { opened: 0, merged: 0 };
            } finally {
              prDone += 1;
              setScanProgress({
                phase: "prs",
                current: prDone,
                total: sampleTotal,
                caption: repo.fullPath,
              });
            }
          }),
        ),
      );

      let openedTotal = 0;
      let mergedTotal = 0;
      for (const mp of mrParts) {
        openedTotal += mp.opened;
        mergedTotal += mp.merged;
      }

      const summary = computeContributorSummary(rows, repos.length);

      return {
        rows,
        openedTotal,
        mergedTotal,
        reposSampled: sample.length,
        reposTotal: repos.length,
        summary,
      };
    },
    onMutate() {
      setToast(null);
    },
    onSuccess(data, vars) {
      lastAnalyzeRangeRef.current = { sinceDay: vars.sinceDay, untilDay: vars.untilDay };
      const core: AnalyzeVars = {
        sinceDay: vars.sinceDay,
        untilDay: vars.untilDay,
        manualRaw: vars.manualRaw,
        selectedMemberIds: vars.selectedMemberIds,
        memberSnapshot: vars.memberSnapshot,
      };
      const snap = snapshotFromRun(core, data);
      saveLastAnalyticsSnapshot(snap);
      lastExportSnapshotRef.current = snap;
      setJsonExportable(true);
      setCachedResult(data);
      setToast(t("app.analytics_toast_complete"));
      window.setTimeout(() => setToast(null), 5200);

      void (async () => {
        if (
          !loadAnalyticsNotifyHidden() ||
          typeof document === "undefined" ||
          !document.hidden
        ) {
          return;
        }
        await trySendDesktopNotification({
          title: t("app.analytics_notification_title"),
          body: t("app.analytics_notification_body", {
            commits: String(data.summary.commitsTotal),
          }),
        });
      })();
    },
    onError(err) {
      if (isAbortError(err)) {
        setToast(t("app.analytics_toast_cancelled"));
        window.setTimeout(() => setToast(null), 4000);
        return;
      }
      setToast(
        err instanceof Error ? err.message : t("app.analytics_error_title"),
      );
      window.setTimeout(() => setToast(null), 6500);
    },
    onSettled() {
      analysisAbortRef.current = null;
      setScanProgress(null);
    },
  });

  const displayData = analysis.isPending
    ? undefined
    : (analysis.data ?? cachedResult ?? undefined);

  const data = displayData;

  function cancelAnalysis() {
    analysisAbortRef.current?.abort();
  }

  async function toggleNotifyHidden(next: boolean) {
    if (next) {
      await requestDesktopNotificationPermission();
    }
    persistAnalyticsNotifyHidden(next);
    setNotifyWhenHidden(next);
  }

  const filteredRows = useMemo(() => {
    if (!data) {
      return [];
    }
    const q = tableSearch.trim().toLowerCase();
    if (!q) {
      return data.rows;
    }
    return data.rows.filter((r) => r.actor.toLowerCase().includes(q));
  }, [data, tableSearch]);

  const visibleSummary = useMemo(
    () => (data ? computeContributorSummary(filteredRows, data.reposTotal) : null),
    [data, filteredRows],
  );

  const sortedFilteredRows = useMemo(() => {
    const rows = [...filteredRows];
    if (tableSort.key === "commits") {
      rows.sort((a, b) =>
        tableSort.dir === "desc" ? b.count - a.count : a.count - b.count,
      );
      return rows;
    }
    rows.sort((a, b) =>
      tableSort.dir === "desc"
        ? b.actor.localeCompare(a.actor, undefined, { sensitivity: "base" })
        : a.actor.localeCompare(b.actor, undefined, { sensitivity: "base" }),
    );
    return rows;
  }, [filteredRows, tableSort]);

  const totalCommits = useMemo(
    () => filteredRows.reduce((a, x) => a + x.count, 0),
    [filteredRows],
  );

  const maxCount = useMemo(
    () => Math.max(1, ...filteredRows.map((r) => r.count)),
    [filteredRows],
  );

  const topBars = useMemo(() => {
    return [...filteredRows]
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
  }, [filteredRows]);

  const concentrationSegs = useMemo(() => {
    if (!visibleSummary || visibleSummary.commitsTotal <= 0) {
      return null;
    }
    const s = visibleSummary;
    return {
      seg1: Math.max(0, s.top1SharePercent),
      seg2: Math.max(0, s.top5SharePercent - s.top1SharePercent),
      seg3: Math.max(0, s.top10SharePercent - s.top5SharePercent),
      seg4: Math.max(0, 100 - s.top10SharePercent),
    };
  }, [visibleSummary]);

  function toggleTableSortCommits() {
    setTableSort((prev) =>
      prev.key !== "commits"
        ? { key: "commits", dir: "desc" }
        : { key: "commits", dir: prev.dir === "desc" ? "asc" : "desc" },
    );
  }

  function toggleTableSortActor() {
    setTableSort((prev) =>
      prev.key !== "actor"
        ? { key: "actor", dir: "asc" }
        : { key: "actor", dir: prev.dir === "asc" ? "desc" : "asc" },
    );
  }

  async function copySummaryMarkdown() {
    if (!visibleSummary || !data) {
      return;
    }
    const rng = lastAnalyzeRangeRef.current;
    const period =
      rng && rng.sinceDay && rng.untilDay
        ? `${rng.sinceDay} … ${rng.untilDay}`
        : `…`;
    const grp = `${settings.provider} · ${settings.groupPath.trim() || "—"}`;
    const mrNote =
      data.openedTotal > 0
        ? pctFmt.format((data.mergedTotal / data.openedTotal) * 100)
        : "—";

    const lines: string[] = [
      `## Git Group Sync — ${t("app.nav_analytics")}`,
      "",
      `**${t("app.analytics_clipboard_period")}:** ${period}`,
      `**${t("app.analytics_clipboard_scope")}:** ${grp}`,
      "",
      `- ${t("app.analytics_total_commits")}: ${nfInt.format(visibleSummary.commitsTotal)}`,
      `- ${t("app.analytics_unique_contributors")}: ${nfInt.format(
        visibleSummary.contributorCount,
      )}`,
      `- ${t("app.analytics_stat_mean_short")}: ${nfDec.format(
        visibleSummary.meanCommitsPerContributor,
      )}`,
      `- ${t("app.analytics_stat_median_short")}: ${nfDec.format(
        visibleSummary.medianCommitsPerContributor,
      )}`,
      `- ${t("app.analytics_share_top_n", { n: "1" })}: ${pctFmt.format(
        visibleSummary.top1SharePercent,
      )}%`,
      `- ${t("app.analytics_share_top_n", { n: "5" })}: ${pctFmt.format(
        visibleSummary.top5SharePercent,
      )}%`,
      `- ${t("app.analytics_share_top_n", { n: "10" })}: ${pctFmt.format(
        visibleSummary.top10SharePercent,
      )}%`,
    ];

    if (visibleSummary.estimatedCommitsPerRepo != null) {
      lines.push(
        `- ${t("app.analytics_est_commits_per_repo")}: ${nfDec.format(
          visibleSummary.estimatedCommitsPerRepo,
        )}`,
      );
    }

    lines.push(
      "",
      `${t("app.analytics_pr_activity")}: ${t("app.analytics_clipboard_pr_sample", {
        sampled: String(data.reposSampled),
        total: String(data.reposTotal),
      })}`,
      `- ${t("app.analytics_pr_opened")}: ${nfInt.format(data.openedTotal)}`,
      `- ${t("app.analytics_pr_merged")}: ${nfInt.format(data.mergedTotal)}`,
      `- ${t("app.analytics_pr_merge_rate_short")}: ${mrNote === "—" ? "—" : `${mrNote}%`}`,
      "",
      ...sortedFilteredRows
        .slice(0, 15)
        .map((r, i) => `${i + 1}. \`${r.actor}\`: ${nfInt.format(r.count)}`),
    );

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setToast(t("app.analytics_summary_copied"));
      window.setTimeout(() => setToast(null), 3400);
    } catch {
      setToast(t("app.analytics_summary_copy_failed"));
      window.setTimeout(() => setToast(null), 4600);
    }
  }

  function applyPreset(days: number) {
    setSinceDay(daysAgo(days));
    setUntilDay(isoDay(new Date()));
  }

  function runAnalysis() {
    analysisAbortRef.current?.abort();
    analysis.reset();
    const ac = new AbortController();
    analysisAbortRef.current = ac;
    analysis.mutate({
      sinceDay,
      untilDay,
      manualRaw: usersRaw,
      selectedMemberIds: [...selectedMemberIds],
      memberSnapshot: [...members],
      abortSignal: ac.signal,
    });
  }

  function exportStoredSnapshotJson() {
    const s = lastExportSnapshotRef.current;
    if (!s) {
      return;
    }
    exportAnalyticsJson(s);
  }

  return (
    <div className="analytics-page">
      <header className="analytics-header">
        <div>
          <h1 className="page-title">{t("app.nav_analytics")}</h1>
          <p className="analytics-subtitle">{t("app.analytics_subtitle")}</p>
        </div>
        <p className="analytics-rate-hint">{t("app.analytics_rate_limit_note")}</p>
      </header>

      <div className="analytics-main-tabs" role="tablist" aria-label={t("app.analytics_tab_list_label")}>
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === "analyze"}
          className={`analytics-tab-trigger ${mainTab === "analyze" ? "active" : ""}`}
          onClick={() => setMainTab("analyze")}
        >
          {t("app.analytics_tab_analyze")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === "guide"}
          className={`analytics-tab-trigger ${mainTab === "guide" ? "active" : ""}`}
          onClick={() => setMainTab("guide")}
        >
          {t("app.analytics_tab_guide")}
        </button>
      </div>

      {mainTab === "guide" ? (
        <AnalyticsGuidePanel />
      ) : (
        <>
          <section className="panel analytics-card">
            <div className="analytics-section-title">
              <span className="analytics-section-icon" aria-hidden>
                ◇
              </span>
              {t("app.analytics_filters_title")}
            </div>
            <p className="analytics-filter-hint">{t("app.analytics_filter_hint_v2")}</p>

            <div className="preset-chips" role="group" aria-label={t("app.analytics_presets_group")}>
              <span className="preset-label">{t("app.analytics_quick_range")}</span>
              <button type="button" className="chip" onClick={() => applyPreset(7)}>
                {t("app.analytics_preset_7d")}
              </button>
              <button type="button" className="chip" onClick={() => applyPreset(30)}>
                {t("app.analytics_preset_30d")}
              </button>
              <button type="button" className="chip" onClick={() => applyPreset(90)}>
                {t("app.analytics_preset_90d")}
              </button>
              <button type="button" className="chip" onClick={() => applyPreset(180)}>
                {t("app.analytics_preset_180d")}
              </button>
              <button type="button" className="chip" onClick={() => applyPreset(365)}>
                {t("app.analytics_preset_365d")}
              </button>
            </div>

            <div className="form-row analytics-date-row">
              <label className="field">
                {t("app.from")}
                <input
                  type="date"
                  value={sinceDay}
                  onChange={(e) => setSinceDay(e.target.value)}
                  disabled={analysis.isPending}
                />
              </label>
              <label className="field">
                {t("app.to")}
                <input
                  type="date"
                  value={untilDay}
                  onChange={(e) => setUntilDay(e.target.value)}
                  disabled={analysis.isPending}
                />
              </label>
            </div>

            {dateOrderInvalid ? (
              <div className="analytics-inline-error" role="alert">
                {t("app.analytics_date_order_error")}
              </div>
            ) : null}

            <div className="analytics-members-block">
              <div className="analytics-section-title sub">
                {t("app.analytics_members_title")}
              </div>
              <MemberPickSection
                members={members}
                isLoading={membersQuery.isLoading}
                fetchError={membersQuery.error as Error | null}
                reload={() => void membersQuery.refetch()}
                searchQuery={memberSearch}
                onSearchQuery={setMemberSearch}
                selectedIds={selectedMemberIds}
                toggleId={toggleMemberId}
                selectAllFiltered={selectAllFilteredPick}
                clearSelection={clearMemberSelection}
              />
            </div>

            <details className="analytics-manual-extra">
              <summary>{t("app.analytics_manual_extra_summary")}</summary>
              <p className="analytics-manual-extra-hint">{t("app.analytics_manual_extra_hint")}</p>
              <label className="field analytics-field-full">
                {t("app.analytics_manual_extra_label")}
                <textarea
                  rows={2}
                  value={usersRaw}
                  placeholder={t("app.analytics_user_placeholder")}
                  onChange={(e) => setUsersRaw(e.target.value)}
                  disabled={analysis.isPending}
                />
              </label>
            </details>

            <div className="analytics-actions analytics-actions-spread">
              <div className="analytics-actions-primary">
                <button
                  type="button"
                  className="primary analytics-run-btn"
                  disabled={analysis.isPending || gp.isLoading || !readyToAnalyze}
                  onClick={runAnalysis}
                >
                  {analysis.isPending ? (
                    <span className="analytics-btn-loading">
                      <span className="spinner-dot" aria-hidden />
                      {t("app.analytics_analyzing")}
                    </span>
                  ) : (
                    t("app.analyze")
                  )}
                </button>
                {analysis.isPending ? (
                  <button type="button" className="analytics-cancel-btn" onClick={cancelAnalysis}>
                    {t("app.analytics_cancel")}
                  </button>
                ) : null}
              </div>
              <label className="analytics-notify-opt">
                <input
                  type="checkbox"
                  checked={notifyWhenHidden}
                  onChange={(e) => void toggleNotifyHidden(e.target.checked)}
                />
                <span>{t("app.analytics_notify_hidden")}</span>
              </label>
              {!gp.isLoading && (!settings.groupPath.trim() || !gp.data) ? (
                <p className="analytics-setup-nudge">{t("app.analytics_need_settings_hint")}</p>
              ) : null}
            </div>
          </section>

          {analysis.isPending && scanProgress ? (
            <div className="analytics-progress-panel panel analytics-card" aria-busy="true">
              <div className="analytics-section-title">{t("app.analytics_progress_heading")}</div>
              <p className="analytics-progress-phase">
                {scanProgress.phase === "listing_repos"
                  ? t("app.analytics_progress_phase_listing")
                  : scanProgress.phase === "commits"
                    ? t("app.analytics_progress_phase_commits")
                    : t("app.analytics_progress_phase_prs")}
              </p>
              <p className="analytics-progress-counts">
                {t("app.analytics_progress_counts", {
                  current: scanProgress.current,
                  total: Math.max(scanProgress.total, 1),
                })}
              </p>
              <div className="analytics-progress-bar-wrap" role="progressbar" aria-valuemin={0} aria-valuemax={scanProgress.total} aria-valuenow={scanProgress.current}>
                <div
                  className="analytics-progress-bar-fill"
                  style={{
                    width: `${Math.min(100, (scanProgress.current / Math.max(scanProgress.total, 1)) * 100)}%`,
                  }}
                />
              </div>
              {scanProgress.caption ? (
                <p className="analytics-progress-caption" title={scanProgress.caption}>
                  {scanProgress.caption}
                </p>
              ) : null}
            </div>
          ) : null}

          {analysis.isError && !isAbortError(analysis.error) ? (
            <div className="analytics-error" role="alert">
              <strong>{t("app.analytics_error_title")}</strong>
              <p>
                {analysis.error instanceof Error
                  ? analysis.error.message
                  : String(analysis.error)}
              </p>
            </div>
          ) : null}

          {!analysis.isPending && !data ? (
            <div className="empty-state-analytics panel">
              <div className="empty-state-visual" aria-hidden>
                📊
              </div>
              <h2 className="empty-state-title">{t("app.analytics_empty_title")}</h2>
              <p className="empty-state-desc">{t("app.analytics_empty_desc")}</p>
            </div>
          ) : null}

          {data && !analysis.isPending ? (
            <>
              <section className="analytics-stat-grid analytics-stat-grid--dense">
                <article className="stat-card stat-card--accent">
                  <div className="stat-label">{t("app.analytics_total_commits")}</div>
                  <div className="stat-value">{nfInt.format(totalCommits)}</div>
                  <div className="stat-foot">
                    {tableSearch.trim()
                      ? t("app.analytics_scope_table_search")
                      : t("app.analytics_in_range")}
                  </div>
                </article>
                <article className="stat-card">
                  <div className="stat-label">{t("app.analytics_unique_contributors")}</div>
                  <div className="stat-value">{nfInt.format(filteredRows.length)}</div>
                  <div className="stat-foot">
                    {tableSearch.trim()
                      ? t("app.analytics_scope_table_search")
                      : t("app.analytics_commit_match_scope")}
                  </div>
                </article>
                <article className="stat-card">
                  <div className="stat-label">{t("app.analytics_pr_activity")}</div>
                  <div className="stat-value stat-value--split">
                    <span title={t("app.analytics_pr_opened")}>+{data.openedTotal}</span>
                    <span className="stat-sep">/</span>
                    <span title={t("app.analytics_pr_merged")}>✓{data.mergedTotal}</span>
                  </div>
                  <div className="stat-foot">
                    {t("app.analytics_pr_sample_note", {
                      sampled: data.reposSampled,
                      total: data.reposTotal,
                    })}
                  </div>
                  {data.openedTotal > 0 ? (
                    <div className="stat-foot stat-foot--muted">
                      {t("app.analytics_pr_merge_rate_label", {
                        pct: pctFmt.format((data.mergedTotal / data.openedTotal) * 100),
                      })}
                    </div>
                  ) : null}
                </article>
              </section>

              {visibleSummary ? (
                <section className="analytics-stat-grid analytics-stat-grid--dense">
                  <article className="stat-card">
                    <div className="stat-label">{t("app.analytics_stat_mean")}</div>
                    <div className="stat-value stat-value--sm">
                      {nfDec.format(visibleSummary.meanCommitsPerContributor)}
                    </div>
                    <div className="stat-foot">{t("app.analytics_stat_mean_hint")}</div>
                  </article>
                  <article className="stat-card">
                    <div className="stat-label">{t("app.analytics_stat_median")}</div>
                    <div className="stat-value stat-value--sm">
                      {nfDec.format(visibleSummary.medianCommitsPerContributor)}
                    </div>
                    <div className="stat-foot">{t("app.analytics_stat_median_hint")}</div>
                  </article>
                  <article className="stat-card">
                    <div className="stat-label">{t("app.analytics_est_commits_per_repo")}</div>
                    <div className="stat-value stat-value--sm">
                      {visibleSummary.estimatedCommitsPerRepo != null
                        ? nfDec.format(visibleSummary.estimatedCommitsPerRepo)
                        : "—"}
                    </div>
                    <div className="stat-foot">{t("app.analytics_est_commits_hint")}</div>
                  </article>
                </section>
              ) : null}

              {concentrationSegs ? (
                <section
                  className="panel analytics-card analytics-concentration"
                  aria-label={t("app.analytics_concentration_title")}
                >
                  <div className="analytics-section-title">
                    {t("app.analytics_concentration_title")}
                  </div>
                  <p className="analytics-chart-hint">{t("app.analytics_concentration_hint")}</p>
                  <div className="analytics-conc-track" role="img">
                    <div
                      className="analytics-conc-seg analytics-conc-seg--1"
                      style={{ width: `${concentrationSegs.seg1}%` }}
                      title={t("app.analytics_conc_legend_1")}
                    />
                    <div
                      className="analytics-conc-seg analytics-conc-seg--2"
                      style={{ width: `${concentrationSegs.seg2}%` }}
                      title={t("app.analytics_conc_legend_2")}
                    />
                    <div
                      className="analytics-conc-seg analytics-conc-seg--3"
                      style={{ width: `${concentrationSegs.seg3}%` }}
                      title={t("app.analytics_conc_legend_3")}
                    />
                    <div
                      className="analytics-conc-seg analytics-conc-seg--4"
                      style={{ width: `${concentrationSegs.seg4}%` }}
                      title={t("app.analytics_conc_legend_4")}
                    />
                  </div>
                  <ul className="analytics-conc-legend">
                    <li>
                      <span className="analytics-conc-swatch analytics-conc-swatch--1" aria-hidden />
                      <span>{t("app.analytics_conc_legend_1")}</span>
                      <span className="analytics-conc-pct">{pctFmt.format(concentrationSegs.seg1)}%</span>
                    </li>
                    <li>
                      <span className="analytics-conc-swatch analytics-conc-swatch--2" aria-hidden />
                      <span>{t("app.analytics_conc_legend_2")}</span>
                      <span className="analytics-conc-pct">{pctFmt.format(concentrationSegs.seg2)}%</span>
                    </li>
                    <li>
                      <span className="analytics-conc-swatch analytics-conc-swatch--3" aria-hidden />
                      <span>{t("app.analytics_conc_legend_3")}</span>
                      <span className="analytics-conc-pct">{pctFmt.format(concentrationSegs.seg3)}%</span>
                    </li>
                    <li>
                      <span className="analytics-conc-swatch analytics-conc-swatch--4" aria-hidden />
                      <span>{t("app.analytics_conc_legend_4")}</span>
                      <span className="analytics-conc-pct">{pctFmt.format(concentrationSegs.seg4)}%</span>
                    </li>
                  </ul>
                </section>
              ) : null}

              <section className="panel analytics-card">
                <div className="analytics-section-title">
                  {t("app.analytics_top_contributors")}
                </div>
                <p className="analytics-chart-hint">{t("app.analytics_chart_hint")}</p>
                <div
                  className="analytics-bars"
                  role="img"
                  aria-label={t("app.analytics_top_contributors")}
                >
                  {topBars.length === 0 ? (
                    <p className="analytics-muted">{t("app.analytics_no_rows_filtered")}</p>
                  ) : (
                    topBars.map((row) => (
                      <div key={row.actor} className="bar-track">
                        <div className="bar-label" title={row.actor}>
                          {row.actor}
                        </div>
                        <div className="bar-wrap">
                          <div
                            className="bar-fill"
                            style={{ width: `${(row.count / maxCount) * 100}%` }}
                          />
                        </div>
                        <div className="bar-count">{nfInt.format(row.count)}</div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="panel analytics-card">
                <div className="analytics-table-head">
                  <div className="analytics-section-title">{t("app.analytics_table_title")}</div>
                  <div className="analytics-table-toolbar">
                    <label className="analytics-search-wrap">
                      <span className="sr-only">{t("app.analytics_search_actors")}</span>
                      <input
                        type="search"
                        className="analytics-search-input"
                        value={tableSearch}
                        placeholder={t("app.analytics_search_placeholder")}
                        onChange={(e) => setTableSearch(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="analytics-export-btn"
                      disabled={filteredRows.length === 0}
                      onClick={() => exportContributorsCsv(sortedFilteredRows)}
                    >
                      {t("app.analytics_export_csv")}
                    </button>
                    <button
                      type="button"
                      className="analytics-export-btn"
                      disabled={filteredRows.length === 0 || !visibleSummary}
                      onClick={() => void copySummaryMarkdown()}
                    >
                      {t("app.analytics_copy_summary")}
                    </button>
                    <button
                      type="button"
                      className="analytics-export-btn"
                      disabled={!jsonExportable}
                      onClick={exportStoredSnapshotJson}
                    >
                      {t("app.analytics_export_json")}
                    </button>
                  </div>
                </div>
                <p className="analytics-table-meta compact">{t("app.analytics_table_sort_hint")}</p>
                <p className="analytics-table-meta">
                  {t("app.analytics_showing_rows", {
                    shown: filteredRows.length,
                    total: data.rows.length,
                  })}
                </p>
                <div className="analytics-table-scroll">
                  <table className="data analytics-table">
                    <thead>
                      <tr>
                        <th scope="col" className="analytics-th-rank">
                          {t("app.analytics_th_rank")}
                        </th>
                        <th
                          scope="col"
                          className="analytics-th-sortable analytics-th-actor"
                          aria-sort={
                            tableSort.key === "actor"
                              ? tableSort.dir === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                        >
                          <button
                            type="button"
                            className="analytics-th-sort-btn"
                            onClick={() => toggleTableSortActor()}
                          >
                            {t("app.analytics_col_actor")}
                            {tableSort.key === "actor" ? (
                              <span className="analytics-sort-indicator" aria-hidden>
                                {tableSort.dir === "asc" ? " ↑" : " ↓"}
                              </span>
                            ) : (
                              ""
                            )}
                          </button>
                        </th>
                        <th
                          scope="col"
                          className="analytics-th-sortable analytics-th-num"
                          aria-sort={
                            tableSort.key === "commits"
                              ? tableSort.dir === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                        >
                          <button
                            type="button"
                            className="analytics-th-sort-btn"
                            onClick={() => toggleTableSortCommits()}
                          >
                            {t("app.commits")}
                            {tableSort.key === "commits" ? (
                              <span className="analytics-sort-indicator" aria-hidden>
                                {tableSort.dir === "asc" ? " ↑" : " ↓"}
                              </span>
                            ) : (
                              ""
                            )}
                          </button>
                        </th>
                        <th scope="col" className="analytics-th-share">
                          {t("app.analytics_col_share")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedFilteredRows.map((row, idx) => (
                        <tr key={row.actor}>
                          <td className="analytics-rank">{idx + 1}</td>
                          <td className="analytics-td-actor">
                            <span className="analytics-actor-cell">{row.actor}</span>
                          </td>
                          <td className="analytics-num">{nfInt.format(row.count)}</td>
                          <td>
                            <span className="analytics-share-pill">
                              {totalCommits > 0
                                ? `${Math.round((row.count / totalCommits) * 100)}%`
                                : "—"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : null}
        </>
      )}
      {toast ? (
        <div className="app-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
