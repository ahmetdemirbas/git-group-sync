/** Native notifications via Tauri; falls back to Web Notification API in web-only builds. */

export async function requestDesktopNotificationPermission(): Promise<boolean> {
  try {
    const n = await import("@tauri-apps/plugin-notification");
    let granted = await n.isPermissionGranted();
    if (!granted) {
      const permission = await n.requestPermission();
      granted = permission === "granted";
    }
    return granted;
  } catch {
    if (typeof Notification === "undefined") {
      return false;
    }
    if (Notification.permission === "granted") {
      return true;
    }
    if (Notification.permission === "denied") {
      return false;
    }
    try {
      return (await Notification.requestPermission()) === "granted";
    } catch {
      return false;
    }
  }
}

/** Sends without prompting again — call after checkbox flow or confirmed permission. */
export async function trySendDesktopNotification(opts: {
  title: string;
  body: string;
}): Promise<boolean> {
  try {
    const n = await import("@tauri-apps/plugin-notification");
    if (await n.isPermissionGranted()) {
      await n.sendNotification({ title: opts.title, body: opts.body });
      return true;
    }
  } catch {
    /* fall through to web Notification */
  }
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification(opts.title, { body: opts.body });
      return true;
    }
  } catch {
    /* noop */
  }
  return false;
}
