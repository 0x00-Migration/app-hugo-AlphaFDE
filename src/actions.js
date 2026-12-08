import { actions } from 'acde:actions'
import { api } from './api.js'

const THEME_IDS = ['ananke', 'papermod', 'terminal']
const SITE_ID = /^[a-z0-9][a-z0-9-]{0,47}$/

function ok(output) {
  return { ok: true, output }
}

function fail(code, message) {
  return { ok: false, error: { code, message } }
}

function fromError(error) {
  return fail(error?.code || 'failed', error?.message || String(error))
}

function siteId(value) {
  if (typeof value !== 'string' || !SITE_ID.test(value)) return null
  return value
}

actions.handle('create_site', async (args = {}) => {
  const name = typeof args.name === 'string' ? args.name.trim() : ''
  if (!name) return fail('invalid_args', 'name 必须是非空字符串，例如 "我的博客"。')
  if (name.length > 60) return fail('invalid_args', 'name 不能超过 60 个字符。')
  if (!THEME_IDS.includes(args.theme)) {
    return fail('invalid_args', 'theme 必须是 ananke、papermod 或 terminal 之一。')
  }
  try {
    const data = await api.send('/api/sites', 'POST', { name, theme: args.theme })
    window.dispatchEvent(new Event('hugo:changed'))
    return ok({ site: data.site.id, path: data.site.dir, theme: data.site.theme })
  } catch (error) {
    return fromError(error)
  }
})

actions.handle('create_post', async (args = {}) => {
  const site = siteId(args.site)
  if (!site) return fail('invalid_args', 'site 必须是 create_site 返回的站点 id。')
  const title = typeof args.title === 'string' ? args.title.trim() : ''
  if (!title) return fail('invalid_args', 'title 必须是非空字符串。')
  if (typeof args.content !== 'string') return fail('invalid_args', 'content 必须是 Markdown 字符串。')
  if (args.path !== undefined && typeof args.path !== 'string') {
    return fail('invalid_args', 'path 必须是字符串，例如 posts/hello-world。')
  }
  try {
    const data = await api.send(`/api/sites/${encodeURIComponent(site)}/posts`, 'POST', {
      title,
      content: args.content,
      path: args.path,
    })
    window.dispatchEvent(new Event('hugo:changed'))
    return ok({ site, file: data.post.file, title: data.post.title })
  } catch (error) {
    return fromError(error)
  }
})

actions.handle('build_site', async (args = {}) => {
  const site = siteId(args.site)
  if (!site) return fail('invalid_args', 'site 必须是站点 id。')
  try {
    const data = await api.send(`/api/sites/${encodeURIComponent(site)}/build`, 'POST')
    window.dispatchEvent(new Event('hugo:changed'))
    return ok({
      site,
      outputDir: data.build.outputDir,
      files: data.build.files,
      bytes: data.build.bytes,
      durationMs: data.build.durationMs,
    })
  } catch (error) {
    return fromError(error)
  }
})

actions.handle('get_site_status', async (args = {}) => {
  const site = siteId(args.site)
  if (!site) return fail('invalid_args', 'site 必须是站点 id。')
  try {
    const data = await api.get(`/api/sites/${encodeURIComponent(site)}/status`)
    return ok(data.status)
  } catch (error) {
    return fromError(error)
  }
})
