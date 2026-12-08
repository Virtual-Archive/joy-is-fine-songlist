# Project Operations

长期维护手册。面向没有参与本次开发、但需要独立维护歌单、Worker、Secrets 和
GitHub Pages 的维护者。

- 项目：`Virtual-Archive/joy-is-fine-songlist`
- 公开站点：https://virtual-archive.github.io/joy-is-fine-songlist/
- 当前 Worker：`joy-songlist-editor`
- 当前 Worker URL：https://joy-songlist-editor.virtual-archive.workers.dev
- 生产分支：`main`
- 权威数据：`data/songs.json`
- 当前域名：`workers.dev`，未购买独立域名

> 标记：`[只读]` 不修改歌曲数据；`[写入]` 会修改生产数据并产生 Commit；
> `[配置]` 会修改 Worker/Secret/域名等生产配置。所有 Secret 值只在 Cloudflare
> 控制台或 `wrangler secret put` 的隐藏提示中输入。

## 1. 日常如何修改歌单

**推荐：网页编辑器** `[写入]`

1. 打开 https://virtual-archive.github.io/joy-is-fine-songlist/
2. 点击右上角「编辑歌单」。
3. 输入编辑密码。
4. 添加/修改/删除/上移/下移歌曲。
5. 点击「保存到 GitHub」。
6. 等待状态从「GitHub 保存成功」变为「网站已更新」。
7. 刷新公开页面确认。

- 保存会创建 GitHub Commit，并触发 Pages 发布。
- 页面显示「有未保存修改」时不要关闭；关闭会要求确认放弃。
- 编辑器导出的 JSON/CSV 可作为本地备份。
- 不需要编辑 `data/songs.json` 或 CSV，除非明确要恢复/迁移。

**管理员命令行（仅特殊场景）**

```bash
python3 scripts/sync_song_data.py --check
python3 scripts/sync_song_data.py --export-csv
python3 scripts/sync_song_data.py --import-csv --confirm
```

导入会覆盖权威 JSON，必须先 `--check` 并确认已备份。

## 2. 如何向主播交付编辑权限

**只交付编辑密码**，不要交付 GitHub Token、签名密钥、Cloudflare 账号或 Worker Secret。

1. 通过私密渠道发送编辑密码。
2. 告知编辑地址和「编辑歌单」入口。
3. 演示一次：登录 → 添加临时歌曲 → 保存 → 等待「网站已更新」→ 删除临时歌曲。
4. 说明冲突处理和导出按钮。
5. 建议主播首次登录后更换密码（由维护者按第 3 节操作）。

如果密码通过聊天、截图或公开渠道泄露，立即按第 3 节轮换。

## 3. 如何修改编辑密码

`[配置]` 不修改歌曲数据。

```bash
cd worker
npx wrangler secret put EDITOR_PASSWORD
npx wrangler secret list
```

- 新密码立即用于后续登录。
- **已签发的 JWT 在到期前仍然有效**（默认 30 分钟）。
- 若需要立即让所有会话失效，同时轮换 `SESSION_SIGNING_KEY`（见第 12 节）。
- 不要使用仓库中的测试夹具或示例密码。
- 通知主播新密码，使用私密渠道。

验证：

```bash
curl -X POST https://joy-songlist-editor.virtual-archive.workers.dev/api/login \
  -H "Content-Type: application/json" \
  -H "Origin: https://virtual-archive.github.io" \
  -d '{"password":"wrong-password"}'
# 预期 401 invalid_credentials；503 表示配置/Secret 缺失
```

不要用真实密码做可以留下日志的测试；正确登录由密码保管人完成。

## 4. 如何更新 GitHub Token

`[配置]` 不修改歌曲数据，但会影响 Worker 的 GitHub 读写能力。

1. 创建新的 Fine-grained PAT：
   - Resource owner：`Virtual-Archive`
   - Repository：仅 `Virtual-Archive/joy-is-fine-songlist`
   - Permissions：仅 **Contents: Read and write**
   - 设置到期时间，保存到密码管理器
2. 如组织要求，批准该 Token。
3. 更新 Cloudflare Secret：

```bash
cd worker
npx wrangler secret put GITHUB_TOKEN
```

4. 用正确密码登录编辑器并执行一次只读加载，或由维护者完成一次最小写入验收。
5. 确认新 Token 工作后，在 GitHub 撤销旧 Token。
6. 记录到期日期并设置提醒。

**不要**读取 Secret 值到终端或聊天；**不要**为了排错扩大 Token 权限。

## 5. 如何重新部署 Worker

`[配置]` 不写入歌曲数据；会更新 Worker 版本。

```bash
cd worker
npm ci
npm test
npm run check
npx wrangler login
npm run deploy
```

预期：

- 测试全部通过。
- `npm run check` 只做 dry-run。
- 部署后 `https://joy-songlist-editor.virtual-archive.workers.dev/api/health`
  返回 200。
- 不改变现有 Secrets；除非你显式执行 `secret put`。

如果部署后 URL 不变但行为异常，使用 Cloudflare 控制台的版本/部署回滚功能。

## 6. 如何检查 Worker 是否正常运行

`[只读]`

```bash
BASE=https://joy-songlist-editor.virtual-archive.workers.dev
curl -sS "$BASE/api/health"
# {"ok":true}

# 允许来源预检
curl -i -X OPTIONS "$BASE/api/editor/songs" \
  -H "Origin: https://virtual-archive.github.io" \
  -H "Access-Control-Request-Method: PUT" \
  -H "Access-Control-Request-Headers: authorization,content-type"
# 预期 204，ACAO 为上述来源

# 未授权读取
curl -i "$BASE/api/editor/songs" \
  -H "Origin: https://virtual-archive.github.io"
# 预期 401 unauthorized
```

- 非法来源预检应返回 403 且没有 `Access-Control-Allow-Origin`。
- 需要查看实时日志时：

```bash
cd worker
npx wrangler tail
```

不要在公开渠道粘贴可能包含请求信息的日志。

## 7. 如何处理 GitHub 写入失败

`[只读排查]`；重试保存属于 `[写入]`。

| 状态 | 含义 | 处理 |
| --- | --- | --- |
| 401 `unauthorized`/`token_expired` | 编辑器会话无效 | 重新登录 |
| 403 `forbidden`/`origin_not_allowed` | scope 或来源不允许 | 检查 Token 权限和 CORS |
| 409 `conflict` | 远程 SHA 已变化 | 见第 8 节，绝不强制覆盖 |
| 413 `payload_too_large` | 请求体过大 | 检查是否误导入超大 CSV/数据 |
| 422 `validation_failed` | 歌曲数据不合法 | 根据 `details` 修正；不要绕过校验 |
| 429 `rate_limited` | 触发限流 | 等待 60 秒窗口，不要连续重试 |
| 502/503 `github_*` | GitHub API/Token/网络/配置 | 检查 `wrangler tail`、Token 过期、仓库权限 |
| 保存成功但页面旧 | Pages 尚未发布 | 等待并检查 Pages 构建，不要重复保存 |

失败时先导出编辑器当前内容（JSON/CSV），再排查。不要在不明原因时反复点击保存。

## 8. 如何处理 409 并发冲突

`[写入]` 会修改生产数据，按以下顺序：

1. 不要关闭编辑器，不要强制覆盖。
2. 点击「导出 JSON」和/或「导出 CSV」保存本地内容。
3. 点击「重新加载远程数据」，获取最新 SHA 和歌曲。
4. 把本地导出内容与远程数据合并/重新整理。
5. 再次保存。
6. 如无法合并，先保留导出文件，联系另一位编辑者。

编辑器不会自动丢弃本地内容，也不会自动覆盖远程。

## 9. 如何备份和恢复歌曲数据

### 备份 `[只读/本地写入]`

- 编辑器：导出 JSON/CSV。
- 命令行：

```bash
python3 scripts/sync_song_data.py --check
python3 scripts/sync_song_data.py --export-csv
```

### 导入前备份

```bash
python3 scripts/sync_song_data.py --import-csv --confirm
```

脚本会把导入前的 JSON 写入 `data/backups/`（已忽略，不提交）。

### 从 Git 恢复 `[写入]`

```bash
git log --oneline -- data/songs.json
git show <commit>:data/songs.json
git revert <commit>
git push origin main
```

- `git revert` 会产生新的恢复提交，保留历史。
- 不要使用 `git reset --hard` 或强制推送。
- 恢复后检查 Pages 发布和公开 JSON。

## 10. 如何检查 GitHub Pages 发布状态

`[只读]`

1. 仓库 **Actions → pages build and deployment** 查看最近构建。
2. **Settings → Pages** 确认 Source 为 `main` / `(root)`，HTTPS 已启用。
3. 检查线上：

```bash
curl -I https://virtual-archive.github.io/joy-is-fine-songlist/
curl -sS https://virtual-archive.github.io/joy-is-fine-songlist/assets/config.js
curl -sS "https://virtual-archive.github.io/joy-is-fine-songlist/data/songs.json?v=$(date +%s)" | head
```

预期：

- 页面 200，HTTPS 正常。
- `config.js` 指向当前 Worker URL。
- `songs.json` 是刚保存的版本。

Pages 构建可能需要几十秒；如果长时间未更新，检查构建日志和分支/目录设置。

## 11. 如何进行完整系统健康检查

### 11.1 本地/仓库 `[只读]`

```bash
git status --short --branch
git remote -v
cd worker && npm test
cd ..
python3 scripts/sync_song_data.py --check
```

### 11.2 Worker `[只读]`

```bash
BASE=https://joy-songlist-editor.virtual-archive.workers.dev
curl -sS "$BASE/api/health"
curl -i -X OPTIONS "$BASE/api/editor/songs" -H "Origin: https://virtual-archive.github.io"
curl -i "$BASE/api/editor/songs" -H "Origin: https://virtual-archive.github.io"
```

### 11.3 Pages `[只读]`

```bash
curl -I https://virtual-archive.github.io/joy-is-fine-songlist/
curl -sS https://virtual-archive.github.io/joy-is-fine-songlist/assets/config.js
```

### 11.4 生产登录与写入 `[登录；写入需授权]`

- 正确密码登录由密码保管人执行。
- 真实写入只在获得授权后使用一次性测试歌曲；见
  [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md) I 节。

### 11.5 当前验收状态

- 已完成：Worker 部署、Secrets 名称、子域迁移、Git commit/push、Pages 前端发布、
  health/CORS/未授权/错误密码只读验证。
- 待验收：正确密码生产登录、真实 GitHub 读取/写入、Commit 自动产生、Pages 数据更新、
  409 生产冲突、第二设备、主播验收。

## 12. 如何迁移 Worker 子域或更换域名

`[配置]` 不写入歌曲数据，但会改变前端调用的 Worker 地址。

### 12.1 修改 `workers.dev` 子域

1. 在 Cloudflare 控制台的 Workers 账户设置中修改 `workers.dev` 子域。
2. 注意：子域是账户级的，会影响该账户其他 Worker 的 workers.dev 地址。
3. 新 URL 形状为 `https://joy-songlist-editor.<new-subdomain>.workers.dev`。
4. 更新 `assets/config.js` 的 `workerUrl`。
5. 提交、推送并等待 Pages 发布。
6. 验证：

```bash
curl -sS https://joy-songlist-editor.<new-subdomain>.workers.dev/api/health
# 再做允许/拒绝来源的 OPTIONS 检查
```

7. Secrets 和 Worker 代码不需要迁移；CORS 的站点来源仍是
   `https://virtual-archive.github.io`。
8. 旧 URL 不要继续写入文档或配置；检查 `grep -R "<old-subdomain>"`。

### 12.2 使用自定义域名

- 需要先拥有域名并接入 Cloudflare；当前项目**没有购买独立域名**。
- 可通过 Worker Custom Domain/Route 绑定，再更新 `assets/config.js`。
- 不记录 Cloudflare Account ID、Zone ID 或 Secret。
- 如果前端来源不变，`ALLOWED_ORIGINS` 不需要调整；只有前端域名变化时才更新。
  Worker 自身地址变化不影响站点来源白名单。

### 12.3 迁移后检查

- `/api/health` 200。
- 允许来源 OPTIONS 204，拒绝来源 403。
- 未授权 GET 401。
- 正确密码登录和一次只读加载（由密码保管人执行）。
- 线上 `assets/config.js` 已更新。
- 旧地址在仓库/文档中无引用。

## 相关文档

- [README.md](README.md)：项目总览、当前状态、架构
- [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md)：部署与验收
- [worker/README.md](worker/README.md)：Worker API 与开发细节
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)：依赖与许可
