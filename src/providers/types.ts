export type ProviderKind = "github" | "gitlab";

export interface GitLabProject {
  id: number;
  path_with_namespace: string;
  default_branch?: string;
  web_url?: string;
}

export interface RemoteRepoDescriptor {
  id: string;
  fullPath: string;
  folderNameHint: string;
  defaultBranch?: string;
  webUrl?: string;
  github?: { owner: string; repo: string };
  gitlab?: { projectId: number; pathWithNamespace: string };
}

/** Group/org directory entry for picker + commit attribution matching */
export interface GroupMemberInfo {
  stableId: string;
  /** Primary line (e.g. @login) */
  label: string;
  /** Secondary line — name / email hints */
  subtitle?: string;
  /** Lowercase handles used to intersect API commit authors (login or email strings) */
  matchKeys: string[];
}

/** Progress when scanning commits repo-by-repo during analytics aggregation */
export interface AggregateCommitsProgress {
  /** Number of repos finished in this aggregate pass */
  done: number;
  total: number;
  lastPath: string;
}

export interface AggregateCommitsOpts {
  signal?: AbortSignal;
  /** Fires after each repository has been queried (even on failure for that repo) */
  onRepoComplete?: (p: AggregateCommitsProgress) => void;
}

export interface GroupProvider {
  kind: ProviderKind;
  listRepos(groupOrOrg: string): Promise<RemoteRepoDescriptor[]>;
  /** GitHub: org members visible to token. GitLab: group & inherited members/all. */
  listGroupMembers(groupOrOrgPath: string): Promise<GroupMemberInfo[]>;
  aggregateCommits(
    repos: RemoteRepoDescriptor[],
    sinceIso: string,
    untilIso: string,
    concurrency: number,
    opts?: AggregateCommitsOpts,
  ): Promise<Map<string, number>>;
  mrPrStatsSample(
    repo: RemoteRepoDescriptor,
    since: Date,
    until: Date,
  ): Promise<{ opened: number; merged: number }>;
}
