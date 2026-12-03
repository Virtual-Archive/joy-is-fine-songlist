# Deployment Checklist

This checklist is for the maintainer. The Worker and frontend implementation is
prepared locally; production deployment requires your Cloudflare and GitHub
account actions.

Do not paste real passwords, GitHub tokens, or signing keys into this file, a
Git commit, an issue, or a chat message.

## 0. Prerequisites

- [ ] Node.js 22.12 or newer (required by Wrangler 4.170.0).
- [ ] Access to the `Virtual-Archive` GitHub organization.
- [ ] Cloudflare account with Workers enabled.
- [ ] A long random editor password (16+ characters recommended).
- [ ] A random signing key (32+ characters; `openssl rand -base64 48`).

## 1. Verify locally

```bash
cd worker
npm ci
npm test
npm run check
```

Expected:

- All Node tests pass.
- Wrangler dry-run reports the two rate-limit bindings and the configured vars.
- No deployment is created by `npm run check`.

Verify the data tools from the repository root:

```bash
python3 scripts/sync_song_data.py --check
```

Expected: `一致：JSON 与 CSV 均为 96 首...`.

## 2. Create the GitHub token

1. Open https://github.com/settings/personal-access-tokens/new
2. Resource owner: `Virtual-Archive`.
3. Repository access: only `Virtual-Archive/joy-is-fine-songlist`.
4. Repository permissions: **Contents: Read and write** only.
5. Set a short expiration (for example 90 days) and save the token in a password
   manager. Do not paste it into the agent chat.

If the organization requires approval for fine-grained tokens, approve it in the
organization settings before continuing.

## 3. Sign in to Cloudflare

```bash
cd worker
npx wrangler login
```

This opens a browser. Use the account that should own the Worker. Do not install
Wrangler globally.

## 4. First deployment (no secrets yet)

```bash
cd worker
npm run deploy
```

Expected: Wrangler prints a URL like:

```text
https://joy-songlist-editor.<account-subdomain>.workers.dev
```

At this point `/api/health` works, but login returns `503` because secrets are
not configured. This is intentional fail-closed behavior.

Verify:

```bash
curl https://<worker-url>/api/health
# {"ok":true}
```

## 5. Set the three Secrets

Run each command and paste the value at the hidden prompt:

```bash
npx wrangler secret put EDITOR_PASSWORD
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put SESSION_SIGNING_KEY
```

Verify the names (values are not shown):

```bash
npx wrangler secret list
```

Expected names: `EDITOR_PASSWORD`, `GITHUB_TOKEN`, `SESSION_SIGNING_KEY`.

If you change a secret later, the new value applies to subsequent logins or
requests. Rotating `SESSION_SIGNING_KEY` invalidates all existing sessions.

## 6. Point the frontend at the Worker

Edit `assets/config.js`:

```js
window.SONGLIST_EDITOR_CONFIG = {
  workerUrl: "https://joy-songlist-editor.<account-subdomain>.workers.dev",
};
```

Do not add a trailing `/`. This file contains no secret.

## 7. Commit and publish the frontend change

Review the diff, then commit and push through your normal process:

```bash
git status
git diff
# after reviewing the full diff and confirming no secret files:
git add -A
git status
git commit -m "Add password-protected song list editor"
git push origin main
```

Wait for GitHub Pages to build and publish the new commit.

## 8. Production verification

### Public page

- [ ] https://virtual-archive.github.io/joy-is-fine-songlist/ loads over HTTPS.
- [ ] The song list shows 96 songs without logging in.
- [ ] Search, artist filter, random, copy, and clear filters still work.
- [ ] Mobile layout has no horizontal overflow.

### Editor

- [ ] Clicking `编辑歌单` opens the login dialog.
- [ ] A wrong password shows a generic error and does not open the editor.
- [ ] The correct password opens the editor with the current list.
- [ ] Add a disposable test song, save, and wait for `网站已更新`.
- [ ] Refresh the public page and confirm the test song appears.
- [ ] Edit the test song, save, refresh, and confirm the change.
- [ ] Move the test song, save, refresh, and confirm the order.
- [ ] Delete the test song, save, refresh, and confirm removal.
- [ ] Close and reopen the editor; the token is cleared and login is required.
- [ ] On a second browser/device, confirm the saved data is visible.
- [ ] If a conflict can be simulated, confirm the conflict panel appears and
      local edits are not silently overwritten.

### GitHub history

- [ ] `git log --oneline -- data/songs.json` shows editor commits.
- [ ] The commit author/committer is `Virtual-Archive` (platform records may
      still show the operating account).
- [ ] A previous `songs.json` can be viewed in GitHub history.

## 9. Hand over to the streamer

Give the streamer:

- The editor URL (the public song list URL).
- The `编辑歌单` entry point.
- The editor password through a private channel.

Do not give the streamer the GitHub token, signing key, Cloudflare credentials,
or Worker secret values. The streamer only needs the password.

## 10. Rollback and recovery

### Revert a bad song data commit

```bash
git log --oneline -- data/songs.json
git show <commit>:data/songs.json
git revert <commit>
git push origin main
```

Or restore the previous file content in the GitHub UI and commit it. Wait for
Pages to publish.

### Restore from the editor export

The editor can export JSON/CSV at any time, including during a conflict. Import a
CSV with:

```bash
python3 scripts/sync_song_data.py --import-csv --confirm
```

This creates a backup of the current JSON under `data/backups/` (gitignored).

### Worker rollback

Use the Cloudflare dashboard's Worker version/deployment controls to roll back a
Worker version. Do not delete the Worker unless you also intend to disable the
editor.

## 11. Security checks before handover

- [ ] `git status` shows no `.dev.vars`, token, or secret file.
- [ ] `grep -R -E "github_pat_[A-Za-z0-9_]{20,}" . --exclude-dir=.git --exclude-dir=node_modules --exclude=.dev.vars.example`
      returns nothing in committed files.
- [ ] `assets/config.js` contains only the public Worker URL.
- [ ] The Worker is reachable only over HTTPS.
- [ ] `ALLOWED_ORIGINS` is exactly `https://virtual-archive.github.io` in
      production.
- [ ] The GitHub token is scoped to this repository and Contents only.
- [ ] Rate limiting is enabled for login and save.
- [ ] The editor password is not used anywhere else.
- [ ] If any secret was exposed in chat, logs, or a screenshot, rotate it.

## 12. Current implementation status

- [x] Local Worker code, frontend editor, data migration, tests, and docs.
- [x] Local unit tests and browser integration tests against a mock GitHub.
- [x] Wrangler configuration dry-run.
- [ ] Cloudflare resource creation and production deployment (your action).
- [ ] Production GitHub API write (your action).
- [ ] Production Pages update (your action).
- [ ] Streamer acceptance (your action).
