import { clamp, prettyTitle } from './utils'

export interface TxtChapter {
  title: string
  paragraphs: string[]
}

export interface ParsedTxtBook {
  title: string
  author?: string
  chapters: TxtChapter[]
  charCount: number
  hasHeadings: boolean
}

const HEADING_PATTERNS: RegExp[] = [
  /^第\s*[零〇一二两三四五六七八九十百千万\d]+\s*[章节回部卷集篇话]/,
  /^卷\s*[零〇一二两三四五六七八九十百千万\d]+(?:\s|[:：、.．\-—]|$)/,
  /^(?:序章|序言|序|楔子|引子|前言|后记|尾声|终章|终曲|番外(?:篇)?|正文|附录|完本感言)(?:[\s:：、.．\-—].*)?$/,
  /^(?:chapter|part)\s+[0-9ivxlcdm]+(?:\b.*)?$/i,
  /^#{1,6}\s+\S/,
]

function looksLikeHeading(line: string): boolean {
  const text = line.trim()
  if (!text || text.length > 52) return false
  if (/[。；;，,]$/.test(text)) return false
  return HEADING_PATTERNS.some((pattern) => pattern.test(text))
}

function cleanMetaValue(value: string) {
  return value
    .replace(/^["'“”‘’《【\[]+|["'“”‘’》】\]]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanAuthor(value: string) {
  return cleanMetaValue(
    value
      .replace(/\s*[（(]?\s*著\s*[)）]?\s*$/, '')
      .replace(/^作者\s*[:：]\s*/, '')
      .trim(),
  ).slice(0, 40)
}

function decodeWith(buffer: ArrayBuffer, encoding: string, fatal = false) {
  return new TextDecoder(encoding, { fatal }).decode(buffer)
}

function hasReplacementNoise(text: string) {
  return (text.match(/\uFFFD/g)?.length ?? 0) > Math.max(3, text.length * 0.01)
}

function looksLikeUtf16(bytes: Uint8Array) {
  const sample = bytes.subarray(0, Math.min(bytes.length, 800))
  if (sample.length < 8) return null
  let zeroEven = 0
  let zeroOdd = 0
  for (let index = 0; index < sample.length; index += 1) {
    if (sample[index] === 0) {
      if (index % 2 === 0) zeroEven += 1
      else zeroOdd += 1
    }
  }
  const threshold = sample.length / 6
  if (zeroOdd > threshold && zeroEven < threshold / 5) return 'utf-16le'
  if (zeroEven > threshold && zeroOdd < threshold / 5) return 'utf-16be'
  return null
}

/**
 * Chinese TXT novels are commonly encoded as UTF-8, GBK/GB18030 or UTF-16.
 * Browsers only try UTF-8 for File.text(), so we do a small, careful detection here.
 */
export function decodeText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  if (bytes.length === 0) return ''

  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return decodeWith(buffer.slice(3), 'utf-8')
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return decodeWith(buffer.slice(2), 'utf-16le')
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeWith(buffer.slice(2), 'utf-16be')
  }

  const utf16 = looksLikeUtf16(bytes)
  if (utf16) {
    try {
      return decodeWith(buffer, utf16)
    } catch {
      // Continue with the byte-oriented encodings below.
    }
  }

  try {
    const text = decodeWith(buffer, 'utf-8', true)
    if (!hasReplacementNoise(text)) return text
  } catch {
    // Not valid UTF-8 — try the common Chinese encodings.
  }

  for (const encoding of ['gb18030', 'gbk', 'big5']) {
    try {
      const text = decodeWith(buffer, encoding, true)
      if (text && !hasReplacementNoise(text)) return text
    } catch {
      // Try the next encoding.
    }
  }

  return decodeWith(buffer, 'utf-8')
}

function normalizeText(text: string) {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200B-\u200D\u2060]/g, '')
    .replace(/\u0000/g, '')
}

function splitIntoFallbackSections(paragraphs: string[], chunkSize = 6200): TxtChapter[] {
  const chapters: TxtChapter[] = []
  let current: string[] = []
  let length = 0
  let index = 1

  const push = () => {
    if (!current.length) return
    chapters.push({ title: `第 ${index} 节`, paragraphs: current })
    index += 1
    current = []
    length = 0
  }

  for (const paragraph of paragraphs) {
    if (current.length && length + paragraph.length > chunkSize) push()
    current.push(paragraph)
    length += paragraph.length
  }
  push()
  return chapters
}

export function parseTxtNovel(rawText: string, fileNameOrTitle: string): ParsedTxtBook {
  const text = normalizeText(rawText)
  const lines = text.split('\n')
  const fallback = prettyTitle(fileNameOrTitle) || '未命名小说'

  let metaTitle = ''
  let metaAuthor = ''
  const metadataLines = new Set<number>()

  const limit = Math.min(lines.length, 80)
  for (let index = 0; index < limit; index += 1) {
    const line = lines[index].trim()
    if (!line) continue
    const titleMatch = line.match(/^(?:书\s*名|小说(?:名|名称)|Title)\s*[:：]\s*(.+)$/i)
    if (titleMatch && !metaTitle) {
      metaTitle = cleanMetaValue(titleMatch[1]).slice(0, 120)
      metadataLines.add(index)
      continue
    }
    const authorMatch = line.match(/^(?:作\s*者|著者|Author)\s*[:：]\s*(.+)$/i)
    if (authorMatch && !metaAuthor) {
      metaAuthor = cleanAuthor(authorMatch[1])
      metadataLines.add(index)
    }
  }

  const chapters: TxtChapter[] = []
  let preamble: string[] = []
  let current: TxtChapter | null = null
  let headingCount = 0

  const pushCurrent = () => {
    if (current) {
      chapters.push(current)
      current = null
    }
  }

  for (let index = 0; index < lines.length; index += 1) {
    if (metadataLines.has(index)) continue
    const trimmed = lines[index].trim()
    if (!trimmed) continue

    if (looksLikeHeading(trimmed)) {
      headingCount += 1
      if (current) {
        chapters.push(current)
      } else if (preamble.length) {
        chapters.push({ title: '卷首', paragraphs: preamble })
      }
      preamble = []
      current = { title: trimmed.replace(/^#{1,6}\s+/, '').replace(/\s+/g, ' '), paragraphs: [] }
      continue
    }

    if (current) current.paragraphs.push(trimmed)
    else preamble.push(trimmed)
  }

  if (current) {
    chapters.push(current)
  } else if (preamble.length) {
    chapters.push({ title: '正文', paragraphs: preamble })
  }

  let finalChapters = chapters.filter((chapter) => chapter.paragraphs.length > 0 || headingCount > 0)
  let hasHeadings = headingCount > 0

  if (!hasHeadings) {
    const paragraphs = finalChapters.flatMap((chapter) => chapter.paragraphs)
    finalChapters = splitIntoFallbackSections(paragraphs)
    hasHeadings = false
  }

  // An empty file should still produce a friendly, empty book rather than crash the reader.
  if (!finalChapters.length) {
    finalChapters = [{ title: '正文', paragraphs: ['（这本书是空的，换一个文件试试吧。）'] }]
  }

  const charCount = text.replace(/\s/g, '').length

  return {
    title: metaTitle || fallback,
    author: metaAuthor || undefined,
    chapters: finalChapters,
    charCount,
    hasHeadings,
  }
}

export async function readTxtFile(blob: Blob, fileNameOrTitle: string) {
  const buffer = await blob.arrayBuffer()
  const text = decodeText(buffer)
  return parseTxtNovel(text, fileNameOrTitle)
}

export function searchTxtChapters(
  chapters: TxtChapter[],
  query: string,
  limit = 80,
): { chapterIndex: number; paragraphIndex: number; chapterTitle: string; excerpt: string }[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return []
  const results: { chapterIndex: number; paragraphIndex: number; chapterTitle: string; excerpt: string }[] = []
  outer: for (let chapterIndex = 0; chapterIndex < chapters.length; chapterIndex += 1) {
    const chapter = chapters[chapterIndex]
    for (let paragraphIndex = 0; paragraphIndex < chapter.paragraphs.length; paragraphIndex += 1) {
      const paragraph = chapter.paragraphs[paragraphIndex]
      const haystack = paragraph.toLocaleLowerCase()
      let from = 0
      while (from <= haystack.length - needle.length) {
        const at = haystack.indexOf(needle, from)
        if (at === -1) break
        const start = Math.max(0, at - 28)
        const end = Math.min(paragraph.length, at + needle.length + 42)
        const prefix = start > 0 ? '…' : ''
        const suffix = end < paragraph.length ? '…' : ''
        results.push({
          chapterIndex,
          paragraphIndex,
          chapterTitle: chapter.title,
          excerpt: `${prefix}${paragraph.slice(start, end)}${suffix}`,
        })
        if (results.length >= limit) break outer
        from = at + Math.max(1, needle.length)
      }
    }
  }
  return results
}

export function pageForCharOffset(offset: number, totalPages: number, totalChars: number) {
  if (totalChars <= 0 || totalPages <= 0) return 1
  return clamp(Math.floor((offset / totalChars) * totalPages) + 1, 1, totalPages)
}
