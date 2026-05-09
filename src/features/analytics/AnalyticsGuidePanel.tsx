import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

const GUIDE_STEPS = [
  { title: "app.analytics_guide_s1_title", body: "app.analytics_guide_s1_body" },
  { title: "app.analytics_guide_s2_title", body: "app.analytics_guide_s2_body" },
  { title: "app.analytics_guide_s3_title", body: "app.analytics_guide_s3_body" },
  { title: "app.analytics_guide_s4_title", body: "app.analytics_guide_s4_body" },
  { title: "app.analytics_guide_s5_title", body: "app.analytics_guide_s5_body" },
] as const;

/** In-app onboarding / clarification for Analytics (localized). */
export function AnalyticsGuidePanel() {
  const { t } = useTranslation();

  return (
    <div className="analytics-guide panel analytics-card">
      <h2 className="analytics-guide-main-title">{t("app.analytics_guide_title")}</h2>
      <p className="analytics-guide-lead">{t("app.analytics_guide_lead")}</p>

      <section className="analytics-guide-steps" aria-label={t("app.analytics_guide_steps_label")}>
        {GUIDE_STEPS.map(({ title, body }) => (
          <article key={title} className="analytics-guide-step">
            <h3 className="analytics-guide-step-title">{t(title)}</h3>
            <p className="analytics-guide-step-body">{t(body)}</p>
          </article>
        ))}
      </section>

      <div className="analytics-guide-notes">
        <h3>{t("app.analytics_guide_notes_heading")}</h3>
        <ul>
          <li>{t("app.analytics_guide_note_github")}</li>
          <li>{t("app.analytics_guide_note_gitlab")}</li>
          <li>{t("app.analytics_guide_note_rate")}</li>
        </ul>
      </div>

      <p className="analytics-guide-cta">
        <Link className="analytics-guide-settings-link" to="/settings">
          {t("app.analytics_guide_open_settings")}
        </Link>
      </p>
    </div>
  );
}
