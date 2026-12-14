import ePub from 'epubjs'
import type { BookFormat, BookMeta, ImportOutcome } from '../types'
import { db } from './db'
import { imageUrlToCoverDataUrl } from './covers'
import { readPdfImportInfo } from './pdf'
import { readTxtFile } from './txt'
import { cleanInlineText, prettyTitle, stripExtension, uid } from './utils'

const FORMAT_BY_EXTENSION: Record<string, BookFormat> = {
  epub: 'epub',
  pdf: 'pdf',
  txt: 'txt',
}

const MIME_BY_FORMAT: Record<BookFormat, string> = {
  epub: 'application/epub+zip',
  pdf: 'application/pdf',
  txt: 'text/plain;charset=utf-8',
}

function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), milliseconds)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        window.clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function usableTitle(value: unknown, fallback: string) {
  const title = cleanInlineText(value).slice(0, 160)
  if (!title) return fallback
  if (/^(unknown|untitled|无标题|未命名)$/i.test(title)) return fallback
  return title
}

function friendlyError(error: unknown, format: BookFormat) {
  const err = error as { name?: string; message?: string } | undefined
  const name = err?.name ?? ''
  const message = err?.message ?? ''
  if (name === 'QuotaExceededError' || /quota|storage|indexeddb/i.test(`${name} ${message}`)) {
    return '浏览器存储空间不足。可以删除一些书，或在浏览器设置里清理本站数据后再试。'
  }
  if (name === 'TimeoutError' || /超时/.test(message)) {
    return '解析这本书花的时间太长了，文件可能过大或已损坏。'
  }
  if (format === 'pdf' && (name === 'PasswordException' || /password/i.test(message))) {
    return '这本 PDF 受密码保护，暂时无法打开。'
  }
  if (format === 'epub') {
    return '无法打开这本 EPUB。它可能已损坏，或带有 DRM 保护。'
  }
  if (format === 'pdf') {
    return '无法打开这本 PDF。它可能已损坏，或格式不受支持。'
  }
  return '无法读取这个文本文件，请确认它是 UTF-8、GBK 或 UTF-16 编码。'
}

export async function importBookFile(file: File): Promise<ImportOutcome> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const format = FORMAT_BY_EXTENSION[extension]

  if (!format) {
    return {
      status: 'error',
      fileName: file.name,
      message: '只支持 EPUB、PDF 和 TXT 格式的电子书。',
    }
  }
  if (!file.size) {
    return { status: 'error', fileName: file.name, message: '这个文件是空的。' }
  }

  try {
    const existing = await db.books.toArray()
    const duplicate = existing.find(
      (book) =>
        book.fileName.toLowerCase() === file.name.toLowerCase() && book.size === file.size,
    )
    if (duplicate) {
      return { status: 'duplicate', title: duplicate.title }
    }

    const fallbackTitle = prettyTitle(file.name) || '未命名小说'
    let title = fallbackTitle
    let author = ''
    let description: string | undefined
    let cover: string | undefined
    let totalPages: number | undefined

    if (format === 'txt') {
      const parsed = await readTxtFile(file, file.name)
      title = usableTitle(parsed.title, fallbackTitle)
      author = parsed.author ?? ''
    } else if (format === 'epub') {
      const book = ePub(await file.arrayBuffer())
      try {
        await withTimeout(book.ready, 30_000, '解析超时')
        const metadata: Record<string, unknown> = await withTimeout(
          book.loaded.metadata.catch(() => ({})),
          15_000,
          '读取元数据超时',
        )
        title = usableTitle(metadata.title, fallbackTitle)
        author = cleanInlineText(metadata.creator)
        description = cleanInlineText(metadata.description).slice(0, 600) || undefined

        try {
          const coverUrl = (await withTimeout(book.coverUrl(), 15_000, '读取封面超时')) as unknown
          if (typeof coverUrl === 'string' && coverUrl) {
            cover = await imageUrlToCoverDataUrl(coverUrl)
            if (coverUrl.startsWith('blob:')) URL.revokeObjectURL(coverUrl)
          }
        } catch {
          cover = undefined
        }
      } finally {
        await Promise.resolve(book.destroy()).catch(() => undefined)
      }
    } else {
      const info = await withTimeout(readPdfImportInfo(file, file.name), 45_000, '解析超时')
      title = usableTitle(info.title, fallbackTitle)
      author = info.author ?? ''
      description = info.description
      cover = info.cover
      totalPages = info.totalPages
    }

    const now = Date.now()
    const book: BookMeta = {
      id: uid('book_'),
      title,
      author: author || '佚名',
      format,
      fileName: file.name,
      size: file.size,
      addedAt: now,
      progress: 0,
      totalPages,
      cover,
      readSeconds: 0,
      finished: false,
      description,
    }

    const storedBlob = file.slice(0, file.size, file.type || MIME_BY_FORMAT[format])
    await db.transaction('rw', db.books, db.files, async () => {
      await db.books.add(book)
      await db.files.add({ id: book.id, blob: storedBlob })
    })

    return { status: 'imported', book }
  } catch (error) {
    return { status: 'error', fileName: file.name, message: friendlyError(error, format) }
  }
}

export function formatLabel(format: BookFormat) {
  return format.toUpperCase()
}

export { stripExtension }
