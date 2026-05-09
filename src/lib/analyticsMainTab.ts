const STORAGE_KEY = "git-group-sync:analytics-main-tab";

export type AnalyticsMainTab = "analyze" | "guide";

export function readStoredAnalyticsMainTab(): AnalyticsMainTab {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === "guide" || raw === "analyze") {
      return raw;
    }
  } catch {
    /* quota / private mode */
  }
  return "analyze";
}

export function writeStoredAnalyticsMainTab(tab: AnalyticsMainTab): void {
  try {
    localStorage.setItem(STORAGE_KEY, tab);
  } catch {
    /* ignore */
  }
}
