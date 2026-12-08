import { expect, test } from 'acdev/test'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createPost, createSite, findSiteDir, savePost } from './helpers'

test('发布前检查：发现缺失图片、空链接与缺失 front matter，并一键修复', async ({ app, home }) => {
  await createSite(app!, '检查测试')
  await createPost(app!, '检查文章')
  await savePost(
    app!,
    '## 检查\n\n![不存在的图片](images/does-not-exist.png)\n\n[空链接]()\n',
  )

  await app!.getByRole('button', { name: '运行检查' }).click()
  await expect(app!.locator('#check-summary')).toContainText('发现 2 个问题', { timeout: 20000 })
  const issues = (await app!.locator('#check-list').textContent()) ?? ''
  expect(issues).toContain('图片不存在')
  expect(issues).toContain('链接地址为空')

  const siteDir = await findSiteDir(home, '检查测试')
  await writeFile(join(siteDir, 'content/posts/legacy-note.md'), '# 旧笔记\n\n这篇没有 front matter。\n', 'utf8')

  await app!.getByRole('button', { name: '运行检查' }).click()
  await expect(app!.locator('#check-summary')).toContainText('其中 2 个可一键修复', { timeout: 20000 })
  const fixButton = app!.getByRole('button', { name: /一键修复必填字段/ })
  await expect(fixButton).toBeVisible()

  await fixButton.click()
  await expect(app!.locator('#global-status')).toContainText('已修复 1 个文件的必填字段', { timeout: 20000 })
  await expect(app!.locator('#check-summary')).toContainText('发现 2 个问题')
  await expect(fixButton).toBeHidden()

  const fixed = await readFile(join(siteDir, 'content/posts/legacy-note.md'), 'utf8')
  expect(fixed).toContain('title = ')
  expect(fixed).toContain('date = ')
  expect(fixed).toContain('# 旧笔记')
})
