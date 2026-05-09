# Security & privacy posture

Pat tokens **never** live in plaintext project files tracked by Git. Tokens are routed through Rust `keyring` helpers so they land in OS secure storage (Credential Management / Secret Service / Keychain depending on OS).

### Recommended PAT scopes

- **GitHub (read-heavy experiences):**
  - `repo` scope for cloning private repos.
  - `read:org` for organization listing.
  - `actions:read` recommended for actionable pipeline dashboards.
  - `actions:write` **only** if you deliberately enable workflow dispatch.
- **GitLab:**
  - `read_api`, `read_repository` for clones + listing.
  - Additional `write_repository` / `api` only when pipeline creation endpoints are exercised.

Least privilege beats convenience: create separate bots or fine-grained tokens per environment.

### Reporting vulnerabilities

Responsible disclosure expectation:

1. **Do NOT** create a public issue with exploitation details until maintainers acknowledged receipt.
2. Email security inquiries through your fork maintainer mailbox or open a private security advisory (GitHub) — supply reproduction steps minimally.

### Operational guidance

Rotate tokens after desktop compromise. Local SQLite cache carries non-secret metadata (`pipelines:${provider}:...`). Delete `app.db` in the Application Support folder if wiping history is mandated.
