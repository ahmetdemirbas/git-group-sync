import { NavLink, Outlet } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { ConnectivityStrip } from "./ConnectivityStrip";
function LangSwitch() {
  const { i18n } = useTranslation();
  return (
    <div className="lang-toggle">
      <button
        type="button"
        className={i18n.language.startsWith("tr") ? "primary" : ""}
        onClick={() => void i18n.changeLanguage("tr")}
      >
        TR
      </button>
      <button
        type="button"
        className={i18n.language.startsWith("en") ? "primary" : ""}
        onClick={() => void i18n.changeLanguage("en")}
      >
        EN
      </button>
    </div>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  return (
    <div className="app-root">
      <aside className="nav">
        <div className="brand">{t("app.title")}</div>
        <nav>
          <NavLink to="/" end>
            {t("app.nav_sync")}
          </NavLink>
          <NavLink to="/analytics">{t("app.nav_analytics")}</NavLink>
          <NavLink to="/settings">{t("app.nav_settings")}</NavLink>
        </nav>
        <ConnectivityStrip />
        <footer>
          <LangSwitch />
        </footer>
      </aside>
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}
