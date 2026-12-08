import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import {
  createPost,
  createSite,
  dataRoot,
  getSite,
  HttpError,
  isSiteId,
  listSites,
  postUrlPath,
  readPost,
  readPreferences,
  saveLastBuild,
  savePost,
  sidePath,
  siteDir,
  slugify,
  switchTheme,
  THEMES,
  writeMeta,
  writePreferences,
} from './src/server/workspace'
import {
  buildSite,
  hugoVersion,
  platformKey,
  previewInfo,
  proxyPreview,
  serveOutput,
  startPreview,
  stopPreview,
  stopAllPreviews,
  themeThumbnail,
  waitForPreviewRender,
  fetchPreviewHtml,
  waitForPreviewChange,
} from './src/server/hugo'
import { fixFrontMatter, runChecks } from './src/server/checks'
import { zipDirectory } from './src/server/zip'
import { buildSnapshot, outputAssetLoader, previewAssetLoader } from './src/server/snapshot'

const exportsBySite = new Map<string, { path: string; name: string; bytes: number; files: number; at: string }>()

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
}

function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    return json({ error: { code: error.code, message: error.message } }, error.status)
  }
  const message = error instanceof Error ? error.message : String(error)
  return json({ error: { code: 'internal', message: `后端处理失败：${message}` } }, 500)
}

async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  const text = await request.text()
  if (!text.trim()) return {} as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new HttpError(400, 'invalid_json', '请求体不是合法的 JSON。')
  }
}

function textField(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_args', `参数 ${name} 必须是字符串。`)
  return value
}

function requireSite(id: string): string {
  if (!isSiteId(id)) throw new HttpError(400, 'invalid_site', `站点 id 不合法：${id}`)
  return id
}

async function handleApi(request: Request, url: URL): Promise<Response> {
  const path = url.pathname
  const method = request.method.toUpperCase()

  if (path === '/api/health') {
    return json({ ok: true, app: 'hugo-studio', at: new Date().toISOString() })
  }

  if (path === '/api/app' && method === 'GET') {
    const version = await hugoVersion().catch((error) => (error instanceof Error ? error.message : String(error)))
    return json({
      name: 'Hugo Studio',
      version: '1.0.0',
      platform: platformKey(),
      hugo: version,
      workspace: 'sites/',
      previewOrigin: 'http://acde.local',
      themes: THEMES.map((theme) => ({
        ...theme,
        thumbnail: `/api/themes/${theme.id}/thumbnail`,
      })),
    })
  }

  if (path === '/api/sites' && method === 'GET') {
    return json({ sites: await listSites() })
  }

  if (path === '/api/preferences' && method === 'GET') {
    return json({ preferences: await readPreferences() })
  }

  if (path === '/api/preferences' && method === 'PATCH') {
    const body = await readJson(request)
    return json({ preferences: await writePreferences(body) })
  }

  if (path === '/api/sites' && method === 'POST') {
    const body = await readJson(request)
    const site = await createSite(textField(body.name, 'name'), textField(body.theme, 'theme'))
    return json({ site: siteDetailPayload(site) }, 201)
  }

  const siteMatch = path.match(/^\/api\/sites\/([^/]+)(?:\/(.*))?$/)
  if (siteMatch) {
    const id = requireSite(decodeURIComponent(siteMatch[1]))
    const rest = siteMatch[2] ?? ''
    return handleSiteApi(request, url, id, rest, method)
  }

  const themeMatch = path.match(/^\/api\/themes\/([^/]+)\/thumbnail$/)
  if (themeMatch && method === 'GET') {
    const theme = decodeURIComponent(themeMatch[1])
    if (!THEMES.some((entry) => entry.id === theme)) throw new HttpError(404, 'theme_not_found', '未知主题。')
    return themeThumbnail(theme)
  }

  throw new HttpError(404, 'not_found', `没有这个接口：${method} ${path}`)
}

function siteDetailPayload(site: Awaited<ReturnType<typeof getSite>>) {
  return {
    ...site,
    outputDir: `${site.dir}/public`,
    preview: previewInfo(site.id),
  }
}

async function handleSiteApi(request: Request, url: URL, id: string, rest: string, method: string): Promise<Response> {
  if (rest === '' && method === 'GET') {
    return json({ site: siteDetailPayload(await getSite(id)) })
  }

  if (rest === 'theme' && method === 'PATCH') {
    const body = await readJson(request)
    const theme = textField(body.theme, 'theme')
    const site = await switchTheme(id, theme)
    if (previewInfo(id).running) {
      await stopPreview(id)
      await startPreview(id)
    }
    return json({ site: siteDetailPayload(site) })
  }

  if (rest === 'posts' && method === 'GET') {
    const file = url.searchParams.get('file')
    if (!file) throw new HttpError(400, 'invalid_args', '需要 file 参数，例如 content/posts/hello.md。')
    return json({ post: await readPost(id, file) })
  }

  if (rest === 'posts' && method === 'POST') {
    const body = await readJson(request)
    const title = textField(body.title, 'title')
    const content = typeof body.content === 'string' ? body.content : ''
    const requested = typeof body.path === 'string' && body.path.trim() ? body.path : undefined
    const post = await createPost(id, title, content, requested)
    const rendered = await waitForPreviewRender(id, post.file, post.title).catch(() => null)
    return json({ post, previewReloadMs: rendered, previewUpdated: rendered !== null }, 201)
  }

  if (rest === 'posts' && method === 'PUT') {
    const body = await readJson(request)
    const file = textField(body.file, 'file')
    const title = textField(body.title, 'title')
    const content = typeof body.content === 'string' ? body.content : ''
    const requested = typeof body.path === 'string' && body.path.trim() ? body.path : undefined
    const before = await fetchPreviewHtml(id, file).catch(() => null)
    const post = await savePost(id, file, title, content, requested)
    const rendered =
      post.file === file
        ? await waitForPreviewChange(id, post.file, before).catch(() => null)
        : await waitForPreviewRender(id, post.file, post.title).catch(() => null)
    return json({ post, previewReloadMs: rendered, previewUpdated: rendered !== null })
  }

  if (rest === 'build' && method === 'POST') {
    const started = new Date().toISOString()
    try {
      const result = await buildSite(id)
      await saveLastBuild(id, {
        at: new Date().toISOString(),
        files: result.files,
        bytes: result.bytes,
        durationMs: result.durationMs,
        ok: true,
      })
      return json({ build: result })
    } catch (error) {
      await saveLastBuild(id, {
        at: started,
        files: 0,
        bytes: 0,
        durationMs: 0,
        ok: false,
      }).catch(() => {})
      throw error
    }
  }

  if (rest === 'preview/start' && method === 'POST') {
    return json({ preview: await startPreview(id) })
  }

  if (rest === 'preview/stop' && method === 'POST') {
    return json({ preview: await stopPreview(id) })
  }

  if (rest === 'check' && method === 'GET') {
    const site = await getSite(id)
    return json({ site: site.id, issues: await runChecks(id) })
  }

  if (rest === 'check/fix' && method === 'POST') {
    const fixed = await fixFrontMatter(id)
    return json({ fixed: fixed.fixed, issues: await runChecks(id) })
  }

  if (rest === 'export' && method === 'POST') {
    const site = await getSite(id)
    let zipped
    try {
      zipped = await zipDirectory(join(siteDir(id), 'public'))
    } catch (error) {
      throw new HttpError(409, 'not_built', `${String(error instanceof Error ? error.message : error)} 请先构建站点。`)
    }
    const exportsDir = join(dataRoot(), 'exports')
    await mkdir(exportsDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')
    const name = `${id}-public-${stamp}.zip`
    const filePath = join(exportsDir, name)
    await writeFile(filePath, zipped.buffer)
    const entry = { path: filePath, name, bytes: zipped.buffer.length, files: zipped.files, at: new Date().toISOString() }
    exportsBySite.set(id, entry)
    return json({
      export: {
        name,
        bytes: entry.bytes,
        files: entry.files,
        rawBytes: zipped.bytes,
        downloadUrl: `/api/sites/${id}/export`,
      },
    })
  }

  if (rest === 'export' && method === 'GET') {
    const entry = exportsBySite.get(id)
    if (!entry) throw new HttpError(404, 'export_missing', '还没有导出记录，请先点击「导出 ZIP」。')
    const data = await readFile(entry.path)
    return new Response(data, {
      headers: {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename="${entry.name}"`,
        'cache-control': 'no-store',
      },
    })
  }

  if (rest === 'preview-page' && method === 'GET') {
    const info = previewInfo(id)
    if (!info.running || !info.port) {
      throw new HttpError(503, 'preview_not_running', '预览尚未启动，请先启动预览。')
    }
    const page = safePagePath(url.searchParams.get('path'))
    let response: Response
    try {
      response = await fetch(`http://127.0.0.1:${info.port}/preview/${id}${page}`, {
        headers: { 'accept-encoding': 'identity' },
        signal: AbortSignal.timeout(15000),
      })
    } catch (error) {
      throw new HttpError(502, 'preview_unreachable', `无法连接 Hugo 预览进程：${String(error)}`)
    }
    const type = response.headers.get('content-type') ?? ''
    if (!type.includes('text/html')) {
      throw new HttpError(502, 'preview_not_html', '预览页面不是 HTML，无法显示。')
    }
    if (response.status === 404) {
      return new Response(
        `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>预览不可用</title></head><body style="margin:0;padding:32px;font:15px/1.6 system-ui,sans-serif;color:#5b564d;background:#fbfaf7"><h1 style="font-size:20px;color:#23211d">这个页面还不在预览中</h1><p>可能原因：文章是草稿（draft: true）、日期在未来，或页面尚未生成。</p><p>修改 front matter 的 draft 或 date 后保存，预览会自动刷新。</p></body></html>`,
        { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
      )
    }
    const html = await response.text()
    const pagePath = new URL(`http://acde.local${page}`).pathname
    const snapshot = await buildSnapshot(html, {
      pageUrl: `http://acde.local/preview/${id}${pagePath}`,
      channel: 'hugo-preview-nav',
      loadAsset: previewAssetLoader(id, info.port),
    })
    return new Response(snapshot, {
      status: response.ok ? 200 : response.status,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  if (rest === 'output-page' && method === 'GET') {
    const publicDir = join(siteDir(id), 'public')
    const page = safePagePath(url.searchParams.get('path'))
    const pagePath = new URL(`http://acde.local${page}`).pathname
    let rel = pagePath.replace(/^\/+/, '')
    let abs = resolve(publicDir, rel)
    if (abs !== publicDir && !abs.startsWith(publicDir + sep)) {
      throw new HttpError(400, 'invalid_path', '输出路径不合法。')
    }
    try {
      const info = await stat(abs)
      if (info.isDirectory()) abs = join(abs, 'index.html')
    } catch {
      if (!extname(abs)) abs = join(abs, 'index.html')
    }
    let html: string
    try {
      html = await readFile(abs, 'utf8')
    } catch {
      throw new HttpError(409, 'not_built', '构建输出不存在，请先构建站点。')
    }
    if (!/\.html?$/i.test(abs)) throw new HttpError(404, 'not_html', '这个输出文件不是 HTML 页面。')
    const snapshot = await buildSnapshot(html, {
      pageUrl: `http://acde.local/output/${id}/${rel}`,
      channel: 'hugo-output-nav',
      loadAsset: await outputAssetLoader(id, publicDir),
    })
    return new Response(snapshot, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  if (rest === 'status' && method === 'GET') {
    const site = await getSite(id)
    return json({ status: siteStatusPayload(site) })
  }

  throw new HttpError(404, 'not_found', `没有这个站点接口：${method} /api/sites/${id}/${rest}`)
}

function safePagePath(raw: string | null): string {
  const value = raw && raw.trim() ? raw.trim() : '/'
  if (!value.startsWith('/') || value.startsWith('//')) {
    throw new HttpError(400, 'invalid_path', '页面路径必须以 / 开头。')
  }
  let parsed: URL
  try {
    parsed = new URL(value, 'http://acde.local')
  } catch {
    throw new HttpError(400, 'invalid_path', '页面路径不合法。')
  }
  if (parsed.origin !== 'http://acde.local' || parsed.pathname.includes('..')) {
    throw new HttpError(400, 'invalid_path', '页面路径不合法。')
  }
  return `${parsed.pathname}${parsed.search}`
}

function siteStatusPayload(site: Awaited<ReturnType<typeof getSite>>) {
  return {
    site: site.id,
    title: site.title,
    theme: site.theme,
    posts: site.posts.length,
    lastBuild: site.lastBuild,
    preview: previewInfo(site.id),
  }
}

async function route(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname

  if (path.startsWith('/api/')) return handleApi(request, url)

  if (path.startsWith('/preview/')) {
    const remainder = path.slice('/preview/'.length)
    const slash = remainder.indexOf('/')
    const id = decodeURIComponent(slash === -1 ? remainder : remainder.slice(0, slash))
    const rest = slash === -1 ? '' : remainder.slice(slash + 1)
    requireSite(id)
    return proxyPreview(id, rest, url.search, request.method)
  }

  if (path.startsWith('/output/')) {
    const remainder = path.slice('/output/'.length)
    const slash = remainder.indexOf('/')
    const id = decodeURIComponent(slash === -1 ? remainder : remainder.slice(0, slash))
    const rest = slash === -1 ? '' : remainder.slice(slash + 1)
    requireSite(id)
    return serveOutput(id, rest)
  }

  if (path === '/api/health') return json({ ok: true })
  return new Response('not found', { status: 404 })
}

process.on('SIGTERM', () => {
  stopAllPreviews()
  process.exit(0)
})
process.on('SIGINT', () => {
  stopAllPreviews()
  process.exit(0)
})

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await route(request)
    } catch (error) {
      return errorResponse(error)
    }
  },
}
