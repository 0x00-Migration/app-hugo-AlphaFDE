import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'

export interface ThemeInfo {
  id: string
  name: string
  tagline: string
  description: string
  accent: string
}

export const THEMES: ThemeInfo[] = [
  {
    id: 'ananke',
    name: 'Ananke',
    tagline: '内容优先的经典博客主题',
    description: '大标题、宽留白，适合文章与随笔；内置分页、标签与社交链接。',
    accent: '#2f5d50',
  },
  {
    id: 'papermod',
    name: 'PaperMod',
    tagline: '轻快、克制的现代博客',
    description: '支持明暗切换、目录与阅读时间，列表信息密度高，适合技术写作。',
    accent: '#31517a',
  },
  {
    id: 'terminal',
    name: 'Terminal',
    tagline: '终端风格的个人站点',
    description: '等宽字体与命令行气质，适合开发者主页、笔记与项目记录。',
    accent: '#3f7a4f',
  },
]

export const THEME_IDS = new Set(THEMES.map((theme) => theme.id))

export interface LastBuild {
  at: string
  files: number
  bytes: number
  durationMs: number
  ok: boolean
}

export interface SiteMeta {
  title: string
  theme: string
  createdAt: string
  lastBuild: LastBuild | null
}

export interface PostSummary {
  file: string
  path: string
  title: string
  date: string | null
  draft: boolean
  modifiedMs: number
}

export interface PostDetail extends PostSummary {
  content: string
}

export interface SiteDetail extends SiteMeta {
  id: string
  dir: string
  posts: PostSummary[]
}

const SITE_ID = /^[a-z0-9][a-z0-9-]{0,47}$/

export function isSiteId(value: unknown): value is string {
  return typeof value === 'string' && SITE_ID.test(value)
}

export function dataRoot(): string {
  const env = process.env.ACDE_APP_DATA
  return env && env.length > 0 ? env : process.cwd()
}

export function sitesRoot(): string {
  return join(dataRoot(), 'sites')
}

export function appRoot(): string {
  // import.meta.dir is the directory of the bundled backend (.acde/backend) at
  // run time, and the project root when server.ts is run directly. backend.files
  // copies vendor/ next to the bundled server either way.
  return import.meta.dir
}

export function siteDir(id: string): string {
  if (!isSiteId(id)) throw new HttpError(400, 'invalid_site', `站点 id 不合法：${String(id)}`)
  return join(sitesRoot(), id)
}

export type Viewport = 'desktop' | 'tablet' | 'phone'

export interface Preferences {
  viewport: Viewport
}

function preferencesPath(): string {
  return join(dataRoot(), 'preferences.json')
}

export async function readPreferences(): Promise<Preferences> {
  try {
    const parsed = JSON.parse(await readFile(preferencesPath(), 'utf8')) as Partial<Preferences>
    const viewport = parsed.viewport
    if (viewport === 'tablet' || viewport === 'phone' || viewport === 'desktop') return { viewport }
  } catch {}
  return { viewport: 'desktop' }
}

export async function writePreferences(input: { viewport?: unknown }): Promise<Preferences> {
  const viewport = input?.viewport
  if (viewport !== 'desktop' && viewport !== 'tablet' && viewport !== 'phone') {
    throw new HttpError(400, 'invalid_viewport', 'viewport 必须是 desktop、tablet 或 phone 之一。')
  }
  await ensureDir(dataRoot())
  await writeFile(preferencesPath(), `${JSON.stringify({ viewport }, null, 2)}\n`, 'utf8')
  return { viewport }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export function slugify(input: string): string {
  const ascii = input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
  return ascii
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

function tomlString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"`
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

export async function readMeta(dir: string, fallbackTitle: string, fallbackTheme: string): Promise<SiteMeta> {
  try {
    const raw = await readFile(join(dir, '.hugo-studio.json'), 'utf8')
    const parsed = JSON.parse(raw) as Partial<SiteMeta>
    return {
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : fallbackTitle,
      theme: typeof parsed.theme === 'string' && THEME_IDS.has(parsed.theme) ? parsed.theme : fallbackTheme,
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date(0).toISOString(),
      lastBuild: parsed.lastBuild && typeof parsed.lastBuild.at === 'string' ? (parsed.lastBuild as LastBuild) : null,
    }
  } catch {
    return { title: fallbackTitle, theme: fallbackTheme, createdAt: new Date(0).toISOString(), lastBuild: null }
  }
}

export async function writeMeta(dir: string, meta: SiteMeta): Promise<void> {
  await writeFile(join(dir, '.hugo-studio.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
}

async function readConfigTitle(dir: string, fallback: string): Promise<string> {
  try {
    const text = await readFile(join(dir, 'hugo.toml'), 'utf8')
    const match = text.match(/^title\s*=\s*"((?:[^"\\]|\\.)*)"/m)
    if (match) return match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  } catch {}
  return fallback
}

export async function copyTheme(theme: string, target: string): Promise<void> {
  if (!THEME_IDS.has(theme)) throw new HttpError(400, 'invalid_theme', `未知主题：${theme}`)
  const source = join(appRoot(), 'vendor', 'themes', theme)
  if (!existsSync(source)) {
    throw new HttpError(500, 'theme_missing', `内置主题 ${theme} 缺失，请重新安装应用。`)
  }
  if (await pathExists(target)) return
  await cp(source, target, { recursive: true, force: true })
}

export function themeConfig(theme: string): string {
  const extra: Record<string, string> = {
    ananke: `
[params]
  description = "由 Hugo Studio 创建"
  author = "Hugo Studio"
  mainSections = ["posts"]
`,
    papermod: `
[params]
  defaultTheme = "auto"
  ShowReadingTime = true
  ShowShareButtons = false
  ShowBreadCrumbs = true
  ShowCodeCopyButtons = true
  mainSections = ["posts"]

[params.homeInfoParams]
  Title = "欢迎来到 Hugo Studio"
  Content = "这是一个可以在 Dopame OS 中写作、预览和构建的 Hugo 站点。"
`,
    terminal: `
[params]
  centered = true
  themeColor = "orange"
  showMenuItems = 2
  mainSections = ["posts"]
`,
  }
  return extra[theme] ?? ''
}

export async function createSite(name: string, theme: string): Promise<SiteDetail> {
  const title = String(name ?? '').trim()
  if (title.length < 1 || title.length > 60) {
    throw new HttpError(400, 'invalid_name', '站点名称需要 1-60 个字符。')
  }
  if (!THEME_IDS.has(theme)) {
    throw new HttpError(400, 'invalid_theme', '主题必须是 ananke、papermod 或 terminal 之一。')
  }
  await ensureDir(sitesRoot())

  const base = slugify(title)
  let id = base || `site-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 6)}`
  if (base) {
    let n = 1
    while (await pathExists(join(sitesRoot(), id))) {
      n += 1
      id = `${base}-${n}`
    }
  }
  if (!isSiteId(id)) id = `site-${randomUUID().slice(0, 8)}`

  const dir = siteDir(id)
  await ensureDir(join(dir, 'content', 'posts'))
  await ensureDir(join(dir, 'static', 'images'))
  await ensureDir(join(dir, 'themes'))
  await ensureDir(join(dir, 'archetypes'))

  await copyTheme(theme, join(dir, 'themes', theme))

  const config = `baseURL = ${tomlString(`http://acde.local/preview/${id}/`)}
languageCode = "zh-cn"
title = ${tomlString(title)}
theme = ${tomlString(theme)}
${themeConfig(theme)}`
  await writeFile(join(dir, 'hugo.toml'), config, 'utf8')

  const now = new Date().toISOString()
  await writeFile(
    join(dir, 'content', '_index.md'),
    `+++
title = ${tomlString(title)}
date = ${tomlString(now)}
draft = false
+++

欢迎使用 Hugo Studio。点击右上角的「新建文章」开始写作。
`,
    'utf8',
  )
  await writeFile(
    join(dir, 'content', 'posts', '_index.md'),
    `+++
title = "文章"
date = ${tomlString(now)}
draft = false
+++
`,
    'utf8',
  )
  await writeFile(
    join(dir, 'archetypes', 'default.md'),
    `+++
title = "{{ replace .File.ContentBaseName "-" " " | title }}"
date = "{{ .Date }}"
draft = true
+++
`,
    'utf8',
  )
  await writeFile(
    join(dir, 'static', 'images', 'studio-cover.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#f3f1ec"/>
  <rect x="60" y="60" width="1080" height="510" rx="24" fill="#fbfaf7" stroke="#d8d3c8" stroke-width="2"/>
  <text x="120" y="250" font-family="Georgia, serif" font-size="64" fill="#23211d">Hugo Studio</text>
  <text x="120" y="320" font-family="Georgia, serif" font-size="30" fill="#5b564d">Write · Preview · Build</text>
</svg>
`,
    'utf8',
  )

  const meta: SiteMeta = { title, theme, createdAt: now, lastBuild: null }
  await writeMeta(dir, meta)

  return { id, dir: sidePath(dir), ...meta, posts: [] }
}

export function sidePath(dir: string): string {
  return relative(dataRoot(), dir).split(sep).join('/')
}

export async function listSites(): Promise<Array<SiteMeta & { id: string; posts: number }>> {
  await ensureDir(sitesRoot())
  const entries = await readdir(sitesRoot(), { withFileTypes: true })
  const sites: Array<SiteMeta & { id: string; posts: number }> = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !isSiteId(entry.name)) continue
    const dir = join(sitesRoot(), entry.name)
    if (!(await pathExists(join(dir, 'hugo.toml')))) continue
    const title = await readConfigTitle(dir, entry.name)
    const meta = await readMeta(dir, title, 'ananke')
    const posts = await listPosts(dir).catch(() => [])
    sites.push({ ...meta, id: entry.name, posts: posts.length })
  }
  sites.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  return sites
}

export async function getSite(id: string): Promise<SiteDetail> {
  const dir = siteDir(id)
  if (!(await pathExists(join(dir, 'hugo.toml')))) {
    throw new HttpError(404, 'site_not_found', `站点 ${id} 不存在。`)
  }
  const title = await readConfigTitle(dir, id)
  const meta = await readMeta(dir, title, 'ananke')
  const posts = await listPosts(dir)
  return { id, dir: sidePath(dir), ...meta, posts }
}

interface FrontMatter {
  title: string | null
  date: string | null
  draft: boolean
}

export function parseFrontMatter(text: string): { front: FrontMatter; body: string; fence: '+++' | '---' | null; end: number } {
  const front: FrontMatter = { title: null, date: null, draft: false }
  const match = text.match(/^(?:﻿)?(---|\+\+\+)\r?\n/)
  if (!match) return { front, body: text, fence: null, end: 0 }
  const fence = match[1] as '+++' | '---'
  const close = text.indexOf(`\n${fence}`, match[0].length)
  if (close === -1) return { front, body: text, fence: null, end: 0 }
  const header = text.slice(match[0].length, close)
  const end = close + fence.length + 1
  for (const line of header.split(/\r?\n/)) {
    const toml = line.match(/^\s*([A-Za-z_][\w-]*)\s*=\s*(.*?)\s*$/)
    const yaml = line.match(/^\s*([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*$/)
    const m = fence === '+++' ? toml : yaml
    if (!m) continue
    const key = m[1].toLowerCase()
    const raw = m[2].replace(/^["']|["']$/g, '')
    if (key === 'title') front.title = raw
    if (key === 'date') front.date = raw
    if (key === 'draft') front.draft = raw === 'true'
  }
  return { front, body: text.slice(end).replace(/^\r?\n/, ''), fence, end }
}

export interface ParsedPost {
  title: string
  date: string | null
  draft: boolean
  body: string
  fence: '+++' | '---'
}

export function composePost(title: string, date: string, body: string, draft: boolean): string {
  return `+++
title = ${tomlString(title)}
date = ${tomlString(date)}
draft = ${draft ? 'true' : 'false'}
+++

${body.replace(/\r\n/g, '\n').replace(/^\n+/, '')}`
}

async function walk(dir: string, prefix = ''): Promise<Array<{ file: string; abs: string }>> {
  const out: Array<{ file: string; abs: string }> = []
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const abs = join(dir, entry.name)
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...(await walk(abs, rel)))
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push({ file: rel, abs })
  }
  return out
}

export async function listPosts(dir: string): Promise<PostSummary[]> {
  const contentDir = join(dir, 'content')
  const files = await walk(contentDir)
  const posts: PostSummary[] = []
  for (const item of files) {
    if (item.file.endsWith('_index.md')) continue
    const text = await readFile(item.abs, 'utf8').catch(() => '')
    const { front } = parseFrontMatter(text)
    const info = await stat(item.abs).catch(() => null)
    const fallbackTitle = item.file.replace(/\.md$/, '').split('/').pop()?.replace(/-/g, ' ') ?? item.file
    posts.push({
      file: `content/${item.file}`,
      path: item.file.replace(/\.md$/, ''),
      title: front.title || fallbackTitle,
      date: front.date,
      draft: front.draft,
      modifiedMs: info?.mtimeMs ?? 0,
    })
  }
  posts.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || (b.modifiedMs ?? 0) - (a.modifiedMs ?? 0))
  return posts
}

export function normalizeContentPath(input: string, fallbackTitle: string): string {
  let path = String(input ?? '').trim().replace(/\\/g, '/')
  if (!path) {
    const slug = slugify(fallbackTitle)
    path = slug ? `posts/${slug}` : `posts/post-${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`
  }
  path = path.replace(/^\/+/, '').replace(/^content\//, '').replace(/\.md$/i, '')
  if (path.includes('..') || path.startsWith('.') || /[<>:"|?*\u0000-\u001f]/.test(path)) {
    throw new HttpError(400, 'invalid_path', '文章路径不合法：不能包含 ..、绝对路径或特殊字符。')
  }
  if (!/^[A-Za-z0-9_\-./一-鿿]+$/.test(path)) {
    throw new HttpError(400, 'invalid_path', '文章路径只能包含字母、数字、中文、空格替换符、-、_ 和 /。')
  }
  if (!path.endsWith('.md')) path += ''
  return path
}

export async function createPost(
  id: string,
  title: string,
  content: string,
  requestedPath?: string,
): Promise<PostDetail> {
  const site = await getSite(id)
  const cleanTitle = String(title ?? '').trim()
  if (!cleanTitle) throw new HttpError(400, 'invalid_title', '文章标题不能为空。')
  const rel = normalizeContentPath(requestedPath ?? '', cleanTitle)
  const dir = siteDir(id)
  const abs = safeContentFile(dir, rel)
  if (await pathExists(abs)) throw new HttpError(409, 'post_exists', `文章已存在：content/${rel}.md`)
  await ensureDir(join(abs, '..'))
  const now = new Date().toISOString()
  await writeFile(abs, composePost(cleanTitle, now, String(content ?? ''), false), 'utf8')
  return readPost(id, `content/${rel}.md`)
}

export async function readPost(id: string, file: string): Promise<PostDetail> {
  const dir = siteDir(id)
  const abs = safeContentFile(dir, stripContentPrefix(file))
  const text = await readFile(abs, 'utf8').catch(() => {
    throw new HttpError(404, 'post_not_found', `文章不存在：${file}`)
  })
  const { front, body } = parseFrontMatter(text)
  const info = await stat(abs)
  const rel = stripContentPrefix(file).replace(/\.md$/, '')
  return {
    file: `content/${stripContentPrefix(file)}`,
    path: rel,
    title: front.title || rel.split('/').pop()?.replace(/-/g, ' ') || rel,
    date: front.date,
    draft: front.draft,
    modifiedMs: info.mtimeMs,
    content: body,
  }
}

export async function savePost(
  id: string,
  oldFile: string,
  title: string,
  content: string,
  requestedPath?: string,
): Promise<PostDetail> {
  const cleanTitle = String(title ?? '').trim()
  if (!cleanTitle) throw new HttpError(400, 'invalid_title', '文章标题不能为空。')
  const dir = siteDir(id)
  const oldRel = stripContentPrefix(oldFile)
  const oldAbs = safeContentFile(dir, oldRel)
  const existing = await readFile(oldAbs, 'utf8').catch(() => null)
  const oldFront = existing ? parseFrontMatter(existing).front : null
  const targetRel = requestedPath ? normalizeContentPath(requestedPath, cleanTitle) : oldRel.replace(/\.md$/i, '')
  const newAbs = safeContentFile(dir, `${targetRel}.md`)
  const date = oldFront?.date || new Date().toISOString()
  const text = composePost(cleanTitle, date, String(content ?? ''), oldFront?.draft ?? false)
  await ensureDir(join(newAbs, '..'))
  await writeFile(newAbs, text, 'utf8')
  if (oldAbs !== newAbs) await rm(oldAbs, { force: true })
  return readPost(id, `content/${targetRel}.md`)
}

function stripContentPrefix(file: string): string {
  return String(file ?? '').replace(/^content\//, '').replace(/^\/+/, '')
}

function safeContentFile(dir: string, rel: string): string {
  const cleaned = String(rel ?? '').replace(/\\/g, '/').replace(/^\/+/, '')
  if (!cleaned || cleaned.includes('..')) {
    throw new HttpError(400, 'invalid_path', '文章路径不合法。')
  }
  const abs = resolve(dir, 'content', cleaned.endsWith('.md') ? cleaned : `${cleaned}.md`)
  const root = resolve(dir, 'content')
  if (abs !== root && !abs.startsWith(root + sep)) {
    throw new HttpError(400, 'invalid_path', '文章路径超出 content/ 目录。')
  }
  return abs
}

export function postUrlPath(file: string): string {
  const rel = stripContentPrefix(file).replace(/\.md$/i, '')
  if (rel === '_index') return '/'
  if (rel.endsWith('/_index')) return `/${rel.slice(0, -'/_index'.length)}/`
  return `/${rel}/`
}

export async function switchTheme(id: string, theme: string): Promise<SiteDetail> {
  if (!THEME_IDS.has(theme)) throw new HttpError(400, 'invalid_theme', '未知主题。')
  const site = await getSite(id)
  const dir = siteDir(id)
  await copyTheme(theme, join(dir, 'themes', theme))
  const configPath = join(dir, 'hugo.toml')
  let config = await readFile(configPath, 'utf8')
  if (/^theme\s*=.*$/m.test(config)) {
    config = config.replace(/^theme\s*=.*$/m, `theme = ${tomlString(theme)}`)
  } else {
    config += `\ntheme = ${tomlString(theme)}\n`
  }
  await writeFile(configPath, config, 'utf8')
  const meta = await readMeta(dir, site.title, site.theme)
  meta.theme = theme
  await writeMeta(dir, meta)
  return getSite(id)
}

export async function saveLastBuild(id: string, build: LastBuild): Promise<void> {
  const dir = siteDir(id)
  const title = await readConfigTitle(dir, id)
  const meta = await readMeta(dir, title, 'ananke')
  meta.lastBuild = build
  await writeMeta(dir, meta)
}

export function rewritePostPath(file: string, newPath: string): string {
  return `content/${normalizeContentPath(newPath, 'post')}.md`
}
