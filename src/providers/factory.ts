import { Octokit } from "@octokit/rest";
import pLimit from "p-limit";

import {
  gitlabAggregateCommits,
  gitlabListGroupMembersAll,
  gitlabListGroupProjects,
  gitlabMrStatsInRange,
} from "./gitlabApi";

import type {
  GroupMemberInfo,
  GroupProvider,
  RemoteRepoDescriptor,
} from "./types";

export type {
  GitLabProject,
  GroupMemberInfo,
  GroupProvider,
  ProviderKind,
  RemoteRepoDescriptor,
} from "./types";

function githubSplit(fullPath: string): { owner: string; repo: string } | null {
  const p = fullPath.replace(/^\//, "").replace(/\.git$/i, "");
  const i = p.indexOf("/");
  if (i < 1 || i >= p.length - 1) {
    return null;
  }
  return { owner: p.slice(0, i), repo: p.slice(i + 1) };
}

export function createGitHubProvider(
  token: string,
  apiBaseUrl?: string,
): GroupProvider {
  const octokit = new Octokit({
    auth: token,
    baseUrl: apiBaseUrl?.trim() || undefined,
  });

  return {
    kind: "github",
    async listRepos(org: string) {
      const repos = await octokit.paginate(
        octokit.rest.repos.listForOrg,
        { org, type: "all", per_page: 100 },
        (r) => r.data,
      );
      return repos.map(
        (r): RemoteRepoDescriptor => ({
          id: String(r.id),
          fullPath: r.full_name ?? `${org}/${r.name}`,
          folderNameHint: r.name,
          defaultBranch: r.default_branch ?? undefined,
          webUrl: r.html_url ?? undefined,
          github: githubSplit(r.full_name ?? `${org}/${r.name}`) ?? undefined,
        }),
      );
    },
    async listGroupMembers(orgSlug: string): Promise<GroupMemberInfo[]> {
      const users = await octokit.paginate(
        octokit.rest.orgs.listMembers,
        {
          org: orgSlug,
          role: "all",
          per_page: 100,
        },
      );
      const uniq = new Map<string, GroupMemberInfo>();
      for (const user of users) {
        const login = user.login;
        if (!login) {
          continue;
        }
        const low = login.toLowerCase();
        uniq.set(low, {
          stableId: `gh:${login}`,
          label: `@${login}`,
          subtitle: user.name ?? undefined,
          matchKeys: [low],
        });
      }
      return [...uniq.values()].sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { sensitivity: "base" }),
      );
    },
    async aggregateCommits(repos, sinceIso, untilIso, concurrency, opts) {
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
            try {
              if (!r.github) {
                return;
              }
              const { owner, repo } = r.github;
              const commits = await octokit.paginate(
                octokit.rest.repos.listCommits,
                {
                  owner,
                  repo,
                  since: sinceIso,
                  until: untilIso,
                  per_page: 100,
                },
              );
              if (opts?.signal?.aborted) {
                return;
              }
              for (const c of commits) {
                const who =
                  c.author?.login ?? c.commit.author?.email ?? "unknown";
                merged.set(who, (merged.get(who) ?? 0) + 1);
              }
            } catch {
              /* per-repo */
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
    },
    async mrPrStatsSample(repo, since, until) {
      if (!repo.github) {
        return { opened: 0, merged: 0 };
      }
      const { owner, repo: name } = repo.github;
      let opened = 0;
      let merged = 0;
      const pulls = await octokit.paginate(octokit.rest.pulls.list, {
        owner,
        repo: name,
        state: "all",
        per_page: 100,
      });
      for (const pr of pulls) {
        const created = pr.created_at ? new Date(pr.created_at) : null;
        if (created && created >= since && created <= until) {
          opened += 1;
        }
        if (pr.merged_at) {
          const m = new Date(pr.merged_at);
          if (m >= since && m <= until) {
            merged += 1;
          }
        }
      }
      return { opened, merged };
    },
  };
}

export function createGitLabProvider(
  token: string,
  baseUrl: string,
): GroupProvider {
  const base = baseUrl.trim() || "https://gitlab.com";

  return {
    kind: "gitlab",
    async listRepos(groupPath) {
      const projects = await gitlabListGroupProjects(base, token, groupPath);
      return projects.map(
        (p): RemoteRepoDescriptor => ({
          id: String(p.id),
          fullPath: p.path_with_namespace,
          folderNameHint: p.path_with_namespace.split("/").pop() ?? "repo",
          defaultBranch: p.default_branch,
          webUrl: p.web_url,
          gitlab: {
            projectId: p.id,
            pathWithNamespace: p.path_with_namespace,
          },
        }),
      );
    },
    async listGroupMembers(groupPath: string): Promise<GroupMemberInfo[]> {
      return gitlabListGroupMembersAll(base, token, groupPath);
    },
    async aggregateCommits(repos, sinceIso, untilIso, concurrency, opts) {
      return gitlabAggregateCommits(
        base,
        token,
        repos,
        sinceIso,
        untilIso,
        concurrency,
        opts,
      );
    },
    async mrPrStatsSample(repo, since, until) {
      if (!repo.gitlab) {
        return { opened: 0, merged: 0 };
      }
      return gitlabMrStatsInRange(
        base,
        token,
        repo.gitlab.projectId,
        since,
        until,
      );
    },
  };
}
