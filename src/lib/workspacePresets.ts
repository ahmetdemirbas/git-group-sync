import type { ProviderKind } from "./settings";

const KEY = "ggs.workspacePresets.v1";

export type WorkspacePresetV1 = {
  id: string;
  /** Short label chosen by user */
  name: string;
  provider: ProviderKind;
  groupPath: string;
  gitlabHost: string;
  githubApiBase: string;
  rootPath: string;
};

export type WorkspacePresetBundle = {
  presets: WorkspacePresetV1[];
};

function loadRaw(): WorkspacePresetBundle {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      return { presets: [] };
    }
    const o = JSON.parse(raw) as WorkspacePresetBundle;
    if (!Array.isArray(o.presets)) {
      return { presets: [] };
    }
    return { presets: o.presets.filter((p) => p && typeof p.id === "string") };
  } catch {
    return { presets: [] };
  }
}

function persist(bundle: WorkspacePresetBundle) {
  try {
    localStorage.setItem(KEY, JSON.stringify(bundle));
  } catch {
    /* ignore */
  }
}

export function listWorkspacePresets(): WorkspacePresetV1[] {
  return loadRaw().presets;
}

export function saveWorkspacePreset(
  preset: Omit<WorkspacePresetV1, "id"> & { id?: string },
): WorkspacePresetV1 {
  const bundle = loadRaw();
  const id =
    preset.id ??
    (typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `ws-${Date.now()}`);
  const row: WorkspacePresetV1 = { ...preset, id };
  const idx = bundle.presets.findIndex((x) => x.id === id);
  if (idx >= 0) {
    bundle.presets[idx] = row;
  } else {
    bundle.presets.push(row);
  }
  persist(bundle);
  return row;
}

export function removeWorkspacePreset(id: string): void {
  const bundle = loadRaw();
  bundle.presets = bundle.presets.filter((p) => p.id !== id);
  persist(bundle);
}
