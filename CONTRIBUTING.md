# Contributing

Issues and PRs focused on syncing, pipelines, analytics, promotion helpers, UX polish are welcome—keep unrelated refactors separated.

## Process

1. Open an issue referencing the phased roadmap snippet from `README`.
2. Run `pnpm build` locally + `cargo clippy`.
3. PR description should articulate user-visible behavior and note any PAT scope deltas.
4. If UI strings change add **both** `src/i18n/locales/en.json` **and** `tr.json`; prefer keys under `app.*`.

## Coding conventions

- Match existing layout (`features/` per capability).
- Do not expand dependency surface without rationale.
- When touching sanitize logic for workspace folders mirror updates in **`src/lib/pathUtils.ts` + Rust `clone_or_pull`**.

### Internationalization reminders

Avoid hard-coded literals in JSX; pass through `react-i18next` where user-visible.
