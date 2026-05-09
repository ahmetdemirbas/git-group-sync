# Architecture overview

Git Group Sync is a Tauri 2 hybrid app:

```
React UI ──► TanStack Query / fetch / Octokit
      │
      └──── invoke ──► Rust commands ──► git subprocess, rusqlite, keyring (OS keychain)
```

## Frontend layout

- `src/layout/AppShell.tsx` — Sidebar navigation + `[Outlet]` from `react-router-dom`.
- `src/features/**` — Settings, Sync (clone/pull + checkout), Pipelines viewer, Analytics, Environment triggers.
- `src/providers/` — TypeScript façade `GroupProvider`:
  - `createGitHubProvider` wraps `@octokit/rest`.
  - `createGitLabProvider` uses REST `fetch` + `PRIVATE-TOKEN` header.
- `src/lib/pathUtils.ts` — **Mirrors Rust folder naming rules** (`src-tauri/src/lib.rs` clone target) — keep changes synchronized.
- `src/lib/tauriBridge.ts` — Typed `invoke` wrappers for SQLite cache + secrets + Git actions.

Internationalization wires through `react-i18next` (`src/i18n`). Add keys to BOTH `locales/*.json`.

## Backend (Rust)

Key commands:

| Command | Responsibility |
|---------|----------------|
| `save_token` / `get_token` / `delete_token` | macOS Credential / platform keyrings via `keyring` crate. |
| `clone_or_pull` | Build HTTPS URL with ephemeral credentials, `git clone` or `--ff-only` pull inside user-chosen workspace. Persist status to SQLite `sync_history`. |
| `checkout_branch_bulk` | Parallel `Semaphore` guarded `spawn_blocking` `git checkout`. |
| `cache_*` | `kv_cache` table for pipelines JSON payloads. |

State directory: `$HOME/Library/Application Support/Git Group Sync/git-group-sync/data/` (derived from `directories` crate naming).

### Rate limiting stance

Concurrency is capped in UI-driven jobs (`p-limit` on the JS layer, semaphore in Rust checkout). Dedicated scheduling/retry policies can move server-side incrementally — keep provider-specific quirks documented when expanding.

### Provider parity matrix

Both providers implement the same façade; divergence lives in REST paths and terminology (runs vs pipelines). Extend `providers/types.ts` when adding richer shared models.
