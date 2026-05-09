# Cross‑platform installers (DMG • Linux • Windows)

Tauri merges the base [`tauri.conf.json`](../src-tauri/tauri.conf.json) with OS-specific overlays beside it:

| File | Effect |
|------|--------|
| `tauri.macos.conf.json` | `.app` + `.dmg` (layout tuned to reduce script edge cases). |
| `tauri.linux.conf.json` | `.deb` + `.AppImage` (Fedora RPM is optional below). |
| `tauri.windows.conf.json` | NSIS installer + MSI (needs WiX toolchain on Windows as detailed by upstream Tauri). |

Bundled filenames use **`GitGroupSync`** (`bundle.productName`) so paths stay shell-safe; the in-app window title remains **Git Group Sync** (`app.windows[].title`).

## macOS `.dmg`

### If `bundle_dmg.sh` exits with **Resource busy** / `couldn't unmount`

Some macOS setups leave the temporary DMG mounted while Finder previews or Spotlight indexes it. Retry after ~20–30 s **or** use the project's helper script (recommended on CI/macOS):

```bash
pnpm run bundle:darwin    # wraps scripts/tauri-bundle-macos-dmg.sh
```

The script performs one full `pnpm exec tauri build --no-bundle` pass, then up to six `pnpm exec tauri bundle --ci -b dmg` retries with backoff (see [`scripts/tauri-bundle-macos-dmg.sh`](../scripts/tauri-bundle-macos-dmg.sh)).

- Build on an Apple silicon or Intel Mac (native host toolchain).
- Default command from repo root: `pnpm tauri build` (identical merging rules; helper above only adjusts retry behaviour).
- Releases without Apple Developer Program assets run **unsigned**. Users may need **Gatekeeper overrides** (“Open Anyway”) until you attach signing + optional notarization env vars documented in upstream Tauri.
- Older failures from `bundle_dmg.sh` were typically caused by **spaces in installer paths** — using `GitGroupSync` avoids that regression.

Unsigned CI builds can pass `pnpm tauri build --ci`; add signing secrets separately when distributing broadly.

## Linux `.deb` + `.AppImage`

Install build prerequisites once (Ubuntu/Debian example):

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  patchelf \
  curl \
  file
```

Then: `pnpm tauri build`. Artifacts land under `src-tauri/target/release/bundle/` (`deb/` and `appimage/` folders).

### Optional Fedora `.rpm`

`rpmbuild` is Fedora-first. Either build on Fedora, or cherry-pick the target only when tooling exists:

```bash
pnpm exec tauri build -b rpm
```

(Adjust merged config if you want rpm always.)

## Windows NSIS + MSI

Requires **Microsoft C++ Build Tools**, **Rust MSVC toolchain**, and (for MSI) WiX tooling as described by Tauri upstream. Typical command running inside **cmd/PowerShell** on Windows:

```bash
pnpm tauri build
```

NSIS emits a graphical installer (`bundle/nsis`). MSI output lives under `bundle/msi`; if MSI build fails locally, ships can still distribute NSIS/AppImage/deb/DMG selectively.

Ensure **WebView2** is installed on target machines — the installers created by modern Tauri target the Evergreen WebView2 runtime described upstream.

## GitHub Actions

[`.github/workflows/bundles.yml`](../.github/workflows/bundles.yml) uploads `src-tauri/target/release/bundle/` per runner. Linux/Windows use `pnpm exec tauri build --ci`; **macOS** calls `scripts/tauri-bundle-macos-dmg.sh` to mitigate flaky `hdiutil` teardown. Trigger manually or push tag `v*`.
