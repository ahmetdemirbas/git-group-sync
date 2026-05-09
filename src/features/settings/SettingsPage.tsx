import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { open } from "@tauri-apps/plugin-dialog";

import {
  loadUiSettings,
  persistUiSettings,
  type ProviderKind,
} from "../../lib/settings";
import {
  listWorkspacePresets,
  removeWorkspacePreset,
  saveWorkspacePreset,
  type WorkspacePresetV1,
} from "../../lib/workspacePresets";
import { deleteToken, getToken, saveToken } from "../../lib/tauriBridge";
import { instantiateProvider } from "../../hooks/useGroupProvider";

export function SettingsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(loadUiSettings);
  const [gh, setGh] = useState("");
  const [gl, setGl] = useState("");
  const [presets, setPresets] = useState<WorkspacePresetV1[]>(() =>
    listWorkspacePresets(),
  );
  const [presetNameDraft, setPresetNameDraft] = useState("");

  useEffect(() => {
    let mounted = true;
    void Promise.all([
      getToken("github"),
      getToken("gitlab"),
    ]).then(([a, b]) => {
      if (!mounted) {
        return;
      }
      setGh(a ?? "");
      setGl(b ?? "");
    });
    return () => {
      mounted = false;
    };
  }, []);

  async function pickRoot() {
    const dir = await open({ directory: true, multiple: false });
    const path =
      typeof dir === "string" ? dir : Array.isArray(dir) ? dir[0] ?? "" : "";
    if (path) {
      setForm((f) => ({ ...f, rootPath: path }));
    }
  }

  function persistLocals() {
    persistUiSettings({
      rootPath: form.rootPath.trim(),
      provider: form.provider,
      groupPath: form.groupPath.trim(),
      gitlabHost: form.gitlabHost.trim(),
      githubApiBase: form.githubApiBase.trim(),
      syncParallelism: Math.min(
        24,
        Math.max(1, Math.floor(form.syncParallelism)),
      ),
      apiRepoConcurrency: Math.min(
        24,
        Math.max(1, Math.floor(form.apiRepoConcurrency)),
      ),
    });
    invalidateConnectivityQueries();
  }

  function invalidateConnectivityQueries() {
    void queryClient.invalidateQueries({
      predicate: (q) => {
        const k = q.queryKey[0];
        return (
          k === "groupProviderHead" ||
          k === "repoListContent" ||
          k === "groupMembers"
        );
      },
    });
  }

  function refreshPresets() {
    setPresets(listWorkspacePresets());
  }

  function applyWorkspacePreset(p: WorkspacePresetV1) {
    setForm((f) => ({
      ...f,
      rootPath: p.rootPath,
      provider: p.provider,
      groupPath: p.groupPath,
      gitlabHost: p.gitlabHost?.trim() ? p.gitlabHost : "https://gitlab.com",
      githubApiBase: p.githubApiBase ?? "",
    }));
    persistUiSettings({
      rootPath: p.rootPath.trim(),
      provider: p.provider,
      groupPath: p.groupPath.trim(),
      gitlabHost: (p.gitlabHost?.trim() ? p.gitlabHost : "https://gitlab.com").trim(),
      githubApiBase: (p.githubApiBase ?? "").trim(),
    });
    invalidateConnectivityQueries();
  }

  function bookmarkCurrentWorkspace() {
    const name =
      presetNameDraft.trim() || t("app.workspace_preset_default_name");
    saveWorkspacePreset({
      name,
      provider: form.provider,
      groupPath: form.groupPath.trim(),
      gitlabHost: form.gitlabHost.trim() || "https://gitlab.com",
      githubApiBase: form.githubApiBase.trim(),
      rootPath: form.rootPath.trim(),
    });
    setPresetNameDraft("");
    refreshPresets();
  }

  function deletePreset(id: string) {
    removeWorkspacePreset(id);
    refreshPresets();
  }

  const verifyConnectivity = useMutation<number, unknown, void>({
    mutationFn: async () => {
      persistLocals();
      await queryClient.invalidateQueries({
        predicate: (q) => q.queryKey[0] === "groupProviderHead",
      });
      const cli = await instantiateProvider();
      if (!cli) {
        throw new Error(t("app.settings_verify_no_client"));
      }
      const snapshot = loadUiSettings();
      const g = snapshot.groupPath.trim();
      if (!g) {
        throw new Error(t("app.settings_verify_no_group"));
      }
      const repos = await cli.listRepos(g);
      return repos.length;
    },
  });

  return (
    <div>
      <h1 className="page-title">{t("app.nav_settings")}</h1>
      <p className="hint">{t("app.tokenHint")}</p>

      <div className="panel">
        <div className="form-row">
          <label className="field">
            {t("app.provider")}
            <select
              value={form.provider}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  provider: e.target.value as ProviderKind,
                }))
              }
            >
              <option value="github">{t("app.github")}</option>
              <option value="gitlab">{t("app.gitlab")}</option>
            </select>
          </label>
          <button type="button" className="primary" onClick={persistLocals}>
            {t("app.save")}
          </button>
        </div>

        <div className="form-row">
          <label className="field">
            {t("app.rootPath")}
            <input readOnly value={form.rootPath} placeholder="~" />
          </label>
          <button type="button" onClick={() => void pickRoot()}>
            {t("app.pickFolder")}
          </button>
        </div>

        <div className="form-row">
          <label className="field">
            {t("app.groupOrOrg")}
            <input
              value={form.groupPath}
              onChange={(e) =>
                setForm((f) => ({ ...f, groupPath: e.target.value }))
              }
              placeholder={t("app.groupPlaceholder")}
            />
          </label>
        </div>

        {form.provider === "gitlab" ? (
          <div className="form-row">
            <label className="field">
              {t("app.gitlabHost")}
              <input
                value={form.gitlabHost}
                onChange={(e) =>
                  setForm((f) => ({ ...f, gitlabHost: e.target.value }))
                }
                placeholder={t("app.gitlabHostPlaceholder")}
              />
            </label>
          </div>
        ) : (
          <div className="form-row">
            <label className="field">
              GitHub API base (optional, Enterprise)
              <input
                value={form.githubApiBase}
                onChange={(e) =>
                  setForm((f) => ({ ...f, githubApiBase: e.target.value }))
                }
                placeholder="https://api.github.com"
              />
            </label>
          </div>
        )}

        <div className="form-row settings-throughput-row">
          <label className="field narrow">
            {t("app.settings_sync_parallel_label")}
            <input
              type="number"
              min={1}
              max={24}
              value={form.syncParallelism}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  syncParallelism:
                    Number.parseInt(e.target.value, 10) || f.syncParallelism,
                }))
              }
            />
          </label>
          <label className="field narrow">
            {t("app.settings_api_concurrency_label")}
            <input
              type="number"
              min={1}
              max={24}
              value={form.apiRepoConcurrency}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  apiRepoConcurrency:
                    Number.parseInt(e.target.value, 10) || f.apiRepoConcurrency,
                }))
              }
            />
          </label>
          <p className="hint settings-throughput-hint">
            {t("app.settings_throughput_hint")}
          </p>
        </div>

        <div className="form-row settings-verify-row">
          <button
            type="button"
            className="primary"
            disabled={verifyConnectivity.isPending}
            onClick={() => verifyConnectivity.mutate()}
          >
            {verifyConnectivity.isPending
              ? t("app.settings_verify_running")
              : t("app.settings_verify_btn")}
          </button>
          {verifyConnectivity.isSuccess ? (
            <span className="badge ok">
              {t("app.settings_verify_ok", {
                count: verifyConnectivity.data,
              })}
            </span>
          ) : null}
          {verifyConnectivity.isError ? (
            <span className="badge err">
              {verifyConnectivity.error instanceof Error
                ? verifyConnectivity.error.message
                : String(verifyConnectivity.error)}
            </span>
          ) : null}
        </div>
        <p className="hint">{t("app.settings_verify_note")}</p>

        <div className="form-row">
          <label className="field">
            GitHub PAT
            <input
              type="password"
              autoComplete="off"
              value={gh}
              onChange={(e) => setGh(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="primary"
            onClick={() => void saveToken("github", gh).then(invalidateConnectivityQueries)}
          >
            {t("app.save")}
          </button>
          <button type="button" onClick={() => void deleteToken("github").then(invalidateConnectivityQueries)}>
            {t("app.clear")}
          </button>
        </div>

        <div className="form-row">
          <label className="field">
            GitLab token
            <input
              type="password"
              autoComplete="off"
              value={gl}
              onChange={(e) => setGl(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="primary"
            onClick={() => void saveToken("gitlab", gl).then(invalidateConnectivityQueries)}
          >
            {t("app.save")}
          </button>
          <button type="button" onClick={() => void deleteToken("gitlab").then(invalidateConnectivityQueries)}>
            {t("app.clear")}
          </button>
        </div>
      </div>

      <div className="panel workspace-presets-panel">
        <h2 className="settings-subheading">{t("app.workspace_presets_title")}</h2>
        <p className="hint">{t("app.workspace_presets_hint")}</p>
        <div className="form-row workspace-preset-bookmark">
          <label className="field">
            {t("app.workspace_preset_name_label")}
            <input
              value={presetNameDraft}
              onChange={(e) => setPresetNameDraft(e.target.value)}
              placeholder={t("app.workspace_preset_name_placeholder")}
            />
          </label>
          <button type="button" onClick={bookmarkCurrentWorkspace}>
            {t("app.workspace_preset_save_current")}
          </button>
        </div>
        {presets.length === 0 ? (
          <p className="hint">{t("app.workspace_presets_empty")}</p>
        ) : (
          <ul className="workspace-preset-list">
            {presets.map((p) => (
              <li key={p.id} className="workspace-preset-row">
                <div className="workspace-preset-meta">
                  <strong>{p.name}</strong>
                  <span className="workspace-preset-sub">
                    {t(p.provider === "github" ? "app.github" : "app.gitlab")} ·{" "}
                    {p.groupPath || "—"}
                  </span>
                </div>
                <div className="workspace-preset-actions">
                  <button type="button" onClick={() => applyWorkspacePreset(p)}>
                    {t("app.workspace_preset_apply")}
                  </button>
                  <button type="button" onClick={() => deletePreset(p.id)}>
                    {t("app.clear")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
