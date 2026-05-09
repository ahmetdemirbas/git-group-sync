# Git Group Sync

Open-source desktop app (Tauri + React) for syncing a local workspace with every repository in a **GitLab group** or **GitHub organization**, bulk branch switches, CI run visibility (GitLab pipelines / GitHub Actions), lightweight contribution analytics across a date window, and simple dev → preprod → prod triggers.

Screenshots placeholder: capture the Sync tab after cloning a handful of repos and add them here.

## Features

| Area | What it does |
|------|----------------|
| **Sync** | Clone or `--ff-only` pull each selected repo under a configurable root folder. Folder names sanitize the remote path (`org/sub/repo` → `org__sub__repo`) to avoid clashes. |
| **Bulk checkout** | `git checkout <branch>` (parallelism limit) across selected local clones using the **same naming rules as sync**. |
| **Pipelines** | Latest workflow runs / pipelines per repository; SQLite-backed cache persists last fetch (see Architecture). |
| **Analytics** | Commit counts aggregated per author for the selected date range plus a sampled MR/PR summary window. |
| **Environments** | Map dev/preprod/prod branch names locally; dispatch GitHub `workflow_dispatch` or create GitLab pipelines (requires elevated tokens). |
| **i18n** | English / Turkish UI strings (`react-i18next`). Extend `src/i18n/locales`. |

Documentation:

- [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- [`docs/PACKAGING.md`](docs/PACKAGING.md)
- [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md)
- [`docs/SECURITY.md`](docs/SECURITY.md)
- [`CONTRIBUTING.md`](CONTRIBUTING.md)

## Quick start

**Prerequisites:** Node 20+, Rust stable, Xcode Command Line Tools (macOS). See [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

```bash
cd git-group-sync
pnpm install   # esbuild builds may require: pnpm approve-builds --all
pnpm tauri dev
```

Release installers (depends on OS — Tauri auto-merges `tauri.{macos,linux,windows}.conf.json`):

```bash
pnpm tauri build
# or explicit combos on the matching host — see docs/PACKAGING.md
pnpm run bundle:darwin   # macOS
pnpm run bundle:linux    # Debian/Ubuntu toolchains
pnpm run bundle:windows  # Windows MSVC host
```

The shipped binary/bundle naming uses **`GitGroupSync`** to keep `.dmg`/installer paths ASCII-safe while the UI title stays **Git Group Sync**.

## Token scopes

- **GitHub (read-heavy):** `repo`, `read:org`. To dispatch workflows additionally `actions:write` (narrow to required repos when possible).
- **GitLab (read-heavy):** `read_api`, `read_repository`. To trigger pipelines additionally `write_repository`/`api`.

Details: [`docs/SECURITY.md`](docs/SECURITY.md).

## Phase roadmap (CONTRIBUTING phases)

Implementation follows incremental phases: hardened single-provider MVP → parity + cache → richer analytics CSV optional → hardened promotion tooling. See CONTRIBUTING.md for how to propose scope.
