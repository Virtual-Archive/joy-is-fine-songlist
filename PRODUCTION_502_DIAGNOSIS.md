# Production 502 Diagnosis

- 诊断日期：2026-12-03
- 仓库：`Virtual-Archive/joy-is-fine-songlist`
- 分支 / HEAD：`main` / `1e65649`
- Worker：`joy-songlist-editor`
- Worker URL：`https://joy-songlist-editor.virtual-archive.workers.dev`
- 数据文件：`data/songs.json`

> 本报告只做只读诊断。未修改源码、歌曲数据、Cloudflare Secrets、GitHub Token 或 Git 提交。
> 未触发新的生产保存请求，未执行 GitHub PUT，未打印任何 Secret/JWT/密码。

## 1. 故障摘要

浏览器保存时返回 **HTTP 502**，前端显示：

```text
GitHub 数据服务暂时不可用。
```

请求路径：

```text
PUT https://joy-songlist-editor.virtual-archive.workers.dev/api/editor/songs
```

已确认：

- 502 是 **Worker 应用层返回的 JSON 错误**，不是 GitHub Pages、浏览器前端或 Cloudflare 边缘直接返回的 502。
- GitHub 上没有编辑器的数据 Commit，`data/songs.json` 仍是 96 首，测试歌曲未持久化。
- 没有部分成功、重复写入或数据损坏。
- Worker 的 GitHub 错误映射会把 GitHub 的多个 4xx 统一转换为 502，因此“502”本身不足以区分 GitHub 是 401、403、404 还是 422。
- 当前最可能的是 **GitHub Token 写入权限/组织批准问题**；其次是 GitHub 对提交元数据的 422。精确结论还差一个关键证据：单次 502 响应体中的 `error.code`。

## 2. 环境与版本

| 项目 | 实际值 |
| --- | --- |
| Git 分支 | `main` |
| 本地 HEAD | `1e65649 feat: add password-protected song list editor` |
| 远程 `origin/main` | `1e656492514472b56ce37c411acda91a807a8d41` |
| Worker 健康检查 | `GET /api/health` → `200 {"ok":true}` |
| Worker CORS 允许来源 | `https://virtual-archive.github.io` |
| 非法来源 OPTIONS | `403 origin_not_allowed`，无 ACAO |
| 未授权 GET | `401 unauthorized` |
| Worker Secrets 名称 | `EDITOR_PASSWORD`、`GITHUB_TOKEN`、`SESSION_SIGNING_KEY` |
| 数据文件当前 SHA | `c9a2e36583de2d5d25bf06c77dd3005edc7cd014` |
| 数据文件大小 | 7487 bytes |
| 公开页面 | 200，含「编辑歌单」入口 |

Secrets 只确认名称存在，没有读取值。Worker 代码版本与 Secrets 均已配置；健康检查、CORS 和认证前置逻辑正常。

## 3. 数据持久化检查

执行了只读检查：

```bash
git fetch origin main
git log origin/main --oneline --decorate -15
git log origin/main --oneline -- data/songs.json
git show origin/main:data/songs.json
```

并读取了 GitHub 公开 Contents API 和 commits API。

结果：

| 问题 | 结论 |
| --- | --- |
| 当前 GitHub 歌曲数量 | **96 首** |
| ID 范围 | 1–96，最大 ID 96 |
| 第 97 首测试歌曲「测试 / 测试」 | **不存在** |
| `data/songs.json` 最近提交 | `461fbc7 Add Joy_is_fine song list site` |
| 最近数据提交时间 | 2026-12-01T13:54:41Z |
| 编辑器产生的 Commit | **没有** |
| 保存失败前是否有部分成功 | **没有证据支持已写入** |
| 是否存在重复写入 | **没有**，远程无编辑器 Commit |
| 当前远程数据 SHA | `c9a2...`，96 首，未变化 |

结论：**测试歌曲没有持久化到 GitHub；远程数据完整，未发生部分写入或重复写入。** 测试歌曲目前只存在浏览器编辑器的内存状态中。

## 4. 前端请求链路

代码位置：`assets/main.js`。

### 保存流程

1. 用户点击保存 → `saveEditor()`。
2. `prepareEditorSongs()` 给临时歌曲分配正式 ID（例如 97）。
3. `apiRequest("/api/editor/songs", { method: "PUT", body: { expectedSha, songs } })`。
4. `apiRequest()` 自动附加 `Authorization: Bearer <JWT>`。
5. 只有 `response.ok` 才进入保存成功分支。
6. 失败时 `saveErrorMessage()` 读取 `data.error.message` 并显示，状态变为「保存失败」。
7. **不会自动重试 PUT**；每次点击保存只发送一次 PUT。
8. 保存成功后才调用 `pollPublish()`。

### 发布轮询

`pollPublish()`：

- 轮询的是 GitHub Pages 的 `data/songs.json?v=...`。
- **不调用** Worker `/api/editor/songs`。
- 轮询最多 24 次，间隔 3/5 秒。
- 轮询超时只显示「已保存到 GitHub，网站正在更新…」，不会把已保存状态改回失败。

### 关键结论

- **前端没有把保存和发布轮询混为同一个状态。** 当前故障发生在 PUT 阶段，发布轮询根本没有启动（因为没有成功响应）。
- 保存期间有 `editor.saving` 标记，按钮会禁用；失败后恢复可点击。浏览器里约 6 次 502 很可能是用户多次点击保存，不是自动重试。
- 前端不会自动重试 PUT，因此不会因为前端重试造成重复提交。
- 前端没有做“保存请求超时后自动重试”的逻辑。
- 前端把 502 的 Worker 错误信息直接显示为“GitHub 数据服务暂时不可用”，没有显示 `error.code`，导致无法直接从 UI 区分 GitHub 401/403/404/422。

### 6 次 502 的方法判断

目前无法从现有证据逐一确认每个 502 的 HTTP Method。代码上：

- 打开编辑器时的 `GET /api/editor/songs` 如果成功，编辑器显示 96 首。
- 保存时是 `PUT /api/editor/songs`。
- 发布轮询不经过 Worker。
- 前端没有自动 PUT 重试。

因此 6 次 502 最可能是多次手动保存的 PUT；但需要用 DevTools 的 Method 列确认，不能把“所有 502 都是 PUT”写成已确认事实。

## 5. Worker 后端执行链路

代码位置：`worker/src/index.js`、`worker/src/github.js`。

PUT 实际链路：

1. CORS 来源检查。
2. 路由匹配 `/api/editor/songs`。
3. 方法为 PUT。
4. `requireSession()` 验证 Bearer JWT。
5. `enforceRateLimit(SAVE_RATE_LIMITER)`。
6. 读取并限制请求体（最大 256 KB）。
7. 解析 JSON，要求 `expectedSha` 为 40 位十六进制。
8. `validateSongs()` 校验歌曲数组。
9. `putSongsFile()`：
   - 序列化 JSON（2 空格缩进、UTF-8、末尾换行）。
   - Base64 编码。
   - 发送 GitHub Contents API PUT。
10. GitHub 返回非 2xx 时，`mapResponseError()` 映射。
11. 对映射为 5xx 的错误（包括 502）会执行 `recoverAmbiguousWrite()`，重新 GET 远程文件并比较内容/SHA。
12. 返回统一 JSON 错误。

### GitHub 错误映射

| GitHub 上游 | Worker code | Worker HTTP |
| --- | --- | --- |
| 401 | `github_auth_failed` | 502 |
| 403（无 rate-limit 标记） | `github_forbidden` | 502 |
| 403（`x-ratelimit-remaining: 0`） | `github_rate_limited` | 503 |
| 404 | `github_not_found` | 502 |
| 409 | `conflict` | 409 |
| 422 且消息含 `sha`/`does not match` | `conflict` | 409 |
| 422 其他 | `github_validation_failed` | 502 |
| 429 | `github_rate_limited` | 503 |
| 5xx | `github_unavailable` | 503 |
| 网络/超时 | `github_unreachable` | 503 |
| 200 但 JSON 异常 | `github_invalid_response` | 502 |

因此浏览器看到 502 时，GitHub 上游最可能是 **401 / 403 / 404 / 422 或其他 4xx**。不可能是普通的 409（会显示冲突）或 429/5xx/网络超时（会是 503），也不像是正常 200。

### 额外发现

`putSongsFile()` 在映射错误状态 `>=500` 时调用 `recoverAmbiguousWrite()`。由于 401/403/404/422 都被映射为 502，它会对这些错误也做最多 3 次 GET 恢复检查。这些是服务端 GET，不是浏览器 PUT；不会写入数据，但会增加日志中的 GET 请求和延迟。不是本次 502 的根因，但属于可改进点。

## 6. GitHub API 调用结果

### 已确认

- GitHub 公开 API 显示 `data/songs.json` 仍是 96 首。
- 没有编辑器的数据 Commit。
- 分支 `main`：`protected: false`；rulesets 为空。
- 仓库：`archived: false`，`disabled: false`。
- 因此 **分支保护/仓库归档**不是本次 502 的原因。
- GET 编辑器读数据曾成功（编辑器显示 96 首），说明 Token 至少具备读取路径，Worker 的 GET → GitHub Contents API 基本正常。

### 未取得

- 没有取得单次 502 对应的 GitHub 上游 HTTP 状态码。
- 没有取得 GitHub 返回的原始错误体。
- 没有读取 GitHub Token 的权限元数据（不能读取 Secret 值）。

GitHub PUT 实际返回的 4xx 是 **401、403、404 还是 422**，目前没有直接证据。Worker 的响应体只有统一中文错误，无法从中区分。

## 7. Cloudflare 日志分析

已有 Wrangler Tail 记录：

```text
OPTIONS .../api/editor/songs - Ok
PUT     .../api/editor/songs - Ok
```

`Ok` 仅表示 Worker Invocation 正常结束，不代表 HTTP 200。实际浏览器收到 502。

当前 Worker 的日志缺口：

- 没有记录 GitHub 上游 HTTP 状态码。
- 没有记录 `GitHubError.code`。
- 没有记录 GitHub 请求 ID / 上游响应摘要。
- 没有记录请求 Method、响应状态、Cf-Ray 与 GitHub 调用的关联。
- 没有记录 `recoverAmbiguousWrite()` 的尝试次数和结果。
- 没有历史日志查询（`wrangler tail` 是实时的）。

本轮没有重新触发生产保存，也没有改代码增加日志。要确认根因，最小证据是：

1. 在现有 DevTools 的 Network 中找到一次 `PUT /api/editor/songs` 的 502。
2. 查看 Response 体中的 `error.code`（不是 JWT，也不是请求头）。
3. 记录 Method、Status、Cf-Ray。

预期可能是：

| response error.code | 对应 GitHub |
| --- | --- |
| `github_forbidden` | 403（权限/组织批准/写入权限） |
| `github_auth_failed` | 401（Token 无效/过期） |
| `github_not_found` | 404（Token 无仓库访问或路径/仓库配置） |
| `github_validation_failed` | 422（提交参数/SHA/内容/作者信息等） |
| `github_invalid_response` / `github_error` | 异常 200 或其他 4xx |

注意：Worker 的 `githubMessage()` 对上述大多返回同一句“GitHub 数据服务暂时不可用”，所以 UI 文案无法区分。

## 8. 现有测试结果

执行：

```bash
cd worker
npm test
```

结果：**43/43 通过**。

现有测试覆盖：

- 密码、JWT、过期、scope、错误签名。
- 歌曲校验、请求体大小、非法 Unicode、未知字段。
- GitHub PUT 401/403/404/422/429/500 映射。
- SHA 冲突 409。
- 网络失败后的恢复检查。
- CORS、限流、配置缺失。

### 测试缺口

1. **普通 403（无 rate-limit 头）→ 502 `github_forbidden`** 没有独立测试；现有 403 测试带 `x-ratelimit-remaining: 0`，预期 503。
2. GitHub **GET** 401/403/404 没有直接覆盖。
3. 前端收到 502 时的 UI/错误码展示没有覆盖。
4. “保存成功但 Pages 发布轮询失败”没有前端 E2E 覆盖。
5. 没有真实 GitHub API 读取/写入测试（按设计使用 Mock）。

### 临时本地模拟（未修改项目文件）

用现有 Worker handler + Mock GitHub 模拟上游响应：

| 模拟 GitHub PUT | Worker 结果 |
| --- | --- |
| 403（无 rate-limit 头） | **502 `github_forbidden`** |
| 401 | **502 `github_auth_failed`** |
| 422（提交参数） | **502 `github_validation_failed`** |
| 409 | 409 `conflict` |
| 429 | 503 `github_rate_limited` |
| 500 | 503 `github_unavailable` |

这证明：当前 502 与 GitHub 4xx 映射完全一致；不是 SHA 冲突或 GitHub 5xx/限流。

## 9. 根因及证据

### 9.1 已确认

1. **没有数据写入。** GitHub 仍是 96 首，测试歌曲不存在，无编辑器 Commit。
2. **502 来自 Worker 应用层。** 前端显示的是 `githubMessage()` 的文案；Wrangler Tail 只显示 invocation Ok；如果 Worker 未通过认证会是 401，不会是 502。
3. **GitHub 上游返回了 4xx 或异常响应。** Worker 的 502 只由 401/403/404/422/其他 4xx/异常响应映射产生；409 会变成 409，429/5xx/网络会变成 503。
4. **发布轮询不是本次 502 的原因。** 轮询访问 Pages `data/songs.json`，不访问 Worker `/api/editor/songs`；且保存失败时轮询尚未启动。
5. **不是 SHA 冲突。** SHA 冲突会返回 409 并显示冲突面板；数据未变化，且用户看到的是 502。
6. **不是分支保护/仓库归档。** `main` 未受保护，rulesets 为空，仓库未归档。
7. **不是 CORS/认证/健康检查。** 预检 204、非法来源 403、未授权 GET 401，健康检查 200；编辑器能打开。

### 9.2 高概率原因

1. **GitHub Token 缺少 Contents 写入权限，或组织未批准该 Token。**
   - 读取可成功（编辑器显示 96 首），PUT 可能返回 403/404/401。
   - 这是当前最符合“GET 可以、PUT 502、无 Commit”的原因。
2. **GitHub 对提交元数据返回 422。**
   - Worker 在 PUT 中设置了 `author` / `committer`，邮箱为
     `Virtual-Archive <virtual-archive@example.invalid>`。
   - 如果 GitHub 拒绝该邮箱或提交参数，GET 不受影响、PUT 返回 422，Worker 映射为 502。
   - 这是第二位候选，但尚未有证据。

### 9.3 已排除

- GitHub Pages 502 / 静态资源故障。
- CORS 预检失败。
- JWT 认证失败（会是 401，不是 502）。
- SHA 冲突（会是 409）。
- Rate limit（会是 503）。
- GitHub 5xx/网络超时（会是 503）。
- 分支保护、仓库归档、仓库禁用。
- 前端发布轮询（未启动，且不调用 Worker）。
- 前端自动重试/重复 PUT（无自动重试；远程无 Commit）。

### 9.4 当前缺少证据

- 单次 502 的 `error.code`。
- GitHub 上游实际 HTTP 状态码和错误体。
- 六个 502 请求各自的 Method。
- GitHub Token 的权限/批准/到期状态（不能读取值）。

因此目前只能把根因定为“**Worker 将 GitHub PUT 的 4xx 映射为 502；最可能是 Token 写入权限，其次为提交参数 422**”，不能写成已确认的唯一根因。

## 10. 请求链路表

| 顺序 | 请求或函数 | 实际结果 | 是否正常 |
| --- | --- | --- | --- |
| 1 | `POST /api/login` | 编辑器能打开，说明登录曾成功；未保留生产状态码 | 正常/未完整记录 |
| 2 | `GET /api/editor/songs` | 编辑器显示 96 首；至少一次读取成功 | 正常/未完整记录 |
| 3 | `PUT /api/editor/songs` | 浏览器收到 **502**，前端显示 GitHub 数据服务错误 | **失败** |
| 4 | Worker → GitHub GET | 编辑器读取和恢复检查可用；未取得本次上游状态 | 大概率正常 |
| 5 | Worker → GitHub PUT | 无提交产生；上游 4xx 被 Worker 映射为 502 | **失败** |
| 6 | `pollPublish()` | 保存未成功，轮询未启动；且轮询访问 Pages，不访问 Worker | 未执行/不相关 |

## 11. 最小修复建议

### 11.1 先取证（不改代码）

1. 在**不刷新编辑器**的前提下，打开 DevTools → Network → 选择一次 502 的 `PUT /api/editor/songs`。
2. 查看 Response 体的 `error.code` 和 Method；不要复制 Authorization/JWT。
3. 如果 Response 已被清空，需在获得授权后做一次受控重试（会产生一次 PUT 尝试；若成功会写入测试歌曲）。
4. 记录 Cf-Ray 和 UTC 时间，便于关联 Cloudflare 日志。

### 11.2 按 error.code 修复

| 证据 | 最小修复 |
| --- | --- |
| `github_forbidden` / 403 | 检查/重建 `GITHUB_TOKEN`：Resource owner `Virtual-Archive`，仅目标仓库，Contents: **Read and write**；如组织要求，批准 Token；确认未过期。无需改代码，无需重新部署 Worker。 |
| `github_auth_failed` / 401 | 轮换/更新 Token；检查是否过期或被撤销。 |
| `github_not_found` / 404 | 检查 Token 的仓库访问、`GITHUB_OWNER/REPO/FILE_PATH`；不要扩大 Token 权限。 |
| `github_validation_failed` / 422 | 需要 GitHub 原始错误体。若是提交作者/邮箱问题，最小代码改动是在 `worker/src/github.js` 中去掉自定义 `author`/`committer`，或改用组织认可的提交身份；先用本地 Mock 测试，再重新部署 Worker。注意这会改变 Commit 身份策略。 |
| `github_invalid_response` / `github_error` | 先增加脱敏的上游状态日志（不含 Token/请求头），再判断响应解析/API 版本问题。 |

### 11.3 可维护性改进（后续）

- 在 Worker 中记录脱敏的 GitHub 上游状态和 `error.code`（不记录 Token、Authorization、JWT、完整请求体）。
- 前端在错误提示中显示 `error.code`/短状态，避免所有 502 都显示同一句话。
- 增加测试：
  - 普通 403（无 rate-limit 头）→ 502 `github_forbidden`
  - GitHub GET 401/403/404
  - 前端 502 UI 和错误码展示
  - 保存成功但 Pages 轮询失败
- 考虑将 `recoverAmbiguousWrite()` 限制在真正的网络/5xx 场景，避免对 401/403/422 做无意义恢复 GET。

### 11.4 部署影响

- 仅 Token/Secret 修复：不需要改代码，不需要重新部署 Worker，不需要重新发布 Pages。
- 修改 Worker 代码：需要重新部署 Worker（`npm test`、`npm run check`、`npm run deploy`）。
- 修改前端错误展示：需要提交/推送并等待 Pages。
- 本报告不执行上述任何操作。

## 12. 风险评估

- **数据安全**：远程数据完整；测试歌曲未写入；无重复/部分写入。无需数据恢复。
- **编辑器中的测试歌曲**：只在浏览器内存；刷新/关闭会丢失。若需要保留，先导出 JSON/CSV。
- **Token 修复**：只授予目标仓库 Contents: Read and write；不要扩大权限；如 Token 曾泄露，轮换。
- **提交身份**：如果为了绕过 422 去掉自定义作者，Commit 会使用 Token 所有者身份，可能增加个人账号关联；需人工决定。
- **诊断日志**：不得记录 Token、Authorization、JWT、密码或完整请求体。
- **生产重试**：任何保存重试都可能写入数据；需要用户明确授权。

## 13. 后续验收计划

1. **取证**：获取一次 502 的 `error.code` 和 Method。
2. **修复 Token（若 403/401）**：更新/批准 Token；验证 `/api/health`、错误密码 401、正确密码登录、只读 GET。
3. **受控写入**：获得授权后，用一次性测试歌曲执行一次保存；确认 Worker 返回 `commitSha`、GitHub 出现 Commit、Pages 更新。
4. **清理**：删除测试歌曲并保存；确认远程 96 首、无测试歌曲。
5. **回归**：Worker 43/43、Mock E2E 45/45、数据检查、Pages/第二设备验收。
6. **文档更新**：仅在根因确认后更新本报告和运维文档。

## 14. 数据安全结论

- GitHub 当前数据：**96 首，完整，ID 1–96**。
- 第 97 首「测试 / 测试」：**未写入 GitHub**。
- 最近一次数据 Commit：`461fbc7`（2026-12-01T13:54:41Z）。
- 编辑器产生的 Commit：**0**。
- 部分成功：**无证据**。
- 重复写入：**无**。
- 是否需要数据恢复：**不需要**。
- 是否需要人工核对：**需要**，核对 Token 的 Contents 写入权限/组织批准，并提供一次 502 的 `error.code`；在修复后做一次受控保存。

---

**当前结论：502 是 Worker 将 GitHub PUT 的 4xx 映射后的应用层错误；数据未写入。最可能原因是 GitHub Token 写入权限/组织批准，其次为提交参数 422。精确上游状态需要一次 502 响应体或受控重试来确认。**
