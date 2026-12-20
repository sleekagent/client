import { readSync } from 'node:fs'

export function readText(fd, limit = 1048576) {
  const buf = Buffer.alloc(limit + 1)
  let size = 0
  while (size <= limit) {
    const n = readSync(fd, buf, size, buf.length - size)
    if (!n) break
    size += n
  }
  if (size > limit) throw Error()
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, size))
  if (text.includes('\0')) throw Error()
  return text
}
