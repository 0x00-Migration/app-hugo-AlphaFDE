import { spawn, type ChildProcess } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { appRoot, HttpError, siteDir, postUrlPath, escapeHtml } from './workspace'

const PLATFORM_KEYS: Record<string, string> = {
  'darwin-arm64': 'darwin-arm64',
  'darwin-x64': 'darwin-amd64',
  'linux-x64': 'linux-amd64',
  'linux-arm64': 'linux-arm64',
  'win32-x64': 'windows-amd64',
}

export function platformKey(): string {
  const key = `${process.platform}-${process.arch}`
  return PLATFORM_KEYS[key] ?? key
}

export function hugoBinary(): string {
  const name = process.platform === 'win32' ? 'hugo.exe' : 'hugo'
  const candidates = [
    join(appRoot(), 'vendor', 'hugo', platformKey(), name),
    join(appRoot(), 'vendor', 'hugo', 'bin', name),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new HttpError(
    500,
    'hugo_missing',
    `未找到适用于 ${platformKey()} 的内置 Hugo 二进制。请运行 node scripts/fetch-tools.mjs 获取，或重新安装应用。`,
  )
}

let versionCache: string | null = null

export async function hugoVersion(): Promise<string> {
  if (versionCache) return versionCache
  const bin = hugoBinary()
  versionCache = await new Promise<string>((resolvePromise, reject) => {
    const child = spawn(bin, ['version'], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (chunk) => (out += chunk))
    child.stderr.on('data', (chunk) => (out += chunk))
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) {
        const first = out.trim().split('\n')[0] ?? 'hugo'
        const short = first.match(/v\d+\.\d+\.\d+/)?.[0]
        resolvePromise(short ? `hugo ${short}` : first.split(' ').slice(0, 2).join(' '))
      }
      else reject(new HttpError(500, 'hugo_failed', `Hugo 无法运行：${out.trim()}`))
    })
  })
  return versionCache
}

function collect(child: ChildProcess): { log: () => string } {
  let log = ''
  const append = (chunk: Buffer) => {
    log += chunk.toString()
    if (log.length > 20000) log = log.slice(-20000)
  }
  child.stdout?.on('data', append)
  child.stderr?.on('data', append)
  return { log: () => log }
}

function run(bin: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number | null; log: string; durationMs: number }> {
  return new Promise((resolvePromise, reject) => {
    const started = performance.now()
    const child = spawn(bin, args, { cwd, env: { ...process.env } })
    const sink = collect(child)
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        child.kill('SIGKILL')
        settled = true
        reject(new HttpError(504, 'hugo_timeout', `Hugo 运行超过 ${Math.round(timeoutMs / 1000)} 秒，已停止。`))
      }
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      if (!settled) {
        settled = true
        reject(new HttpError(500, 'hugo_failed', `无法启动 Hugo：${error.message}`))
      }
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (settled) return
      settled = true
      resolvePromise({ code, log: sink.log(), durationMs: Math.round(performance.now() - started) })
    })
  })
}

export interface BuildResult {
  site: string
  outputDir: string
  files: number
  bytes: number
  durationMs: number
  log: string
}

export async function buildSite(id: string): Promise<BuildResult> {
  const dir = siteDir(id)
  const bin = hugoBinary()
  const publicDir = join(dir, 'public')
  const result = await run(
    bin,
    [
      '--source',
      dir,
      '--destination',
      publicDir,
      '--baseURL',
      `http://acde.local/output/${id}/`,
      '--cleanDestinationDir',
      '--logLevel',
      'info',
    ],
    dir,
    120000,
  )
  if (result.code !== 0) {
    throw new HttpError(
      500,
      'build_failed',
      `Hugo 构建失败（退出码 ${result.code}）：${tail(result.log) || '没有输出'}`,
    )
  }
  const counts = await countFiles(publicDir)
  return {
    site: id,
    outputDir: `sites/${id}/public`,
    files: counts.files,
    bytes: counts.bytes,
    durationMs: result.durationMs,
    log: result.log.trim(),
  }
}

export async function countFiles(dir: string): Promise<{ files: number; bytes: number }> {
  let files = 0
  let bytes = 0
  const walk = async (current: string) => {
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const abs = join(current, entry.name)
      if (entry.isDirectory()) await walk(abs)
      else if (entry.isFile()) {
        files += 1
        bytes += (await stat(abs).catch(() => ({ size: 0 }))).size ?? 0
      }
    }
  }
  await walk(dir)
  return { files, bytes }
}

function tail(text: string, max = 2400): string {
  const trimmed = text.trim()
  return trimmed.length > max ? trimmed.slice(-max) : trimmed
}

function pickPort(): number {
  // The acdev preload rewrites this backend's own listen() calls to unix
  // sockets, so asking the OS for a free port by listening is not available
  // here. Hugo is a native child process with its own TCP stack: pick a high
  // port and retry if something already occupies it.
  return 20000 + Math.floor(Math.random() * 30000)
}

interface Preview {
  site: string
  port: number
  child: ChildProcess
  log: () => string
  startedAt: number
}

const previews = new Map<string, Preview>()
const starting = new Map<string, Promise<PreviewInfo>>()

export interface PreviewInfo {
  running: boolean
  url: string
  port: number | null
  startedAt: string | null
}

export function previewInfo(id: string): PreviewInfo {
  const preview = previews.get(id)
  return {
    running: Boolean(preview),
    url: `/preview/${id}/`,
    port: preview?.port ?? null,
    startedAt: preview ? new Date(preview.startedAt).toISOString() : null,
  }
}

async function waitForServer(port: number, id: string, child: ChildProcess, timeoutMs: number, getLog: () => string): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new HttpError(500, 'preview_failed', `Hugo 预览进程已退出：${tail(getLog()) || '没有输出'}`)
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/preview/${id}/`, {
        headers: { 'accept-encoding': 'identity' },
        signal: AbortSignal.timeout(1500),
      })
      if (response.status < 500) return
    } catch {}
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 120))
  }
  child.kill('SIGKILL')
  throw new HttpError(500, 'preview_failed', `Hugo 预览启动超时：${tail(getLog()) || '没有输出'}`)
}

export async function startPreview(id: string): Promise<PreviewInfo> {
  const existing = previews.get(id)
  if (existing) return previewInfo(id)
  const pending = starting.get(id)
  if (pending) return pending

  const task = (async () => {
    const dir = siteDir(id)
    const bin = hugoBinary()
    let lastError: unknown = null
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const port = pickPort()
      const child = spawn(
        bin,
        [
          'server',
          '--source',
          dir,
          '--bind',
          '127.0.0.1',
          '--port',
          String(port),
          '--baseURL',
          `http://acde.local/preview/${id}/`,
          '--appendPort=false',
          '--disableLiveReload',
          '--disableFastRender',
          '--noHTTPCache',
          '--quiet',
        ],
        { cwd: dir, env: { ...process.env } },
      )
      const sink = collect(child)
      try {
        await waitForServer(port, id, child, 20000, sink.log)
        const preview: Preview = { site: id, port, child, log: sink.log, startedAt: Date.now() }
        previews.set(id, preview)
        child.on('close', () => {
          if (previews.get(id) === preview) previews.delete(id)
        })
        return previewInfo(id)
      } catch (error) {
        lastError = error
        child.kill('SIGKILL')
      }
    }
    throw lastError instanceof HttpError
      ? lastError
      : new HttpError(500, 'preview_failed', `无法启动 Hugo 预览：${String(lastError)}`)
  })()

  starting.set(id, task)
  try {
    return await task
  } finally {
    starting.delete(id)
  }
}

export async function stopPreview(id: string): Promise<PreviewInfo> {
  const preview = previews.get(id)
  if (preview) {
    previews.delete(id)
    preview.child.kill('SIGTERM')
    await new Promise((resolvePromise) => {
      const timer = setTimeout(() => {
        preview.child.kill('SIGKILL')
        resolvePromise(null)
      }, 3000)
      preview.child.on('close', () => {
        clearTimeout(timer)
        resolvePromise(null)
      })
    })
  }
  return previewInfo(id)
}

export function stopAllPreviews(): void {
  for (const preview of previews.values()) preview.child.kill('SIGTERM')
  previews.clear()
}

export async function proxyPreview(id: string, rest: string, search: string, method: string): Promise<Response> {
  const preview = previews.get(id)
  if (!preview) {
    throw new HttpError(503, 'preview_not_running', '预览尚未启动，请先点击「启动预览」。')
  }
  const target = `http://127.0.0.1:${preview.port}/preview/${id}/${rest}${search}`
  let response: Response
  try {
    response = await fetch(target, {
      method: method === 'HEAD' ? 'HEAD' : 'GET',
      headers: { 'accept-encoding': 'identity', accept: '*/*' },
      signal: AbortSignal.timeout(15000),
    })
  } catch (error) {
    throw new HttpError(502, 'preview_unreachable', `无法连接 Hugo 预览进程：${String(error)}`)
  }
  const headers = new Headers()
  for (const [key, value] of response.headers) {
    if (['content-encoding', 'transfer-encoding', 'connection', 'content-length'].includes(key.toLowerCase())) continue
    headers.set(key, value)
  }
  headers.set('cache-control', 'no-store')
  return new Response(method === 'HEAD' ? null : response.body, { status: response.status, headers })
}

export async function fetchPreviewHtml(id: string, file: string): Promise<string | null> {
  const preview = previews.get(id)
  if (!preview) return null
  try {
    const response = await fetch(`http://127.0.0.1:${preview.port}/preview/${id}${postUrlPath(file)}`, {
      headers: { 'accept-encoding': 'identity' },
      signal: AbortSignal.timeout(2000),
    })
    if (!response.ok) return null
    return await response.text()
  } catch {
    return null
  }
}

export async function waitForPreviewChange(
  id: string,
  file: string,
  before: string | null,
  timeoutMs = 5000,
): Promise<number | null> {
  const preview = previews.get(id)
  if (!preview) return null
  const url = `http://127.0.0.1:${preview.port}/preview/${id}${postUrlPath(file)}`
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, {
        headers: { 'accept-encoding': 'identity' },
        signal: AbortSignal.timeout(1500),
      })
      if (response.ok) {
        const html = await response.text()
        if (before === null || html !== before) return Math.round(Date.now() - started)
      }
    } catch {}
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 80))
  }
  return null
}

export async function waitForPreviewRender(id: string, file: string, marker: string, timeoutMs = 4000): Promise<number | null> {
  const preview = previews.get(id)
  if (!preview) return null
  const url = `http://127.0.0.1:${preview.port}/preview/${id}${postUrlPath(file)}`
  const started = Date.now()
  const needles = [marker, escapeHtml(marker)]
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, {
        headers: { 'accept-encoding': 'identity' },
        signal: AbortSignal.timeout(1500),
      })
      if (response.ok) {
        const html = await response.text()
        if (needles.some((needle) => needle && html.includes(needle))) {
          return Math.round(Date.now() - started)
        }
      }
    } catch {}
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 100))
  }
  return null
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.map': 'application/json; charset=utf-8',
}

export async function serveOutput(id: string, rest: string): Promise<Response> {
  const publicDir = resolve(siteDir(id), 'public')
  let rel = decodeURIComponent(rest || '')
  rel = rel.replace(/^\/+/, '')
  const abs = normalize(join(publicDir, rel))
  if (abs !== publicDir && !abs.startsWith(publicDir + sep)) {
    return new Response('not found', { status: 404 })
  }
  let path = abs
  try {
    const info = await stat(path)
    if (info.isDirectory()) path = join(path, 'index.html')
  } catch {
    if (!extname(path)) path = join(path, 'index.html')
  }
  try {
    const data = await readFile(path)
    const type = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
    return new Response(data, { headers: { 'content-type': type, 'cache-control': 'no-store' } })
  } catch {
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>未找到</title><body style="font-family:system-ui;padding:40px"><h1>页面不存在</h1><p>请先构建站点，再打开输出。</p>',
      { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } },
    )
  }
}

export async function themeThumbnail(theme: string): Promise<Response> {
  const candidates = [
    join(appRoot(), 'vendor', 'themes', theme, 'images', 'screenshot.png'),
    join(appRoot(), 'vendor', 'themes', theme, 'images', 'tn.png'),
  ]
  for (const candidate of candidates) {
    try {
      const data = await readFile(candidate)
      return new Response(data, { headers: { 'content-type': 'image/png', 'cache-control': 'max-age=3600' } })
    } catch {}
  }
  return new Response('not found', { status: 404 })
}
