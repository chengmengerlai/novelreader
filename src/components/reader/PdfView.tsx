import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type TouchEvent as ReactTouchEvent,
} from 'react'
import { Minus, Plus } from 'lucide-react'
import type { Bookmark, SearchHit, TocItem } from '../../types'
import {
  buildPdfFallbackToc,
  extractPdfPageText,
  loadPdfOutline,
  openPdf,
  pdfjsLib,
  type PDFDocumentProxy,
} from '../../lib/pdf'
import {
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  PDF_ZOOM_STEP,
} from '../../lib/theme'
import { clamp } from '../../lib/utils'
import type { ReaderViewProps } from './viewTypes'
import { LoadingSpinner } from '../ui/LoadingSpinner'

const PAGE_PADDING = 22
const PDF_SWIPE_DISTANCE = 55
const PDF_WHEEL_LOCK_MS = 450
const PDF_KEY_SCROLL_RATIO = 0.12
const PDF_KEY_SCROLL_MIN = 48
const PDF_KEY_SCROLL_MAX = 120

interface PdfTouchStart {
  x: number
  y: number
  time: number
  atTop: boolean
  atBottom: boolean
}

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
  onChangeSettings,
  onStateChange,
  handleRef,
}: ReaderViewProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textLayerRef = useRef<HTMLDivElement>(null)
  const pdfRef = useRef<PDFDocumentProxy | null>(null)
  const currentPageRef = useRef(1)
  const numPagesRef = useRef(0)
  const tocRef = useRef<TocItem[]>([])
  const searchTokenRef = useRef(0)
  const lastZoomRef = useRef(settings.pdfZoom)
  const zoomAnchorRef = useRef<{ x: number; y: number; page: number } | null>(null)
  const wheelLockRef = useRef(0)
  const touchStartRef = useRef<PdfTouchStart | null>(null)
  const pendingPageLandingRef = useRef<{ page: number; edge: 'bottom' } | null>(
    null,
  )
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
    pendingPageLandingRef.current = null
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

  // Keep the spot being read near the middle of the viewport when the zoom
  // changes. The scroll position is restored after the larger/smaller canvas
  // has actually been swapped in by the render effect below.
  useLayoutEffect(() => {
    if (lastZoomRef.current === settings.pdfZoom) return
    lastZoomRef.current = settings.pdfZoom
    const viewport = viewportRef.current
    const canvas = canvasRef.current
    if (!viewport || !canvas) return
    const viewportRect = viewport.getBoundingClientRect()
    const canvasRect = canvas.getBoundingClientRect()
    if (!canvasRect.width || !canvasRect.height) return
    zoomAnchorRef.current = {
      x: (viewportRect.left + viewport.clientWidth / 2 - canvasRect.left) / canvasRect.width,
      y: (viewportRect.top + viewport.clientHeight / 2 - canvasRect.top) / canvasRect.height,
      page: currentPageRef.current,
    }
  }, [settings.pdfZoom])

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
      // A pending edge landing belongs to the vertical arrow turn that set
      // it; any other page navigation starts from a normal position.
      pendingPageLandingRef.current = null
      if (target === currentPageRef.current) return
      currentPageRef.current = target
      setCurrentPage(target)
    },
    [],
  )

  // Up/Down scroll through a page that is taller than the viewport. Once the
  // page is at the matching scroll edge, another press turns it. A page that
  // already fits is at both edges, so the first press turns it immediately.
  const scrollVertically = useCallback(
    (direction: -1 | 1) => {
      const viewport = viewportRef.current
      if (!viewport) return
      const canScrollY = viewport.scrollHeight - viewport.clientHeight > 2
      const atTop = viewport.scrollTop <= 2
      const atBottom =
        viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2
      if (!canScrollY || (direction > 0 ? atBottom : atTop)) {
        const nextPage = currentPageRef.current + direction
        if (nextPage < 1 || nextPage > numPagesRef.current) return
        // Reset before asking React to swap pages so rapid key presses cannot
        // mistake the old page's bottom for the new page's position.
        viewport.scrollTo({ top: 0, left: 0 })
        goToPage(nextPage)
        if (direction < 0) {
          // Turning back from the top should reveal the previous page's
          // bottom edge. Apply it after that page has rendered so scrollHeight
          // describes the incoming page rather than the outgoing one.
          pendingPageLandingRef.current = { page: nextPage, edge: 'bottom' }
        }
        return
      }
      const step = Math.round(
        clamp(
          viewport.clientHeight * PDF_KEY_SCROLL_RATIO,
          PDF_KEY_SCROLL_MIN,
          PDF_KEY_SCROLL_MAX,
        ),
      )
      viewport.scrollBy({ top: direction * step, behavior: 'auto' })
    },
    [goToPage],
  )

  useEffect(() => {
    currentPageRef.current = currentPage
  }, [currentPage])

  useEffect(() => {
    viewportRef.current?.scrollTo({ top: 0, left: 0 })
    zoomAnchorRef.current = null
  }, [currentPage])

  // PDFs turn one page at a time with a vertical wheel gesture. Unlike text
  // books, a PDF can be zoomed into a taller-than-screen page: keep normal
  // scrolling until the wheel reaches the top or bottom edge, then turn.
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey) return
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? viewport.clientHeight
            : 1
      const deltaY = event.deltaY * unit
      const deltaX = event.deltaX * unit
      if (Math.abs(deltaY) < 8) return
      if (Math.abs(deltaX) > Math.abs(deltaY) * 0.8) return

      const now = performance.now()
      if (now - wheelLockRef.current < PDF_WHEEL_LOCK_MS) {
        // Consume the rest of the same wheel/trackpad gesture. Otherwise its
        // momentum would immediately scroll or turn the page that just appeared.
        event.preventDefault()
        return
      }

      const direction = deltaY > 0 ? 1 : -1
      const canScrollY = viewport.scrollHeight - viewport.clientHeight > 2
      const atTop = viewport.scrollTop <= 2
      const atBottom =
        viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2
      if (canScrollY && ((direction > 0 && !atBottom) || (direction < 0 && !atTop))) {
        return
      }

      wheelLockRef.current = now
      event.preventDefault()
      goToPage(currentPageRef.current + direction)
    }
    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', onWheel)
  }, [goToPage])

  // Render the current page to an offscreen canvas, then swap it in. That keeps
  // the previous page visible while zooming or flipping, avoiding white flashes.
  // A pdf.js text layer is rendered at the exact same viewport size so the
  // transparent text sits over the canvas and remains selectable and copyable.
  useEffect(() => {
    const doc = pdf
    if (!doc || !currentPage) return
    if (!viewportSize.width || !viewportSize.height) return
    const textHost = textLayerRef.current

    let cancelled = false
    let currentTask: { cancel?: () => void } | null = null
    let currentTextLayer: { cancel?: () => void } | null = null
    let pageProxy: Awaited<ReturnType<PDFDocumentProxy['getPage']>> | null = null

    const render = async () => {
      setPageError(null)
      if (textHost) {
        textHost.replaceChildren()
        textHost.style.visibility = 'hidden'
      }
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

        let textLayerReady = false
        let textTask: Promise<void> | null = null
        if (textHost) {
          // TextLayer consumes this CSS variable for its font size and
          // dimensions, so it must match the CSS viewport used by the canvas.
          textHost.style.setProperty('--scale-factor', String(viewport.scale))
          const textLayer = new pdfjsLib.TextLayer({
            textContentSource: pageProxy.streamTextContent(),
            container: textHost,
            viewport,
          })
          currentTextLayer = textLayer
          textTask = textLayer.render().then(
            () => {
              textLayerReady = true
            },
            (error: unknown) => {
              if (cancelled) throw error
              // A text-layer problem must not prevent the page image from
              // rendering (for example on a PDF with no extractable text).
              textHost.replaceChildren()
            },
          )
        }

        await Promise.all([task.promise, textTask ?? Promise.resolve()])
        if (cancelled) return
        currentTask = null
        currentTextLayer = null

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
        if (textHost) {
          textHost.style.visibility = textLayerReady ? 'visible' : 'hidden'
        }

        const anchor = zoomAnchorRef.current
        if (anchor) {
          const viewportElement = viewportRef.current
          if (viewportElement && anchor.page === currentPageRef.current) {
            const canvasRect = canvas.getBoundingClientRect()
            const viewportRect = viewportElement.getBoundingClientRect()
            const contentLeft = canvasRect.left - viewportRect.left + viewportElement.scrollLeft
            const contentTop = canvasRect.top - viewportRect.top + viewportElement.scrollTop
            viewportElement.scrollLeft = Math.max(
              0,
              contentLeft + anchor.x * canvasRect.width - viewportElement.clientWidth / 2,
            )
            viewportElement.scrollTop = Math.max(
              0,
              contentTop + anchor.y * canvasRect.height - viewportElement.clientHeight / 2,
            )
          }
          zoomAnchorRef.current = null
        }

        const viewportElement = viewportRef.current
        const pendingLanding = pendingPageLandingRef.current
        if (
          viewportElement &&
          pendingLanding?.page === currentPage &&
          pendingLanding.edge === 'bottom'
        ) {
          // The canvas now has the incoming page's dimensions, so scroll to
          // its real bottom. A page shorter than the viewport naturally clamps
          // to its top, which is also its bottom.
          viewportElement.scrollTo({
            top: viewportElement.scrollHeight,
            left: 0,
          })
          pendingPageLandingRef.current = null
        }
        setHasRenderedPage(true)
      } catch (error) {
        const name = (error as { name?: string } | undefined)?.name
        if (
          name !== 'RenderingCancelledException' &&
          name !== 'AbortException' &&
          !cancelled
        ) {
          setPageError('这一页渲染失败了，翻到下一页试试看。')
        }
      } finally {
        // Do not clean up a cancelled render: the next render may already be
        // using the same cached page proxy.
        if (!cancelled) {
          try {
            pageProxy?.cleanup()
          } catch {
            // Ignore cleanup errors from finished renders.
          }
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
      try {
        currentTextLayer?.cancel?.()
      } catch {
        // The text layer may have finished already.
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
      scrollVertically,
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
    [goToPage, scrollVertically],
  )

  const zoomPercent = Math.round(settings.pdfZoom * 100)
  const changeZoom = (nextZoom: number) => {
    if (!onChangeSettings) return
    onChangeSettings({
      pdfZoom: clamp(
        Math.round(nextZoom * 10) / 10,
        PDF_ZOOM_MIN,
        PDF_ZOOM_MAX,
      ),
    })
  }
  const zoomStep = (direction: -1 | 1) =>
    changeZoom(settings.pdfZoom + direction * PDF_ZOOM_STEP)

  // A vertical swipe turns the PDF page. When a zoomed page is scrollable in
  // that direction, let native scrolling move through the page instead; a
  // gesture that begins at the corresponding scroll edge turns the page.
  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      touchStartRef.current = null
      return
    }
    const viewport = event.currentTarget
    const touch = event.touches[0]
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: performance.now(),
      atTop: viewport.scrollTop <= 2,
      atBottom:
        viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2,
    }
  }

  const handleTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current
    touchStartRef.current = null
    if (!start || window.getSelection()?.toString().trim()) return
    const touch = event.changedTouches[0]
    if (!touch) return
    const deltaX = touch.clientX - start.x
    const deltaY = touch.clientY - start.y
    if (
      performance.now() - start.time > 750 ||
      Math.abs(deltaY) < PDF_SWIPE_DISTANCE ||
      Math.abs(deltaY) <= Math.abs(deltaX) * 1.45
    ) {
      return
    }
    const direction = deltaY < 0 ? 1 : -1
    if (direction > 0 ? !start.atBottom : !start.atTop) return
    goToPage(currentPageRef.current + direction)
  }

  return (
    <div className="reader-paper pdf-paper">
      <div className="pdf-zoom-bar" role="group" aria-label="PDF 按比例缩放">
        <button
          type="button"
          className="pdf-zoom-button"
          onClick={() => zoomStep(-1)}
          disabled={!onChangeSettings || settings.pdfZoom <= PDF_ZOOM_MIN}
          aria-label="缩小 PDF"
          title={`缩小 ${PDF_ZOOM_STEP * 100}%`}
        >
          <Minus size={15} strokeWidth={2} />
        </button>
        <button
          type="button"
          className="pdf-zoom-value"
          onClick={() => changeZoom(1)}
          disabled={!onChangeSettings}
          aria-label={`当前缩放 ${zoomPercent}%，点击恢复 100%`}
          title="恢复 100%"
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          className="pdf-zoom-button"
          onClick={() => zoomStep(1)}
          disabled={!onChangeSettings || settings.pdfZoom >= PDF_ZOOM_MAX}
          aria-label="放大 PDF"
          title={`放大 ${PDF_ZOOM_STEP * 100}%`}
        >
          <Plus size={15} strokeWidth={2} />
        </button>
      </div>
      <div
        ref={viewportRef}
        className="pdf-viewport"
        aria-label={`《${book.title}》PDF 页面`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          touchStartRef.current = null
        }}
      >
        <div className="pdf-page-frame">
          <div className="pdf-canvas-shell">
            <canvas
              ref={canvasRef}
              className={hasRenderedPage ? 'pdf-canvas is-ready' : 'pdf-canvas'}
              aria-label={`第 ${currentPage} 页`}
            />
            <div ref={textLayerRef} className="pdf-text-layer" />
            {!hasRenderedPage && !pageError && (
              <div className="pdf-page-loader" role="status">
                <LoadingSpinner size={22} />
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
