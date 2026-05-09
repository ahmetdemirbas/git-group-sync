/** Must stay in sync with `clone_or_pull` folder naming in `src-tauri/src/lib.rs`. */
export function sanitizedFolderName(repoPath: string): string {
  let normalized = repoPath.trim().replace(/^[/\\]+/, "").replace(/[/\\]+$/, "");
  normalized = normalized.replace(/\//g, "__");
  const safe = [...normalized]
    .map((c) => (/^[a-zA-Z0-9._-]$/.test(c) ? c : "_"))
    .join("");
  const base = safe.length === 0 ? "repo" : safe;
  return base.length > 180 ? base.slice(0, 180) : base;
}

export function joinWorkspaceRepoPath(root: string, repoPath: string): string {
  const r = root.replace(/[/\\]+$/, "");
  return `${r}/${sanitizedFolderName(repoPath)}`;
}
