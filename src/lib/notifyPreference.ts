const KEY = "ggs.prefs.analyticsNotifyWhenHidden";

export function loadAnalyticsNotifyHidden(): boolean {
  return localStorage.getItem(KEY) === "1";
}

export function persistAnalyticsNotifyHidden(on: boolean): void {
  localStorage.setItem(KEY, on ? "1" : "0");
}
