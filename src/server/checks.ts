import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { HttpError, parseFrontMatter, siteDir } from './workspace'

export type IssueKind = 'missing_field' | 'missing_image' | 'empty_link'

export interface CheckIssue {
  kind: IssueKind
  file: string
  line: number
  message: string
  field?: string
  target?: string
  fixable: boolean
}

interface FileText {
  file: string
  abs: string
  text: string
}

async function walk(dir: string, prefix = ''): Promise<FileText[]> {
  const out: FileText[] = []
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
    else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push({ file: rel, abs, text: await readFile(abs, 'utf8') })
    }
  }
  return out
}

function lineAt(text: string, index: number): number {
  return text.slice(0, index).split('\n').length
}

function stripUrl(raw: string): string {
  return raw
    .trim()
    .replace(/^<|>$/g, '')
    .split('#')[0]
    .split('?')[0]
    .trim()
}

function isExternal(url: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)
}

function resolves(dir: string, pageDir: string, url: string): boolean {
  const clean = stripUrl(url)
  if (!clean || isExternal(clean)) return true
  let decoded: string
  try {
    decoded = decodeURIComponent(clean)
  } catch {
    decoded = clean
  }
  if (decoded.startsWith('/')) {
    return existsSync(join(dir, 'static', decoded.replace(/^\/+/, ''))) || existsSync(join(dir, 'content', decoded.replace(/^\/+/, '')))
  }
  const roots = [pageDir, join(dir, 'content'), join(dir, 'static')]
  return roots.some((root) => existsSync(join(root, decoded)))
}

function frontMatterBounds(text: string): { fence: '+++' | '---'; start: number; close: number } | null {
  const match = text.match(/^(?:﻿)?(---|\+\+\+)\r?\n/)
  if (!match) return null
  const fence = match[1] as '+++' | '---'
  const close = text.indexOf(`\n${fence}`, match[0].length)
  if (close === -1) return null
  return { fence, start: match[0].length, close }
}

function deriveTitle(text: string, file: string): string {
  const heading = text.match(/^#\s+(.+)$/m)
  if (heading) return heading[1].trim()
  return (file.split('/').pop() ?? file).replace(/\.md$/, '').replace(/-/g, ' ')
}

export async function runChecks(id: string): Promise<CheckIssue[]> {
  const dir = siteDir(id)
  const files = await walk(join(dir, 'content'))
  const issues: CheckIssue[] = []

  for (const item of files) {
    const pageDir = dirname(item.abs)
    const { front } = parseFrontMatter(item.text)
    for (const [field, present] of [
      ['title', Boolean(front.title && front.title.trim())],
      ['date', Boolean(front.date && front.date.trim())],
    ] as const) {
      if (!present) {
        issues.push({
          kind: 'missing_field',
          file: `content/${item.file}`,
          line: 1,
          message: `front matter 缺少必填字段 ${field}`,
          field,
          fixable: true,
        })
      }
    }

    const imagePattern = /!\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g
    let match: RegExpExecArray | null
    while ((match = imagePattern.exec(item.text))) {
      const url = match[1]
      if (!isExternal(url) && !resolves(dir, pageDir, url)) {
        issues.push({
          kind: 'missing_image',
          file: `content/${item.file}`,
          line: lineAt(item.text, match.index),
          message: `图片不存在：${url}`,
          target: url,
          fixable: false,
        })
      }
    }

    const htmlImage = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi
    while ((match = htmlImage.exec(item.text))) {
      const url = match[1]
      if (!isExternal(url) && !resolves(dir, pageDir, url)) {
        issues.push({
          kind: 'missing_image',
          file: `content/${item.file}`,
          line: lineAt(item.text, match.index),
          message: `图片不存在：${url}`,
          target: url,
          fixable: false,
        })
      }
    }

    const emptyLink = /\[[^\]]*\]\(\s*\)/g
    while ((match = emptyLink.exec(item.text))) {
      issues.push({
        kind: 'empty_link',
        file: `content/${item.file}`,
        line: lineAt(item.text, match.index),
        message: '链接地址为空',
        fixable: false,
      })
    }

    const emptyHref = /<a\b[^>]*\bhref\s*=\s*["']\s*["'][^>]*>/gi
    while ((match = emptyHref.exec(item.text))) {
      issues.push({
        kind: 'empty_link',
        file: `content/${item.file}`,
        line: lineAt(item.text, match.index),
        message: '链接地址为空',
        fixable: false,
      })
    }
  }

  issues.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  return issues
}

function tomlQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

export async function fixFrontMatter(id: string): Promise<{ fixed: string[] }> {
  const dir = siteDir(id)
  const files = await walk(join(dir, 'content'))
  const fixed: string[] = []
  for (const item of files) {
    const { front } = parseFrontMatter(item.text)
    const missingTitle = !(front.title && front.title.trim())
    const missingDate = !(front.date && front.date.trim())
    if (!missingTitle && !missingDate) continue

    const title = deriveTitle(item.text, item.file)
    const date = new Date().toISOString()
    const bounds = frontMatterBounds(item.text)
    if (!bounds) {
      const header = `+++\ntitle = ${tomlQuote(title)}\ndate = ${tomlQuote(date)}\n+++\n\n`
      await writeFile(item.abs, header + item.text.replace(/^﻿/, ''), 'utf8')
    } else {
      const open = item.text.slice(0, bounds.start)
      const body = item.text.slice(bounds.start, bounds.close)
      const rest = item.text.slice(bounds.close)
      const additions: string[] = []
      if (missingTitle) additions.push(bounds.fence === '+++' ? `title = ${tomlQuote(title)}` : `title: ${tomlQuote(title)}`)
      if (missingDate) additions.push(bounds.fence === '+++' ? `date = ${tomlQuote(date)}` : `date: ${tomlQuote(date)}`)
      const merged = body.replace(/\s*$/, '') + (body.trim() ? '\n' : '') + additions.join('\n') + '\n'
      await writeFile(item.abs, open + merged + rest, 'utf8')
    }
    fixed.push(`content/${item.file}`)
  }
  return { fixed }
}

export async function ensureContentDir(id: string): Promise<void> {
  const dir = join(siteDir(id), 'content')
  try {
    await stat(dir)
  } catch {
    throw new HttpError(404, 'site_not_found', '站点 content/ 目录不存在。')
  }
}
