import { expect, test } from 'acdev/test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createPost, createSite, outputHtml, savePost } from './helpers'

test('构建站点：输出 public/、显示统计并在应用中打开', async ({ app }) => {
  await createSite(app!, '构建测试')
  await createPost(app!, '构建文章')
  await savePost(app!, '构建输出应当包含这段文字。\n')

  await app!.getByRole('button', { name: '构建站点' }).click()
  await expect(app!.locator('#build-summary')).toContainText('构建完成', { timeout: 40000 })

  const summary = (await app!.locator('#build-summary').textContent()) ?? ''
  expect(summary).toMatch(/构建完成：\d+ 个文件 · .+ · \d+ ms/)
  const log = await app!.locator('#build-log').evaluate((node: any) => String(node.textContent ?? ''))
  expect(log).toContain('Total in')

  await app!.getByRole('button', { name: '在应用中打开' }).click()
  const dialog = app!.getByRole('dialog', { name: '构建输出' })
  await expect(dialog).toBeVisible()
  await expect(app!.locator('#output-dialog-meta')).toContainText('/public/', { timeout: 20000 })
  await expect.poll(() => outputHtml(app!), { timeout: 30000 }).toContain('构建测试')

  await dialog.getByRole('button', { name: '关闭' }).click()
  await expect(dialog).toBeHidden()
})

test('导出 ZIP：生成压缩包并保存到用户选择的位置', async ({ app, acde, home }) => {
  await createSite(app!, '导出测试')
  await createPost(app!, '导出文章')
  await savePost(app!, '导出压缩包应当包含这段文字。\n')

  await app!.getByRole('button', { name: '构建站点' }).click()
  await expect(app!.locator('#build-summary')).toContainText('构建完成', { timeout: 40000 })

  await app!.getByRole('button', { name: '导出 ZIP' }).click()
  await expect(app!.locator('#export-summary')).toContainText('ZIP 已生成', { timeout: 30000 })
  const exportText = (await app!.locator('#export-summary').textContent()) ?? ''
  expect(exportText).toMatch(/\d+ 个文件/)

  const target = join(home, 'exported-site.zip')
  await acde.chooseSaveFile(target)
  await app!.getByRole('button', { name: '保存 ZIP' }).click()
  await expect
    .poll(async () => (await app!.locator('#global-status').textContent()) ?? '', { timeout: 30000 })
    .toMatch(/ZIP 已保存|已下载/)

  await expect.poll(() => existsSync(target), { timeout: 20000 }).toBe(true)
  const data = await readFile(target)
  expect(data.length).toBeGreaterThan(1000)
  expect(data.subarray(0, 2).toString('latin1')).toBe('PK')
})
