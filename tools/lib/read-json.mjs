import fs from 'node:fs/promises'

/**
 * Read a JSON file as UTF-8 and tolerate a byte-order mark. Windows editors and
 * PowerShell's `Set-Content -Encoding UTF8` may add one, and JSON.parse rejects it.
 */
export async function readJson(file) {
  const text = await fs.readFile(file, 'utf8')
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
}
