# Hugo Studio

把 Hugo 静态网站生成器迁移为 Dopame OS 应用（acdev / libacde）。应用内可以创建站点、选择内置主题、编辑 Markdown、实时预览、构建静态文件并导出 ZIP；Hugo 二进制与主题随应用打包，不依赖系统 PATH。

> 状态：迁移进行中。本文件会在功能与验证完成后更新为最终版本。

## 规划中的核心功能

1. 新建站点并选择内置主题（Ananke / PaperMod / Terminal）。
2. 新建文章并编辑 Markdown，保存到 `content/`。
3. 内置预览窗口运行 `hugo server`（经后端反向代理，页面不直连 TCP），保存文章后自动刷新。
4. 构建到 `public/`，显示耗时与文件数，并可在应用内打开生成的页面。

## 开发

```sh
export PATH="$HOME/.acdev/bin:$PATH"
bun install
acdev check
acdev dev
```

## 构建与测试

```sh
acdev build
acdev test
```

## 目录

- `server.ts`：Bun 后端，负责站点工作区、Hugo 子进程、预览代理与导出。
- `src/`：页面脚本与样式。
- `vendor/hugo/`：随包的 Hugo 二进制。
- `vendor/themes/`：随包 Hugo 主题。
- `docs/screenshots/`：验收截图。
