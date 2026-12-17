import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react'
import ePub, { EpubCFI } from 'epubjs'
import type { Bookmark, ReaderViewState, SearchHit, TocItem } from '../../types'
import { bundledFontFaceCss, fontStackFor } from '../../lib/fonts'
import { PAGE_WIDTH_PX, THEMES } from '../../lib/theme'
import { cleanInlineText, clamp } from '../../lib/utils'
import type { ReaderViewProps } from './viewTypes'

const EPUB_STYLE_ID = 'shiye-reader-style'

function buildEpubCss(settings: ReaderViewProps['settings']) {
  const palette = THEMES[settings.theme]
  const font = fontStackFor(settings.fontSource, settings.fontKey)
  const bundledFace =
    settings.fontSource === 'bundled'
      ? bundledFontFaceCss(settings.fontKey, document.baseURI)
      : ''
  return `
    ${bundledFace}
    html {
      background: ${palette.paper} !important;
      font-size: ${settings.fontSize}px !important;
    }
    body {
      background: ${palette.paper} !important;
      color: ${palette.ink} !important;
      font-family: ${font} !important;
      font-size: 1em !important;
      line-height: ${settings.lineHeight} !important;
      margin: 0 !important;
      overflow-wrap: break-word;
      -webkit-font-smoothing: antialiased;
    }
    body *:not(img):not(svg):not(image):not(video):not(canvas) {
      color: ${palette.ink} !important;
      background-color: transparent !important;
      font-family: ${font} !important;
    }
    p, li, blockquote, dd, dt, td, th {
      color: ${palette.ink} !important;
      font-size: 1em !important;
      line-height: inherit !important;
    }
    p {
      margin: 0 0 0.72em !important;
      text-align: justify;
      text-indent: 2em !important;
      orphans: 2;
      widows: 2;
    }
    h1, h2, h3, h4, h5, h6 {
      color: ${palette.ink} !important;
      font-family: ${font} !important;
      line-height: 1.4 !important;
    }
    a, a * {
      color: ${palette.accentStrong} !important;
      text-decoration-color: ${palette.accent} !important;
    }
    img, svg, image, video {
      max-width: 100% !important;
      height: auto !important;
    }
    pre, code, kbd, samp {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important;
    }
    mark {
      background-color: ${palette.accentSoft} !important;
    }
    ::selection {
      background: ${palette.selection} !important;
      color: ${palette.ink} !important;
    }
    hr, table, td, th {
      border-color: ${palette.line} !important;
    }
  `
}

function reflowKey(settings: ReaderViewProps['settings']) {
  return `${settings.fontSource}:${settings.fontKey}:${settings.fontSize}:${settings.lineHeight}`
}

function injectReaderStyle(doc: Document, css: string) {
  if (!doc) return
  let style = doc.getElementById(EPUB_STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = EPUB_STYLE_ID
    const parent = doc.head || doc.documentElement
    parent?.appendChild(style)
  }
  if (style.textContent !== css) style.textContent = css
}

function cleanHref(href: string) {
  let decoded = href
  try {
    decoded = decodeURIComponent(href)
  } catch {
    decoded = href
  }
  return decoded.split('#')[0].replace(/^\.?\//, '').trim()
}

function hrefMatches(left: string, right: string) {
  const a = cleanHref(left)
  const b = cleanHref(right)
  if (!a || !b) return false
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`)
}

function flattenToc(nodes: any[], depth = 0, accumulated: TocItem[] = []): TocItem[] {
  for (const node of nodes ?? []) {
    if (node?.href) {
      accumulated.push({
        id: `epub-toc-${accumulated.length}`,
        label: cleanInlineText(node.label) || '未命名章节',
        depth,
        href: String(node.href),
      })
    }
    if (Array.isArray(node?.subitems) && node.subitems.length) {
      flattenToc(node.subitems, depth + 1, accumulated)
    }
  }
  return accumulated
}

function isEditableElement(target: EventTarget | null) {
  if (!(target instanceof Element)) return false
  const htmlTarget = target as HTMLElement
  return (
    htmlTarget.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(htmlTarget.tagName)
  )
}

export function EpubView({
  book,
  blob,
  settings,
  onStateChange,
  handleRef,
  onShortcut,
}: ReaderViewProps) {
  const surfaceRef = useRef<HTMLDivElement>(null)
  const bookRef = useRef<any>(null)
  const renditionRef = useRef<any>(null)
  const locationsReadyRef = useRef(false)
  const lastLocationRef = useRef<any>(null)
  const tocRef = useRef<TocItem[]>([])
  const cssRef = useRef(buildEpubCss(settings))
  const currentReflowKeyRef = useRef(reflowKey(settings))
  const appliedReflowKeyRef = useRef<string | null>(null)
  const searchTokenRef = useRef(0)
  const onStateChangeRef = useRef(onStateChange)
  const onShortcutRef = useRef(onShortcut)
  onStateChangeRef.current = onStateChange
  onShortcutRef.current = onShortcut
  cssRef.current = buildEpubCss(settings)
  currentReflowKeyRef.current = reflowKey(settings)

  const emitError = useCallback(() => {
    onStateChangeRef.current({
      status: 'error',
      error: '无法打开这本 EPUB。它可能已损坏，或带有 DRM 保护。',
      currentPage: 1,
      totalPages: 0,
      percent: 0,
      toc: [],
    })
  }, [])

  const applyLocation = useCallback((location: any) => {
    if (!location?.start?.cfi) return
    lastLocationRef.current = location
    const cfi = String(location.start.cfi)
    const href = String(location.start.href ?? '')
    const toc = tocRef.current
    let activeToc: TocItem | undefined
    for (const item of toc) {
      if (item.href && hrefMatches(item.href, href)) activeToc = item
    }

    const epubBook = bookRef.current
    let percent = 0
    let currentPage = 1
    let totalPages = 0

    if (epubBook && locationsReadyRef.current) {
      totalPages = epubBook.locations.length()
      if (totalPages > 0) {
        const located = epubBook.locations.locationFromCfi(cfi)
        const pageIndex = typeof located === 'number' && located >= 0 ? located : 0
        currentPage = clamp(pageIndex + 1, 1, totalPages)
        const calculated = epubBook.locations.percentageFromCfi(cfi)
        percent =
          typeof calculated === 'number' && Number.isFinite(calculated)
            ? clamp(calculated, 0, 1)
            : clamp(currentPage / totalPages, 0, 1)
      }
    } else if (epubBook) {
      const spineLength = epubBook.spine?.spineItems?.length ?? epubBook.spine?.length ?? 1
      const spineIndex = typeof location.start.index === 'number' ? location.start.index : 0
      percent = spineLength > 1 ? clamp(spineIndex / (spineLength - 1), 0, 1) : 0
    }

    onStateChangeRef.current({
      status: 'ready',
      currentPage,
      totalPages,
      percent,
      chapter: activeToc?.label,
      toc,
      activeTocId: activeToc?.id,
      locator: cfi,
      pagesEstimated: true,
      chapterPage: location.start.displayed?.page,
      chapterPages: location.start.displayed?.total,
    })
  }, [])

  const turnPage = useCallback((direction: 1 | -1) => {
    const rendition = renditionRef.current
    if (!rendition) return
    const action = direction > 0 ? rendition.next() : rendition.prev()
    Promise.resolve(action).catch(() => undefined)
  }, [])

  const bindContent = useCallback(
    (contents: any) => {
      const doc: Document | null = contents?.document
      const win: Window | null = contents?.window ?? doc?.defaultView ?? null
      if (!doc) return
      const docWithFlag = doc as Document & { __shiyeBound?: boolean }
      if (docWithFlag.__shiyeBound) return
      docWithFlag.__shiyeBound = true

      const selectedText = () => win?.getSelection?.()?.toString().trim() ?? ''

      let touchStart: { x: number; y: number; time: number } | null = null
      let lastWheel = 0

      const onClick = (event: MouseEvent) => {
        const target = event.target as Element | null
        if (
          target?.closest?.(
            'a, button, input, textarea, select, summary, label, audio, video, [role="button"]',
          )
        ) {
          return
        }
        if (selectedText()) return
        const width = doc.documentElement?.clientWidth ?? win?.innerWidth ?? 0
        if (!width) return
        if (event.clientX < width * 0.14) turnPage(-1)
        else if (event.clientX > width * 0.86) turnPage(1)
      }

      const onKeyDown = (event: KeyboardEvent) => {
        if (event.defaultPrevented) return
        if (isEditableElement(event.target)) return
        if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
          event.preventDefault()
          turnPage(event.shiftKey && event.key === ' ' ? -1 : 1)
          return
        }
        if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
          event.preventDefault()
          turnPage(-1)
          return
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return
        if (onShortcutRef.current?.(event.key)) event.preventDefault()
      }

      const onWheel = (event: WheelEvent) => {
        if (event.ctrlKey || event.metaKey) return
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
        if (Math.abs(delta) < 8) return
        const now = performance.now()
        if (now - lastWheel < 360) return
        lastWheel = now
        event.preventDefault()
        turnPage(delta > 0 ? 1 : -1)
      }

      const onTouchStart = (event: TouchEvent) => {
        if (event.touches.length !== 1) {
          touchStart = null
          return
        }
        const touch = event.touches[0]
        touchStart = { x: touch.clientX, y: touch.clientY, time: performance.now() }
      }

      const onTouchEnd = (event: TouchEvent) => {
        const start = touchStart
        touchStart = null
        if (!start || selectedText()) return
        const touch = event.changedTouches[0]
        if (!touch) return
        const deltaX = touch.clientX - start.x
        const deltaY = touch.clientY - start.y
        if (
          Math.abs(deltaX) > 50 &&
          Math.abs(deltaX) > Math.abs(deltaY) * 1.45 &&
          performance.now() - start.time < 750
        ) {
          turnPage(deltaX < 0 ? 1 : -1)
        }
      }

      doc.addEventListener('click', onClick)
      doc.addEventListener('keydown', onKeyDown)
      doc.addEventListener('wheel', onWheel, { passive: false })
      doc.addEventListener('touchstart', onTouchStart, { passive: true })
      doc.addEventListener('touchend', onTouchEnd, { passive: true })
    },
    [turnPage],
  )

  // Open (or re-open) the book. Settings are intentionally read from refs so
  // that changing the theme never re-parses the book.
  useEffect(() => {
    let cancelled = false
    const surface = surfaceRef.current
    if (!surface) return

    let epubBook: any = null
    let rendition: any = null
    let resizeObserver: ResizeObserver | null = null
    let resizeRaf: number | null = null
    // epub.js 0.3.93 registers a legacy `unload` listener when its view
    // manager renders. Chrome 146+ blocks that listener and prints a
    // Permissions-Policy violation. We clean up with pagehide/effects, so
    // ignore `unload` registrations for the lifetime of this reader view.
    const originalAddEventListener = window.addEventListener
    window.addEventListener = function (
      this: Window,
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) {
      if (type === 'unload') return
      return originalAddEventListener.call(this, type, listener, options)
    } as typeof window.addEventListener

    locationsReadyRef.current = false
    lastLocationRef.current = null
    tocRef.current = []
    appliedReflowKeyRef.current = null
    searchTokenRef.current += 1
    onStateChangeRef.current({
      status: 'loading',
      currentPage: 1,
      totalPages: 0,
      percent: 0,
      toc: [],
    })

    const open = async () => {
      try {
        const buffer = await blob.arrayBuffer()
        if (cancelled) return
        epubBook = ePub(buffer)
        bookRef.current = epubBook
        await epubBook.ready
        if (cancelled) return

        let navigation: any = null
        try {
          navigation = await epubBook.loaded.navigation
        } catch {
          navigation = null
        }
        if (cancelled) return

        let toc = flattenToc(navigation?.toc ?? [])
        if (!toc.length) {
          const sections: any[] = []
          epubBook.spine.each((section: any) => sections.push(section))
          toc = sections
            .filter((section) => section?.href)
            .map((section, index) => ({
              id: `epub-spine-${index}`,
              label: `第 ${index + 1} 节`,
              depth: 0,
              href: String(section.href),
            }))
        }
        tocRef.current = toc

        rendition = epubBook.renderTo(surface, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: 'none',
          manager: 'default',
        })
        renditionRef.current = rendition
        rendition.hooks.content.register((contents: any) => {
          injectReaderStyle(contents.document, cssRef.current)
          bindContent(contents)
        })
        rendition.on('relocated', (location: any) => applyLocation(location))
        appliedReflowKeyRef.current = currentReflowKeyRef.current

        let displayed = false
        if (book.locator) {
          try {
            await rendition.display(book.locator)
            displayed = true
          } catch {
            displayed = false
          }
        }
        if (!displayed) {
          await rendition.display()
        }
        if (cancelled) return

        try {
          const current = rendition.currentLocation?.()
          if (current?.start?.cfi) applyLocation(current)
        } catch {
          // The relocated event normally handles this; this is only a fallback.
        }

        appliedReflowKeyRef.current = currentReflowKeyRef.current

        resizeObserver = new ResizeObserver(() => {
          if (cancelled) return
          if (resizeRaf) cancelAnimationFrame(resizeRaf)
          resizeRaf = requestAnimationFrame(() => {
            resizeRaf = null
            const width = surface.clientWidth
            const height = surface.clientHeight
            if (!width || !height) return
            try {
              rendition.resize(width, height)
            } catch {
              // Some fixed-layout books do not support resizing.
            }
          })
        })
        resizeObserver.observe(surface)

        Promise.resolve(epubBook.locations.generate(1600))
          .then(() => {
            if (cancelled) return
            locationsReadyRef.current = true
            if (lastLocationRef.current) applyLocation(lastLocationRef.current)
          })
          .catch(() => undefined)
      } catch {
        if (!cancelled) emitError()
      }
    }

    void open()

    return () => {
      cancelled = true
      searchTokenRef.current += 1
      if (resizeRaf) cancelAnimationFrame(resizeRaf)
      resizeObserver?.disconnect()
      const currentRendition = rendition
      const currentBook = epubBook
      renditionRef.current = null
      bookRef.current = null
      locationsReadyRef.current = false
      try {
        if (currentRendition) currentRendition.destroy()
      } catch {
        // Already destroyed.
      }
      try {
        if (currentBook) Promise.resolve(currentBook.destroy()).catch(() => undefined)
      } catch {
        // Already destroyed.
      }
      window.addEventListener = originalAddEventListener
    }
  }, [applyLocation, bindContent, blob, book.id, emitError])

  // Update CSS immediately. When font metrics change, force epub.js to rebuild
  // its views through a one-pixel resize and then restore the real size. This
  // is more reliable than mutating individual view widths and keeps epub.js's
  // own page queue in sync. Theme-only changes do not need to re-paginate.
  useEffect(() => {
    cssRef.current = buildEpubCss(settings)
    const rendition = renditionRef.current
    if (!rendition) return
    try {
      rendition.getContents().forEach((content: any) => {
        injectReaderStyle(content.document, cssRef.current)
      })
    } catch {
      // Contents may be between renders.
    }

    const nextKey = reflowKey(settings)
    const previousKey = appliedReflowKeyRef.current
    if (previousKey && previousKey !== nextKey) {
      appliedReflowKeyRef.current = nextKey
      const surface = surfaceRef.current
      const width = surface?.clientWidth ?? 0
      const height = surface?.clientHeight ?? 0
      if (width && height) {
        try {
          rendition.resize(width + 1, height)
          window.requestAnimationFrame(() => {
            if (renditionRef.current !== rendition) return
            try {
              rendition.resize(width, height)
            } catch {
              // The reader may have been closed while the frame was pending.
            }
          })
        } catch {
          // Fall back to the next natural resize.
        }
      }
    }
  }, [settings])

  useImperativeHandle(
    handleRef,
    () => ({
      next: () => turnPage(1),
      prev: () => turnPage(-1),
      goToPage: (page: number) => {
        const epubBook = bookRef.current
        const rendition = renditionRef.current
        if (!epubBook || !rendition || !locationsReadyRef.current) return
        const total = epubBook.locations.length()
        if (!total) return
        const target = clamp(Math.round(page), 1, total)
        const cfi = epubBook.locations.cfiFromLocation(target - 1)
        if (cfi) Promise.resolve(rendition.display(cfi)).catch(() => undefined)
      },
      goToPercent: (percent: number) => {
        const epubBook = bookRef.current
        const rendition = renditionRef.current
        if (!epubBook || !rendition) return
        if (locationsReadyRef.current) {
          const cfi = epubBook.locations.cfiFromPercentage(clamp(percent, 0, 1))
          if (cfi) {
            Promise.resolve(rendition.display(cfi)).catch(() => undefined)
            return
          }
        }
        if (book.locator) {
          Promise.resolve(rendition.display(book.locator)).catch(() => undefined)
        }
      },
      openTocItem: (item: TocItem) => {
        const rendition = renditionRef.current
        if (!rendition || !item.href) return
        Promise.resolve(rendition.display(item.href)).catch(() => undefined)
      },
      jumpToBookmark: (bookmark: Bookmark) => {
        const rendition = renditionRef.current
        if (!rendition) return
        if (bookmark.locator) {
          Promise.resolve(rendition.display(bookmark.locator)).catch(() => undefined)
          return
        }
        const epubBook = bookRef.current
        if (epubBook && locationsReadyRef.current) {
          const cfi = epubBook.locations.cfiFromPercentage(clamp(bookmark.progress, 0, 1))
          if (cfi) Promise.resolve(rendition.display(cfi)).catch(() => undefined)
        }
      },
      search: async (query: string): Promise<SearchHit[]> => {
        const epubBook = bookRef.current
        const needle = query.trim().toLocaleLowerCase()
        const token = ++searchTokenRef.current
        if (!epubBook || !needle) return []

        const sections: any[] = []
        epubBook.spine.each((section: any) => {
          if (section?.href) sections.push(section)
        })
        const hits: SearchHit[] = []
        const labelForHref = (href: string) => {
          let label = ''
          for (const item of tocRef.current) {
            if (item.href && hrefMatches(item.href, href)) label = item.label
          }
          return label
        }

        for (const section of sections) {
          if (token !== searchTokenRef.current) return []
          let doc: Document | null = null
          try {
            doc = await epubBook.load(section.href)
          } catch {
            doc = null
          }
          if (!doc) continue
          if (token !== searchTokenRef.current) return []
          const root = doc.documentElement
          if (!root) continue
          let walker: TreeWalker
          try {
            walker = doc.createTreeWalker(root, 4)
          } catch {
            continue
          }
          let node = walker.nextNode()
          while (node) {
            if (token !== searchTokenRef.current) return []
            const parent = node.parentElement
            if (parent && /^(script|style|noscript)$/i.test(parent.tagName)) {
              node = walker.nextNode()
              continue
            }
            const text = node.textContent ?? ''
            const lowered = text.toLocaleLowerCase()
            let from = 0
            while (lowered.length) {
              const at = lowered.indexOf(needle, from)
              if (at === -1) break
              const end = at + needle.length
              let cfi = ''
              try {
                const range = doc.createRange()
                range.setStart(node, at)
                range.setEnd(node, end)
                cfi = new EpubCFI(range, section.cfiBase).toString()
              } catch {
                cfi = ''
              }
              if (cfi) {
                const start = Math.max(0, at - 34)
                const stop = Math.min(text.length, end + 44)
                const excerpt = `${start > 0 ? '…' : ''}${text
                  .slice(start, stop)
                  .replace(/\s+/g, ' ')}${stop < text.length ? '…' : ''}`
                hits.push({
                  id: `epub-hit-${hits.length}`,
                  excerpt,
                  chapter: labelForHref(String(section.href)) || undefined,
                  locator: cfi,
                })
                if (hits.length >= 80) return hits
              }
              from = at + Math.max(1, needle.length)
            }
            node = walker.nextNode()
          }
        }
        return token === searchTokenRef.current ? hits : []
      },
      jumpToSearchHit: (hit: SearchHit) => {
        const rendition = renditionRef.current
        if (!rendition || !hit.locator) return
        Promise.resolve(rendition.display(hit.locator)).catch(() => undefined)
      },
    }),
    [applyLocation, book.locator, emitError, turnPage],
  )

  return (
    <div
      className="reader-paper epub-paper"
      style={{ maxWidth: PAGE_WIDTH_PX[settings.pageWidth] }}
    >
      <div ref={surfaceRef} className="epub-surface" />
    </div>
  )
}
