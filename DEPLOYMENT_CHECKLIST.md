# Deployment & Acceptance Checklist

本清单用于 **初次部署、重新部署、生产验收和回滚**。所有命令以仓库根目录
`joy-is-fine-songlist/` 为起点；Worker 命令先 `cd worker`。

> 标记说明：
> - `[只读]`：不修改歌曲数据，可能发起只读 HTTP 请求或创建登录会话。
> - `[写入生产数据]`：会修改 `data/songs.json`、产生 GitHub Commit，并触发 Pages 发布。
> - `[生产配置变更]`：会修改 Worker 版本、Secrets、域名或仓库配置。
>
> 不要把真实密码、GitHub Token、签名密钥写入本文件、Git、Issue 或聊天。

## 当前生产值（只读参考）

| 配置 | 当前值 |
| --- | --- |
| Worker 名称 | `joy-songlist-editor` |
| Worker URL | `https://joy-songlist-editor.virtual-archive.workers.dev` |
| GitHub 仓库 | `Virtual-Archive/joy-is-fine-songlist` |
| 生产分支 | `main` |
| 权威数据文件 | `data/songs.json` |
| 前端来源 / CORS | `https://virtual-archive.github.io` |
| 域名状态 | `workers.dev`，未购买独立域名 |
| Secrets 名称 | `EDITOR_PASSWORD`、`GITHUB_TOKEN`、`SESSION_SIGNING_KEY` |

通用命令使用 `<worker-url>` 或 `<account-subdomain>` 占位符；当前实际地址以上表为准。

## 当前完成状态

| 项目 | 状态 |
| --- | --- |
| Worker 生产部署 | 已完成 |
| 三个 Secrets 名称配置 | 已完成（值不可读取） |
| `virtual-archive.workers.dev` 子域迁移 | 已完成 |
| Git commit / push | 已完成（`1e65649`） |
| GitHub Pages 前端发布 | 已完成（线上有编辑入口和新 Worker URL） |
| Health / CORS / 非法来源 / 未授权 / 错误密码只读验证 | 已完成 |
| 正确密码生产登录 | **待验收** |
| 真实 GitHub API 读取 | **待验收** |
| 真实 GitHub API 写入 / Commit 自动产生 | **待验收** |
| Pages 数据自动更新 | **待验收** |
| 409 冲突生产验收 | **待验收**（本地 Mock 已覆盖） |
| 第二设备验收 | **待验收** |
| 主播实际验收 | **未开始** |
| 96 首歌曲一致性 | 已完成；编辑器尚未修改生产数据 |

> 状态快照：2026-12-03。`1e65649` 是功能代码提交；本文件更新本身可能产生后续提交，
> 以 `git log` 和线上实际状态为准。

---

## A. 初次部署前准备

**目的**：确认本地代码、数据、Node 版本和权限，避免把未验证版本部署到生产。

**操作**

```bash
# 只读
git status --short --branch
git remote -v
node --version
python3 --version

# 本地验证
cd worker
npm ci
npm test
npm run check

cd ..
python3 scripts/sync_song_data.py --check
```

**预期**

- 分支为 `main`，远程为 `Virtual-Archive/joy-is-fine-songlist`。
- Node.js ≥ 22.12.0（Wrangler 4.170.0 要求）。
- Worker 单元测试全部通过；`npm run check` 只做 dry-run，不部署。
- JSON/CSV 96 首一致。

**失败排查**

- Node 版本过低：升级到 22.12+。
- `npm ci` 失败：确认 `worker/package-lock.json` 存在，网络可用。
- 数据不一致：先运行 `--check`，不要直接导入覆盖。
- 工作区有未审查改动：停止部署，先完成代码审查。

---

## B. Cloudflare Worker 部署

**目的**：创建或更新 Worker 代码。`[生产配置变更]`，但不修改歌曲数据。

**操作**

```bash
cd worker
npx wrangler login
npm run deploy
```

**预期**

- Wrangler 输出 Worker URL，形状为
  `https://joy-songlist-editor.<account-subdomain>.workers.dev`。
- 当前生产地址应为 `https://joy-songlist-editor.virtual-archive.workers.dev`。
- 首次部署、尚未配置 Secrets 时：`/api/health` 返回 200，登录返回 503（fail closed）。

**失败排查**

- 未登录：重新执行 `npx wrangler login`。
- Worker 名称不符：检查 `worker/wrangler.jsonc` 的 `name`。
- 子域不符：检查 Cloudflare 账户的 `workers.dev` 子域设置，不要在代码里硬编码账户 ID。
- 部署成功但 URL 不通：等待 DNS/传播，再检查 Cloudflare 控制台。

---

## C. Secrets 配置

**目的**：配置密码、GitHub Token 和 JWT 签名密钥。`[生产配置变更]`。

**操作**

```bash
cd worker
npx wrangler secret put EDITOR_PASSWORD
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put SESSION_SIGNING_KEY
npx wrangler secret list
```

**预期**

- `wrangler secret list` 只显示三个名称，不显示值。
- 缺少任意一个 Secret 时，登录/编辑接口返回 503，而不是绕过验证。
- 错误密码返回 401 `invalid_credentials`，说明配置已加载。

**失败排查**

- 503：检查名称拼写和 `wrangler secret list`。
- 401：密码错误，或 `EDITOR_PASSWORD` 已更换但使用了旧密码。
- 不读取 Secret 值；不要使用 `wrangler secret get` 把值输出到终端或聊天。

**轮换**：见 M 节。`SESSION_SIGNING_KEY` 轮换会使现有会话全部失效。

---

## D. GitHub Token 创建与最小权限

**目的**：让 Worker 仅能读写目标仓库的 `data/songs.json`。`[生产配置变更]`。

**操作**

1. 打开 https://github.com/settings/personal-access-tokens/new
2. Resource owner：`Virtual-Archive`
3. Repository access：仅 `Virtual-Archive/joy-is-fine-songlist`
4. Repository permissions：仅 **Contents: Read and write**
5. 设置到期时间（例如 90 天），保存到密码管理器。
6. 如组织要求审批，先在组织设置中批准该 Token。
7. 写入 Cloudflare：

```bash
cd worker
npx wrangler secret put GITHUB_TOKEN
```

**预期**

- Token 没有其他仓库或无关权限。
- Worker 能读取和写入目标文件；实际读取/写入验收见 H、I 节。

**失败排查**

- 401/403：Token 失效、未批准、仓库或 Contents 权限不正确。
- 404：仓库名、分支或文件路径配置错误。
- 不要为了排错扩大 Token 权限；先检查 `worker/wrangler.jsonc` 和 GitHub Token 设置。

---

## E. 前端 Worker URL 配置

**目的**：让公开页面指向正确的 Worker。`[生产配置变更]`，不修改歌曲数据。

**操作**

编辑 `assets/config.js`：

```js
window.SONGLIST_EDITOR_CONFIG = {
  workerUrl: "<worker-url>",
};
```

当前生产值：

```js
workerUrl: "https://joy-songlist-editor.virtual-archive.workers.dev"
```

不要添加末尾 `/`。该文件只包含公开 URL，不含任何 Secret。

然后按 F 节提交、推送并等待 Pages 发布。

**预期**

- 线上 `https://virtual-archive.github.io/joy-is-fine-songlist/assets/config.js`
  返回新 URL。
- 页面出现「编辑歌单」入口，登录框可打开。

**失败排查**

- 仍提示“服务未配置”：检查 Pages 是否已发布新提交、浏览器缓存、config 路径。
- CORS 错误：检查 Worker 的 `ALLOWED_ORIGINS` 是否为 `https://virtual-archive.github.io`。
- 不要使用旧的个人 `workers.dev` 子域。

---

## F. Git Commit / Push

**目的**：发布前端和 Worker 代码变更。`[仓库变更]`，不直接修改歌曲数据。

**操作**

```bash
git status --short
git diff
# 确认没有 .dev.vars、Token、构建产物后：
git add -A
git status --short
git diff --cached --check
git diff --cached --stat
git commit -m "feat: add password-protected song list editor"
git push origin main
```

**预期**

- 暂存区只包含已审查文件；不包含 `.dev.vars`、`node_modules`、`.wrangler`、`dist` 或 `data/backups`。
- 远程 `origin/main` 与本地 HEAD 一致。
- 当前已完成的提交为 `1e65649 feat: add password-protected song list editor`。

**失败排查**

- Push 被拒：先 `git pull --rebase` 前确认没有未审查改动；不要 force push。
- 提交了敏感文件：停止推送；按 Secret 轮换流程处理，并评估历史清理。
- 当前状态：此步骤已经完成；本节用于未来变更或重新部署。

---

## G. GitHub Pages 发布验证

**目的**：确认前端静态文件和 `songs.json` 已由 Pages 发布。`[只读]`。

**操作**

```bash
curl -I https://virtual-archive.github.io/joy-is-fine-songlist/
curl -sS https://virtual-archive.github.io/joy-is-fine-songlist/assets/config.js
curl -sS https://virtual-archive.github.io/joy-is-fine-songlist/data/songs.json | head
```

在 GitHub 仓库的 **Actions / Pages** 查看 `pages build and deployment` 状态。

**预期**

- 页面 HTTPS 200。
- `assets/config.js` 指向 `https://joy-songlist-editor.virtual-archive.workers.dev`。
- 页面包含「编辑歌单」入口。
- Pages 构建状态为成功。

**失败排查**

- 404：检查 Pages Source 是否为 `main` / `(root)`。
- 旧内容：等待 CDN/构建，使用 `?v=timestamp` 破坏缓存。
- 构建失败：查看 Pages 构建日志；`.nojekyll` 应存在于根目录。

---

## H. 登录功能验收

**目的**：确认密码认证和会话流程。正确登录只创建会话，**不写入歌曲数据**。

**操作**

1. 打开 https://virtual-archive.github.io/joy-is-fine-songlist/
2. 点击「编辑歌单」。
3. 先输入错误密码。
4. 再输入正确密码（由密码保管人操作，不写入文档）。

**预期**

- 错误密码：通用错误，不泄露内部信息，不打开编辑器。
- 正确密码：打开编辑器，加载当前歌曲和 SHA。
- 关闭/刷新后 Token 清除，需要重新登录。
- 登录请求受到 5 次/60 秒限流；超限返回 429。

**失败排查**

- 401：密码错误或 Secret 未更新。
- 429：等待限流窗口结束。
- 503：Worker 配置/Secrets 不完整。
- CORS：检查来源是否为 `https://virtual-archive.github.io`。
- 当前状态：**正确密码生产登录待验收**；错误密码只读验证已完成。

---

## I. 歌单真实写入验收

> ⚠️ **高风险：本节会修改生产 `data/songs.json`、产生 GitHub Commit，并触发 Pages 发布。**
> 只在获得主播/维护者明确授权后执行，并使用一次性测试歌曲。`[写入生产数据]`

**操作**

1. 登录编辑器。
2. 添加一首明确标记的临时歌曲，例如 `测试歌曲-删除我` / `测试歌手`。
3. 保存，等待状态「GitHub 保存成功」，再等待「网站已更新」。
4. 检查 GitHub 提交记录：应出现 `Update song list ... via editor`。
5. 检查公开页面/JSON：临时歌曲应出现。
6. 删除临时歌曲，再次保存，等待 Pages 更新。
7. 确认临时歌曲从公开 JSON 消失，提交历史保留。

**预期**

- 保存成功返回 `commitSha`、`contentSha`。
- GitHub Commit 作者/提交者为 `Virtual-Archive`（平台可能显示实际操作账号）。
- Pages 发布后公开 JSON 与编辑器内容一致。
- 清理测试歌曲后数据回到原状。

**失败排查**

- 409：远程已变化；先导出本地内容，再重新加载远程，不要强制覆盖。
- 502/503：GitHub API、Token 权限或网络异常；检查 Worker 日志和 Secret。
- 保存成功但页面未更新：等待 Pages；检查 Pages 构建状态。
- 当前状态：**真实写入、Commit 自动产生、Pages 数据自动更新均待验收**。

---

## J. 冲突处理验收

> ⚠️ 生产冲突测试可能需要制造第二次数据变更；优先在本地 Mock 环境验证。`[写入生产数据]`（若在生产执行）

**操作（安全优先）**

1. 在编辑器 A 中加载歌单并修改本地内容，不保存。
2. 用编辑器 B 或 GitHub 网页端修改同一 `songs.json` 并提交。
3. 回到 A 保存，触发期望 SHA 不一致。
4. 确认 A 显示冲突面板，本地编辑仍在。
5. 导出 A 的 JSON/CSV。
6. 点击“重新加载远程数据”，再重新整理并保存。
7. 清理测试改动。

**预期**

- 返回 409，不自动覆盖远程。
- 本地内容保留，可导出。
- 重新加载后获得新 SHA，可再次保存。

**失败排查**

- 未出现冲突：确认两次变更都已完成 Commit，且编辑器 A 使用的是旧 SHA。
- 本地内容丢失：停止操作，检查导出文件和 Git 历史。
- 当前状态：**生产冲突待验收**；本地 Mock E2E 已覆盖。

---

## K. 主播交付

**目的**：让主播独立维护歌单，同时不暴露基础设施凭据。

**操作**

- 通过私密渠道交付：公开歌单 URL、编辑入口说明、编辑密码。
- 不交付：GitHub Token、`SESSION_SIGNING_KEY`、Cloudflare 账号、Worker Secret。
- 演示：登录、添加、修改、排序、删除、保存、导出、冲突处理。
- 建议主播首次登录后修改密码（由维护者执行 C 节）。

**预期**

- 主播能独立完成一次保存并看到「网站已更新」。
- 主播不接触 Git、GitHub API、Python、CSV 或 Cloudflare。

**失败排查**：登录 401/429/503 见 H 节；保存失败见 I 节。

**当前状态：未开始。**

---

## L. 故障恢复与回滚

### L1. 回滚一次歌曲数据提交

`[写入生产数据]`

```bash
git log --oneline -- data/songs.json
git show <commit>:data/songs.json
git revert <commit>
git push origin main
```

预期：新提交恢复旧数据；Pages 自动重建。失败时检查冲突和 Pages 日志。

### L2. 从 CSV/备份恢复

```bash
python3 scripts/sync_song_data.py --check
python3 scripts/sync_song_data.py --import-csv --confirm
```

导入前会自动写入 `data/backups/`。高风险：会覆盖权威 JSON；先导出当前 JSON/CSV。

**失败排查**：先看 `--check` 的错误行号；不要绕过校验直接改 JSON。若备份存在，
可从 `data/backups/` 或 Git 历史恢复。

### L3. 回滚 Worker 版本

在 Cloudflare 控制台的 Worker 部署/版本页面回滚到上一版本。不要删除 Worker，除非确定要关闭编辑器。

**失败排查**：确认回滚的是目标 Worker；CORS、Secrets 和 `assets/config.js` 地址不会随
Worker 代码版本一起回滚，需要分别核对。

### L4. Token/Secret 故障

按 M 节轮换 Token 或 Secret；不要通过降低 CORS 或关闭认证来临时恢复。

**失败排查**：如果轮换后仍 503，检查 Secret 名称和 `wrangler secret list`；如果只是
401，检查密码是否已通知主播以及旧 JWT 是否已过期。

---

## M. Secret 轮换与 Token 到期维护

> `[生产配置变更]`，不修改歌曲数据。所有值只在 Cloudflare 控制台或 `wrangler secret put` 的隐藏提示中输入。

### M1. 更新编辑密码

```bash
cd worker
npx wrangler secret put EDITOR_PASSWORD
```

- 新密码立即用于后续登录。
- 已签发的 JWT 在到期前仍可能有效；如需立即让所有会话失效，同时轮换 `SESSION_SIGNING_KEY`。
- 交付新密码给主播，不记录在仓库。

### M2. 更新 GitHub Token

1. 创建新的 Fine-grained Token（D 节权限）。
2. `npx wrangler secret put GITHUB_TOKEN`。
3. 用正确密码登录并执行一次只读 `GET /api/editor/songs` 验证。
4. 确认无误后，在 GitHub 撤销旧 Token。
5. 记录到期时间并设置提醒。

### M3. 轮换签名密钥

```bash
cd worker
npx wrangler secret put SESSION_SIGNING_KEY
```

这会立即使所有旧 JWT 失效，主播需要重新登录。密钥至少 32 字符，建议使用 `openssl rand -base64 48`。

### M4. 验证

- `GET /api/health` → 200
- 错误密码 → 401（不是 503）
- 正确密码登录 → 打开编辑器
- 只读 GET → 返回歌曲和 SHA
- 如已授权，执行一次最小写入测试（I 节）并清理

**失败排查**：503 优先检查 Secret 名称/长度和 `wrangler secret list`；401 检查新密码
是否已生效；轮换签名密钥后仍能使用旧会话，说明旧 JWT 尚未过期或被其他配置放行，
立即检查 Worker 版本和 Secret。

---

## 部署后安全检查

- [ ] `git status` 不含 `.dev.vars`、Token 或 Secret 文件。
- [ ] `assets/config.js` 只含公开 Worker URL。
- [ ] 线上 Worker 使用 HTTPS。
- [ ] `ALLOWED_ORIGINS` 精确为 `https://virtual-archive.github.io`。
- [ ] 非法来源 OPTIONS 返回 403 且无 `Access-Control-Allow-Origin`。
- [ ] 未授权 `GET /api/editor/songs` 返回 401。
- [ ] 登录和保存限流启用。
- [ ] GitHub Token 仅限目标仓库和 Contents 读写。
- [ ] 编辑密码未在其他地方复用。
- [ ] 如 Secret 曾在聊天/日志/截图出现，已轮换。

## 相关文档

- [README.md](README.md)：项目总览、当前状态、架构、数据模型
- [worker/README.md](worker/README.md)：Worker API、认证、GitHub API、限流、测试
- [PROJECT_OPERATIONS.md](PROJECT_OPERATIONS.md)：日常维护、健康检查、备份恢复、子域迁移
