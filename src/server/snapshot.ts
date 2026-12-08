import { readFile } from 'node:fs/promises'
import { extname, normalize, resolve, sep } from 'node:path'

export interface Asset {
  data: Buffer
  type: string
}

const MIME: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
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
  '.eot': 'application/vnd.ms-fontobject',
  '.pdf': 'application/pdf',
}

function mimeFor(path: string): string {
  return MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

function attr(tag: string, name: string): string | null {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
  const match = tag.match(pattern)
  if (!match) return null
  return match[1] ?? match[2] ?? match[3] ?? ''
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

async function replaceAsync(
  input: string,
  pattern: RegExp,
  replacer: (...args: string[]) => Promise<string>,
): Promise<string> {
  const jobs: Array<Promise<string>> = []
  input.replace(pattern, (...args: string[]) => {
    jobs.push(replacer(...args))
    return ''
  })
  if (!jobs.length) return input
  const results = await Promise.all(jobs)
  let index = 0
  return input.replace(pattern, () => results[index++] ?? '')
}

function dataUri(asset: Asset): string {
  return `data:${asset.type};base64,${asset.data.toString('base64')}`
}

export interface SnapshotOptions {
  pageUrl: string
  channel: 'hugo-preview-nav' | 'hugo-output-nav'
  loadAsset(url: string): Promise<Asset | null>
}

async function inlineCssUrls(css: string, base: string, options: SnapshotOptions): Promise<string> {
  return replaceAsync(css, /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, async (all, _quote, ref) => {
    if (!ref || /^(data:|#|about:|blob:)/i.test(ref)) return all
    let url: string
    try {
      url = new URL(ref, base).href
    } catch {
      return all
    }
    const asset = await options.loadAsset(url).catch(() => null)
    return asset ? `url("${dataUri(asset)}")` : all
  })
}

export async function buildSnapshot(html: string, options: SnapshotOptions): Promise<string> {
  let snapshot = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<script\b[^>]*\/?>/gi, '')

  snapshot = await replaceAsync(snapshot, /<link\b[^>]*>/gi, async (tag) => {
    const rel = (attr(tag, 'rel') ?? '').toLowerCase()
    const href = attr(tag, 'href')
    if (!href) return ''
    if (!rel.split(/\s+/).includes('stylesheet')) return ''
    let url: string
    try {
      url = new URL(href, options.pageUrl).href
    } catch {
      return tag
    }
    const asset = await options.loadAsset(url).catch(() => null)
    if (!asset) return tag
    const css = await inlineCssUrls(asset.data.toString('utf8'), url, options)
    return `<style data-inlined-from="${escapeAttr(href)}">\n${css}\n</style>`
  })

  snapshot = await replaceAsync(snapshot, /<img\b[^>]*>/gi, async (tag) => {
    const src = attr(tag, 'src')
    if (!src) return tag
    let url: string
    try {
      url = new URL(src, options.pageUrl).href
    } catch {
      return tag
    }
    const asset = await options.loadAsset(url).catch(() => null)
    if (!asset) return tag
    return tag
      .replace(/\s+src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, ` src="${dataUri(asset)}"`)
      .replace(/\s+srcset\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s+integrity\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  })

  snapshot = await replaceAsync(snapshot, /<style\b[^>]*>([\s\S]*?)<\/style>/gi, async (tag, css) => {
    const inlined = await inlineCssUrls(css, options.pageUrl, options)
    return tag.replace(css, inlined)
  })

  const navScript = `<script>(function(){document.addEventListener('click',function(event){var anchor=event.target&&event.target.closest?event.target.closest('a'):null;if(!anchor)return;var href=anchor.getAttribute('href');if(!href||href.charAt(0)==='#'||href.indexOf('javascript:')===0)return;event.preventDefault();parent.postMessage({type:'${options.channel}',href:href},'*');});document.addEventListener('submit',function(event){event.preventDefault();});})();</script>`
  if (/<\/body>/i.test(snapshot)) snapshot = snapshot.replace(/<\/body>/i, `${navScript}</body>`)
  else snapshot += navScript
  return snapshot
}

export function previewAssetLoader(id: string, port: number): (url: string) => Promise<Asset | null> {
  return async (url: string) => {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return null
    }
    if (parsed.origin !== 'http://acde.local') return null
    const target = `http://127.0.0.1:${port}${parsed.pathname}${parsed.search}`
    const response = await fetch(target, {
      headers: { 'accept-encoding': 'identity' },
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) return null
    const data = Buffer.from(await response.arrayBuffer())
    const type = response.headers.get('content-type') ?? mimeFor(parsed.pathname)
    return { data, type }
  }
}

export async function outputAssetLoader(id: string, publicDir: string): Promise<(url: string) => Promise<Asset | null>> {
  const root = resolve(publicDir)
  return async (url: string) => {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return null
    }
    if (parsed.origin !== 'http://acde.local') return null
    const prefix = `/output/${id}/`
    let rest = parsed.pathname
    if (rest.startsWith(prefix)) rest = rest.slice(prefix.length)
    rest = rest.replace(/^\/+/, '')
    const abs = normalize(resolve(root, rest))
    if (abs !== root && !abs.startsWith(root + sep)) return null
    try {
      const data = await readFile(abs)
      return { data, type: mimeFor(abs) }
    } catch {
      return null
    }
  }
}

export function snapshotBase(id: string, kind: 'preview' | 'output'): string {
  return `http://acde.local/${kind}/${id}/`
}
