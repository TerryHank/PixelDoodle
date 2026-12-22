import type { PatternHistoryEntry } from '@/types/community'
import { requestJson } from './http'

const TOKEN_PREFIX = 'CWJ1.'
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export interface ServerShareTokenResult {
  token: string
  expire_time: number
}

export interface ResolvedServerShareToken extends ServerShareTokenResult {
  name: string
  download_url: string
  pattern: PatternHistoryEntry
}

function encodeUtf8(value: string) {
  const bytes: number[] = []
  for (const symbol of value) {
    const code = symbol.codePointAt(0) ?? 0
    if (code <= 0x7f) bytes.push(code)
    else if (code <= 0x7ff) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    else if (code <= 0xffff) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
  }
  return bytes
}

function decodeUtf8(bytes: number[]) {
  let result = ''
  for (let index = 0; index < bytes.length;) {
    const first = bytes[index++]
    if (first < 0x80) result += String.fromCodePoint(first)
    else if (first < 0xe0) result += String.fromCodePoint(((first & 0x1f) << 6) | (bytes[index++] & 0x3f))
    else if (first < 0xf0) result += String.fromCodePoint(((first & 0x0f) << 12) | ((bytes[index++] & 0x3f) << 6) | (bytes[index++] & 0x3f))
    else result += String.fromCodePoint(((first & 0x07) << 18) | ((bytes[index++] & 0x3f) << 12) | ((bytes[index++] & 0x3f) << 6) | (bytes[index++] & 0x3f))
  }
  return result
}

function toBase64(bytes: number[]) {
  let output = ''
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]
    const second = bytes[index + 1]
    const third = bytes[index + 2]
    const bits = (first << 16) | ((second ?? 0) << 8) | (third ?? 0)
    output += BASE64_ALPHABET[(bits >> 18) & 63]
    output += BASE64_ALPHABET[(bits >> 12) & 63]
    output += second === undefined ? '=' : BASE64_ALPHABET[(bits >> 6) & 63]
    output += third === undefined ? '=' : BASE64_ALPHABET[bits & 63]
  }
  return output
}

function fromBase64(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const bytes: number[] = []
  for (let index = 0; index < normalized.length; index += 4) {
    const a = BASE64_ALPHABET.indexOf(normalized[index])
    const b = BASE64_ALPHABET.indexOf(normalized[index + 1])
    const c = normalized[index + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(normalized[index + 2])
    const d = normalized[index + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(normalized[index + 3])
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new Error('分享口令格式无效')
    const bits = (a << 18) | (b << 12) | (c << 6) | d
    bytes.push((bits >> 16) & 255)
    if (normalized[index + 2] !== '=') bytes.push((bits >> 8) & 255)
    if (normalized[index + 3] !== '=') bytes.push(bits & 255)
  }
  return bytes
}

function isPatternEntry(value: unknown): value is PatternHistoryEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<PatternHistoryEntry>
  return Boolean(
    typeof entry.title === 'string' &&
    entry.gridSize &&
    Number.isFinite(entry.gridSize.width) &&
    Number.isFinite(entry.gridSize.height) &&
    Array.isArray(entry.pixelMatrix) &&
    Array.isArray(entry.colorSummary)
  )
}

export function createPatternShareToken(entry: PatternHistoryEntry) {
  return TOKEN_PREFIX + toBase64(encodeUtf8(JSON.stringify(entry)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

export function parsePatternShareToken(raw: string): PatternHistoryEntry {
  const token = raw.trim().match(/CWJ1\.[A-Za-z0-9_-]+/)?.[0]
  if (!token) throw new Error('未识别到创物集分享口令')
  const encoded = token.slice(TOKEN_PREFIX.length)
  const padded = encoded + '='.repeat((4 - encoded.length % 4) % 4)
  const parsed: unknown = JSON.parse(decodeUtf8(fromBase64(padded)))
  if (!isPatternEntry(parsed)) throw new Error('分享口令中的图纸数据不完整')
  return {
    ...parsed,
    id: `shared-${Date.now()}`,
    createdAt: new Date().toISOString(),
    sourceLabel: '分享口令'
  }
}

export function createServerPatternShareToken(
  accessToken: string,
  entry: PatternHistoryEntry,
  ttlSeconds = 7 * 24 * 60 * 60
) {
  return requestJson<ServerShareTokenResult>('/api/share-tokens', {
    method: 'POST',
    header: { authorization: `Bearer ${accessToken}` },
    data: {
      name: entry.title,
      pattern: entry,
      ttl_seconds: ttlSeconds
    }
  })
}

export function resolveServerPatternShareToken(raw: string) {
  return requestJson<ResolvedServerShareToken>('/api/share-tokens/resolve', {
    method: 'POST',
    data: { token: raw }
  })
}
