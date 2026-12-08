import { expect, test } from 'acdev/test'

test('四个 action：创建站点、写文章、构建与查询状态都真实生效', async ({ app, acde }) => {
  await expect(app!.getByRole('heading', { name: '用 Hugo 写作与发布' })).toBeVisible()

  const created = (await acde.action('hugo-studio', 'create_site', {
    name: 'Action Site',
    theme: 'terminal',
  })) as any
  expect(created.ok).toBe(true)
  expect(created.output).toMatchObject({ site: 'action-site', theme: 'terminal' })
  const site = created.output.site as string

  const post = (await acde.action('hugo-studio', 'create_post', {
    site,
    title: 'Action Post',
    content: '# Action\n\n由 action 创建的文章。\n',
  })) as any
  expect(post.ok).toBe(true)
  expect(post.output).toMatchObject({ site, file: 'content/posts/action-post.md', title: 'Action Post' })

  const status = (await acde.action('hugo-studio', 'get_site_status', { site })) as any
  expect(status.ok).toBe(true)
  expect(status.output).toMatchObject({ site, title: 'Action Site', theme: 'terminal', posts: 1 })

  const built = (await acde.action('hugo-studio', 'build_site', { site })) as any
  expect(built.ok).toBe(true)
  expect(built.output).toMatchObject({ site, outputDir: 'sites/action-site/public' })
  expect(built.output.files).toBeGreaterThan(0)
  expect(built.output.bytes).toBeGreaterThan(0)
  expect(built.output.durationMs).toBeGreaterThanOrEqual(0)

  await expect(app!.getByRole('button', { name: '打开站点 Action Site' })).toBeVisible({ timeout: 20000 })
  await expect(app!.getByRole('button', { name: '打开文章 Action Post' })).toBeVisible({ timeout: 20000 })
})

test('action 参数校验：非法主题与不存在的站点返回结构化错误', async ({ app, acde }) => {
  await expect(app!.getByRole('heading', { name: '用 Hugo 写作与发布' })).toBeVisible()

  const badTheme = (await acde.action('hugo-studio', 'create_site', { name: 'Bad', theme: 'nope' })) as any
  expect(badTheme.ok).toBeFalsy()
  expect(badTheme.error).toMatchObject({ code: 'invalid_args' })

  const missing = (await acde.action('hugo-studio', 'get_site_status', { site: 'missing-site' })) as any
  expect(missing.ok).toBeFalsy()
  expect(missing.error).toMatchObject({ code: 'site_not_found' })

  const noTitle = (await acde.action('hugo-studio', 'create_post', { site: 'missing-site', content: 'x' })) as any
  expect(noTitle.ok).toBeFalsy()
  expect(noTitle.error).toMatchObject({ code: 'invalid_args' })
})
