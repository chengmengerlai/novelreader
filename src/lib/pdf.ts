import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { TocItem } from '../types'
import { cleanInlineText, prettyTitle } from './utils'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export { pdfjsLib }
export type { PDFDocumentProxy }

export interface PdfImportInfo {
  title: string
  author?: string
  description?: string
  totalPages: number
  cover?: string
}

export function openPdf(data: ArrayBuffer | Uint8Array) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    isEvalSupported: false,
  })
  return loadingTask
}

function normalizePdfText(value: unknown) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function renderPdfCover(pdf: PDFDocumentProxy, maxHeight = 640): Promise<string | undefined> {
  try {
    const page = await pdf.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(maxHeight / base.height, 900 / base.width)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))
    const context = canvas.getContext('2d')
    if (!context) {
      page.cleanup()
      return undefined
    }
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: context, viewport }).promise
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84)
    page.cleanup()
    return dataUrl
  } catch {
    return undefined
  }
}

export async function readPdfImportInfo(blob: Blob, fileName: string): Promise<PdfImportInfo> {
  const loadingTask = openPdf(await blob.arrayBuffer())
  try {
    const pdf = await loadingTask.promise
    let info: Record<string, unknown> = {}
    try {
      const metadata = await pdf.getMetadata()
      info = (metadata.info as Record<string, unknown>) || {}
    } catch {
      info = {}
    }
    const title = normalizePdfText(info.Title) || prettyTitle(fileName) || '未命名文档'
    const author = normalizePdfText(info.Author)
    const description = normalizePdfText(info.Subject)
    const cover = await renderPdfCover(pdf)
    return {
      title: title.slice(0, 160),
      author: author ? author.slice(0, 80) : undefined,
      description: description ? description.slice(0, 400) : undefined,
      totalPages: pdf.numPages,
      cover,
    }
  } finally {
    await loadingTask.destroy().catch(() => undefined)
  }
}

async function pageOfDestination(pdf: PDFDocumentProxy, destination: string | unknown[] | null) {
  if (!destination) return null
  try {
    const resolved = typeof destination === 'string' ? await pdf.getDestination(destination) : destination
    if (!Array.isArray(resolved) || !resolved[0]) return null
    const pageIndex = await pdf.getPageIndex(resolved[0] as Parameters<PDFDocumentProxy['getPageIndex']>[0])
    return pageIndex + 1
  } catch {
    return null
  }
}

export async function loadPdfOutline(pdf: PDFDocumentProxy): Promise<TocItem[]> {
  let outline: any[] | null = null
  try {
    outline = await pdf.getOutline()
  } catch {
    outline = null
  }
  if (!outline?.length) return []

  const items: TocItem[] = []

  async function visit(nodes: any[], depth: number) {
    let index = 0
    for (const node of nodes) {
      const page = await pageOfDestination(pdf, node.dest ?? null)
      const label = cleanInlineText(node.title) || '未命名章节'
      if (page) {
        items.push({
          id: `pdf-outline-${depth}-${index}-${items.length}`,
          label,
          depth,
          page,
        })
      }
      if (Array.isArray(node.items) && node.items.length) {
        await visit(node.items, depth + 1)
      }
      index += 1
    }
  }

  await visit(outline, 0)
  return items
}

export function buildPdfFallbackToc(totalPages: number): TocItem[] {
  const limit = Math.min(totalPages, 2000)
  return Array.from({ length: limit }, (_, index) => ({
    id: `pdf-page-${index + 1}`,
    label: `第 ${index + 1} 页`,
    depth: 0,
    page: index + 1,
  }))
}

export async function extractPdfPageText(pdf: PDFDocumentProxy, pageNumber: number) {
  const page = await pdf.getPage(pageNumber)
  try {
    const content = await page.getTextContent()
    return content.items
      .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  } finally {
    page.cleanup()
  }
}
