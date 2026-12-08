import { expect, test } from 'acdev/test'
import { createPost, createSite, previewHtml, savePost } from './helpers'

test('新建并保存文章：Markdown 写入 content/ 且预览自动刷新', async ({ app }) => {
  await createSite(app!, '写作测试')
  await createPost(app!, '第一篇文章')

  await expect(app!.getByRole('button', { name: '打开文章 第一篇文章' })).toBeVisible()
  await savePost(app!, '## 自动刷新验证\n\n这是第一版正文，使用 **Markdown** 编写。\n')

  await expect(app!.locator('#editor-status')).toContainText('已保存', { timeout: 20000 })
  await expect.poll(() => previewHtml(app!), { timeout: 30000 }).toContain('这是第一版正文')

  await savePost(app!, '## 自动刷新验证\n\n这是第二版正文，保存后预览应当再次更新。\n')
  await expect.poll(() => previewHtml(app!), { timeout: 30000 }).toContain('这是第二版正文')
  const html = await previewHtml(app!)
  expect(html).not.toContain('这是第一版正文')
})

test('文章路径与标题：重命名路径后仍可保存并用于预览', async ({ app }) => {
  await createSite(app!, '路径测试')
  await createPost(app!, '旧标题')

  await app!.locator('#post-title').fill('新标题')
  await app!.locator('#post-path').fill('posts/renamed-post')
  await savePost(app!, '路径重命名后的正文。\n')

  await expect(app!.locator('#post-path')).toHaveValue('posts/renamed-post')
  await expect(app!.getByRole('button', { name: '打开文章 新标题' })).toBeVisible()
  await expect.poll(() => previewHtml(app!), { timeout: 30000 }).toContain('路径重命名后的正文')
})
