# Joy_is_fine 的歌单

社区整理的 **Joy_is_fine** 歌曲清单，纯静态页面，托管于 GitHub Pages。

- 在线站点：https://virtual-archive.github.io/joy-is-fine-songlist/
- 所属组织：[Virtual Archive](https://virtual-archive.github.io/)
- 本仓库是**非官方粉丝站点**，与主播本人无隶属或授权关系。

## 功能

- 完整展示 96 首歌曲，保留原始顺序、编号、歌名与歌手署名。
- 按歌名或歌手搜索，英文不区分大小写，并兼容弯引号与直引号。
- 按歌手筛选；合作歌曲可通过任一参与歌手找到。
- 在当前筛选结果中随机选歌，并复制歌名。
- 复制按钮只复制歌名，不包含任何直播口令或前缀。
- 响应式布局，桌面与移动端可用；无后端、无追踪、无第三方请求。

## 目录结构

```text
.
├── index.html               # 页面
├── assets/
│   ├── style.css            # 样式与响应式布局
│   ├── main.js              # 搜索、筛选、随机、复制
│   └── favicon.svg          # 自制几何图标
├── data/
│   ├── joy-songs.csv        # 歌单维护入口
│   └── songs.json           # 页面读取的数据
├── scripts/
│   └── csv_to_json.py       # CSV → JSON 转换与校验
├── THIRD_PARTY_NOTICES.md   # 第三方来源与许可
├── LICENSE                  # 本项目 MIT 许可证
├── .nojekyll
└── README.md
```

## 本地预览

页面通过 `fetch` 读取 `data/songs.json`，请使用静态服务器而不是直接双击打开：

```bash
python3 -m http.server 8000
```

然后访问 http://localhost:8000/ 。

## 维护歌单

1. 编辑 `data/joy-songs.csv`，保持表头 `id,title,artist`。
2. `id` 必须从 1 开始连续递增；多位歌手用中文顿号 `、` 分隔。
3. 运行转换脚本（仅依赖 Python 3 标准库）：

```bash
python3 scripts/csv_to_json.py
```

4. 同时提交 `data/joy-songs.csv` 与 `data/songs.json`。

脚本会校验表头、空字段与编号连续性；歌曲顺序即 CSV 行顺序。

## 部署

本站无需构建。GitHub Pages 配置为：

| 配置项 | 值 |
| --- | --- |
| Source | Deploy from a branch |
| Branch | `main` |
| Directory | `/ (root)` |
| HTTPS | 启用 |

所有资源使用相对路径，可直接部署在 `/joy-is-fine-songlist/` 子路径下。`.nojekyll` 用于跳过 Jekyll 处理。

## 模板与许可证审查

开发前审查了两个明确使用 MIT 许可证的参考项目：

| 项目 | 许可证 | 审查 commit | 结论 |
| --- | --- | --- | --- |
| [Akegarasu/vup-song-list](https://github.com/Akegarasu/vup-song-list) | MIT，Copyright (c) 2022 Akegarasu | `3f74eb7b8ff78e2f1576571b811675450d7df165`（2022-08-15） | 功能与信息架构参考，未复制源码或素材 |
| [alan314m/song-list-of-nanakaie](https://github.com/alan314m/song-list-of-nanakaie) | MIT，Copyright (c) 2022 alan314m | 备选审查 | 未使用 |

**为什么没有直接导入上游模板：**

- 上游为 Next.js 12.1.0 / React 17 项目（2022 年），并携带 `@cloudbase/cli`、Bootstrap、react-bootstrap 等与本场景无关的依赖；直接沿用会引入已停止维护的运行时和构建链。
- 上游的视觉层依赖原主播的头像、立绘、背景、光标与平台图标等素材，这些素材没有可确认的再分发授权，必须全部移除；移除后剩余 UI 与所需功能已接近重写。
- 本页面所需功能较少，使用原生 HTML/CSS/JS 可以避免构建步骤、第三方依赖和素材风险，更符合低维护目标。

因此本项目是独立的静态实现，**未包含**上游源码、图片、字体或其他素材。上游项目的 MIT 许可证与版权声明完整保留在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 中；页脚也保留了来源链接。

## 素材与内容边界

- 不使用主播头像、立绘、背景、音源、歌词、封面或平台图标。
- 页面图形均为自制 SVG/CSS 几何图形。
- 仅展示歌名与歌手，不提供播放、下载或点歌规则。

## 许可证

本项目代码以 MIT 许可证发布，详见 [LICENSE](LICENSE)。第三方来源与许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
