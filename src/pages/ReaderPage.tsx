import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileWarning,
  RotateCw,
} from 'lucide-react'
import type {
  Bookmark,
  BookMeta,
  BookViewHandle,
  ReaderViewState,
  SearchHit,
  TocItem,
} from '../types'
import { addReadingSeconds, db } from '../lib/db'
import { useReaderSettings } from '../hooks/useReaderSettings'
import { readerCssVars } from '../lib/theme'
import {
  exitDocumentFullscreen,
  getFullscreenElement,
  isFullscreenSupported,
  requestDocumentFullscreen,
} from '../lib/fullscreen'
import {
  clamp,
  formatBytes,
  formatPercent,
  isEditableTarget,
  uid,
} from '../lib/utils'
import { ReaderHeader } from '../components/reader/ReaderHeader'
import { ReaderDock } from '../components/reader/ReaderDock'
import {
  ReaderSidePanel,
  type SidePanelTab,
} from '../components/reader/ReaderSidePanel'
import { SettingsPanel } from '../components/reader/SettingsPanel'
import { PagePickerModal } from '../components/reader/PagePickerModal'
import { TxtView } from '../components/reader/TxtView'
import { EpubView } from '../components/reader/EpubView'
import { PdfView } from '../components/reader/PdfView'
import { LoadingSpinner } from '../components/ui/LoadingSpinner'
import { useToast } from '../components/ui/Toast'

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; book: BookMeta; blob: Blob }
  | { status: 'missing' }
  | { status: 'file-missing' }
  | { status: 'error'; message: string }

function initialViewState(): ReaderViewState {
  return {
    status: 'loading',
    currentPage: 1,
    totalPages: 0,
    percent: 0,
    toc: [],
  }
}

export function ReaderPage() {
  const { id } = useParams<{ id: string }>()
  if (!id) return <Navigate to="/" replace />
  return <ReaderScreen key={id} bookId={id} />
}

function ReaderScreen({ bookId }: { bookId: string }) {
  const navigate = useNavigate()
  const toast = useToast()
  const { settings, updateSettings, resetSettings } = useReaderSettings()
  const handleRef = useRef<BookViewHandle | null>(null)

  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' })
  const [viewState, setViewState] = useState<ReaderViewState>(initialViewState)
  const [panelTab, setPanelTab] = useState<SidePanelTab | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [pagePickerOpen, setPagePickerOpen] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [viewRetry, setViewRetry] = useState(0)

  const book = loadState.status === 'ready' ? loadState.book : undefined
  const blob = loadState.status === 'ready' ? loadState.blob : undefined
  const pdfUsesVerticalKeys = book?.format === 'pdf'

  const bookmarksQuery = useLiveQuery(
    () => db.bookmarks.where('bookId').equals(bookId).toArray(),
    [bookId],
  )
  const bookmarks = useMemo(
    () => [...(bookmarksQuery ?? [])].sort((left, right) => right.createdAt - left.createdAt),
    [bookmarksQuery],
  )

  const handleViewStateChange = useCallback((next: ReaderViewState) => {
    setViewState(next)
  }, [])

  // Load the metadata and original file once for this book.
  useEffect(() => {
    let cancelled = false
    setLoadState({ status: 'loading' })
    setViewState(initialViewState())
    setPanelTab(null)
    setSettingsOpen(false)
    setPagePickerOpen(false)

    Promise.all([db.books.get(bookId), db.files.get(bookId)])
      .then(([bookRecord, fileRecord]) => {
        if (cancelled) return
        if (!bookRecord) {
          setLoadState({ status: 'missing' })
        } else if (!fileRecord?.blob) {
          setLoadState({ status: 'file-missing' })
        } else {
          setLoadState({ status: 'ready', book: bookRecord, blob: fileRecord.blob })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadState({
            status: 'error',
            message: '读取本地书籍数据失败了。请刷新页面，或重新导入这本书。',
          })
        }
      })

    return () => {
      cancelled = true
    }
  }, [bookId, reloadKey])

  // Keep progress, position and completion in IndexedDB.
  useEffect(() => {
    if (!book || viewState.status !== 'ready') return
    const progress = clamp(viewState.percent, 0, 1)
    if (!Number.isFinite(progress)) return
    const patch: Partial<BookMeta> = {
      progress,
      lastReadAt: Date.now(),
      currentChapter: viewState.chapter,
      finished: progress >= 0.995,
    }
    if (book.format === 'epub') {
      if (viewState.locator) patch.locator = viewState.locator
    } else {
      patch.page = viewState.currentPage
      if (viewState.totalPages > 0) patch.totalPages = viewState.totalPages
    }
    void db.books.update(book.id, patch).catch(() => undefined)
  }, [
    book,
    viewState.chapter,
    viewState.currentPage,
    viewState.locator,
    viewState.percent,
    viewState.status,
    viewState.totalPages,
  ])

  // Count reading time only while the tab is visible.
  useEffect(() => {
    if (!book || viewState.status !== 'ready') return
    let last = performance.now()
    const flush = () => {
      const now = performance.now()
      const elapsed = Math.min(30, Math.max(0, (now - last) / 1000))
      last = now
      if (elapsed > 0.5 && document.visibilityState === 'visible') {
        void addReadingSeconds(book.id, elapsed)
      }
    }
    const interval = window.setInterval(flush, 20_000)
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
      else last = performance.now()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      flush()
    }
  }, [book, viewState.status])

  useEffect(() => {
    const onChange = () => setFullscreen(getFullscreenElement() !== null)
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    onChange()
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
    }
  }, [])

  useEffect(() => {
    if (!book) return
    const previousTitle = document.title
    document.title = `${book.title} · 拾页`
    return () => {
      document.title = previousTitle
    }
  }, [book])

  const currentBookmark = useMemo(() => {
    if (!book || viewState.status !== 'ready') return undefined
    return bookmarks.find((bookmark) => {
      if (book.format === 'epub') {
        return Boolean(viewState.locator && bookmark.locator === viewState.locator)
      }
      if (book.format === 'pdf') {
        return bookmark.page != null && bookmark.page === viewState.currentPage
      }
      return Math.abs(bookmark.progress - viewState.percent) < 0.0002
    })
  }, [
    book,
    bookmarks,
    viewState.currentPage,
    viewState.locator,
    viewState.percent,
    viewState.status,
  ])

  const buildBookmark = useCallback((): Bookmark | null => {
    if (!book || viewState.status !== 'ready') return null
    const chapter = viewState.chapter?.trim() || undefined
    const hasPages = viewState.totalPages > 0
    const fallbackLabel = hasPages
      ? `第 ${viewState.currentPage} 页`
      : `进度 ${formatPercent(viewState.percent)}`
    const pageLabel =
      book.format === 'epub'
        ? hasPages
          ? `约第 ${viewState.currentPage} / ${viewState.totalPages} 页`
          : `进度 ${formatPercent(viewState.percent)}`
        : `第 ${viewState.currentPage} 页`
    return {
      id: uid('bookmark_'),
      bookId: book.id,
      createdAt: Date.now(),
      label: chapter || fallbackLabel,
      pageLabel,
      chapter,
      progress: clamp(viewState.percent, 0, 1),
      locator: book.format === 'epub' ? viewState.locator : undefined,
      page: book.format !== 'epub' ? viewState.currentPage : undefined,
    }
  }, [
    book,
    viewState.chapter,
    viewState.currentPage,
    viewState.locator,
    viewState.percent,
    viewState.status,
    viewState.totalPages,
  ])

  const toggleBookmark = useCallback(async () => {
    if (!book || viewState.status !== 'ready') return
    try {
      if (currentBookmark) {
        await db.bookmarks.delete(currentBookmark.id)
        toast('已移除当前页书签', 'info')
        return
      }
      const draft = buildBookmark()
      if (!draft) return
      await db.bookmarks.add(draft)
      toast('已添加当前页书签')
    } catch {
      toast('书签操作失败，请检查浏览器存储空间后再试。', 'error')
    }
  }, [book, buildBookmark, currentBookmark, toast, viewState.status])

  const deleteBookmark = useCallback(
    async (id: string) => {
      try {
        await db.bookmarks.delete(id)
        toast('书签已删除', 'info')
      } catch {
        toast('删除书签失败，请稍后再试。', 'error')
      }
    },
    [toast],
  )

  const goBack = useCallback(() => {
    navigate('/')
  }, [navigate])

  const openPanel = useCallback((tab: 'toc' | 'search') => {
    setSettingsOpen(false)
    setPanelTab((current) => (current === tab ? null : tab))
  }, [])

  const openSettings = useCallback(() => {
    setPanelTab(null)
    setSettingsOpen((current) => !current)
  }, [])

  const openPagePicker = useCallback(() => {
    if (viewState.status !== 'ready') return
    setPanelTab(null)
    setSettingsOpen(false)
    setPagePickerOpen(true)
  }, [viewState.status])

  const toggleFullscreen = useCallback(async () => {
    const isTouch = window.matchMedia('(pointer: coarse)').matches
    if (!isFullscreenSupported()) {
      toast(
        isTouch
          ? '当前浏览器不支持网页全屏，可以试试横屏阅读。'
          : '当前浏览器不支持全屏，可以试试 F11。',
        'info',
      )
      return
    }
    try {
      if (getFullscreenElement()) {
        await exitDocumentFullscreen()
      } else {
        await requestDocumentFullscreen()
      }
    } catch {
      toast(
        isTouch
          ? '暂时无法切换全屏，可以试试横屏阅读。'
          : '暂时无法切换全屏，请再试一次或按 F11。',
        'info',
      )
    }
  }, [toast])

  const closePanelOnMobile = useCallback(() => {
    if (window.matchMedia('(max-width: 900px)').matches) setPanelTab(null)
  }, [])

  const handleTocSelect = useCallback(
    (item: TocItem) => {
      handleRef.current?.openTocItem(item)
      closePanelOnMobile()
    },
    [closePanelOnMobile],
  )

  const handleBookmarkSelect = useCallback(
    (bookmark: Bookmark) => {
      handleRef.current?.jumpToBookmark(bookmark)
      closePanelOnMobile()
    },
    [closePanelOnMobile],
  )

  const handleSearch = useCallback(async (query: string) => {
    if (!handleRef.current) return []
    return handleRef.current.search(query)
  }, [])

  const handleSearchSelect = useCallback(
    (hit: SearchHit) => {
      handleRef.current?.jumpToSearchHit(hit)
      closePanelOnMobile()
    },
    [closePanelOnMobile],
  )

  const handleJumpPage = useCallback((page: number) => {
    handleRef.current?.goToPage(page)
    setPagePickerOpen(false)
  }, [])

  const handleJumpPercent = useCallback((percent: number) => {
    handleRef.current?.goToPercent(percent)
    setPagePickerOpen(false)
  }, [])

  const retryView = useCallback(() => {
    setViewRetry((value) => value + 1)
    setViewState(initialViewState())
    setPagePickerOpen(false)
    setPanelTab(null)
  }, [])

  const retryLoad = useCallback(() => {
    setReloadKey((value) => value + 1)
  }, [])

  const handleReaderKey = useCallback(
    (key: string) => {
      if (key === 'Escape') return false
      if (key === 't' || key === 'T') {
        openPanel('toc')
        return true
      }
      if (key === '/') {
        openPanel('search')
        return true
      }
      const lower = key.toLowerCase()
      if (lower === 'b') {
        void toggleBookmark()
        return true
      }
      if (lower === 'f') {
        void toggleFullscreen()
        return true
      }
      return false
    },
    [openPanel, toggleBookmark, toggleFullscreen],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return

      if (event.key === 'Escape') {
        if (panelTab) {
          event.preventDefault()
          setPanelTab(null)
          return
        }
        if (settingsOpen) {
          event.preventDefault()
          setSettingsOpen(false)
          return
        }
        return
      }

      if (pagePickerOpen) return
      if (panelTab || settingsOpen) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (isEditableTarget(event.target)) return

      const target = event.target instanceof HTMLElement ? event.target : null
      if (
        event.key === ' ' &&
        target?.closest('button, a, summary, [role="button"]')
      ) {
        return
      }

      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault()
        handleRef.current?.next()
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault()
        handleRef.current?.prev()
        return
      }
      if (pdfUsesVerticalKeys && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        if (event.key === 'ArrowDown') handleRef.current?.next()
        else handleRef.current?.prev()
        return
      }
      if (event.key === ' ') {
        event.preventDefault()
        if (event.shiftKey) handleRef.current?.prev()
        else handleRef.current?.next()
        return
      }
      if (handleReaderKey(event.key)) event.preventDefault()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleReaderKey, pagePickerOpen, panelTab, pdfUsesVerticalKeys, settingsOpen])

  const rootStyle = readerCssVars(settings.theme)

  if (loadState.status === 'loading') {
    return (
      <div className="reader-root reader-empty-root" data-theme={settings.theme} style={rootStyle}>
        <div className="reader-empty-card">
          <span className="reader-status-icon">
            <LoadingSpinner size={26} />
          </span>
          <h1>正在从书架上取书</h1>
          <p>书页、书签和上次读到的位置马上就好。</p>
        </div>
      </div>
    )
  }

  if (loadState.status === 'missing') {
    return (
      <div className="reader-root reader-empty-root" data-theme={settings.theme} style={rootStyle}>
        <div className="reader-empty-card">
          <span className="reader-empty-icon">
            <BookOpen size={28} strokeWidth={1.5} />
          </span>
          <h1>这本书不在书架上</h1>
          <p>它可能已经被移除，或者这条链接来自另一台设备。书架上的书只属于这台浏览器。</p>
          <Link to="/" className="btn btn-primary">
            回到书架
          </Link>
        </div>
      </div>
    )
  }

  if (loadState.status === 'file-missing') {
    return (
      <div className="reader-root reader-empty-root" data-theme={settings.theme} style={rootStyle}>
        <div className="reader-empty-card">
          <span className="reader-empty-icon">
            <FileWarning size={28} strokeWidth={1.5} />
          </span>
          <h1>原文件不在这台设备上</h1>
          <p>书架里还留着它的名字，但文件内容已经丢失。删掉这本书后重新导入原文件即可。</p>
          <Link to="/" className="btn btn-primary">
            回到书架
          </Link>
        </div>
      </div>
    )
  }

  if (loadState.status === 'error') {
    return (
      <div className="reader-root reader-empty-root" data-theme={settings.theme} style={rootStyle}>
        <div className="reader-empty-card">
          <span className="reader-empty-icon">
            <FileWarning size={28} strokeWidth={1.5} />
          </span>
          <h1>书页暂时打不开</h1>
          <p>{loadState.message}</p>
          <div className="reader-empty-actions">
            <button type="button" className="btn btn-primary" onClick={retryLoad}>
              <RotateCw size={16} />
              再试一次
            </button>
            <Link to="/" className="btn btn-outline">
              回到书架
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const activeBook = loadState.book
  const activeBlob = loadState.blob
  const ready = viewState.status === 'ready'
  const hasPages = viewState.totalPages > 0
  const atStart = hasPages ? viewState.currentPage <= 1 : viewState.percent <= 0.0005
  const atEnd = hasPages ? viewState.currentPage >= viewState.totalPages : viewState.percent >= 0.9995
  const viewKey = `${activeBook.id}-${viewRetry}`
  const sharedViewProps = {
    book: activeBook,
    blob: activeBlob,
    settings,
    onChangeSettings: updateSettings,
    onStateChange: handleViewStateChange,
    handleRef,
  }

  return (
    <div
      className="reader-root"
      data-theme={settings.theme}
      data-format={activeBook.format}
      style={rootStyle}
    >
      <ReaderHeader
        title={activeBook.title}
        author={activeBook.author}
        chapter={viewState.chapter}
        status={viewState.status}
        bookmarked={Boolean(currentBookmark)}
        panelOpen={panelTab !== null}
        settingsOpen={settingsOpen}
        fullscreen={fullscreen}
        onBack={goBack}
        onOpenPanel={openPanel}
        onOpenSettings={openSettings}
        onToggleBookmark={() => void toggleBookmark()}
        onToggleFullscreen={() => void toggleFullscreen()}
      />

      <main className="reader-stage">
        <div className="reader-stage-inner">
          {activeBook.format === 'epub' && (
            <EpubView key={viewKey} {...sharedViewProps} onShortcut={handleReaderKey} />
          )}
          {activeBook.format === 'pdf' && <PdfView key={viewKey} {...sharedViewProps} />}
          {activeBook.format === 'txt' && <TxtView key={viewKey} {...sharedViewProps} />}
        </div>

        {ready && (
          <>
            <button
              type="button"
              className="page-tap-zone page-tap-zone-left"
              onClick={() => handleRef.current?.prev()}
              disabled={atStart}
              aria-label="上一页"
            >
              <ChevronLeft size={24} strokeWidth={1.7} />
            </button>
            <button
              type="button"
              className="page-tap-zone page-tap-zone-right"
              onClick={() => handleRef.current?.next()}
              disabled={atEnd}
              aria-label="下一页"
            >
              <ChevronRight size={24} strokeWidth={1.7} />
            </button>
          </>
        )}

        {viewState.status === 'loading' && (
          <div className="reader-status-overlay" role="status">
            <div className="reader-status-card">
              <span className="reader-status-icon">
                <LoadingSpinner size={25} />
              </span>
              <strong>正在展开书页…</strong>
              <span>
                {activeBook.format.toUpperCase()} · {formatBytes(activeBook.size)}
              </span>
            </div>
          </div>
        )}

        {viewState.status === 'error' && (
          <div className="reader-status-overlay" role="alert">
            <div className="reader-status-card reader-status-error">
              <span className="reader-status-icon">
                <FileWarning size={27} strokeWidth={1.6} />
              </span>
              <strong>这一页没有打开</strong>
              <p>{viewState.error || '文件可能已损坏，或格式不受支持。'}</p>
              <div className="reader-status-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={retryView}>
                  <RotateCw size={15} />
                  重试
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={goBack}>
                  回到书架
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="reader-footer">
        <ReaderDock
          state={viewState}
          onPrev={() => handleRef.current?.prev()}
          onNext={() => handleRef.current?.next()}
          onOpenPicker={openPagePicker}
        />
      </footer>

      <ReaderSidePanel
        open={panelTab !== null}
        tab={panelTab ?? 'toc'}
        bookTitle={activeBook.title}
        toc={viewState.toc}
        activeTocId={viewState.activeTocId}
        bookmarks={bookmarks}
        ready={ready}
        onTabChange={setPanelTab}
        onClose={() => setPanelTab(null)}
        onTocSelect={handleTocSelect}
        onBookmarkSelect={handleBookmarkSelect}
        onBookmarkDelete={(id) => void deleteBookmark(id)}
        onSearch={handleSearch}
        onSearchSelect={handleSearchSelect}
      />

      <SettingsPanel
        open={settingsOpen}
        format={activeBook.format}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onChange={updateSettings}
        onReset={resetSettings}
      />

      <PagePickerModal
        open={pagePickerOpen}
        onClose={() => setPagePickerOpen(false)}
        currentPage={viewState.currentPage}
        totalPages={viewState.totalPages}
        percent={viewState.percent}
        pagesEstimated={viewState.pagesEstimated}
        onJumpPage={handleJumpPage}
        onJumpPercent={handleJumpPercent}
      />
    </div>
  )
}
