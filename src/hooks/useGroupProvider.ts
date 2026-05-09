import { useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";

import { loadUiSettings } from "../lib/settings";
import { getToken } from "../lib/tauriBridge";
import {
  createGitHubProvider,
  createGitLabProvider,
} from "../providers/factory";
import type { GroupProvider } from "../providers/types";

async function instantiateProvider(): Promise<GroupProvider | null> {
  const s = loadUiSettings();
  if (!s.groupPath.trim()) {
    return null;
  }
  const tokGh = await getToken("github");
  const tokGl = await getToken("gitlab");
  if (s.provider === "github" && tokGh) {
    return createGitHubProvider(tokGh, s.githubApiBase || undefined);
  }
  if (s.provider === "gitlab" && tokGl) {
    return createGitLabProvider(tokGl, s.gitlabHost);
  }
  return null;
}

function subscribeGgsSettings(onStoreChange: () => void) {
  if (typeof window === "undefined") {
    return () => {};
  }
  const fn = () => onStoreChange();
  window.addEventListener("ggs-settings-changed", fn);
  return () => window.removeEventListener("ggs-settings-changed", fn);
}

function snapshotGgsSettings() {
  return JSON.stringify(loadUiSettings());
}

export function useGroupProvider() {
  const deps = useSyncExternalStore(subscribeGgsSettings, snapshotGgsSettings);
  const settings = useMemo(
    () => JSON.parse(deps) as ReturnType<typeof loadUiSettings>,
    [deps],
  );

  return useQuery({
    queryKey: [
      "groupProviderHead",
      settings.provider,
      settings.groupPath,
      settings.gitlabHost,
      settings.githubApiBase,
    ],
    queryFn: instantiateProvider,
    enabled: Boolean(settings.groupPath.trim()),
    staleTime: 30_000,
  });
}

export { instantiateProvider };
