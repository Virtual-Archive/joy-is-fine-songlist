# Joy_is_fine Song List Editor Worker

Password-protected Cloudflare Worker that reads and updates `data/songs.json` in
`Virtual-Archive/joy-is-fine-songlist` through the GitHub Contents API.

The public website does not need this Worker. If the Worker is not deployed, the
website still works and the editor entry shows a configuration message.

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | No | Returns `{ "ok": true }` |
| `POST` | `/api/login` | Password | Returns a short-lived session JWT |
| `GET` | `/api/editor/songs` | Bearer token | Reads current songs and file SHA |
| `PUT` | `/api/editor/songs` | Bearer token | Validates and commits the full song list |

`GET /api/editor/songs` returns:

```json
{ "success": true, "songs": [], "sha": "<40-char file sha>", "branch": "main" }
```

`PUT /api/editor/songs` body:

```json
{
  "expectedSha": "<sha from the last read>",
  "songs": [{ "id": 1, "title": "爱爱爱", "artist": "方大同" }]
}
```

The Worker ignores any repository, branch, or file path supplied by the browser;
those values come only from the Worker configuration.

## Configuration

Ordinary variables in `wrangler.jsonc`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `GITHUB_OWNER` | `Virtual-Archive` | Repository owner |
| `GITHUB_REPO` | `joy-is-fine-songlist` | Repository name |
| `GITHUB_BRANCH` | `main` | Branch to read/write |
| `GITHUB_FILE_PATH` | `data/songs.json` | Fixed file path |
| `ALLOWED_ORIGINS` | `https://virtual-archive.github.io` | Comma-separated exact CORS origins |
| `SESSION_TTL_SECONDS` | `1800` | Session lifetime in seconds |
| `GIT_AUTHOR_NAME` | `Virtual-Archive` | Commit author/committer name |
| `GIT_AUTHOR_EMAIL` | `virtual-archive@example.invalid` | Commit author/committer email |

Required Secrets:

| Secret | Purpose |
| --- | --- |
| `EDITOR_PASSWORD` | Shared editor password; at least 8 characters, 16+ recommended |
| `GITHUB_TOKEN` | Fine-grained PAT with Contents: Read and write on this repository only |
| `SESSION_SIGNING_KEY` | HMAC-SHA256 signing key; at least 32 characters |

Generate a signing key locally, for example:

```bash
openssl rand -base64 48
```

Never put real values in `wrangler.jsonc`, source files, README, Git, or chat.
`.dev.vars` is gitignored and is for local development only.

## Local development

```bash
cd worker
npm ci
cp .dev.vars.example .dev.vars
# Edit .dev.vars with local test values. Do not commit it.
npm test
npm run check        # Wrangler dry-run bundle/config validation
npm run dev          # local Worker on http://127.0.0.1:8787 by default
```

For local frontend testing, point `assets/config.js` at `http://127.0.0.1:8787`
and serve the repository root with `python3 -m http.server 8000`. The local
`ALLOWED_ORIGINS` in `.dev.vars` should include `http://localhost:8000` and
`http://127.0.0.1:8000`.

Local test credentials are fake values from `.dev.vars`; they never leave the
local machine.

## First deployment

`wrangler` is installed locally as a dev dependency; do not install it globally.

```bash
cd worker
npx wrangler login
npm run deploy
```

The first deploy intentionally has no Secrets yet. `/api/health` returns 200,
while login and editing return `503 service_unconfigured`. Then set the secrets:

```bash
npx wrangler secret put EDITOR_PASSWORD
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put SESSION_SIGNING_KEY
```

`wrangler secret put` prompts for the value and does not echo it. Do not paste
the values into this conversation or any repository file.

The deployment prints a `workers.dev` URL shaped like:

```text
https://joy-songlist-editor.<account-subdomain>.workers.dev
```

Put that URL into `assets/config.js`:

```js
window.SONGLIST_EDITOR_CONFIG = {
  workerUrl: "https://joy-songlist-editor.<account-subdomain>.workers.dev",
};
```

Then commit and push the frontend change through the normal review process,
and wait for GitHub Pages to publish.

## GitHub token

Create a fine-grained personal access token:

- Resource owner: `Virtual-Archive`
- Repository access: only `Virtual-Archive/joy-is-fine-songlist`
- Repository permission: **Contents: Read and write**
- No other permissions are required.

The Worker only calls:

- `GET https://api.github.com/repos/{owner}/{repo}/contents/{path}`
- `PUT https://api.github.com/repos/{owner}/{repo}/contents/{path}`

It sends `X-GitHub-Api-Version: 2026-03-10`.

Commits are created with the configured `GIT_AUTHOR_*` identity. The GitHub
account that owns the token may still appear in platform records such as
deployments or audit logs; commit metadata alone is not complete anonymity.

## CORS

Production:

```text
https://virtual-archive.github.io
```

Local development:

```text
http://localhost:8000
http://127.0.0.1:8000
```

`ALLOWED_ORIGINS` is an exact whitelist. The Worker never returns a wildcard
origin and includes `Vary: Origin`. `OPTIONS` preflight allows only
`Content-Type` and `Authorization`.

CORS controls browser access; the Bearer token and password check control
authorization. Do not rely on CORS as authentication.

## Rate limiting

Two Cloudflare Rate Limiting bindings are configured:

| Binding | Limit | Protected endpoint |
| --- | --- | --- |
| `LOGIN_RATE_LIMITER` | 5 requests / 60 seconds | `/api/login` |
| `SAVE_RATE_LIMITER` | 20 requests / 60 seconds | `PUT /api/editor/songs` |

The keys include the client IP. Cloudflare's Rate Limiting API is approximate
and counts separately per Cloudflare location; it is not a strict global
counter. For a strict global limit, a Durable Object would be required.

## Session and request security

- JWT: HS256, issuer/audience `joy-songlist-editor`, subject `editor`, scope
  `songs:write`, 30-minute default lifetime.
- Password comparison uses SHA-256 digests and a constant-time byte comparison.
- Every protected request re-verifies signature, issuer, audience, expiry, and
  scope.
- Request bodies are capped at 256 KB (login at 4 KB).
- Song data is validated server-side: array shape, positive unique integer IDs,
  non-empty trimmed title/artist, 200-character limit, maximum 1000 songs,
  unknown-field rejection, invalid Unicode/control-character rejection.
- The Worker returns generic errors and never returns the GitHub token, raw
  GitHub errors, or stack traces.
- API responses use `Cache-Control: no-store`.

## Optimistic concurrency

The editor reads `sha` with the current file. Saves send that SHA. GitHub
rejects a stale SHA with `409`/`422`; the Worker returns `409 conflict` and the
frontend keeps the local edits, offers JSON/CSV export, and can reload the
remote data.

If a network timeout occurs after a PUT, the Worker re-reads the remote file and
compares both content and SHA. If the remote content matches the intended write
and the SHA changed, it reports a recovered success instead of encouraging a
duplicate save.

## Error codes

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `invalid_json` / `invalid_request` / `invalid_sha` | Malformed request |
| 401 | `invalid_credentials` / `unauthorized` / `token_expired` | Bad password or session |
| 403 | `origin_not_allowed` / `forbidden` | CORS origin or scope denied |
| 404 | `not_found` | Unknown route |
| 405 | `method_not_allowed` | Wrong HTTP method |
| 409 | `conflict` | GitHub file SHA is stale |
| 413 | `payload_too_large` | Body exceeds the limit |
| 415 | `unsupported_media_type` | Body is not JSON |
| 422 | `validation_failed` | Song data is invalid |
| 429 | `rate_limited` | Login/save rate limit |
| 502/503 | `github_*` / `service_unconfigured` | Upstream or configuration failure |

## Tests

```bash
cd worker
npm test
```

The Node test suite covers validation, authentication/JWT behavior, CORS,
rate-limit mocks, GitHub status mapping, SHA conflicts, UTF-8 Base64, request
size limits, network-failure recovery, and configuration failures.

`npm run check` performs a Wrangler dry-run without deploying. It verifies the
configuration schema, rate-limit bindings, and bundle size.

## Operational notes

- Do not commit `.dev.vars`, `node_modules`, `.wrangler`, or `dist`.
- Rotate `EDITOR_PASSWORD`, `GITHUB_TOKEN`, and `SESSION_SIGNING_KEY` if they are
  exposed. Rotating the signing key invalidates all current sessions.
- Use the Cloudflare dashboard or `wrangler secret put` to update secrets.
- The Worker does not log passwords, tokens, or full request headers.
- GitHub Pages publishing can lag behind the GitHub commit; the frontend polls
  `data/songs.json` with a cache-busting query and reports the two states
  separately.
