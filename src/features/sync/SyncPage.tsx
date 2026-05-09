import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router-dom";
import pLimit from "p-limit";

import { persistUiSettings, loadUiSettings } from "../../lib/settings";
import { checkoutBranchBulk, cloneOrPull } from "../../lib/tauriBridge";
import { joinWorkspaceRepoPath } from "../../lib/pathUtils";
import { useGroupProvider } from "../../hooks/useGroupProvider";
import type { RemoteRepoDescriptor } from "../../providers/types";

export function SyncPage() {
  const { t } = useTranslation();
  const gp = useGroupProvider();
  const settings = loadUiSettings();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [branch, setBranch] = useState("main");
  const [syncLog, setSyncLog] = useState("");
  const [checkoutLog, setCheckoutLog] = useState("");

  const reposQuery = useQuery({
    queryKey: [
      "repoListContent",
      settings.provider,
      settings.groupPath,
      gp.data?.kind,
    ],
    queryFn: async () => {
      const cli = gp.data;
      const gPath = settings.groupPath.trim();
      if (!cli || !gPath) {
        return [] as RemoteRepoDescriptor[];
      }
      return cli.listRepos(gPath);
    },
    enabled: Boolean(gp.isSuccess && gp.data && settings.groupPath.trim()),
    staleTime: 60_000,
  });

  const rows = reposQuery.data ?? [];

  const showQuickStart = useMemo(() => {
    const pathOk = Boolean(settings.groupPath.trim());
    if (!pathOk) {
      return true;
    }
    if (gp.isLoading) {
      return false;
    }
    return gp.isFetched && !gp.data;
  }, [settings.groupPath, gp.isLoading, gp.isFetched, gp.data]);

  function toggle(id: string) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) {
        n.delete(id);
      } else {
        n.add(id);
      }
      return n;
    });
  }

  function selectAll() {
    setSelected(new Set(rows.map((r) => r.id)));
  }

  const selectedRepos = useMemo(
    () => rows.filter((r) => selected.has(r.id)),
    [rows, selected],
  );

  async function syncSelected() {
    if (!settings.rootPath.trim()) {
      setSyncLog((l) => l + `${t("app.sync_need_root_log")}\n`);
      return;
    }
    const provider = settings.provider;
    const limit = pLimit(
      Math.max(1, Math.min(24, settings.syncParallelism)),
    );
    const lines: string[] = [];

    await Promise.all(
      selectedRepos.map((r) =>
        limit(async () => {
          try {
            const res = await cloneOrPull({
              root: settings.rootPath,
              provider,
              repoPath: r.fullPath,
              gitlabBase: provider === "gitlab" ? settings.gitlabHost : null,
              preferFfPull: true,
            });
            lines.push(
              `[${res.ok ? "OK" : "FAIL"}] ${r.fullPath} → ${res.localPath}\n  ${res.message}\n`,
            );
          } catch (e) {
            lines.push(`[FAIL] ${r.fullPath}\n  ${String(e)}\n`);
          }
        }),
      ),
    );

    lines.sort();
    setSyncLog(lines.join("\n"));
  }

  async function bulkCheckout() {
    if (!settings.rootPath.trim()) {
      setCheckoutLog(t("app.sync_need_root_log"));
      return;
    }
    const paths = selectedRepos.map((r) =>
      joinWorkspaceRepoPath(settings.rootPath, r.fullPath),
    );
    if (paths.length === 0) {
      setCheckoutLog(t("app.sync_no_checkout_sel"));
      return;
    }
    try {
      const outs = await checkoutBranchBulk({
        repoAbsolutePaths: paths,
        branch,
        maxParallel: Math.max(1, Math.min(24, settings.syncParallelism)),
        createBranch: false,
      });
      const text = outs
        .map((o) => `[${o.ok ? "OK" : "FAIL"}] ${o.path}\n  ${o.message}`)
        .join("\n\n");
      setCheckoutLog(text);
    } catch (e) {
      setCheckoutLog(String(e));
    }
  }

  const loadingRepos = reposQuery.isLoading || gp.isLoading;

  const repoCountLabel =
    loadingRepos ?
      t("app.sync_context_repo_loading")
    : t("app.sync_context_repo_count", { count: rows.length });

  return (
    <div className="sync-page">
      <h1 className="page-title">{t("app.nav_sync")}</h1>
      <p className="hint">
        {t("app.sync_context_org_label")}&nbsp;
        <strong>{settings.groupPath || "—"}</strong>
        {" · "}
        {repoCountLabel}
      </p>

      {showQuickStart ? (
        <section className="panel sync-quick-start" aria-labelledby="sync-quick-heading">
          <h2 id="sync-quick-heading" className="settings-subheading sync-quick-heading">
            {t("app.sync_quick_start_title")}
          </h2>
          <p className="hint sync-quick-lead">{t("app.sync_quick_start_lead")}</p>
          <ol className="sync-quick-steps">
            <li>{t("app.sync_quick_start_pat")}</li>
            <li>{t("app.sync_quick_start_group")}</li>
            <li>{t("app.sync_quick_start_root")}</li>
          </ol>
          <NavLink className="sync-quick-settings-btn" to="/settings">
            {t("app.sync_open_settings_short")}
          </NavLink>
        </section>
      ) : null}

      <div className="panel">
        <div className="form-row">
          <button type="button" onClick={selectAll}>
            {t("app.selectAll")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={!selectedRepos.length}
            onClick={() => void syncSelected()}
          >
            {t("app.syncSelected")} ({selectedRepos.length})
          </button>
        </div>
        <div className="form-row">
          <label className="field small">
            {t("app.branchName")}
            <input value={branch} onChange={(e) => setBranch(e.target.value)} />
          </label>
          <label className="field small">
            {t("app.concurrency")}
            <input
              type="number"
              min={1}
              max={24}
              value={settings.syncParallelism}
              onChange={(e) => {
                const raw = Number.parseInt(e.target.value, 10);
                const n =
                  Number.isFinite(raw) ?
                    Math.min(24, Math.max(1, raw))
                  : settings.syncParallelism;
                persistUiSettings({ syncParallelism: n });
              }}
            />
          </label>
          <button
            type="button"
            disabled={!selectedRepos.length}
            onClick={() => void bulkCheckout()}
          >
            {t("app.checkoutBulk")}
          </button>
        </div>
      </div>

      <div className="panel">
        {!gp.data && gp.isFetched && settings.groupPath.trim() ? (
          <p className="hint">{t("app.sync_no_provider_hint")}</p>
        ) : null}

        <div className="sync-table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th />
                <th>{t("app.sync_table_repo_header")}</th>
                <th>{t("app.sync_table_branch_header")}</th>
              </tr>
            </thead>
            <tbody>
              {loadingRepos ? (
                <tr>
                  <td colSpan={3} className="sync-loading-cell">
                    {t("app.sync_loading_repos")}
                  </td>
                </tr>
              ) : null}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selected.has(r.id)}
                      onChange={() => toggle(r.id)}
                      aria-label={`${r.fullPath}`}
                    />
                  </td>
                  <td>
                    {r.webUrl ? (
                      <a href={r.webUrl} target="_blank" rel="noreferrer">
                        {r.fullPath}
                      </a>
                    ) : (
                      r.fullPath
                    )}
                  </td>
                  <td>{r.defaultBranch ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {syncLog ? (
        <div className="panel">
          <h2 className="sync-log-heading">{t("app.sync_log_heading")}</h2>
          <div className="log">{syncLog}</div>
        </div>
      ) : null}

      {checkoutLog ? (
        <div className="panel">
          <h2 className="sync-log-heading">{t("app.sync_checkout_log_heading")}</h2>
          <div className="log">{checkoutLog}</div>
        </div>
      ) : null}
    </div>
  );
}
