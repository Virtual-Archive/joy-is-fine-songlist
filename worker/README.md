# Joy_is_fine Song List Editor Worker

密码保护的 Cloudflare Worker，负责读取和更新
`Virtual-Archive/joy-is-fine-songlist` 的 `data/songs.json`。公开网站不依赖
Worker；Worker 只处理编辑器 API。

## 当前生产部署

| 配置 | 当前值 |
| --- | --- |
| Worker 名称 | `joy-songlist-editor` |
| Worker URL | `https://joy-songlist-editor.virtual-archive.workers.dev` |
| GitHub 仓库 | `Virtual-Archive/joy-is-fine-songlist` |
| 分支 | `main` |
| 文件路径 | `data/songs.json` |
| 允许来源 | `https://virtual-archive.github.io` |
| Secrets | `EDITOR_PASSWORD`、`GITHUB_TOKEN`、`SESSION_SIGNING_KEY` |
| 域名 | `workers.dev`，未购买独立域名 |

当前验证状态：

- 已完成：生产部署、Secrets 名称配置、Health、CORS 白名单、非法来源拦截、
  未授权请求、错误密码。
- 待验收：正确密码生产登录、真实 GitHub API 读取/写入、Commit 自动产生、
  Pages 数据自动更新、第二设备、主播验收。
- 本地 Mock 测试不等于生产验收。

## 职责与架构

```mermaid
flowchart LR
  B["浏览器编辑器"] -->|"HTTPS + Bearer JWT"| W["Cloudflare Worker"]
  W -->|"GET / PUT Contents API"| G["GitHub Contents API"]
  G -->|"Commit 到 main"| R["GitHub 仓库"]
  R -->|"Pages 构建"| P["GitHub Pages"]
  B -.->|"轮询公开 JSON"| P
  W -.-> S["Cloudflare Secrets"]
```

Worker 负责：

- 验证共享编辑密码。
- 签发和校验短期 JWT。
- 固定仓库、分支和文件路径。
- 读取 GitHub 当前文件及 SHA。
- 服务端校验歌曲数据。
- 使用 SHA 做乐观并发控制。
- 读写失败时返回统一错误，不泄露 Token 或 GitHub 原始异常。
- CORS、请求体限制和限流。

不负责：用户注册、数据库、歌单播放、音频/歌词、Pages 构建本身。

## 目录结构

```text
worker/
├── src/
│   ├── index.js        # 路由、CORS、限流、请求体、错误映射
│   ├── auth.js         # 密码比较、JWT 签发与校验
│   ├── config.js       # 固定配置与 Secrets 校验
│   ├── github.js       # GitHub Contents API 与 SHA 并发
│   ├── bilibili.js      # B站公开信息代理（头像/昵称/直播间）
│   ├── responses.js    # 统一 JSON / no-store / 405
│   └── validation.js   # 歌曲数据校验与序列化
├── tests/
│   ├── api.test.js
│   ├── bilibili.test.js
│   ├── auth.test.js
│   ├── helpers.js
│   └── validation.test.js
├── package.json
├── package-lock.json
├── wrangler.jsonc
├── .dev.vars.example
└── README.md
```

## API

| 方法 | 路径 | 认证 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/health` | 无 | 健康检查，返回 `{"ok":true}` |
| `POST` | `/api/login` | 密码 | 返回短期会话 JWT |
| `GET` | `/api/editor/songs` | Bearer JWT | 读取歌曲、文件 SHA、分支 |
| `PUT` | `/api/editor/songs` | Bearer JWT | 校验并提交完整歌曲数组 |
| `GET` | `/api/bilibili/profile?mid=<uid>` | 无 | 代理获取主播头像、昵称、直播间链接（公开） |

### GET /api/health

```bash
curl https://<worker-url>/api/health
```

```json
{ "ok": true }
```

不返回任何配置、Secret 或账户信息。

### POST /api/login

```bash
curl -X POST https://<worker-url>/api/login \
  -H "Content-Type: application/json" \
  -H "Origin: https://virtual-archive.github.io" \
  -d '{"password":"<editor-password>"}'
```

成功：

```json
{
  "success": true,
  "token": "<session-jwt>",
  "expiresIn": 1800
}
```

失败：

```json
{
  "success": false,
  "error": {
    "code": "invalid_credentials",
    "message": "密码错误。"
  }
}
```

- 错误密码：`401`，通用信息。
- 限流：`429`，带 `Retry-After`。
- 配置缺失：`503 service_unconfigured`。
- 登录请求最多 4 KB；失败尝试受 5 次/60 秒限流。

### GET /api/editor/songs

```bash
curl https://<worker-url>/api/editor/songs \
  -H "Authorization: Bearer <session-jwt>" \
  -H "Origin: https://virtual-archive.github.io"
```

成功：

```json
{
  "success": true,
  "songs": [
    { "id": 1, "title": "爱爱爱", "artist": "方大同" }
  ],
  "sha": "<40-char-file-sha>",
  "branch": "main",
  "warnings": []
}
```

- 无 Token / 无效 Token：`401 unauthorized`。
- Token 过期：`401 token_expired`。
- 远程数据格式异常：`502 remote_invalid`。

### PUT /api/editor/songs

```bash
curl -X PUT https://<worker-url>/api/editor/songs \
  -H "Authorization: Bearer <session-jwt>" \
  -H "Content-Type: application/json" \
  -H "Origin: https://virtual-archive.github.io" \
  -d '{
    "expectedSha": "<sha-from-last-GET>",
    "songs": [
      { "id": 1, "title": "爱爱爱", "artist": "方大同" }
    ]
  }'
```

成功：

```json
{
  "success": true,
  "commitSha": "<git-commit-sha>",
  "commitUrl": "https://github.com/Virtual-Archive/joy-is-fine-songlist/commit/<sha>",
  "contentSha": "<new-file-sha>",
  "recovered": false,
  "warnings": []
}
```

常见失败：

```json
{
  "success": false,
  "error": {
    "code": "conflict",
    "message": "远程歌单已更新，请重新加载后再保存。"
  }
}
```

- 请求体最大 256 KB。
- 只接受浏览器传入 `expectedSha` 和 `songs`；仓库、分支、路径全部来自 Worker 配置。
- 成功写入会创建 GitHub Commit，并触发 GitHub Pages 发布。

### GET /api/bilibili/profile

```bash
curl "https://<worker-url>/api/bilibili/profile?mid=2077227" \
  -H "Origin: https://virtual-archive.github.io"
```

成功：

```json
{
  "success": true,
  "profile": {
    "mid": "2077227",
    "name": "主播昵称",
    "face": "https://i0.hdslb.com/bfs/face/xxx.jpg",
    "roomId": 1024,
    "roomUrl": "https://live.bilibili.com/1024",
    "liveStatus": 0,
    "spaceUrl": "https://space.bilibili.com/2077227"
  }
}
```

- 浏览器无法直连 B站（CORS/JSONP 都会被 B站拒绝非 B站来源），因此由 Worker 服务端代取两个公开接口：
  `x/web-interface/card`（头像 `face`、昵称 `name`）和 `room/v1/Room/getRoomInfoOld`（`roomid`）。
- 只读取公开的头像、昵称、直播间 ID 三项，不缓存、不存储、不返回任何敏感数据。
- 没有直播间时 `roomId`/`roomUrl` 为 `null`；上游失败返回 `502 bilibili_*`。
- 该接口无认证，但仍受 `ALLOWED_ORIGINS` 白名单与 `Vary: Origin` 约束。

## 登录认证流程

```mermaid
sequenceDiagram
  participant B as 浏览器
  participant W as Worker
  participant C as Cloudflare Secrets
  B->>W: POST /api/login {password}
  W->>C: 读取 EDITOR_PASSWORD / SESSION_SIGNING_KEY
  W->>W: SHA-256 摘要 + 常量时间比较
  W-->>B: HS256 JWT（iss/aud/sub/scope/iat/exp）
  B->>W: GET/PUT + Authorization: Bearer <jwt>
  W->>W: 校验签名、issuer、audience、exp、scope
  W-->>B: 数据或 401
```

### JWT

- 算法：HS256（HMAC-SHA256）。
- issuer / audience：`joy-songlist-editor`。
- subject：`editor`。
- scope：`songs:write`。
- 默认有效期：`SESSION_TTL_SECONDS=1800`（30 分钟）。
- 前端只在内存保存 Token；刷新/关闭页面后重新登录。
- 没有服务端撤销列表：Token 在到期前仍然有效。需要立即失效所有会话时，
  轮换 `SESSION_SIGNING_KEY`。

### HMAC-SHA256 的作用

`SESSION_SIGNING_KEY` 用作 HMAC 密钥，对 JWT 头部和载荷签名。Worker 不保存会话表，
而是每次请求用同一密钥验证签名、签发者、受众和过期时间。签名密钥泄露等同于可以
伪造编辑会话；必须只存放在 Cloudflare Secrets 中并在泄露后轮换。

### 密码比较

`EDITOR_PASSWORD` 与用户输入分别做 SHA-256 摘要，再按固定长度做常量时间字节比较，
避免直接字符串比较带来的时序差异。密码不写入日志、不返回浏览器。

## GitHub Contents API

Worker 只调用：

```text
GET /repos/{owner}/{repo}/contents/{path}?ref={branch}
PUT /repos/{owner}/{repo}/contents/{path}
```

请求头：

```text
Authorization: Bearer <GITHUB_TOKEN>
Accept: application/vnd.github+json
X-GitHub-Api-Version: 2026-03-10
User-Agent: Virtual-Archive-Joy-Songlist-Editor
```

### 读取

1. GET 当前文件，确保使用 `main` 分支。
2. 读取 Base64 `content` 和文件 `sha`。
3. 按 UTF-8 解码，解析 JSON。
4. 校验歌曲结构后返回前端。

### 写入

1. 前端提交完整 `songs` 数组和读取时的 `expectedSha`。
2. Worker 服务端再次校验数据。
3. 序列化为 2 空格缩进 JSON，UTF-8 Base64。
4. PUT 时携带 `sha`、`branch`、提交信息和作者/提交者。
5. GitHub 拒绝旧 SHA 时返回 `409 conflict`。

提交作者/提交者配置为
`Virtual-Archive <virtual-archive@example.invalid>`，但 GitHub/Cloudflare 平台
记录仍可能显示实际操作账号，不能宣称完全匿名。

### 超时与结果确认

如果 PUT 网络超时或返回 5xx，Worker 会重新 GET 远程文件并比较：

- 远程内容与本次写入一致，且 SHA 已变化：返回 `recovered: true` 的成功结果。
- 无法确认：返回 `503 github_unreachable`/`github_unavailable`，不鼓励盲目重试。
- 明确冲突：返回 `409`，绝不自动覆盖。

## SHA 并发控制

```text
读取 -> 得到 SHA-A -> 用户编辑 -> 保存携带 SHA-A
                                  |
                     GitHub 当前 SHA 仍为 A？
                      /                 \
                    是                   否
                  提交成功             409 Conflict
```

冲突时前端保留本地编辑，提供 JSON/CSV 导出和“重新加载远程数据”。
禁止无条件覆盖。

## CORS

生产来源：

```text
https://virtual-archive.github.io
```

本地开发来源（`.dev.vars`）：

```text
http://localhost:8000
http://127.0.0.1:8000
```

- `ALLOWED_ORIGINS` 是精确白名单，不使用 `*`。
- 响应包含 `Vary: Origin`。
- `OPTIONS` 预检只允许 `Content-Type`、`Authorization`。
- 非法来源返回 `403 origin_not_allowed`，不带 `Access-Control-Allow-Origin`。
- CORS 只控制浏览器访问；JWT 和密码才负责授权。

## 请求体限制与数据校验

- PUT 最大 256 KB；登录最大 4 KB。
- 必须是 `application/json`，否则 `415`。
- JSON 解析失败：`400 invalid_json`。
- 数据必须是数组，最多 1000 首。
- 每条必须且只能有 `id`、`title`、`artist`。
- ID 必须是唯一、安全的正整数。
- 歌名/歌手 trim 后非空，最多 200 个字符。
- 拒绝未知字段、非法 Unicode、控制字符。
- 重复歌名+歌手只产生 warning，不强制删除。

## Rate Limiting

| Binding | 限制 | 接口 |
| --- | --- | --- |
| `LOGIN_RATE_LIMITER` | 5 次 / 60 秒 | `/api/login` |
| `SAVE_RATE_LIMITER` | 20 次 / 60 秒 | `PUT /api/editor/songs` |

- 计数按 Cloudflare 位置近似生效，不是全球严格计数器。
- 请求超限返回 `429`，登录带 `Retry-After: 60`。
- 保存接口在认证成功后检查；登录接口在解析密码前检查。

## Secrets

| Secret | 用途 | 注意 |
| --- | --- | --- |
| `EDITOR_PASSWORD` | 共享编辑密码 | 至少 8 字符；生产建议 16+；不写入仓库 |
| `GITHUB_TOKEN` | GitHub Contents 读写 | Fine-grained，仅目标仓库 Contents: Read and write |
| `SESSION_SIGNING_KEY` | JWT HMAC 签名 | 至少 32 字符；轮换使所有会话失效 |

配置命令：

```bash
cd worker
npx wrangler secret put EDITOR_PASSWORD
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put SESSION_SIGNING_KEY
npx wrangler secret list
```

只查看名称，不读取值。`.dev.vars` 仅本地使用，已在 `.gitignore` 中忽略。

## 本地开发

```bash
cd worker
npm ci
cp .dev.vars.example .dev.vars
# 编辑 .dev.vars 的本地测试值；不要提交
npm test
npm run check
npm run dev
```

本地默认地址 `http://127.0.0.1:8787`。前端联调时把 `assets/config.js` 临时指向该地址，
并把本地来源加入 `.dev.vars` 的 `ALLOWED_ORIGINS`。

## 测试

```bash
cd worker
npm test
```

已有测试记录：**54/54 通过**。覆盖：

- 校验：空数组、重复 ID、非法 ID、空字段、超长字段、非法 JSON/Unicode、最大数量、
  多歌手、特殊字符。
- 认证：正确/错误密码、空密码、无 Token、错误签名、过期 Token、缺少 scope、超频。
- GitHub：读取/更新成功、401/403/404/409/422/429/500、网络失败、SHA 不一致、
  UTF-8 Base64、超时恢复。
- CORS：允许/拒绝来源、OPTIONS、未知路由。
- 请求体大小、配置缺失、限流缺失。
- B站代理：正常返回、无直播间、空资料、非法 mid、非 GET、OPTIONS、非法来源、
  上游网络失败/不可用/限流。

`npm run check` 只做 Wrangler dry-run，不部署。

## 部署

当前生产已部署；以下用于新环境或重新部署：

```bash
cd worker
npx wrangler login
npm ci
npm test
npm run check
npm run deploy
```

首次部署没有 Secrets 时，`/api/health` 200，登录/编辑 503（fail closed）。
设置 Secrets 后再次验证。部署后检查：

```bash
curl https://<worker-url>/api/health
```

Worker URL 由 Cloudflare 账户的 `workers.dev` 子域 + `joy-songlist-editor` 组成。
当前为 `https://joy-songlist-editor.virtual-archive.workers.dev`。

## 日志与故障排查

```bash
cd worker
npx wrangler tail
```

`wrangler tail` 仅用于排错；不要在日志中打印密码/Token。Worker 代码只输出通用
`internal_error`，不输出请求体、Authorization 或 Secret。

| 现象 | 排查 |
| --- | --- |
| `/api/health` 200，登录 503 | 至少一个 Secret 缺失或长度不合规 |
| 登录 401 | 密码错误；检查 `EDITOR_PASSWORD` |
| 登录/保存 429 | 限流；等待窗口结束 |
| 保存 409 | 远程 SHA 已变化；导出本地内容后重新加载 |
| 保存 422 | 数据不合法；查看 `details`，不要修改服务端校验绕过 |
| 保存 502/503 | GitHub API、Token 权限、网络或配置异常；查看 tail |
| CORS 错误 | 检查 `ALLOWED_ORIGINS` 和请求来源 |
| 保存成功但页面旧 | Pages 尚未构建或 CDN 缓存；等待/检查 Pages |
| 401 token_expired | 重新登录；会话默认 30 分钟 |

## API 错误码

| HTTP | code | 含义 |
| --- | --- | --- |
| 400 | `invalid_json` / `invalid_request` / `invalid_sha` | 请求格式错误 |
| 401 | `invalid_credentials` / `unauthorized` / `token_expired` | 密码或会话无效 |
| 403 | `origin_not_allowed` / `forbidden` | 来源或 scope 不允许 |
| 404 | `not_found` | 路由不存在 |
| 405 | `method_not_allowed` | 方法不允许 |
| 409 | `conflict` | 文件 SHA 过期 |
| 413 | `payload_too_large` | 请求体过大 |
| 415 | `unsupported_media_type` | 非 JSON |
| 422 | `validation_failed` | 歌曲数据不合法 |
| 429 | `rate_limited` | 限流 |
| 502/503 | `github_*` / `service_unconfigured` / `remote_invalid` | 上游或配置异常 |

## 安全注意事项

- 不提交 `.dev.vars`、`node_modules`、`.wrangler`、`dist`。
- 不在日志、截图、聊天或 Issue 中记录 Secret。
- 不通过关闭 CORS 或认证来“临时修复”故障。
- 不接受浏览器传来的仓库/分支/路径。
- Token 只授予目标仓库 Contents 读写。
- 暴露过的 Secret 必须轮换；签名密钥轮换会使所有会话失效。
- 身份隔离只覆盖提交元数据，不覆盖 GitHub/Cloudflare 平台记录。

## 相关文档

- [README.md](../README.md)：项目总览、当前状态、架构
- [DEPLOYMENT_CHECKLIST.md](../DEPLOYMENT_CHECKLIST.md)：部署、验收、回滚
- [PROJECT_OPERATIONS.md](../PROJECT_OPERATIONS.md)：长期运维
- [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)：依赖与许可
