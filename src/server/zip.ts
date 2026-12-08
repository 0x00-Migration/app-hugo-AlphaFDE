import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i += 1) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function dosTime(date: Date): { time: number; date: number } {
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() / 2) & 0x1f)
  const day = (((date.getFullYear() - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f)
  return { time, date: day }
}

interface ZipEntry {
  name: string
  crc: number
  compressed: Buffer
  uncompressedSize: number
  time: number
  date: number
  offset: number
}

export interface ZipResult {
  buffer: Buffer
  files: number
  bytes: number
}

async function walkFiles(root: string, prefix = ''): Promise<Array<{ name: string; abs: string }>> {
  const out: Array<{ name: string; abs: string }> = []
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    const abs = join(root, entry.name)
    const name = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...(await walkFiles(abs, name)))
    else if (entry.isFile()) out.push({ name, abs })
  }
  return out
}

export async function zipDirectory(root: string): Promise<ZipResult> {
  let info
  try {
    info = await stat(root)
  } catch {
    throw new Error('输出目录不存在，请先构建站点。')
  }
  if (!info.isDirectory()) throw new Error('输出目录不存在。')

  const files = (await walkFiles(root)).sort((a, b) => a.name.localeCompare(b.name))
  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  let totalBytes = 0
  const now = new Date()

  for (const file of files) {
    const data = await readFile(file.abs)
    const compressed = deflateRawSync(data, { level: 9 })
    const name = Buffer.from(file.name, 'utf8')
    const crc = crc32(data)
    const stamp = dosTime(now)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(stamp.time, 10)
    local.writeUInt16LE(stamp.date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)

    chunks.push(local, name, compressed)
    central.push(
      (() => {
        const entry = Buffer.alloc(46)
        entry.writeUInt32LE(0x02014b50, 0)
        entry.writeUInt16LE(20, 4)
        entry.writeUInt16LE(20, 6)
        entry.writeUInt16LE(0x0800, 8)
        entry.writeUInt16LE(8, 10)
        entry.writeUInt16LE(stamp.time, 12)
        entry.writeUInt16LE(stamp.date, 14)
        entry.writeUInt32LE(crc, 16)
        entry.writeUInt32LE(compressed.length, 20)
        entry.writeUInt32LE(data.length, 24)
        entry.writeUInt16LE(name.length, 28)
        entry.writeUInt16LE(0, 30)
        entry.writeUInt16LE(0, 32)
        entry.writeUInt16LE(0, 34)
        entry.writeUInt16LE(0, 36)
        entry.writeUInt32LE(0, 38)
        entry.writeUInt32LE(offset, 42)
        return Buffer.concat([entry, name])
      })(),
    )
    offset += local.length + name.length + compressed.length
    totalBytes += data.length
  }

  const centralBuffer = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralBuffer.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)

  return {
    buffer: Buffer.concat([...chunks, centralBuffer, end]),
    files: files.length,
    bytes: totalBytes,
  }
}
