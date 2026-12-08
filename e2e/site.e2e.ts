import { expect, test } from 'acdev/test'
import { createSite, previewHtml, wrapWidth } from './helpers'

test('创建站点：从对话框选择内置主题并渲染 Hugo 预览', async ({ app }) => {
  await expect(app!.getByRole('heading', { name: '用 Hugo 写作与发布' })).toBeVisible()

  await app!.getByRole('button', { name: '新建站点' }).click()
  const dialog = app!.getByRole('dialog', { name: '新建站点' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('radio')).toHaveCount(3)
  await expect(dialog.getByRole('radio', { name: 'PaperMod 主题' })).toBeVisible()

  await dialog.getByLabel('站点名称').fill('极光笔记')
  await dialog.getByRole('radio', { name: 'PaperMod 主题' }).check()
  await dialog.getByRole('button', { name: '创建站点' }).click()

  await expect(app!.getByRole('heading', { name: '极光笔记' })).toBeVisible({ timeout: 30000 })
  await expect(app!.locator('#site-meta')).toContainText('PaperMod 主题')
  await expect(app!.getByRole('button', { name: '打开站点 极光笔记' })).toBeVisible()
  await expect(app!.locator('#preview-status')).toContainText('预览运行中', { timeout: 30000 })
  await expect.poll(() => previewHtml(app!), { timeout: 30000 }).toContain('极光笔记')
})

test('切换主题：预览使用新主题重建并可继续访问', async ({ app }) => {
  await createSite(app!, '主题切换', 'Ananke')
  await expect(app!.locator('#site-meta')).toContainText('Ananke 主题')

  await app!.locator('#theme-select').selectOption('terminal')
  await app!.getByRole('button', { name: '切换主题' }).click()

  await expect(app!.locator('#site-meta')).toContainText('Terminal 主题', { timeout: 40000 })
  await expect(app!.locator('#global-status')).toContainText('主题已切换为 Terminal', { timeout: 40000 })
  await expect(app!.locator('#preview-status')).toContainText('预览运行中', { timeout: 40000 })
  await expect.poll(() => previewHtml(app!), { timeout: 30000 }).toContain('主题切换')
})

test('预览视口：桌面、平板、手机宽度真实切换并在重载后记住', async ({ app }) => {
  await createSite(app!, '视口测试')

  await app!.getByRole('button', { name: '平板' }).click()
  await expect(app!.getByRole('button', { name: '平板' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => wrapWidth(app!)).toBeGreaterThan(790)
  expect(await wrapWidth(app!)).toBeLessThan(840)

  await app!.getByRole('button', { name: '手机' }).click()
  await expect(app!.getByRole('button', { name: '手机' })).toHaveAttribute('aria-pressed', 'true')
  await expect(app!.locator('#global-status')).toContainText('预览视口已切换为手机并记住', { timeout: 15000 })
  const phoneWidth = await wrapWidth(app!)
  expect(phoneWidth).toBeGreaterThan(380)
  expect(phoneWidth).toBeLessThan(400)

  await app!.reload()
  await expect(app!.locator('#preview-status')).toContainText('预览运行中', { timeout: 30000 })
  await expect(app!.getByRole('button', { name: '手机' })).toHaveAttribute('aria-pressed', 'true')
  const remembered = await wrapWidth(app!)
  expect(remembered).toBeGreaterThan(380)
  expect(remembered).toBeLessThan(400)
})
