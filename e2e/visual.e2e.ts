import { expect, test } from 'acdev/test'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { previewHtml } from './helpers'

// Keep screenshots outside the project: acdev dev watches project files and
// would rebuild the session when they appear.
const SHOTS = join(tmpdir(), 'hugo-studio-shots')

const metrics = (app: any) =>
  app.locator('html').evaluate((el: any) => ({
    width: innerWidth,
    height: innerHeight,
    scrollWidth: el.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }))

test('视觉验收：桌面 1440×900 与移动 390×844 无横向溢出', async ({ app, acde }) => {
  await mkdir(SHOTS, { recursive: true })
  await app!.resize(1440, 900)

  const created = (await acde.action('hugo-studio', 'create_site', {
    name: '晨光笔记',
    theme: 'papermod',
  })) as any
  expect(created.ok).toBe(true)
  const site = created.output.site as string

  await acde.action('hugo-studio', 'create_post', {
    site,
    title: '用 Hugo 写作的第一天',
    content:
      '## 从一篇 Markdown 开始\n\nHugo 把内容与外观分开：文章是 `content/` 里的 Markdown，主题负责排版与导航。\n\n- 内容保存在本地，随时可以带走\n- 预览由内置 Hugo 实时渲染\n- 构建结果是一个可以直接托管的静态目录\n\n> 写作应该简单，发布不应该打断写作。\n\n## 接下来\n\n切换桌面、平板与手机宽度，确认排版在窄屏上依然舒服，然后运行发布前检查。',
  })
  await acde.action('hugo-studio', 'create_post', {
    site,
    title: '主题与排版：保持克制',
    path: 'posts/typography',
    content:
      '## 留白比装饰更重要\n\nPaperMod 的列表信息密度高，正文行宽适中。切换主题时，内容不需要改动，预览会重新构建。\n\n1. 标题层级清晰，首屏只有一个主角\n2. 正文对比度足够，链接可辨认\n3. 窄屏没有横向滚动',
  })

  if (!(await app!.getByRole('heading', { name: '晨光笔记' }).isVisible())) {
    await app!.getByRole('button', { name: '打开站点 晨光笔记' }).click()
  }
  await expect(app!.getByRole('heading', { name: '晨光笔记' })).toBeVisible({ timeout: 20000 })
  await expect(app!.locator('#runtime-info')).toContainText('个内置主题', { timeout: 20000 })

  await app!.getByRole('button', { name: '新建站点' }).click()
  const siteDialog = app!.getByRole('dialog', { name: '新建站点' })
  await expect(siteDialog).toBeVisible()
  await expect(siteDialog.getByRole('radio')).toHaveCount(3)
  await expect(siteDialog.getByRole('img', { name: 'PaperMod 主题截图' })).toBeVisible()
  await app!.locator('#app').screenshot({ path: join(SHOTS, 'new-site-dialog-1440x900.png') })
  await siteDialog.getByRole('button', { name: '取消' }).click()

  await app!.getByRole('button', { name: '打开文章 用 Hugo 写作的第一天' }).click()
  await expect(app!.locator('#preview-status')).toContainText('预览运行中', { timeout: 30000 })
  await expect.poll(() => previewHtml(app!), { timeout: 30000 }).toContain('从一篇 Markdown 开始')

  await app!.getByRole('button', { name: '运行检查' }).click()
  await expect(app!.locator('#check-summary')).toContainText('未发现问题', { timeout: 20000 })
  await app!.getByRole('button', { name: '构建站点' }).click()
  await expect(app!.locator('#build-summary')).toContainText('构建完成', { timeout: 40000 })

  await app!.getByRole('button', { name: '在应用中打开' }).click()
  const outputDialog = app!.getByRole('dialog', { name: '构建输出' })
  await expect(outputDialog).toBeVisible()
  await expect(app!.locator('#output-dialog-meta')).toContainText('/public/', { timeout: 20000 })
  await app!.locator('#app').screenshot({ path: join(SHOTS, 'build-output-dialog-1440x900.png') })
  await outputDialog.getByRole('button', { name: '关闭' }).click()

  const desktop = await metrics(app)
  expect(desktop.width).toBe(1440)
  expect(desktop.height).toBe(900)
  expect(desktop.scrollWidth).toBeLessThanOrEqual(desktop.width)
  expect(desktop.bodyScrollWidth).toBeLessThanOrEqual(desktop.width)

  await app!.locator('.main').evaluate((node: any) => {
    node.scrollTop = 0
  })
  await app!.locator('#app').screenshot({ path: join(SHOTS, 'workspace-desktop-1440x900.png') })

  await app!.locator('.main').evaluate((node: any) => {
    node.scrollTop = node.scrollHeight
  })
  await app!.locator('#app').screenshot({ path: join(SHOTS, 'build-panel-1440x900.png') })

  await app!.resize(390, 844)
  await app!.locator('.main').evaluate((node: any) => {
    node.scrollTop = 0
  })
  await expect(app!.getByRole('heading', { name: '晨光笔记' })).toBeVisible()
  const mobile = await metrics(app)
  expect(mobile.width).toBe(390)
  expect(mobile.height).toBe(844)
  expect(mobile.scrollWidth).toBeLessThanOrEqual(mobile.width)
  expect(mobile.bodyScrollWidth).toBeLessThanOrEqual(mobile.width)
  await app!.locator('#app').screenshot({ path: join(SHOTS, 'workspace-mobile-390x844.png') })

  const errors = await acde.console({ level: 'error' })
  expect(errors.entries).toEqual([])
  const failed = await acde.network({ failed: true })
  expect(failed.entries).toEqual([])
})
