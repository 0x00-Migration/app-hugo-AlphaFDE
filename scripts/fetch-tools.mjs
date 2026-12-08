#!/usr/bin/env node
// Downloads the bundled Hugo binary for this machine.
//
// Hugo 0.169.0 publishes macOS as a universal .pkg and Linux as .tar.gz.
// The repository already ships darwin-arm64 and linux-amd64; run this script
// on another platform (or after deleting vendor/hugo/<platform>) to fetch it.
//
// Usage:
//   node scripts/fetch-tools.mjs             # fetch, replacing what is there
//   node scripts/fetch-tools.mjs --if-missing  # fetch only when absent
import { createHash } from 'node:crypto'
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = '0.169.0'
const BASE = `https://github.com/gohugoio/hugo/releases/download/v${VERSION}`
const CHECKS_URL = `${BASE}/hugo_${VERSION}_checksums.txt`
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const PLATFORM = {
  'darwin-arm64': { kind: 'pkg', asset: `hugo_extended_${VERSION}_darwin-universal.pkg`, arch: 'arm64' },
  'darwin-amd64': { kind: 'pkg', asset: `hugo_extended_${VERSION}_darwin-universal.pkg`, arch: 'x86_64' },
  'linux-amd64': { kind: 'tar', asset: `hugo_extended_${VERSION}_linux-amd64.tar.gz` },
  'linux-arm64': { kind: 'tar', asset: `hugo_extended_${VERSION}_linux-arm64.tar.gz` },
}

function key() {
  if (process.platform === 'darwin') return process.arch === 'arm64' ? 'darwin-arm64' : 'darwin-amd64'
  if (process.platform === 'linux') return process.arch === 'arm64' ? 'linux-arm64' : 'linux-amd64'
  return `${process.platform}-${process.arch}`
}

async function download(url, target) {
  const response = await fetch(url, { redirect: 'follow' })
  if (!response.ok) throw new Error(`下载失败 ${response.status}: ${url}`)
  await writeFile(target, Buffer.from(await response.arrayBuffer()))
}

async function sha256(path) {
  const data = await readFile(path)
  return createHash('sha256').update(data).digest('hex')
}

async function expectedChecksum(asset) {
  const response = await fetch(CHECKS_URL)
  if (!response.ok) throw new Error(`无法下载校验文件：HTTP ${response.status}`)
  const text = await response.text()
  const line = text.split('\n').find((entry) => entry.trim().endsWith(`  ${asset}`) || entry.trim().endsWith(` ${asset}`))
  if (!line) throw new Error(`校验文件中没有 ${asset}`)
  return line.trim().split(/\s+/)[0]
}

async function main() {
  const platform = key()
  const targetDir = join(ROOT, 'vendor', 'hugo', platform)
  const target = join(targetDir, process.platform === 'win32' ? 'hugo.exe' : 'hugo')
  const ifMissing = process.argv.includes('--if-missing')

  if (ifMissing && existsSync(target)) {
    console.log(`hugo: ${target} 已存在，跳过下载`)
    return
  }

  const spec = PLATFORM[platform]
  if (!spec) {
    console.error(`hugo: 没有 ${platform} 的预置下载规则。`)
    console.error('可从 https://github.com/gohugoio/hugo/releases 下载 Hugo 0.169.0，')
    console.error(`解压后把 hugo 可执行文件放到 vendor/hugo/${platform}/hugo。`)
    process.exit(1)
  }

  const work = await mkdtemp(join(tmpdir(), 'hugo-studio-'))
  try {
    const archive = join(work, spec.asset)
    console.log(`hugo: 下载 ${spec.asset}`)
    await download(`${BASE}/${spec.asset}`, archive)
    const expected = await expectedChecksum(spec.asset)
    const actual = await sha256(archive)
    if (expected !== actual) throw new Error(`sha256 不匹配：期望 ${expected}，实际 ${actual}`)
    console.log(`hugo: sha256 ${actual} 校验通过`)

    let binary
    if (spec.kind === 'tar') {
      execFileSync('tar', ['-xzf', archive, '-C', work], { stdio: 'inherit' })
      binary = join(work, 'hugo')
    } else {
      const expanded = join(work, 'expanded')
      execFileSync('pkgutil', ['--expand-full', archive, expanded], { stdio: 'inherit' })
      const universal = join(expanded, 'Payload', 'hugo')
      binary = join(work, 'hugo-thin')
      execFileSync('lipo', ['-thin', spec.arch, universal, '-output', binary], { stdio: 'inherit' })
    }

    await mkdir(targetDir, { recursive: true })
    await copyFile(binary, target)
    await chmod(target, 0o755)
    console.log(`hugo: 已安装到 ${target}`)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(`hugo: ${error.message}`)
  process.exit(1)
})
