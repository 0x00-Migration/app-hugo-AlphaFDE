import { expect, type AppWindow } from 'acdev/test'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export async function createSite(app: AppWindow, name: string, themeName = 'Ananke'): Promise<void> {
  await app.getByRole('button', { name: '新建站点' }).click()
  const dialog = app.getByRole('dialog', { name: '新建站点' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('站点名称').fill(name)
  await dialog.getByRole('radio', { name: `${themeName} 主题` }).check()
  await dialog.getByRole('button', { name: '创建站点' }).click()
  await expect(app.getByRole('heading', { name })).toBeVisible({ timeout: 30000 })
  await expect(app.locator('#preview-status')).toContainText('预览运行中', { timeout: 30000 })
}

export async function createPost(app: AppWindow, title: string): Promise<void> {
  await app.getByRole('button', { name: '新建文章' }).click()
  const dialog = app.getByRole('dialog', { name: '新建文章' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('文章标题').fill(title)
  await dialog.getByRole('button', { name: '创建并编辑' }).click()
  await expect(app.locator('#post-title')).toHaveValue(title, { timeout: 15000 })
}

export async function savePost(app: AppWindow, markdown: string): Promise<void> {
  await app.locator('#post-content').fill(markdown)
  await app.getByRole('button', { name: '保存文章' }).click()
  await expect(app.locator('#save-state')).toContainText('已保存', { timeout: 20000 })
}

export function previewHtml(app: AppWindow): Promise<string> {
  return app.locator('#preview-frame').evaluate((frame: any) => String(frame.srcdoc ?? ''))
}

export function outputHtml(app: AppWindow): Promise<string> {
  return app.locator('#output-frame').evaluate((frame: any) => String(frame.srcdoc ?? ''))
}

export function wrapWidth(app: AppWindow): Promise<number> {
  return app.locator('#preview-frame-wrap').evaluate((node: any) => node.getBoundingClientRect().width)
}

/** Finds the on-disk site folder the backend created, so a test can add files by hand. */
export async function findSiteDir(home: string, title: string): Promise<string> {
  const queue = [dirname(home)]
  while (queue.length > 0) {
    const dir = queue.shift()!
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name === 'themes' || entry.name === 'node_modules' || entry.name === '.git') continue
      const abs = join(dir, entry.name)
      try {
        const meta = JSON.parse(await readFile(join(abs, '.hugo-studio.json'), 'utf8')) as { title?: string }
        if (meta.title === title) return abs
      } catch {}
      queue.push(abs)
    }
  }
  throw new Error(`没有在 ${home} 下找到标题为「${title}」的站点目录`)
}
