import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type TouchEvent as ReactTouchEvent,
} from 'react'
import type { Bookmark, ReaderViewState, SearchHit, TocItem } from '../../types'
import type { ParsedTxtBook } from '../../lib/txt'
import { readTxtFile, searchTxtChapters } from '../../lib/txt'
import { fontStackFor } from '../../lib/fonts'
import { PAGE_WIDTH_PX } from '../../lib/theme'
import { clamp } from '../../lib/utils'
import { waitForLoadingSpinnerPaint } from '../ui/LoadingSpinner'
import type { ReaderViewProps } from './viewTypes'

function activeChapterFromPages(chapterPages: number[], currentPage: number) {
  let active = 0
  for (let index = 0; index < chapterPages.length; index += 1) {
    if (chapterPages[index] <= currentPage) active = index
    else break
  }
  return active
}

export function TxtView({ book, blob, settings, onStateChange, handleRef }: ReaderViewProps) {
  const [parsed, setParsed] = useState<ParsedTxtBook | null>(null)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })

  const scrollRef = useRef<HTMLDivElement>(null)
  const totalRef = useRef(0)
  const currentRef = useRef(1)
  const progressRef = useRef(book.progress)
  const chapterPagesRef = useRef<number[]>([])
  const tocRef = useRef<TocItem[]>([])
  const parsedRef = useRef<ParsedTxtBook | null>(null)
  const initializedRef = useRef(false)
  const animationRef = useRef<number | null>(null)
  const tocRafRef = useRef<number | null>(null)
  const wheelLockRef = useRef(0)
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null)
  const onStateChangeRef = useRef(onStateChange)
  onStateChangeRef.current = onStateChange
  parsedRef.current = parsed

  const emitState = useCallback((current: number, total: number) => {
    const chapters = parsedRef.current?.chapters ?? []
    const chapterPages = chapterPagesRef.current
    const active = activeChapterFromPages(chapterPages, current)
    const safeActive = chapters.length ? Math.min(active, chapters.length - 1) : 0
    onStateChangeRef.current({
      status: 'ready',
      currentPage: current,
      totalPages: total,
      percent: total > 0 ? current / total : 0,
      chapter: chapters[safeActive]?.title,
      toc: tocRef.current,
      activeTocId: chapters.length ? `txt-ch-${safeActive}` : undefined,
      pagesEstimated: false,
    })
  }, [])

  const refreshToc = useCallback((total: number) => {
    const scroll = scrollRef.current
    const chapters = parsedRef.current?.chapters ?? []
    if (!scroll) return
    const scrollRect = scroll.getBoundingClientRect()
    const width = scrollRect.width
    if (!width) return
    const headings = Array.from(scroll.querySelectorAll<HTMLElement>('.txt-chapter-title'))
    const pages = chapters.map((_, index) => {
      const heading = headings[index]
      if (!heading) return 1
      const rect = heading.getBoundingClientRect()
      const absoluteLeft = rect.left - scrollRect.left + scroll.scrollLeft
      return clamp(Math.floor(absoluteLeft / width + 0.01) + 1, 1, total)
    })
    chapterPagesRef.current = pages
    tocRef.current = chapters.map((chapter, index) => ({
      id: `txt-ch-${index}`,
      label: chapter.title,
      depth: 0,
      page: pages[index],
      chapterIndex: index,
    }))
    emitState(currentRef.current, totalRef.current)
  }, [emitState])

  const goToPage = useCallback((requestedPage: number, smooth = true) => {
    const scroll = scrollRef.current
    if (!scroll) return
    const width = scroll.getBoundingClientRect().width
    const total = totalRef.current
    if (!width || total < 1) return
    const target = clamp(Math.round(requestedPage), 1, total)
    const maxLeft = Math.max(0, scroll.scrollWidth - width)
    const targetLeft = Math.min((target - 1) * width, maxLeft)
    currentRef.current = target
    progressRef.current = target / total

    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current)
      animationRef.current = null
    }

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!smooth || reduceMotion) {
      scroll.scrollLeft = targetLeft
    } else {
      const from = scroll.scrollLeft
      const distance = targetLeft - from
      const startedAt = performance.now()
      const duration = 190
      const step = (now: number) => {
        const progress = Math.min(1, (now - startedAt) / duration)
        const eased = 1 - Math.pow(1 - progress, 3)
        scroll.scrollLeft = from + distance * eased
        if (progress < 1) animationRef.current = requestAnimationFrame(step)
        else animationRef.current = null
      }
      animationRef.current = requestAnimationFrame(step)
    }

    emitState(target, total)
  }, [emitState])

  // Parse the text whenever a new file is opened.
  useEffect(() => {
    let cancelled = false
    initializedRef.current = false
    parsedRef.current = null
    setParsed(null)
    chapterPagesRef.current = []
    tocRef.current = []
    totalRef.current = 0
    currentRef.current = 1
    progressRef.current = book.progress
    onStateChangeRef.current({
      status: 'loading',
      currentPage: 1,
      totalPages: 0,
      percent: 0,
      toc: [],
    })

    readTxtFile(blob, book.fileName)
      .then(async (result) => {
        await waitForLoadingSpinnerPaint()
        if (!cancelled) setParsed(result)
      })
      .catch(() => {
        if (cancelled) return
        onStateChangeRef.current({
          status: 'error',
          error: '无法读取这个文本文件。请确认它是 UTF-8、GBK 或 UTF-16 编码。',
          currentPage: 1,
          totalPages: 0,
          percent: 0,
          toc: [],
        })
      })

    return () => {
      cancelled = true
    }
  }, [blob, book.fileName])

  // Observe the reading area so reflow can preserve the reading percentage.
  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    const update = () => {
      // Measure the layout box instead of `clientWidth`: the reading area can
      // sit at a fractional width (for example 635.125px), while clientWidth
      // rounds to an integer. Pagination must use the same fractional width
      // for the column width and the page step, otherwise every page turn
      // accumulates a small offset and neighboring columns become visible.
      const rect = scroll.getBoundingClientRect()
      const width = rect.width
      const height = rect.height
      setViewport((current) =>
        Math.abs(current.width - width) < 0.01 && Math.abs(current.height - height) < 0.01
          ? current
          : { width, height },
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(scroll)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  // Re-paginate when the viewport, font or page width changes.
  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (!scroll || !parsed) return
    const width = scroll.getBoundingClientRect().width
    const height = scroll.getBoundingClientRect().height
    if (!width || !height) return
    if (Math.abs(width - viewport.width) > 0.01) return

    const total = Math.max(1, Math.ceil(scroll.scrollWidth / width - 0.02))
    totalRef.current = total

    let target: number
    if (!initializedRef.current) {
      target = clamp(Math.round(book.progress * total), 1, total)
      initializedRef.current = true
    } else {
      target = clamp(Math.round(progressRef.current * total), 1, total)
    }

    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current)
      animationRef.current = null
    }
    const maxLeft = Math.max(0, scroll.scrollWidth - width)
    scroll.scrollLeft = Math.min((target - 1) * width, maxLeft)
    currentRef.current = target
    progressRef.current = target / total
    emitState(target, total)

    if (tocRafRef.current) cancelAnimationFrame(tocRafRef.current)
    tocRafRef.current = requestAnimationFrame(() => {
      tocRafRef.current = null
      refreshToc(total)
    })
  }, [
    parsed,
    viewport.width,
    viewport.height,
    settings.fontSource,
    settings.fontKey,
    settings.fontSize,
    settings.lineHeight,
    settings.pageWidth,
    emitState,
    refreshToc,
  ])

  useEffect(() => {
    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current)
      if (tocRafRef.current) cancelAnimationFrame(tocRafRef.current)
    }
  }, [])

  // Mouse wheel flips pages instead of scrolling the page sideways.
  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      if (Math.abs(delta) < 8) return
      const now = performance.now()
      if (now - wheelLockRef.current < 360) return
      wheelLockRef.current = now
      event.preventDefault()
      goToPage(currentRef.current + (delta > 0 ? 1 : -1))
    }
    scroll.addEventListener('wheel', onWheel, { passive: false })
    return () => scroll.removeEventListener('wheel', onWheel)
  }, [goToPage])

  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      touchStartRef.current = null
      return
    }
    const touch = event.touches[0]
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, time: performance.now() }
  }

  const handleTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current
    touchStartRef.current = null
    if (!start || window.getSelection()?.toString()) return
    const touch = event.changedTouches[0]
    const deltaX = touch.clientX - start.x
    const deltaY = touch.clientY - start.y
    if (
      Math.abs(deltaX) > 55 &&
      Math.abs(deltaX) > Math.abs(deltaY) * 1.45 &&
      performance.now() - start.time < 750
    ) {
      goToPage(currentRef.current + (deltaX < 0 ? 1 : -1))
    }
  }

  useImperativeHandle(
    handleRef,
    () => ({
      next: () => goToPage(currentRef.current + 1),
      prev: () => goToPage(currentRef.current - 1),
      goToPage: (page: number) => goToPage(page),
      goToPercent: (percent: number) => {
        if (!totalRef.current) return
        goToPage(Math.max(1, Math.round(percent * totalRef.current)))
      },
      openTocItem: (item: TocItem) => {
        if (item.chapterIndex == null) return
        goToPage(chapterPagesRef.current[item.chapterIndex] ?? 1)
      },
      jumpToBookmark: (bookmark: Bookmark) => {
        if (!totalRef.current) return
        goToPage(Math.max(1, Math.round(bookmark.progress * totalRef.current)))
      },
      search: async (query: string): Promise<SearchHit[]> => {
        const chapters = parsedRef.current?.chapters ?? []
        return searchTxtChapters(chapters, query).map((hit, index) => ({
          id: `txt-hit-${index}-${hit.chapterIndex}-${hit.paragraphIndex}`,
          excerpt: hit.excerpt,
          chapter: hit.chapterTitle,
          data: { chapterIndex: hit.chapterIndex, paragraphIndex: hit.paragraphIndex },
        }))
      },
      jumpToSearchHit: (hit: SearchHit) => {
        const scroll = scrollRef.current
        if (!scroll || !totalRef.current) return
        const chapterIndex = Number(hit.data?.chapterIndex)
        const paragraphIndex = Number(hit.data?.paragraphIndex)
        const width = scroll.getBoundingClientRect().width
        if (!width || !Number.isFinite(chapterIndex) || !Number.isFinite(paragraphIndex)) return
        const target = scroll.querySelector<HTMLElement>(
          `[data-pid="${chapterIndex}:${paragraphIndex}"]`,
        )
        if (!target) {
          goToPage(chapterPagesRef.current[chapterIndex] ?? 1)
          return
        }
        const scrollRect = scroll.getBoundingClientRect()
        const rect = target.getBoundingClientRect()
        const absoluteLeft = rect.left - scrollRect.left + scroll.scrollLeft
        const page = clamp(
          Math.floor(absoluteLeft / width + 0.01) + 1,
          1,
          totalRef.current,
        )
        goToPage(page)
        target.classList.add('txt-hit')
        window.setTimeout(() => target.classList.remove('txt-hit'), 2800)
      },
    }),
    [goToPage],
  )

  return (
    <div
      className="reader-paper txt-paper"
      style={{ maxWidth: PAGE_WIDTH_PX[settings.pageWidth] }}
    >
      <div
        ref={scrollRef}
        className="txt-scroll"
        aria-label="小说正文"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="txt-flow"
          style={{
            columnWidth: viewport.width ? `${viewport.width}px` : undefined,
            fontFamily: fontStackFor(settings.fontSource, settings.fontKey),
            fontSize: `${settings.fontSize}px`,
            lineHeight: settings.lineHeight,
          }}
        >
          {parsed?.chapters.map((chapter, chapterIndex) => (
            <section
              className="txt-chapter"
              key={`${chapterIndex}-${chapter.title}`}
              data-chapter-index={chapterIndex}
            >
              <h2 className="txt-chapter-title">{chapter.title}</h2>
              {chapter.paragraphs.map((paragraph, paragraphIndex) => (
                <p key={paragraphIndex} data-pid={`${chapterIndex}:${paragraphIndex}`}>
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
