import pLimit from "p-limit";

import { gitlabRequestWithRetries } from "../lib/gitlabHttp";

import type {
  AggregateCommitsOpts,
  GitLabProject,
  GroupMemberInfo,
  RemoteRepoDescriptor,
} from "./types";

function encPath(path: string) {
  return encodeURIComponent(path.replace(/^\//, "").replace(/\/$/, ""));
}

export async function gitlabFetch<T>(
  base: string,
  token: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const url = `${base.replace(/\/$/, "")}/api/v4${path}`;
  return gitlabRequestWithRetries<T>(
    () =>
      fetch(url, {
        ...init,
        headers: {
          Accept: "application/json",
          "PRIVATE-TOKEN": token,
          ...(init?.headers ?? {}),
        },
      }).then((res) => ({
        ok: res.ok,
        status: res.status,
        headers: res.headers,
        json: async () => (await res.json()) as T,
        text: () => res.text(),
      })),
    { label: path.length > 100 ? `${path.slice(0, 100)}…` : path },
  );
}

export async function gitlabListGroupProjects(
  base: string,
  token: string,
  groupPath: string,
): Promise<GitLabProject[]> {
  const id = encPath(groupPath);
  const out: GitLabProject[] = [];
  let page = 1;
  const perPage = 100;
  for (;;) {
    const batch = await gitlabFetch<GitLabProject[]>(
      base,
      token,
      `/groups/${id}/projects?include_subgroups=true&per_page=${perPage}&page=${page}&simple=true`,
    );
    out.push(...batch);
    if (batch.length < perPage) {
      break;
    }
    page += 1;
    /* ~24k repos max at 100/page; GitLab retries absorb transient limits. */
    if (page > 240) {
      break;
    }
  }
  return out;
}

export async function gitlabCommitsInRange(
  base: string,
  token: string,
  projectId: number,
  sinceIso: string,
  untilIso: string,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  let page = 1;
  const perPage = 100;
  for (;;) {
    const commits = await gitlabFetch<
      {
        author_email?: string;
        author_name?: string;
      }[]
    >(
      base,
      token,
      `/projects/${projectId}/repository/commits?since=${encodeURIComponent(
        sinceIso,
      )}&until=${encodeURIComponent(untilIso)}&per_page=${perPage}&page=${page}`,
    );
    if (commits.length === 0) {
      break;
    }
    for (const c of commits) {
      const who = c.author_email ?? c.author_name ?? "unknown";
      counts.set(who, (counts.get(who) ?? 0) + 1);
    }
    if (commits.length < perPage) {
      break;
    }
    page += 1;
    if (page > 50) {
      break;
    }
  }
  return counts;
}

export async function gitlabAggregateCommits(
  base: string,
  token: string,
  repos: RemoteRepoDescriptor[],
  sinceIso: string,
  untilIso: string,
  concurrency: number,
  opts?: AggregateCommitsOpts,
): Promise<Map<string, number>> {
  const limit = pLimit(concurrency);
  const merged = new Map<string, number>();
  let done = 0;
  const total = repos.length;
  await Promise.all(
    repos.map((r) =>
      limit(async () => {
        if (opts?.signal?.aborted) {
          return;
        }
        const pid = r.gitlab?.projectId;
        try {
          if (typeof pid !== "number") {
            return;
          }
          const m = await gitlabCommitsInRange(base, token, pid, sinceIso, untilIso);
          if (opts?.signal?.aborted) {
            return;
          }
          for (const [k, v] of m) {
            merged.set(k, (merged.get(k) ?? 0) + v);
          }
        } catch {
          /* ignore */
        } finally {
          done += 1;
          opts?.onRepoComplete?.({
            done,
            total,
            lastPath: r.fullPath,
          });
        }
      }),
    ),
  );
  return merged;
}

export async function gitlabMrStatsInRange(
  base: string,
  token: string,
  projectId: number,
  since: Date,
  until: Date,
): Promise<{ opened: number; merged: number }> {
  let opened = 0;
  let merged = 0;
  let page = 1;
  const perPage = 100;
  for (;;) {
    const mrs = await gitlabFetch<
      {
        created_at: string;
        merged_at: string | null;
      }[]
    >(
      base,
      token,
      `/projects/${projectId}/merge_requests?scope=all&per_page=${perPage}&page=${page}`,
    );
    if (mrs.length === 0) {
      break;
    }
    for (const mr of mrs) {
      const created = new Date(mr.created_at);
      if (created >= since && created <= until) {
        opened += 1;
      }
      if (mr.merged_at) {
        const m = new Date(mr.merged_at);
        if (m >= since && m <= until) {
          merged += 1;
        }
      }
    }
    if (mrs.length < perPage) {
      break;
    }
    page += 1;
    if (page > 20) {
      break;
    }
  }
  return { opened, merged };
}

export async function gitlabListGroupMembersAll(
  base: string,
  token: string,
  groupPath: string,
): Promise<GroupMemberInfo[]> {
  const id = encPath(groupPath);
  type MemberRow = {
    id: number;
    username: string;
    name?: string | null;
    email?: string | null;
    state?: string | null;
  };

  const out: GroupMemberInfo[] = [];
  let page = 1;
  const perPage = 100;
  for (;;) {
    const batch = await gitlabFetch<MemberRow[]>(
      base,
      token,
      `/groups/${id}/members/all?per_page=${perPage}&page=${page}&show_extended=true`,
    );
    if (batch.length === 0) {
      break;
    }
    for (const row of batch) {
      if (row.state === "blocked" || row.state === "ldap_blocked") {
        continue;
      }
      const uname = row.username.trim();
      if (!uname.length) {
        continue;
      }
      const mk = new Set<string>();
      mk.add(uname.toLowerCase());
      const em = row.email?.trim();
      if (em) {
        mk.add(em.toLowerCase());
      }
      const subtitleParts = [row.name?.trim(), em].filter(
        Boolean,
      ) as string[];
      const subtitle =
        subtitleParts.length > 0 ? subtitleParts.join(" · ") : undefined;
      out.push({
        stableId: `gl:${row.id}`,
        label: `@${uname}`,
        subtitle,
        matchKeys: [...mk],
      });
    }
    if (batch.length < perPage) {
      break;
    }
    page += 1;
    if (page > 50) {
      break;
    }
  }

  const byId = new Map<string, GroupMemberInfo>();
  for (const m of out) {
    byId.set(m.stableId, m);
  }
  return [...byId.values()].sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: "base" }),
  );
}
