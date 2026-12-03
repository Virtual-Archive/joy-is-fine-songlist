# Joy_is_fine 的歌单

社区整理的 **Joy_is_fine** 歌曲清单，公开页面为纯静态站点，另提供密码保护的网页编辑器。公开浏览不依赖后端；编辑功能通过独立的 Cloudflare Worker 写入 GitHub，再由 GitHub Pages 发布。

- 在线站点：https://virtual-archive.github.io/joy-is-fine-songlist/
- 所属组织：[Virtual Archive](https://virtual-archive.github.io/)
- 本仓库是**非官方粉丝站点**，与主播本人无隶属或授权关系。

## 功能

### 公开页面

- 完整展示歌单，保留歌名、歌手署名和 JSON 数组顺序。
- 按歌名或歌手搜索，英文不区分大小写，并兼容弯引号与直引号。
- 按歌手筛选；合作歌曲可通过任一参与歌手找到。
- 在当前筛选结果中随机选歌，并复制歌名。
- 复制按钮只复制歌名，不包含直播口令或前缀。
- 响应式布局；公开浏览无追踪、无第三方请求，只有进入编辑模式才请求配置的 Worker。

### 编辑器

- 右上角「编辑歌单」进入密码登录。
- 添加、修改、删除歌曲，使用上移/下移调整顺序。
- 编辑列表内搜索、CSV 批量导入、JSON/CSV 导出。
- 保存到 GitHub；GitHub Pages 发布后自动确认「网站已更新」。
- 版本冲突时保留本地编辑，提供导出备份和重新加载远程数据。
- 手机端可用；会话 Token 只保存在当前页面内存中，刷新后需要重新登录。

## 架构

```text
公开访客 ──> GitHub Pages（静态 HTML/CSS/JS + data/songs.json）
主播 ──> 密码 ──> Cloudflare Worker ──> GitHub Contents API
                                        └──> Commit ──> GitHub Pages 发布
```

- 公开数据：`data/songs.json`，由 GitHub Pages 直接提供。
- 编辑 API：`worker/`，验证密码、校验数据、处理 GitHub SHA 冲突。
- 凭据：只存在于 Cloudflare Secrets，前端不包含密码或 GitHub Token。
- 编辑器地址在 `assets/config.js` 中配置；未部署 Worker 时公开页面仍然正常，点击编辑会提示服务未配置。

## 数据模型与维护

### JSON 是唯一权威数据

`data/songs.json` 是网站和 Worker 共同使用的权威数据源。CSV 只用于人工导入、导出和备份，**不再自动覆盖 JSON**。

每条歌曲只有三个字段：

```json
{ "id": 1, "title": "爱爱爱", "artist": "方大同" }
```

- `id` 是稳定身份标识，必须为唯一正整数。
- 删除歌曲不重排其他歌曲的 ID；新增歌曲使用当前最大值 + 1。
- 页面显示的 `01/02/...` 是歌曲在当前完整列表中的位置，不是 ID。
- JSON 数组顺序就是歌单显示顺序。
- 合作歌手保持原始 `artist` 字符串，用中文顿号 `、` 分隔。

### CSV 工具

`data/joy-songs.csv` 是导入/导出格式，表头为 `id,title,artist`。统一使用：

```bash
# 默认只检查，不写文件
python3 scripts/sync_song_data.py --check

# 从权威 JSON 导出 CSV
python3 scripts/sync_song_data.py --export-csv

# 显式确认后从 CSV 导入 JSON（会先生成 JSON 备份）
python3 scripts/sync_song_data.py --import-csv --confirm
```

导入会保留 CSV 行顺序，校验 ID 唯一性、歌名/歌手非空和字段长度。导入前的 JSON 备份写入 `data/backups/`（已在 `.gitignore` 中忽略）。没有 `--confirm` 时绝不会替换权威 JSON。

编辑器保存只更新 `data/songs.json`，不会自动改写 CSV。如果希望 CSV 与最新 JSON 同步，运行 `--export-csv`；它会覆盖 `data/joy-songs.csv`。

## 目录结构

```text
.
├── index.html                     # 公开页面 + 登录/编辑器对话框
├── assets/
│   ├── config.js                  # Worker URL 部署配置（无密钥）
│   ├── style.css                  # 公开页面与编辑器样式
│   ├── main.js                    # 公开功能与编辑器逻辑
│   └── favicon.svg
├── data/
│   ├── songs.json                 # 权威数据
│   └── joy-songs.csv              # 导入/导出格式
├── scripts/
│   └── sync_song_data.py          # 检查/导入/导出，默认只检查
├── worker/                        # Cloudflare Worker 编辑 API
│   ├── src/
│   ├── tests/
│   ├── package.json
│   ├── package-lock.json
│   ├── wrangler.jsonc
│   ├── .dev.vars.example
│   └── README.md
├── DEPLOYMENT_CHECKLIST.md        # 人工部署与验收步骤
├── THIRD_PARTY_NOTICES.md
├── LICENSE
├── .nojekyll
└── README.md
```

## 本地预览

公开页面通过 `fetch` 读取 JSON，请使用静态服务器：

```bash
python3 -m http.server 8000
```

访问 http://localhost:8000/ 。未配置 Worker 时，公开页面正常，编辑入口会提示服务未配置。

编辑器的本地开发和测试见 [worker/README.md](worker/README.md)。

## 部署

### GitHub Pages

| 配置项 | 值 |
| --- | --- |
| Source | Deploy from a branch |
| Branch | `main` |
| Directory | `/ (root)` |
| HTTPS | 启用 |

所有资源使用相对路径，可直接部署在 `/joy-is-fine-songlist/` 子路径下。`.nojekyll` 用于跳过 Jekyll 处理。

### 编辑器 Worker

1. 按照 [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md) 创建 Cloudflare Worker。
2. 通过 `wrangler secret put` 配置 `EDITOR_PASSWORD`、`GITHUB_TOKEN`、`SESSION_SIGNING_KEY`。
3. 将部署得到的 Worker URL 写入 `assets/config.js`。
4. 提交并推送前端配置，等待 GitHub Pages 更新。

Worker 的普通变量、Secret 名称、GitHub Token 权限、CORS 和本地开发命令见 [worker/README.md](worker/README.md)。不要将任何 Secret 写入本仓库或聊天记录。

## 保存、冲突与发布

- 保存使用 GitHub Contents API 的文件 SHA 做乐观并发控制。
- 远程数据在编辑期间发生变化时，Worker 返回 `409`，不会自动覆盖；编辑器保留本地内容并允许导出。
- GitHub 保存成功和 Pages 发布成功分别显示：先显示「GitHub 保存成功」，再轮询公开 `songs.json`，匹配后显示「网站已更新」。
- Pages 发布通常需要几十秒；超时会提示「已保存到 GitHub，网站正在更新」。
- 网络超时但 GitHub 可能已写入时，Worker 会重新读取远程文件并比较内容，尽量避免误导性重试。

## 历史恢复

GitHub 仓库保留每次保存的 Commit。恢复旧版：

```bash
git log --oneline -- data/songs.json
git show <commit>:data/songs.json
```

也可以在 GitHub 的文件历史中查看旧版本并复制内容，或使用 `git revert` 回退对应提交。恢复后建议运行：

```bash
python3 scripts/sync_song_data.py --export-csv
python3 scripts/sync_song_data.py --check
```

## 常见错误

| 现象 | 处理 |
| --- | --- |
| 编辑入口提示服务未配置 | 部署 Worker 后更新 `assets/config.js`，并重新发布页面 |
| 登录返回 401 | 密码错误；确认 Cloudflare Secret `EDITOR_PASSWORD` |
| 保存返回 409 | 远程歌单已变化；先导出本地内容，再重新加载远程数据并重新整理 |
| 保存返回 429 | 触发频率限制；稍后重试 |
| 保存返回 503 | Worker 配置或 GitHub API 暂时不可用；检查 Worker 日志与 Secret |
| 保存成功但页面未更新 | 等待 GitHub Pages 发布，或检查仓库 Pages 构建状态 |
| 页面显示旧数据 | 强制刷新或等待 CDN 缓存失效 |

## 安全说明

- 前端不包含 GitHub Token、密码或签名密钥。
- 登录密码只用于 Worker 校验；会话 Token 只保存在页面内存，不使用 localStorage/sessionStorage/URL。
- 密码输入框使用 `autocomplete="off"`，关闭页面后不保留密码。
- Worker 只操作配置固定的仓库、分支和文件路径，不接受浏览器传入的仓库参数。
- 所有歌曲字段通过 `textContent`/`value` 写入 DOM，不拼接未经处理的 `innerHTML`。
- API 使用精确 CORS 白名单、`Cache-Control: no-store`、请求体大小限制、服务端数据校验和基于 SHA 的并发控制。
- Worker 不打印密码、Token 或完整认证请求。
- 登录与保存接口使用 Cloudflare Rate Limiting Binding；该限制按 Cloudflare 位置近似计数，不是全球严格计数器。

## 身份与平台记录

Git 提交作者和 Worker 提交的 GitHub Commit 使用 `Virtual-Archive <virtual-archive@example.invalid>`，避免在提交元数据中公开个人姓名或邮箱。但 GitHub 的公开 Activity、Pages deployment、Actions 运行记录等仍可能显示实际操作账号；这属于平台记录，不能通过 Git 作者字段隐藏，也不应宣称完全匿名。

## 模板与许可证审查

开发前审查了两个明确使用 MIT 许可证的参考项目：

| 项目 | 许可证 | 审查 commit | 结论 |
| --- | --- | --- | --- |
| [Akegarasu/vup-song-list](https://github.com/Akegarasu/vup-song-list) | MIT，Copyright (c) 2022 Akegarasu | `3f74eb7b8ff78e2f1576571b811675450d7df165`（2022-08-15） | 功能与信息架构参考，未复制源码或素材 |
| [alan314m/song-list-of-nanakaie](https://github.com/alan314m/song-list-of-nanakaie) | MIT，Copyright (c) 2022 alan314m | 备选审查 | 未使用 |

上游为 Next.js 12 / React 17 项目，并携带原主播头像、背景、光标等无法确认再分发授权的素材，因此本项目采用独立原生实现。上游 MIT 许可证与版权声明完整保留在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

Worker 依赖 `jose`（MIT）和 `wrangler`（MIT OR Apache-2.0，仅开发依赖）；详见第三方声明与 `worker/package-lock.json`。

## 素材与内容边界

- 不使用主播头像、立绘、背景、音源、歌词、封面或平台图标。
- 页面图形均为自制 SVG/CSS 几何图形。
- 仅展示歌名与歌手，不提供播放、下载或点歌规则。

## 许可证

本项目代码以 MIT 许可证发布，详见 [LICENSE](LICENSE)。第三方来源与许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
