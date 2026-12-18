export type BookFormat = 'epub' | 'pdf' | 'txt'

export type ReaderThemeName = 'paper' | 'sage' | 'night'

export type FontKey = 'serif' | 'sans' | 'kai' | 'fangsong'

export type FontSource = 'bundled' | 'system'

export type PageWidth = 'narrow' | 'standard' | 'wide'

export type PdfFit = 'page' | 'width'

export type PdfPageMode = 'vertical' | 'horizontal'

export interface BookMeta {
  id: string
  title: string
  author: string
  format: BookFormat
  fileName: string
  size: number
  addedAt: number
  lastReadAt?: number
  /** 0 – 1, saved after every page turn */
  progress: number
  /** EPUB CFI, used to restore the exact position */
  locator?: string
  /** Last page for PDF/TXT */
  page?: number
  totalPages?: number
  currentChapter?: string
  cover?: string
  readSeconds: number
  finished: boolean
  description?: string
}

export interface BookFileRecord {
  id: string
  blob: Blob
}

export interface Bookmark {
  id: string
  bookId: string
  createdAt: number
  /** Chapter name when available, otherwise "第 N 页" */
  label: string
  pageLabel: string
  chapter?: string
  progress: number
  locator?: string
  page?: number
}

export type BookmarkDraft = Omit<Bookmark, 'id' | 'bookId' | 'createdAt'>

export interface ReaderSettings {
  theme: ReaderThemeName
  fontSource: FontSource
  fontKey: FontKey
  fontSize: number
  lineHeight: number
  pageWidth: PageWidth
  /** PDF only: stacked continuous pages, or one page at a time. */
  pdfPageMode: PdfPageMode
  pdfFit: PdfFit
  pdfZoom: number
}

export interface TocItem {
  id: string
  label: string
  depth: number
  page?: number
  href?: string
  chapterIndex?: number
}

export type ReaderStatus = 'loading' | 'ready' | 'error'

export interface ReaderViewState {
  status: ReaderStatus
  error?: string
  currentPage: number
  totalPages: number
  /** 0 – 1 */
  percent: number
  chapter?: string
  toc: TocItem[]
  activeTocId?: string
  /** EPUB CFI */
  locator?: string
  pagesEstimated?: boolean
  /** Page within the current EPUB spine section, as measured by epub.js */
  chapterPage?: number
  chapterPages?: number
}

export interface SearchHit {
  id: string
  excerpt: string
  chapter?: string
  pageLabel?: string
  locator?: string
  data?: Record<string, unknown>
}

export interface BookViewHandle {
  next: () => void
  prev: () => void
  /** PDF only: scroll the current page, turning it when the scroll edge is reached. */
  scrollVertically?: (direction: -1 | 1) => void
  goToPage: (page: number) => void
  goToPercent: (percent: number) => void
  openTocItem: (item: TocItem) => void
  jumpToBookmark: (bookmark: Bookmark) => void
  search: (query: string) => Promise<SearchHit[]>
  jumpToSearchHit: (hit: SearchHit) => void
}

export type ImportOutcome =
  | { status: 'imported'; book: BookMeta }
  | { status: 'duplicate'; title: string }
  | { status: 'error'; fileName: string; message: string }
