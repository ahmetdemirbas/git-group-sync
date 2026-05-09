const LS = {
  rootPath: "ggs.rootPath",
  provider: "ggs.provider",
  groupPath: "ggs.groupPath",
  gitlabHost: "ggs.gitlabHost",
  githubApiBase: "ggs.githubApiBase",
  syncParallelism: "ggs.syncParallelism",
  apiRepoConcurrency: "ggs.apiRepoConcurrency",
} as const;

export type ProviderKind = "github" | "gitlab";

function readClampedInt(
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n)) {
      return fallback;
    }
    return Math.min(max, Math.max(min, n));
  } catch {
    return fallback;
  }
}
export function loadUiSettings(): {
  rootPath: string;
  provider: ProviderKind;
  groupPath: string;
  gitlabHost: string;
  githubApiBase: string;
  syncParallelism: number;
  apiRepoConcurrency: number;
} {
  const p = localStorage.getItem(LS.provider);
  const provider: ProviderKind = p === "gitlab" ? "gitlab" : "github";
  return {
    rootPath: localStorage.getItem(LS.rootPath) ?? "",
    provider,
    groupPath: localStorage.getItem(LS.groupPath) ?? "",
    gitlabHost:
      localStorage.getItem(LS.gitlabHost) ?? "https://gitlab.com",
    githubApiBase: localStorage.getItem(LS.githubApiBase) ?? "",
    syncParallelism: readClampedInt(LS.syncParallelism, 6, 1, 24),
    apiRepoConcurrency: readClampedInt(LS.apiRepoConcurrency, 8, 1, 24),
  };
}

export function persistUiSettings(patch: Partial<{
  rootPath: string;
  provider: ProviderKind;
  groupPath: string;
  gitlabHost: string;
  githubApiBase: string;
  syncParallelism: number;
  apiRepoConcurrency: number;
}>) {
  if (patch.rootPath !== undefined) {
    localStorage.setItem(LS.rootPath, patch.rootPath);
  }
  if (patch.provider !== undefined) {
    localStorage.setItem(LS.provider, patch.provider);
  }
  if (patch.groupPath !== undefined) {
    localStorage.setItem(LS.groupPath, patch.groupPath);
  }
  if (patch.gitlabHost !== undefined) {
    localStorage.setItem(LS.gitlabHost, patch.gitlabHost);
  }
  if (patch.githubApiBase !== undefined) {
    localStorage.setItem(LS.githubApiBase, patch.githubApiBase);
  }
  if (patch.syncParallelism !== undefined) {
    localStorage.setItem(
      LS.syncParallelism,
      String(
        Math.min(24, Math.max(1, Math.floor(patch.syncParallelism))),
      ),
    );
  }
  if (patch.apiRepoConcurrency !== undefined) {
    localStorage.setItem(
      LS.apiRepoConcurrency,
      String(
        Math.min(
          24,
          Math.max(1, Math.floor(patch.apiRepoConcurrency)),
        ),
      ),
    );
  }
  if (typeof window !== "undefined") {
    queueMicrotask(() => {
      window.dispatchEvent(new Event("ggs-settings-changed"));
    });
  }
}

export function envConfigKey() {
  return "ggs.envBranches";
}

export function loadEnvBranchMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(envConfigKey());
    if (!raw) {
      return { dev: "develop", preprod: "release", prod: "main" };
    }
    return { ...JSON.parse(raw) };
  } catch {
    return { dev: "develop", preprod: "release", prod: "main" };
  }
}

export function persistEnvBranchMap(map: Record<string, string>) {
  localStorage.setItem(envConfigKey(), JSON.stringify(map));
}
