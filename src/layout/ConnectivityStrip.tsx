import { useTranslation } from "react-i18next";
import { NavLink } from "react-router-dom";

import { useGroupProvider } from "../hooks/useGroupProvider";
import { loadUiSettings } from "../lib/settings";

function truncateMiddle(s: string, maxLen: number) {
  if (s.length <= maxLen) {
    return s;
  }
  const left = Math.floor((maxLen - 1) / 2);
  const right = maxLen - 1 - left;
  return `${s.slice(0, left)}…${s.slice(-right)}`;
}

export function ConnectivityStrip() {
  const { t } = useTranslation();
  const settings = loadUiSettings();
  const gp = useGroupProvider();

  const path = settings.groupPath.trim();

  let tone: "idle" | "ok" | "warn" | "err" = "idle";
  let line = t("app.connect_strip_idle");

  if (!path) {
    tone = "warn";
    line = t("app.connect_strip_no_path");
  } else if (gp.isLoading) {
    tone = "idle";
    line = t("app.connect_strip_checking");
  } else if (gp.isError) {
    tone = "err";
    line = `${t("app.connect_strip_error_prefix")}${(gp.error as Error)?.message ?? ""}`;
  } else if (!gp.data) {
    tone = "warn";
    line = t("app.connect_strip_no_token");
  } else {
    tone = "ok";
    const prov =
      gp.data.kind === "github" ? t("app.github") : t("app.gitlab");
    line = t("app.connect_strip_ok", {
      provider: prov,
      path: truncateMiddle(path, 42),
    });
  }

  const showSettingsLink = tone === "warn" || tone === "err";

  return (
    <div className={`connectivity-strip connectivity-strip--${tone}`} role="status">
      <span className="connectivity-strip-dot" aria-hidden />
      <span className="connectivity-strip-text">{line}</span>
      {showSettingsLink ? (
        <NavLink className="connectivity-strip-settings" to="/settings" end={false}>
          {t("app.connect_strip_settings_link")}
        </NavLink>
      ) : null}
    </div>
  );
}
