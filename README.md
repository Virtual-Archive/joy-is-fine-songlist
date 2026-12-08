# 乔伊乔伊不好 的歌单

社区整理的 **乔伊乔伊不好** 歌曲清单，公开页面是静态站点，另提供密码保护的网页编辑器。编辑结果通过独立的 Cloudflare Worker 写入 GitHub，再由 GitHub Pages 发布。

- 在线站点：https://virtual-archive.github.io/joy-is-fine-songlist/
- 所属组织：[Virtual Archive](https://virtual-archive.github.io/)
- 本仓库是**非官方粉丝站点**，与主播本人无隶属或授权关系。
- 当前使用 `workers.dev` 域名，尚未购买独立域名。

## 当前生产状态

以 `main` 最新提交和线上实际状态为准（2026-12-03）：

| 项目 | 状态 | 依据 |
| --- | --- | --- |
| Git commit | 已完成 | `1e65649 feat: add password-protected song list editor` |
| Git push | 已完成 | `origin/main` 与本地 HEAD 均为 `1e65649` |
| GitHub Pages 前端发布 | 已完成 | 线上页面 200，包含「编辑歌单」入口；线上 `assets/config.js` 指向新 Worker URL |
| Worker 生产部署 | 已完成 | `GET /api/health` 返回 `200 {"ok":true}` |
| Worker 子域迁移 | 已完成 | 当前地址为 `https://joy-songlist-editor.virtual-archive.workers.dev` |
| 三个生产 Secrets | 已完成（存在性） | `wrangler secret list` 显示三个名称；错误密码返回 401 而非 503；实际 GitHub 权限待写入验收 |
| Health / CORS / 非法来源 / 未授权请求 / 错误密码 | 已完成 | 历史及本轮只读验证 |
| 正确密码的生产登录 | 待验收 | 未进行生产登录验收 |
| 真实 GitHub API 读取 | 待验收 | 需要正确密码会话 |
| 真实 GitHub API 写入 / Commit 自动产生 | 待验收 | `data/songs.json` 尚无编辑器产生的提交 |
| Pages 数据自动更新 | 待验收 | 依赖真实写入验收 |
| 409 冲突处理 | 待验收 | 本地 Mock E2E 已覆盖，生产未验收 |
| 第二设备验收 | 待验收 | 未执行 |
| 主播实际验收 | 未开始 | 未执行 |
| 96 首数据一致性 | 已完成 | JSON/CSV 检查一致，数据未被编辑器修改 |
| 本地测试 | 已完成 | Worker 单元测试 43/43；Mock 前端 E2E 45/45 |

> 状态快照：2026-12-03。`1e65649` 是功能代码提交；本文档更新本身可能产生后续提交，
> 长期以 `git log` 为准。本地 Mock 测试不等于生产验收。当前生产前端已发布、Worker 已部署，但还没有证据表明已经用正确密码完成生产登录或真实写入歌单。

## 项目定位

为虚拟主播提供轻量、非商业的社区歌单与档案工具：

- 公开页面保持静态、快速、可被搜索引擎直接访问。
- 主播不需要接触 Git、GitHub API、Python 或 CSV，只需密码即可维护歌单。
- 所有修改保留 GitHub Commit 历史，可审计、可回退。
- 不引入数据库、账号系统、播放器、评论或第三方追踪。

## 架构

```mermaid
flowchart LR
  Visitor["公开访客"] --> Pages["GitHub Pages<br/>静态前端"]
  Pages --> Songs["data/songs.json"]
  Editor["主播 / 编辑者"] -->|"密码登录"| Worker["Cloudflare Worker<br/>joy-songlist-editor"]
  Worker -->|"JWT 会话"| Editor
  Worker -->|"GET / PUT Contents API"| GitHub["GitHub 仓库<br/>Virtual-Archive/joy-is-fine-songlist"]
  GitHub -->|"commit 到 main"| Pages
  Worker -.-> Secrets["Cloudflare Secrets<br/>EDITOR_PASSWORD / GITHUB_TOKEN / SESSION_SIGNING_KEY"]
```

### 组件职责

| 组件 | 职责 |
| --- | --- |
| 前端（`index.html`、`assets/`） | 公开歌单、搜索/筛选/随机/复制、登录与编辑器 UI；不包含 Secret |
| Cloudflare Worker（`worker/`） | 密码验证、JWT、CORS、限流、数据校验、GitHub Contents API、SHA 冲突控制 |
| `data/songs.json` | 唯一权威数据源；公开页和 Worker 都读取/写入它 |
| `data/joy-songs.csv` | 人工导入/导出/备份格式，不自动覆盖 JSON |
| GitHub 仓库 | 数据版本记录和 Commit 历史；Worker 只操作配置固定路径 |
| GitHub Pages | 发布公开静态前端和最新 `songs.json` |
| GitHub Contents API | Worker 读写 `data/songs.json` 的官方接口 |

### 保存流程

```mermaid
sequenceDiagram
  participant B as 浏览器编辑器
  participant W as Cloudflare Worker
  participant G as GitHub Contents API
  participant P as GitHub Pages

  B->>W: POST /api/login {password}
  W-->>B: JWT（默认 30 分钟）
  B->>W: GET /api/editor/songs（Bearer）
  W->>G: GET contents?ref=main
  G-->>W: songs + file sha
  W-->>B: songs + sha
  B->>W: PUT /api/editor/songs {expectedSha, songs}
  W->>G: PUT contents（带 sha）
  alt SHA 不一致
    G-->>W: 409 / 422
    W-->>B: 409 conflict
  else 写入成功
    G-->>W: commit
    W-->>B: commitSha + contentSha
    B->>P: 轮询 data/songs.json?v=...
    P-->>B: 最新数据
  end
```

## 数据模型

`data/songs.json` 是唯一权威数据源，结构为：

```json
[
  { "id": 1, "title": "爱爱爱", "artist": "方大同" }
]
```

- 每条记录只有 `id`、`title`、`artist` 三个字段。
- `id` 是稳定身份标识：唯一正整数；删除歌曲不重排其他 ID；新增使用当前最大值 + 1。
- 页面显示的 `01/02/...` 是歌曲在当前完整列表中的位置，不是 ID。
- JSON 数组顺序就是歌单显示顺序。
- 合作歌手保留原始 `artist` 字符串，用中文顿号 `、` 分隔。
- 编辑器保存只更新 `data/songs.json`，不自动改写 CSV。
- GitHub Commit 是数据修改的版本记录，可用于审计和恢复。

CSV 工具：

```bash
# 只检查，不写文件
python3 scripts/sync_song_data.py --check

# 从权威 JSON 导出 CSV
python3 scripts/sync_song_data.py --export-csv

# 显式确认后从 CSV 导入 JSON；导入前生成 data/backups/ 备份
python3 scripts/sync_song_data.py --import-csv --confirm
```

没有 `--confirm` 时不会替换权威 JSON。旧的 `scripts/csv_to_json.py` 已删除，避免旧 CSV 静默覆盖在线数据。

## 功能

### 公开页面

- 完整展示歌单，保留歌名、歌手署名和 JSON 数组顺序。
- 按歌名或歌手搜索，英文不区分大小写，兼容弯引号和直引号。
- 歌手筛选；合作歌曲可按任一参与歌手检索。
- 在当前筛选结果中随机选歌并复制歌名，不包含直播口令或前缀。
- 响应式布局；公开浏览无追踪、无第三方请求。
- （可选）展示主播 B站头像，并提供「直播间」「个人空间」跳转按钮；可通过 UID 自动获取头像、昵称与直播间链接，也可手动填写。

### 编辑器

- 右上角「编辑歌单」进入密码登录。
- 添加、修改、删除歌曲，使用上移/下移排序。
- 编辑列表内搜索。
- CSV 批量导入；JSON / CSV 导出。
- 保存到 GitHub，等待 GitHub Pages 发布后显示「网站已更新」。
- 409 冲突时保留本地内容，提供导出备份和重新加载远程数据。
- 手机端可用；Token 只存在于当前页面内存，刷新或退出后需要重新登录。

## 目录结构

```text
.
├── index.html                     # 公开页面 + 登录/编辑器对话框
├── assets/
│   ├── config.js                  # Worker URL 与主播信息（无密钥）
│   ├── style.css                  # 公开页面与编辑器样式
│   ├── main.js                    # 公开功能与编辑器逻辑
│   └── favicon.svg
├── data/
│   ├── songs.json                 # 唯一权威数据
│   └── joy-songs.csv              # 导入/导出/备份格式
├── scripts/
│   └── sync_song_data.py          # 检查/导入/导出，默认只检查
├── worker/                        # Cloudflare Worker 编辑 API
│   ├── src/                       # 含 bilibili.js 主播信息代理
│   ├── tests/
│   ├── package.json
│   ├── package-lock.json
│   ├── wrangler.jsonc
│   ├── .dev.vars.example
│   └── README.md
├── DEPLOYMENT_CHECKLIST.md        # 初次部署、发布与生产验收
├── PROJECT_OPERATIONS.md          # 长期运维手册
├── THIRD_PARTY_NOTICES.md
├── LICENSE
├── .nojekyll
└── README.md
```

## 本地开发

### 公开页面

```bash
python3 -m http.server 8000
```

访问 http://localhost:8000/ 。未配置 Worker 的本地/新环境仍可浏览公开歌单；编辑入口会提示服务未配置。

### Worker

```bash
cd worker
npm ci
cp .dev.vars.example .dev.vars
# 在 .dev.vars 中填写本地测试值，不要提交
npm test
npm run check        # Wrangler dry-run
npm run dev          # 默认 http://127.0.0.1:8787
```

本地前端测试时，将 `assets/config.js` 临时指向 `http://127.0.0.1:8787`，并把本地来源加入 `.dev.vars` 的 `ALLOWED_ORIGINS`。

详细后端说明见 [worker/README.md](worker/README.md)。

## 自动化测试

```bash
# Worker 单元测试
cd worker && npm test

# 数据一致性
python3 scripts/sync_song_data.py --check

# Wrangler 配置 dry-run（不会部署）
cd worker && npm run check
```

已有测试记录：

- Worker 单元测试：**54/54 通过**
- Mock 前端 E2E：**45/45 通过**（登录、增删改、排序、CSV 导入、JSON/CSV 导出、保存发布、409 冲突、移动端）
- Token 过期 UI 测试：通过
- 96 首歌曲 JSON/CSV 一致性：通过

这些是本地/Mock 测试记录。生产登录、真实 GitHub 读取/写入、Commit 自动产生和 Pages 数据自动更新仍需验收。

## 生产部署信息

| 配置 | 当前值 |
| --- | --- |
| Worker 名称 | `joy-songlist-editor` |
| Worker URL | `https://joy-songlist-editor.virtual-archive.workers.dev` |
| GitHub 仓库 | `Virtual-Archive/joy-is-fine-songlist` |
| 生产分支 | `main` |
| 权威数据文件 | `data/songs.json` |
| 前端来源（CORS） | `https://virtual-archive.github.io` |
| 域名 | `workers.dev`，未购买独立域名 |
| Secrets 名称 | `EDITOR_PASSWORD`、`GITHUB_TOKEN`、`SESSION_SIGNING_KEY` |

Secrets 的实际值只存在于 Cloudflare，不在本仓库、文档或前端中。

### GitHub Pages

| 配置项 | 值 |
| --- | --- |
| Source | Deploy from a branch |
| Branch | `main` |
| Directory | `/ (root)` |
| HTTPS | 启用 |

### 部署与验收

完整步骤见：

- [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md)：初次部署、Secrets、Token、Git、Pages、登录、真实写入、冲突、交付、回滚、轮换
- [worker/README.md](worker/README.md)：Worker 架构、API、认证、GitHub API、CORS、限流、测试、故障
- [PROJECT_OPERATIONS.md](PROJECT_OPERATIONS.md)：日常修改、密码/Token 更新、重部署、健康检查、备份恢复、子域迁移

## 安全机制

- 前端不包含 GitHub Token、编辑密码或签名密钥。
- 密码只发送给 Worker；会话 JWT 只保存在页面内存，不使用 localStorage/sessionStorage/URL。
- JWT 使用 HS256，默认 30 分钟；每次受保护请求重新校验签名、issuer、audience、expiry 和 scope。
- 密码使用 SHA-256 摘要和常量时间比较。
- Worker 只操作配置固定的仓库、分支和文件路径，拒绝浏览器传入的仓库参数。
- CORS 是精确来源白名单，不使用 `*`；CORS 只控制浏览器访问，Token 才负责授权。
- 请求体限制 256 KB（登录 4 KB）；歌曲数据服务端校验：唯一正整数 ID、非空字段、200 字符上限、最多 1000 首、未知字段/非法 Unicode/控制字符拒绝。
- 保存使用 GitHub 文件 SHA 乐观并发控制；冲突返回 409，不静默覆盖。
- 登录与保存有 Cloudflare Rate Limiting Binding；限制按位置近似计数，不是全球严格计数器。
- Worker 不打印密码、Token 或完整认证请求；API 响应使用 `Cache-Control: no-store`。

身份说明：Git 提交作者和 Worker 提交使用 `Virtual-Archive <virtual-archive@example.invalid>`，但 GitHub/Cloudflare 平台记录仍可能显示实际操作账号；不宣称完全匿名。详见 `worker/README.md`。

## 备份与恢复

- 权威数据：`data/songs.json`。
- 人工导出：`python3 scripts/sync_song_data.py --export-csv`。
- 导入前备份：`--import-csv --confirm` 会写入 `data/backups/`（已忽略）。
- 版本恢复：`git log --oneline -- data/songs.json`、`git show <commit>:data/songs.json`、`git revert <commit>`。
- 编辑器也可随时导出 JSON/CSV，包括冲突时。

高风险操作和逐步恢复流程见 [PROJECT_OPERATIONS.md](PROJECT_OPERATIONS.md)。

## 常见故障

| 现象 | 处理 |
| --- | --- |
| 编辑入口提示服务未配置 | 检查 `assets/config.js` 的 Worker URL，重新发布 Pages |
| 登录 401 | 密码错误；确认 `EDITOR_PASSWORD` 名称存在 |
| 登录/保存 429 | 触发频率限制；稍后重试 |
| 保存 409 | 远程已变化；先导出本地内容，再重新加载远程数据 |
| 保存 503/502 | Worker 配置或 GitHub API 异常；检查 Worker 日志、Secret 和 Token |
| 保存成功但页面未更新 | 等待 Pages 构建；检查 Pages 状态；用 `?v=` 破坏缓存 |
| 页面显示旧数据 | 强制刷新或等待 CDN 缓存失效 |

更完整的排查步骤见 [PROJECT_OPERATIONS.md](PROJECT_OPERATIONS.md)。

## 模板与许可证

开发前审查了 [Akegarasu/vup-song-list](https://github.com/Akegarasu/vup-song-list)（MIT，commit `3f74eb7b8ff78e2f1576571b811675450d7df165`）和 [alan314m/song-list-of-nanakaie](https://github.com/alan314m/song-list-of-nanakaie)（MIT，未使用）。上游为 Next.js 12 / React 17 且携带无法确认再分发授权的素材，因此本项目采用独立原生实现，未复制上游源码或素材。完整声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

Worker 依赖 `jose`（MIT）和 `wrangler`（MIT OR Apache-2.0，仅开发依赖）。前端无第三方运行时依赖。

## 素材与内容边界

- 主播头像仅使用主播本人公开 B站资料（用户提供 UID/链接后由 Worker 代取），
  不抓取、不复制其他主播或第三方的头像、立绘、背景、音源、歌词、封面或平台图标。
- 页面图形均为自制 SVG/CSS 几何图形。
- 仅展示歌名与歌手，不提供播放、下载或点歌规则。

## 许可证

本项目代码以 MIT 许可证发布，详见 [LICENSE](LICENSE)。
