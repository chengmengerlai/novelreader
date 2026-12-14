import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Loader2 } from 'lucide-react'
import type { Bookmark, SearchHit, TocItem } from '../../types'
import {
  buildPdfFallbackToc,
  extractPdfPageText,
  loadPdfOutline,
  openPdf,
  type PDFDocumentProxy,
} from '../../lib/pdf'
import { clamp } from '../../lib/utils'
import type { ReaderViewProps } from './viewTypes'

const PAGE_PADDING = 22

function activeTocForPage(toc: TocItem[], page: number) {
  let active: TocItem | undefined
  for (const item of toc) {
    if (item.page == null || item.page > page) continue
    if (!active || item.page >= (active.page ?? 0)) active = item
  }
  return active
}

function pdfErrorMessage(error: unknown) {
  const err = error as { name?: string; message?: string } | undefined
  if (err?.name === 'PasswordException' || /password/i.test(err?.message ?? '')) {
    return '这本 PDF 受密码保护，暂时无法打开。'
  }
  return '无法打开这本 PDF。它可能已损坏，或格式不受支持。'
}

export function PdfView({
  book,
  blob,
  settings,
  onStateChange,
  handleRef,
}: ReaderViewProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pdfRef = useRef<PDFDocumentProxy | null>(null)
  const currentPageRef = useRef(1)
  const numPagesRef = useRef(0)
  const tocRef = useRef<TocItem[]>([])
  const searchTokenRef = useRef(0)
  const onStateChangeRef = useRef(onStateChange)
  onStateChangeRef.current = onStateChange

  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [numPages, setNumPages] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [toc, setToc] = useState<TocItem[]>([])
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })
  const [hasRenderedPage, setHasRenderedPage] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)

  // Load the document once, then restore the last page.
  useEffect(() => {
    let cancelled = false
    let loadingTask: ReturnType<typeof openPdf> | null = null

    setPdf(null)
    setNumPages(0)
    setToc([])
    setHasRenderedPage(false)
    setPageError(null)
    tocRef.current = []
    pdfRef.current = null
    numPagesRef.current = 0
    searchTokenRef.current += 1
    onStateChangeRef.current({
      status: 'loading',
      currentPage: 1,
      totalPages: 0,
      percent: 0,
      toc: [],
    })

    const load = async () => {
      try {
        const buffer = await blob.arrayBuffer()
        if (cancelled) return
        loadingTask = openPdf(buffer)
        const doc = await loadingTask.promise
        if (cancelled) return
        pdfRef.current = doc
        const total = doc.numPages
        const savedPage = Number.isFinite(book.page) && (book.page as number) > 0 ? (book.page as number) : 0
        const fromProgress = Math.round(clamp(book.progress, 0, 1) * total) || 1
        const startPage = clamp(savedPage || fromProgress, 1, total)
        currentPageRef.current = startPage
        numPagesRef.current = total
        setNumPages(total)
        setCurrentPage(startPage)
        setPdf(doc)

        let items = await loadPdfOutline(doc).catch(() => [] as TocItem[])
        if (cancelled) return
        if (!items.length) items = buildPdfFallbackToc(total)
        tocRef.current = items
        setToc(items)
      } catch (error) {
        if (cancelled) return
        pdfRef.current = null
        onStateChangeRef.current({
          status: 'error',
          error: pdfErrorMessage(error),
          currentPage: 1,
          totalPages: 0,
          percent: 0,
          toc: [],
        })
      }
    }

    void load()

    return () => {
      cancelled = true
      searchTokenRef.current += 1
      if (loadingTask) {
        Promise.resolve(loadingTask.destroy()).catch(() => undefined)
      }
      pdfRef.current = null
    }
  }, [blob, book.id])

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const update = () => {
      const width = viewport.clientWidth
      const height = viewport.clientHeight
      setViewportSize((current) =>
        Math.abs(current.width - width) < 0.5 && Math.abs(current.height - height) < 0.5
          ? current
          : { width, height },
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(viewport)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  // Publish the page state once the document and its table of contents exist.
  useEffect(() => {
    if (!pdf || !numPages || !toc.length) return
    const active = activeTocForPage(toc, currentPage)
    onStateChangeRef.current({
      status: 'ready',
      currentPage,
      totalPages: numPages,
      percent: currentPage / numPages,
      chapter: active?.label,
      toc,
      activeTocId: active?.id,
      pagesEstimated: false,
    })
  }, [currentPage, numPages, pdf, toc])

  const goToPage = useCallback(
    (requestedPage: number) => {
      const total = numPagesRef.current
      if (!total) return
      const target = clamp(Math.round(requestedPage), 1, total)
      if (target === currentPageRef.current) return
      currentPageRef.current = target
      setCurrentPage(target)
    },
    [],
  )

  useEffect(() => {
    currentPageRef.current = currentPage
  }, [currentPage])

  useEffect(() => {
    viewportRef.current?.scrollTo({ top: 0, left: 0 })
  }, [currentPage])

  // Render the current page to an offscreen canvas, then swap it in. That keeps
  // the previous page visible while zooming or flipping, avoiding white flashes.
  useEffect(() => {
    const doc = pdf
    if (!doc || !currentPage) return
    if (!viewportSize.width || !viewportSize.height) return

    let cancelled = false
    let currentTask: { cancel?: () => void } | null = null
    let pageProxy: Awaited<ReturnType<PDFDocumentProxy['getPage']>> | null = null

    const render = async () => {
      setPageError(null)
      try {
        pageProxy = await doc.getPage(currentPage)
        if (cancelled) return
        const baseViewport = pageProxy.getViewport({ scale: 1 })
        const availableWidth = Math.max(90, viewportSize.width - PAGE_PADDING * 2)
        const availableHeight = Math.max(90, viewportSize.height - PAGE_PADDING * 2)
        let fitScale =
          settings.pdfFit === 'width'
            ? availableWidth / baseViewport.width
            : Math.min(
                availableWidth / baseViewport.width,
                availableHeight / baseViewport.height,
              )
        fitScale = Math.max(0.1, fitScale * settings.pdfZoom)
        const viewport = pageProxy.getViewport({ scale: fitScale })
        const cssWidth = Math.max(1, Math.round(viewport.width))
        const cssHeight = Math.max(1, Math.round(viewport.height))

        let pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
        const maxPixels = 16_000_000
        if (cssWidth * cssHeight * pixelRatio * pixelRatio > maxPixels) {
          pixelRatio = Math.sqrt(maxPixels / Math.max(1, cssWidth * cssHeight))
        }
        const offscreen = document.createElement('canvas')
        offscreen.width = Math.max(1, Math.floor(cssWidth * pixelRatio))
        offscreen.height = Math.max(1, Math.floor(cssHeight * pixelRatio))
        const context = offscreen.getContext('2d')
        if (!context) return
        const renderViewport = pageProxy.getViewport({ scale: fitScale * pixelRatio })
        const task = pageProxy.render({ canvasContext: context, viewport: renderViewport })
        currentTask = task
        await task.promise
        if (cancelled) return

        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = offscreen.width
        canvas.height = offscreen.height
        canvas.style.width = `${cssWidth}px`
        canvas.style.height = `${cssHeight}px`
        const visibleContext = canvas.getContext('2d')
        if (!visibleContext) return
        visibleContext.drawImage(offscreen, 0, 0)
        offscreen.width = 0
        offscreen.height = 0
        setHasRenderedPage(true)
      } catch (error) {
        const name = (error as { name?: string } | undefined)?.name
        if (name !== 'RenderingCancelledException' && !cancelled) {
          setPageError('这一页渲染失败了，翻到下一页试试看。')
        }
      } finally {
        try {
          pageProxy?.cleanup()
        } catch {
          // Ignore cleanup errors from cancelled renders.
        }
      }
    }

    void render()

    return () => {
      cancelled = true
      try {
        currentTask?.cancel?.()
      } catch {
        // The rendering task may have finished already.
      }
    }
  }, [
    currentPage,
    pdf,
    settings.pdfFit,
    settings.pdfZoom,
    viewportSize.height,
    viewportSize.width,
  ])

  useImperativeHandle(
    handleRef,
    () => ({
      next: () => goToPage(currentPageRef.current + 1),
      prev: () => goToPage(currentPageRef.current - 1),
      goToPage,
      goToPercent: (percent: number) => {
        if (!numPagesRef.current) return
        goToPage(Math.max(1, Math.round(clamp(percent, 0, 1) * numPagesRef.current)))
      },
      openTocItem: (item: TocItem) => {
        if (item.page) goToPage(item.page)
      },
      jumpToBookmark: (bookmark: Bookmark) => {
        if (bookmark.page) goToPage(bookmark.page)
        else if (numPagesRef.current) {
          goToPage(Math.max(1, Math.round(bookmark.progress * numPagesRef.current)))
        }
      },
      search: async (query: string): Promise<SearchHit[]> => {
        const doc = pdfRef.current
        const needle = query.trim().toLocaleLowerCase()
        const token = ++searchTokenRef.current
        if (!doc || !needle) return []
        const hits: SearchHit[] = []
        for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
          if (token !== searchTokenRef.current) return []
          let text = ''
          try {
            text = await extractPdfPageText(doc, pageNumber)
          } catch {
            continue
          }
          const at = text.toLocaleLowerCase().indexOf(needle)
          if (at === -1) continue
          const start = Math.max(0, at - 34)
          const stop = Math.min(text.length, at + needle.length + 48)
          hits.push({
            id: `pdf-hit-${pageNumber}`,
            excerpt: `${start > 0 ? '…' : ''}${text.slice(start, stop)}${stop < text.length ? '…' : ''}`,
            pageLabel: `第 ${pageNumber} 页`,
            chapter: activeTocForPage(tocRef.current, pageNumber)?.label,
            data: { page: pageNumber },
          })
          if (hits.length >= 80) break
        }
        return token === searchTokenRef.current ? hits : []
      },
      jumpToSearchHit: (hit: SearchHit) => {
        const page = Number(hit.data?.page)
        if (Number.isFinite(page)) goToPage(page)
      },
    }),
    [goToPage],
  )

  return (
    <div className="reader-paper pdf-paper">
      <div ref={viewportRef} className="pdf-viewport" aria-label={`《${book.title}》PDF 页面`}>
        <div className="pdf-page-frame">
          <div className="pdf-canvas-shell">
            <canvas
              ref={canvasRef}
              className={hasRenderedPage ? 'pdf-canvas is-ready' : 'pdf-canvas'}
              aria-label={`第 ${currentPage} 页`}
            />
            {!hasRenderedPage && !pageError && (
              <div className="pdf-page-loader" role="status">
                <Loader2 size={22} className="animate-spin" />
                <span>正在排版页面…</span>
              </div>
            )}
            {pageError && <div className="pdf-page-error">{pageError}</div>}
          </div>
        </div>
      </div>
    </div>
  )
}
