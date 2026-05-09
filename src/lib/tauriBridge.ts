import { invoke } from "@tauri-apps/api/core";

export type SyncOutcome = {
  localPath: string;
  ok: boolean;
  message: string;
};

export type PathOutcome = {
  path: string;
  ok: boolean;
  message: string;
};

export function saveToken(provider: "github" | "gitlab", token: string) {
  return invoke<void>("save_token", { provider, token });
}

export function deleteToken(provider: "github" | "gitlab") {
  return invoke<void>("delete_token", { provider });
}

export function getToken(provider: "github" | "gitlab") {
  return invoke<string | null>("get_token", { provider });
}

export function cacheSet(key: string, value: string) {
  return invoke<void>("cache_set", { key, value });
}

export function cacheGet(key: string) {
  return invoke<string | null>("cache_get", { key });
}

export function cacheDel(key: string) {
  return invoke<void>("cache_del", { key });
}

export function cloneOrPull(args: {
  root: string;
  provider: "github" | "gitlab";
  repoPath: string;
  gitlabBase?: string | null;
  preferFfPull?: boolean;
}) {
  return invoke<SyncOutcome>("clone_or_pull", {
    root: args.root,
    provider: args.provider,
    repoPath: args.repoPath,
    gitlabBase: args.gitlabBase ?? null,
    preferFfPull: args.preferFfPull ?? true,
  });
}

export function checkoutBranchBulk(args: {
  repoAbsolutePaths: string[];
  branch: string;
  maxParallel: number;
  createBranch?: boolean;
}) {
  return invoke<PathOutcome[]>("checkout_branch_bulk", {
    repoAbsolutePaths: args.repoAbsolutePaths,
    branch: args.branch,
    maxParallel: args.maxParallel,
    createBranch: args.createBranch ?? false,
  });
}
