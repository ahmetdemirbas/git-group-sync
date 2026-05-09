import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { GroupMemberInfo } from "../../providers/types";

type Props = {
  members: GroupMemberInfo[];
  isLoading: boolean;
  fetchError?: Error | null;
  reload: () => void;
  searchQuery: string;
  onSearchQuery: (next: string) => void;
  selectedIds: ReadonlySet<string>;
  toggleId: (id: string) => void;
  selectAllFiltered: () => void;
  clearSelection: () => void;
};

export function MemberPickSection({
  members,
  isLoading,
  fetchError,
  reload,
  searchQuery,
  onSearchQuery,
  selectedIds,
  toggleId,
  selectAllFiltered,
  clearSelection,
}: Props) {
  const { t } = useTranslation();

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return members;
    }
    return members.filter((m) => {
      const lab = m.label.toLowerCase();
      const sub = (m.subtitle ?? "").toLowerCase();
      return (
        lab.includes(q) ||
        sub.includes(q) ||
        m.matchKeys.some((k) => k.includes(q))
      );
    });
  }, [members, searchQuery]);

  return (
    <div className="member-pick-root">
      <div className="member-pick-toolbar">
        <label className="analytics-search-wrap member-search">
          <span className="sr-only">{t("app.analytics_members_search_label")}</span>
          <input
            type="search"
            className="analytics-search-input"
            value={searchQuery}
            placeholder={t("app.analytics_members_search_placeholder")}
            onChange={(e) => onSearchQuery(e.target.value)}
          />
        </label>
        <button type="button" onClick={reload} disabled={isLoading}>
          {t("app.analytics_members_reload")}
        </button>
        <button type="button" onClick={selectAllFiltered}>
          {t("app.analytics_members_select_visible")}
        </button>
        <button type="button" onClick={clearSelection}>
          {t("app.analytics_members_clear")}
        </button>
      </div>

      <div className="member-pick-meta" aria-live="polite">
        {isLoading ? (
          <span className="member-pick-badge">{t("app.analytics_members_loading")}</span>
        ) : fetchError ? (
          <span className="member-pick-error">{fetchError.message}</span>
        ) : (
          <span className="analytics-table-meta tight">
            {t("app.analytics_members_count", {
              total: members.length,
              filtered: filtered.length,
              picked: selectedIds.size,
            })}
          </span>
        )}
      </div>

      <div className="member-pick-scroll" role="region" aria-label={t("app.analytics_members_region")}>
        {isLoading ? (
          <div className="member-pick-loading">
            <div className="skeleton-bar" />
            <div className="skeleton-bar" />
            <div className="skeleton-bar" />
          </div>
        ) : filtered.length === 0 ? (
          <p className="analytics-muted pad">{t("app.analytics_members_empty")}</p>
        ) : (
          filtered.map((m) => (
            <label key={m.stableId} className="member-pick-row">
              <input
                type="checkbox"
                checked={selectedIds.has(m.stableId)}
                onChange={() => toggleId(m.stableId)}
              />
              <span className="member-pick-text">
                <span className="member-pick-label">{m.label}</span>
                {m.subtitle ? (
                  <span className="member-pick-sub">{m.subtitle}</span>
                ) : (
                  <span className="member-pick-keys" title={m.matchKeys.join(", ")}>
                    {m.matchKeys.join(" · ")}
                  </span>
                )}
              </span>
            </label>
          ))
        )}
      </div>
      <p className="analytics-member-hint">{t("app.analytics_members_hint")}</p>
    </div>
  );
}
