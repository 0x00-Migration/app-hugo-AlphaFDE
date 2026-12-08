# Hugo Studio

把 [Hugo](https://gohugo.io/) 静态网站生成器迁移为 Dopame OS 应用（acdev / libacde）。应用内可以创建站点、选择内置主题、写 Markdown、实时预览、构建静态文件并导出 ZIP。Hugo 0.169.0 extended 与三套主题随应用打包，离线可用，不依赖系统 PATH。

![桌面工作区](docs/screenshots/workspace-desktop-1440x900.png)

## 核心功能

### 1. 新建站点并选择内置主题

侧栏点「新建站点」，填写名称，在 Ananke / PaperMod / Terminal 三张带缩略图的主题卡中选择一个，点「创建站点」。应用会复制主题、生成 `hugo.toml`、首页与文章索引，并立即启动预览。

验证：`e2e/site.e2e.ts` 创建 PaperMod 站点并断言预览渲染出站点标题；`acdev inspect` 中可看到 `radio "Ananke 主题"` 等三个真实单选项。

### 2. 新建与编辑 Markdown 文章

点「新建文章」输入标题（可指定 `posts/...` 路径），在编辑器中修改标题、路径和 Markdown 正文，点「保存文章」。文章写入 `content/<path>.md`，自动生成 `title`、`date`、`draft` front matter；修改路径时旧文件会被移除。

验证：`e2e/post.e2e.ts` 新建文章、保存第一版与第二版正文，断言预览 HTML 只包含第二版；另一用例把路径改为 `posts/renamed-post` 后再次保存并确认预览更新。

### 3. 实时预览并在保存后自动刷新

后端用随包的 Hugo 启动 `hugo server`（只绑定 `127.0.0.1` 的随机高位端口），页面从不直接连接该端口。打开站点或文章时，页面请求同源 `/api/sites/:id/preview-page?path=...`，后端抓取 Hugo 渲染出的 HTML，内联 CSS/图片/字体并去掉脚本后用 `iframe.srcdoc` 显示；保存文章时后端会等待 Hugo 真正重新渲染（对比保存前后的 HTML），再返回刷新耗时。

验证：`e2e/visual.e2e.ts` 断言预览 HTML 含文章正文；保存后界面显示「预览已刷新（N ms）」，`acdev network` 中预览请求全部是 `/api/...` 同源请求。

### 4. 构建 public/ 并在应用内打开

点「构建站点」运行随包 Hugo，输出到 `sites/<id>/public/`，界面显示文件数、总体积、耗时和 Hugo 日志；点「在应用中打开」弹出构建输出首页。构建统计来自真实文件遍历，不是估算值。

验证：`e2e/build-export.e2e.ts` 断言摘要匹配 `构建完成：N 个文件 · … · N ms`，构建日志含 `Total in`，输出对话框显示 `sites/<id>/public/` 与构建后的页面。

## 外部程序打包：Hugo

| 项目 | 值 |
| --- | --- |
| 版本 | Hugo 0.169.0 extended |
| 来源 | <https://github.com/gohugoio/hugo/releases/tag/v0.169.0> |
| 许可证 | Apache-2.0（`vendor/hugo/LICENSE`） |
| 运行路径 | `vendor/hugo/<platform>/hugo`，后端按 `process.platform-process.arch` 解析后 `spawn` |
| 已提交平台 | `darwin-arm64`（57 MB）、`linux-amd64`（60 MB） |

二进制校验值（对提交的文件本身计算）：

```text
240d62e3a9f4b1b165c70c92b7c0468acfde2fc6954b913c04d8984e20e4f5f5  vendor/hugo/darwin-arm64/hugo
55dd6aceb72b5fafaa260a22fbb99a8954f7f85f09068571b45422d1d2375d63  vendor/hugo/linux-amd64/hugo
```

官方 macOS 发布物是 118 MB 的 universal `.pkg`，超过 GitHub 单文件 100 MB 限制。脚本用 `pkgutil --expand-full` 解包并用 `lipo -thin arm64` 提取 arm64 切片，因此仓库只提交 macOS arm64；`linux-amd64` 直接来自官方 tarball。官方校验和与更新方式记录在 `vendor/hugo/CHECKSUMS.txt` 和 `vendor/THIRD_PARTY_NOTICES.md`。

`package.json` 的 `prebuild` / `prestart` 会执行 `node scripts/fetch-tools.mjs --if-missing`；仓库已带二进制时直接跳过。`scripts/fetch-tools.mjs` 支持 `darwin-arm64`、`darwin-amd64`、`linux-amd64`、`linux-arm64`，下载后对照官方 `hugo_<version>_checksums.txt` 校验 sha256：

```sh
node scripts/fetch-tools.mjs            # 重新下载当前平台
node scripts/fetch-tools.mjs --if-missing
```

更新 Hugo：修改脚本中的 `VERSION`，删除对应平台目录，运行脚本，再更新 `CHECKSUMS.txt` 与 `THIRD_PARTY_NOTICES.md`。

主题来源固定到 commit，许可证随主题目录提交：

- Ananke `8b9a0e670a3449675b5d9fe5387028689414662c`（MIT）
- PaperMod `118119693d8b5ac211b939775678310973bcb232`（MIT）
- Terminal `8ef994c0e0303861b1204d1248541af06c9bfea6`（MIT）

## Actions

四个 action 在 `acde.config.jsonc` 中声明完整 `inputSchema` / `outputSchema`，页面通过 `acde:actions` 注册真实 handler。

| Action | 输入 | 输出 |
| --- | --- | --- |
| `create_site` | `name`, `theme`（`ananke` / `papermod` / `terminal`） | `site`, `path`, `theme` |
| `create_post` | `site`, `title`, `content`, 可选 `path` | `site`, `file`, `title` |
| `build_site` | `site` | `site`, `outputDir`, `files`, `bytes`, `durationMs` |
| `get_site_status` | `site` | `site`, `title`, `theme`, `posts`, `lastBuild`, `preview` |

实测（应用运行中执行）：

```sh
export PATH="$HOME/.acdev/bin:$PATH"

acdev action hugo-studio create_site '{"name":"Action Site","theme":"terminal"}'
# {"ok":true,"output":{"site":"action-site","path":"sites/action-site","theme":"terminal"}}

acdev action hugo-studio create_post '{"site":"action-site","title":"Action Post","content":"由 action 创建的文章。","path":"posts/action-post"}'
# {"ok":true,"output":{"site":"action-site","file":"content/posts/action-post.md","title":"Action Post"}}

acdev action hugo-studio build_site '{"site":"action-site"}'
# {"ok":true,"output":{"site":"action-site","outputDir":"sites/action-site/public","files":15,"bytes":403781,"durationMs":341}}

acdev action hugo-studio get_site_status '{"site":"action-site"}'
# {"ok":true,"output":{"site":"action-site","title":"Action Site","theme":"terminal","posts":1,"lastBuild":{...},"preview":{...}}}
```

错误返回结构化错误码，例如非法主题返回 `invalid_args`，不存在的站点返回 `site_not_found`；`e2e/actions.e2e.ts` 覆盖四个成功路径与三种错误路径，并断言 action 创建后界面出现对应站点与文章。

## 四个新增功能

### 1. 主题库：缩略图与一键切换

内置三套主题，每套有名称、定位说明与真实截图缩略图（`/api/themes/:id/thumbnail`）。新建站点时以卡片选择；已有站点在标题栏选择主题后点「切换主题」，应用复制主题、改写 `hugo.toml`，并重启预览进程使新主题生效。

使用与验证：打开「新建站点」查看三张主题卡（截图 `docs/screenshots/new-site-dialog-1440x900.png`）；在站点标题栏切换主题，`#site-meta` 变为 `Terminal 主题`，预览重建后仍可访问。`e2e/site.e2e.ts` 的「切换主题」用例覆盖该流程。

### 2. 发布前检查与一键修复

「发布前检查」扫描 `content/` 下所有 Markdown，报告三类问题：

- `missing_field`：front matter 缺少 `title` 或 `date`，可一键修复；
- `missing_image`：Markdown 或 `<img>` 引用的本地图片不存在（外链跳过）；
- `empty_link`：`[文字]()` 或空 `href`。

「一键修复必填字段」为缺字段的文件补 `title`（优先取一级标题）和当前日期，保留原有正文与 front matter 格式。

使用与验证：点「运行检查」查看问题列表与文件行号；有可修复项时按钮显示数量，点击后状态栏提示修复文件数。`e2e/checks.e2e.ts` 构造缺失图片、空链接与无 front matter 文件，断言从 4 个问题（2 个可修复）变为 2 个，且磁盘文件已被补上 `title`/`date`。

### 3. 导出站点 ZIP

构建后在「构建与导出」面板点「导出 ZIP」，后端把 `public/` 打成压缩包并显示文件数与体积；点「保存 ZIP」通过系统保存对话框选择位置。ZIP 由内置的 CRC32 + `deflateRaw` 写入器生成，不引入第三方压缩依赖。

使用与验证：先构建，再导出；`e2e/build-export.e2e.ts` 回答保存对话框到测试目录，断言文件存在、体积大于 1 KB、以 `PK` 开头。也可用 `unzip -l <文件>` 检查目录结构。

### 4. 预览视口切换（桌面 / 平板 / 手机）

预览面板可在三种真实宽度间切换：桌面自适应面板宽度，平板 `820px`，手机 `390px`；窄视口放在可横向滚动的容器中，不挤压编辑器。选择会写入后端 `preferences.json`，重启应用或刷新页面后仍保持。

使用与验证：点「平板」后 `#preview-frame-wrap` 宽度约 820 px，点「手机」后约 390 px，状态栏提示「预览视口已切换为手机并记住」。`e2e/site.e2e.ts` 断言按钮 `aria-pressed`、实际宽度，以及 `app.reload()` 后仍是手机视口。

## 智能体可操作性

- 侧栏站点、文章列表、主题单选、视口按钮、对话框按钮都是原生 `button` / `radio` / `dialog`，有可读的中文名称或 `aria-label`；`role=status` 区域播报加载、成功与错误。
- 常用定位：`button "新建站点"`、`textbox "站点名称"`、`radio "PaperMod 主题"`、`button "创建站点"`、`textbox "标题"`、`button "保存文章"`、`button "构建站点"`、`button "运行检查"`、`group "预览视口宽度"`、`dialog "新建站点"`。
- 所有后端接口都在同源 `/api/*` 下，原生 `dialog.showModal()` 可用；没有自绘弹层或 canvas 交互。
- 截图证据：桌面工作区、手机布局、新建站点主题库、构建输出、检查/构建面板。

| 桌面工作区 | 手机 390×844 |
| --- | --- |
| ![桌面](docs/screenshots/workspace-desktop-1440x900.png) | ![手机](docs/screenshots/workspace-mobile-390x844.png) |

![主题库](docs/screenshots/new-site-dialog-1440x900.png)

![构建输出](docs/screenshots/build-output-dialog-1440x900.png)

检查与构建面板：

![检查与构建](docs/screenshots/build-panel-1440x900.png)

## 开发、构建与测试

```sh
export PATH="$HOME/.acdev/bin:$PATH"
bun install
acdev check
acdev check --platform linux
acdev build
acdev dev --headless
acdev test
```

- `acdev check`：校验 `acde.config.jsonc`、`acde:` 导入与平台能力。
- `acdev build`：生成 `.acde/` 包，`backend.files` 会把 `vendor/hugo` 与 `vendor/themes` 放到后端旁边。
- `acdev test`：11 个端到端用例，全部通过 role+name 定位。覆盖站点创建、主题切换、视口记忆、文章保存与预览刷新、路径重命名、构建与输出、ZIP 保存、发布前检查与修复、四个 action，以及 1440×900 / 390×844 视觉验收。
- 视觉验收用例 `e2e/visual.e2e.ts` 断言两个视口 `scrollWidth <= innerWidth`、控制台零 error、网络零失败请求，并把截图写到系统临时目录（避免触发 `acdev dev` 监听重建）；`docs/screenshots/` 是提交时的副本。
- 若并行启动多个测试会话时构建缓存报错，可用 `acdev test --workers 1` 串行运行。

## 目录结构

```text
acde.config.jsonc        应用清单、backend.files、四个 action 的 schema
server.ts                Bun 后端入口与路由（/api/*、预览快照、输出页面）
src/main.js              页面状态、渲染、对话框、预览与构建交互
src/actions.js           acde:actions 四个 action handler
src/api.js               同源 fetch 封装与结构化错误
src/server/workspace.ts  数据根、站点/文章/主题/偏好设置
src/server/hugo.ts       Hugo 二进制解析、构建、预览进程与快照取页
src/server/snapshot.ts   HTML 快照（内联资源、去脚本、导航消息）
src/server/checks.ts     发布前检查与 front matter 修复
src/server/zip.ts        ZIP 写入器
e2e/                     acdev test 端到端用例
scripts/fetch-tools.mjs  Hugo 下载、校验与平台解包
vendor/hugo/             随包 Hugo 二进制、许可证、校验和
vendor/themes/           Ananke / PaperMod / Terminal
docs/screenshots/        验收截图
```

## 已知限制

- 仓库提交的 Hugo 二进制只有 macOS arm64 与 Linux amd64；macOS x64 与 Linux arm64 可用 `scripts/fetch-tools.mjs` 获取，Windows 需手动放置 `vendor/hugo/windows-amd64/hugo.exe`。
- 预览是后端抓取 Hugo 渲染结果后的快照，不是浏览器直连 `hugo server`：预览页脚本会被移除，外链图片/字体依赖网络，失败时不会显示；保存后的自动刷新通过对比 HTML 变化确认，Hugo 自身不再注入 LiveReload。
- 只支持文本文章编辑；没有图片上传/媒体库、文章删除按钮；路径重命名在保存时完成。
- ZIP 导出只包含构建后的 `public/`，不导出源码或主题。
- 工作区是单一应用数据目录（`ACDE_APP_DATA`），不支持多用户或跨设备同步；界面为中文。
- 构建日志中 Hugo 会提示 `languageCode` 已废弃（0.158+ 建议改用 `locale`），不影响构建结果。
