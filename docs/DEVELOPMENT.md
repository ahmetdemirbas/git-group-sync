# Development workflow

## Toolchain

| Tool | Notes |
|------|-------|
| **Node** | 22 LTS verified; PNPM manages dependencies. Some installs flag `pnpm approve-builds --all` for `esbuild`. |
| **Rust** | `rustup`-managed stable channel. |
| **macOS CLT/Xcode** | Git + linker chain required for Cargo / Tauri. |

## Scripts

From repository root (`git-group-sync/`):

```bash
pnpm install
pnpm dev          # Vite SPA only
pnpm build        # tsc && vite bundle
pnpm tauri dev    # desktop shell + watch
pnpm tauri build  # installers for the host OS only (merged conf)
```

Installer matrix + CI notes live in [`PACKAGING.md`](PACKAGING.md).

Rust-only checks:

```bash
cd src-tauri && cargo fmt && cargo clippy && cargo test
```

## Layout reference

See [`ARCHITECTURE.md`](ARCHITECTURE.md).

## Debugging tips

1. Inspect `pnpm tauri dev` logs for malformed Git URLs (tokens missing).  
2. Use **Settings → invalidate** implicitly when saving PATs (`queryClient.invalidateQueries`).  
3. React 18 StrictMode double-mounts intentionally in development—TanStack Query dedupes overlapping keys if `staleTime`/`queryKey`s are sane.
