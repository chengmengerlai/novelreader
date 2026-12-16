import { useCallback, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  ArrowUpDown,
  BookOpen,
  BookPlus,
  CheckCircle2,
  ChevronDown,
  Clock3,
  LibraryBig,
  Search,
  SearchX,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { BookFormat, BookMeta } from '../types'
import { db, deleteBook } from '../lib/db'
import { importBookFile } from '../lib/importBook'
import { createSampleFile } from '../lib/sample'
import {
  cn,
  formatBytes,
  formatReadingTime,
  formatRelativeTime,
  formatPercent,
} from '../lib/utils'
import { Brand } from '../components/Brand'
import { BookCover } from '../components/BookCover'
import { BookCard } from '../components/library/BookCard'
import { LoadingSpinner } from '../components/ui/LoadingSpinner'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'

type FilterValue = BookFormat | 'all'
type SortValue = 'recent' | 'added' | 'title'

const FILTERS: { value: FilterValue; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'epub', label: 'EPUB' },
  { value: 'pdf', label: 'PDF' },
  { value: 'txt', label: 'TXT' },
]

const HERO_PLACEHOLDER: Pick<BookMeta, 'title' | 'author' | 'format' | 'cover'> = {
  title: '把故事收进来',
  author: '等你翻开',
  format: 'epub',
}

const SIDE_PLACEHOLDER_COVERS: Pick<BookMeta, 'title' | 'author' | 'format' | 'cover'>[] = [
  { title: '灯下夜读', author: '拾页', format: 'txt' },
  { title: '下一页', author: '拾页', format: 'pdf' },
]

function displayReadingTime(seconds: number) {
  if (seconds < 1) return '0 分钟'
  return formatReadingTime(seconds)
}

export function LibraryPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const booksResult = useLiveQuery(() => db.books.toArray(), [])
  const books = booksResult ?? []
  const isLoading = booksResult === undefined

  const inputRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragActive, setDragActive] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [importingName, setImportingName] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterValue>('all')
  const [sort, setSort] = useState<SortValue>('recent')
  const [deleteTarget, setDeleteTarget] = useState<BookMeta | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const sortedBooks = useMemo(() => {
    const copy = [...books]
    if (sort === 'title') {
      copy.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
    } else if (sort === 'added') {
      copy.sort((a, b) => b.addedAt - a.addedAt)
    } else {
      copy.sort(
        (a, b) =>
          Math.max(b.lastReadAt ?? 0, b.addedAt) - Math.max(a.lastReadAt ?? 0, a.addedAt),
      )
    }
    return copy
  }, [books, sort])

  const continueBook = useMemo(() => {
    const read = books.filter((book) => book.lastReadAt)
    if (!read.length) return undefined
    return [...read].sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0))[0]
  }, [books])

  const heroBook = useMemo(() => {
    if (continueBook) return continueBook
    return [...books].sort((a, b) => b.addedAt - a.addedAt)[0]
  }, [books, continueBook])
  const heroBookIsRead = Boolean(heroBook?.lastReadAt)

  const sideCovers = useMemo(() => {
    const rest = books.filter((book) => book.id !== heroBook?.id)
    return [rest[0] ?? SIDE_PLACEHOLDER_COVERS[0], rest[1] ?? SIDE_PLACEHOLDER_COVERS[1]]
  }, [books, heroBook])

  const filteredBooks = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    return sortedBooks.filter((book) => {
      if (filter !== 'all' && book.format !== filter) return false
      if (!needle) return true
      return `${book.title} ${book.author} ${book.fileName}`.toLocaleLowerCase().includes(needle)
    })
  }, [filter, query, sortedBooks])

  const counts = useMemo(() => {
    const result: Record<FilterValue, number> = { all: books.length, epub: 0, pdf: 0, txt: 0 }
    for (const book of books) result[book.format] += 1
    return result
  }, [books])

  const finishedCount = useMemo(
    () => books.filter((book) => book.finished || book.progress >= 0.995).length,
    [books],
  )
  const totalReadSeconds = useMemo(
    () => books.reduce((total, book) => total + (book.readSeconds || 0), 0),
    [books],
  )

  const openBook = useCallback(
    (book: BookMeta) => {
      navigate(`/read/${book.id}`)
    },
    [navigate],
  )

  const openFilePicker = useCallback(() => {
    if (isImporting) return
    inputRef.current?.click()
  }, [isImporting])

  const importFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList)
      if (!files.length) return
      setIsImporting(true)
      let imported = 0
      let lastTitle = ''
      const duplicates: string[] = []
      const errors: { fileName: string; message: string }[] = []

      for (const file of files) {
        setImportingName(file.name)
        await new Promise((resolve) => window.setTimeout(resolve, 20))
        const outcome = await importBookFile(file)
        if (outcome.status === 'imported') {
          imported += 1
          lastTitle = outcome.book.title
        } else if (outcome.status === 'duplicate') {
          duplicates.push(outcome.title)
        } else {
          errors.push({ fileName: outcome.fileName, message: outcome.message })
        }
      }

      setIsImporting(false)
      setImportingName('')

      if (imported > 0) {
        setQuery('')
        setFilter('all')
        toast(
          imported === 1
            ? `已把《${lastTitle}》放上书架`
            : `已把 ${imported} 本书放上书架`,
        )
        window.setTimeout(() => {
          document.getElementById('shelf')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }, 120)
      }
      if (duplicates.length === 1) {
        toast(`《${duplicates[0]}》已经在书架里了`, 'info')
      } else if (duplicates.length > 1) {
        toast(`${duplicates.length} 本重复的书已跳过`, 'info')
      }
      for (const error of errors.slice(0, 2)) {
        toast(`${error.fileName}：${error.message}`, 'error')
      }
      if (errors.length > 2) {
        toast(`另有 ${errors.length - 2} 个文件没有导入成功`, 'error')
      }
    },
    [toast],
  )

  const importSample = useCallback(() => {
    if (isImporting) return
    void importFiles([createSampleFile()])
  }, [importFiles, isImporting])

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (chosen.length) void importFiles(chosen)
  }

  const confirmDelete = async () => {
    if (!deleteTarget || isDeleting) return
    setIsDeleting(true)
    try {
      await deleteBook(deleteTarget.id)
      toast(`已从书架移除《${deleteTarget.title}》`, 'info')
      setDeleteTarget(null)
    } catch {
      toast('删除失败，请稍后再试。', 'error')
    } finally {
      setIsDeleting(false)
    }
  }

  const heroIsReal = Boolean(heroBook)
  const primaryLabel = heroIsReal
    ? heroBookIsRead
      ? '继续阅读'
      : '开始阅读'
    : '导入小说'
  const primaryClick = () => {
    if (heroBook) openBook(heroBook)
    else openFilePicker()
  }
  const secondaryLabel = books.length ? '导入小说' : '试读样书'
  const secondaryClick = () => {
    if (books.length) openFilePicker()
    else importSample()
  }

  const heroProgress = heroBook ? Math.max(0, Math.min(1, heroBook.progress)) : 0
  const filterLabel = FILTERS.find((item) => item.value === filter)?.label ?? '全部'

  return (
    <div
      className="library-page"
      onDragEnter={(event) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return
        event.preventDefault()
        dragDepth.current += 1
        setDragActive(true)
      }}
      onDragOver={(event) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(event) => {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragActive(false)
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return
        event.preventDefault()
        dragDepth.current = 0
        setDragActive(false)
        void importFiles(event.dataTransfer.files)
      }}
    >
      <div className="library-grain" aria-hidden="true" />
      <header className="library-header">
        <div className="library-header-inner">
          <Brand />
          <div className="library-header-actions">
            <span className="local-pill">
              <ShieldCheck size={15} />
              只保存在这台设备
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={openFilePicker}
              disabled={isImporting}
            >
              {isImporting ? (
                <LoadingSpinner size={16} />
              ) : (
                <Upload size={16} />
              )}
              <span>{isImporting ? '正在导入' : '导入小说'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="library-main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <span className="hero-eyebrow">
              <Sparkles size={14} />
              你的私人书房 · 本地阅读
            </span>
            <h1 id="hero-title" className="hero-title">
              把喜欢的故事，
              <br />
              <span className="hero-highlight">都收进这一页。</span>
            </h1>
            <p className="hero-desc">
              上传 EPUB、PDF 或 TXT，像翻开一本纸质书那样阅读。目录、书签、翻页进度和排版设置，都安安静静地留在你的浏览器里。
            </p>

            <div className="hero-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={primaryClick}>
                {heroIsReal ? <BookOpen size={19} /> : <Upload size={19} />}
                <span>{primaryLabel}</span>
                <ArrowRight size={17} />
              </button>
              <button
                type="button"
                className="btn btn-outline btn-lg"
                onClick={secondaryClick}
                disabled={isImporting}
              >
                {books.length ? <Upload size={18} /> : <Sparkles size={18} />}
                <span>{secondaryLabel}</span>
              </button>
            </div>

            <div className="hero-trust">
              <div className="format-stack" aria-label="支持 EPUB、PDF、TXT 格式">
                <span>EPUB</span>
                <span>PDF</span>
                <span>TXT</span>
              </div>
              <span className="hero-trust-text">
                <ShieldCheck size={15} />
                无需登录，文件不会离开你的设备
              </span>
            </div>

            <dl className="hero-stats">
              <div>
                <dt>
                  <LibraryBig size={15} />
                  藏书
                </dt>
                <dd>
                  {books.length}
                  <small>本</small>
                </dd>
              </div>
              <div>
                <dt>
                  <CheckCircle2 size={15} />
                  已读完
                </dt>
                <dd>
                  {finishedCount}
                  <small>本</small>
                </dd>
              </div>
              <div>
                <dt>
                  <Clock3 size={15} />
                  累计阅读
                </dt>
                <dd className="hero-stats-time">{displayReadingTime(totalReadSeconds)}</dd>
              </div>
            </dl>
          </div>

          <div className="hero-visual" aria-label="当前选中的书">
            <div className="hero-sun" aria-hidden="true" />
            <span className="hero-vertical-quote" aria-hidden="true">
              慢一点读，世界会安静下来。
            </span>
            <div className="hero-stack">
              <div className="hero-cover hero-cover-left">
                <BookCover book={sideCovers[0]} priority />
              </div>
              <div className="hero-cover hero-cover-right">
                <BookCover book={sideCovers[1]} priority />
              </div>
              <button
                type="button"
                className="hero-cover hero-cover-main"
                onClick={primaryClick}
                aria-label={heroBook ? `打开《${heroBook.title}》` : '导入第一本书'}
              >
                <BookCover
                  book={heroBook ?? HERO_PLACEHOLDER}
                  priority
                />
              </button>
            </div>

            <div className="hero-reading-card">
              {heroBook ? (
                <>
                  <div className="hero-reading-top">
                    <span className="hero-card-kicker">
                      {heroBookIsRead ? '正在阅读' : '刚刚上架'}
                      {heroBook.lastReadAt ? ` · ${formatRelativeTime(heroBook.lastReadAt)}` : ''}
                    </span>
                    <span className="hero-card-format">{heroBook.format.toUpperCase()}</span>
                  </div>
                  <div className="hero-reading-title">{heroBook.title}</div>
                  <div className="hero-reading-meta">
                    <span>{heroBook.author || '佚名'}</span>
                    <span>{formatPercent(heroProgress)}</span>
                  </div>
                  <div className="hero-card-progress" aria-hidden="true">
                    <span style={{ width: `${heroProgress * 100}%` }} />
                  </div>
                  <button type="button" className="hero-card-action" onClick={() => openBook(heroBook)}>
                    {heroBookIsRead ? '接着上次读' : '翻开第一页'}
                    <ArrowRight size={15} />
                  </button>
                </>
              ) : (
                <>
                  <span className="hero-card-kicker">你的第一本书</span>
                  <div className="hero-reading-title">从一本好书开始</div>
                  <p className="hero-card-empty-text">把 EPUB、PDF 或 TXT 拖到页面里，它就会住进这间书房。</p>
                  <button type="button" className="hero-card-action" onClick={openFilePicker}>
                    选择文件
                    <ArrowRight size={15} />
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        <section id="shelf" className="shelf-section" aria-labelledby="shelf-title">
          <div className="shelf-heading">
            <div>
              <p className="eyebrow">YOUR SHELF</p>
              <h2 id="shelf-title" className="shelf-title">
                我的书架
                <span className="count-pill">{books.length}</span>
              </h2>
            </div>
            <p className="shelf-note">
              所有书都住在你的浏览器里。换一台设备时，记得把原文件也带上。
            </p>
          </div>

          <div className="shelf-toolbar">
            <div className="filter-group" role="group" aria-label="按格式筛选">
              {FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={cn('filter-chip', filter === item.value && 'is-active')}
                  onClick={() => setFilter(item.value)}
                  aria-pressed={filter === item.value}
                >
                  {item.label}
                  <span>{counts[item.value]}</span>
                </button>
              ))}
            </div>
            <div className="shelf-toolbar-right">
              <label className="shelf-search">
                <Search size={17} aria-hidden="true" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="搜索书名或作者"
                  aria-label="搜索书架"
                />
                {query && (
                  <button type="button" onClick={() => setQuery('')} aria-label="清空搜索">
                    <X size={14} />
                  </button>
                )}
              </label>
              <label className="sort-select">
                <ArrowUpDown size={15} aria-hidden="true" />
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value as SortValue)}
                  aria-label="书架排序"
                >
                  <option value="recent">最近阅读</option>
                  <option value="added">最近添加</option>
                  <option value="title">按书名</option>
                </select>
                <ChevronDown size={14} aria-hidden="true" />
              </label>
            </div>
          </div>

          {isLoading ? (
            <div className="book-grid" aria-label="正在读取书架">
              {Array.from({ length: 4 }).map((_, index) => (
                <div className="book-skeleton" key={index}>
                  <div className="book-skeleton-cover shimmer" />
                  <div className="book-skeleton-line shimmer" />
                  <div className="book-skeleton-line book-skeleton-line-short shimmer" />
                </div>
              ))}
            </div>
          ) : books.length === 0 ? (
            <div className="empty-library">
              <div className="empty-library-icon">
                <BookPlus size={30} strokeWidth={1.5} />
              </div>
              <h3>书架还空着，放一本书进来吧</h3>
              <p>
                把 EPUB、PDF 或 TXT 文件拖到页面任意位置，或者点击下面的按钮选择文件。
                你的阅读进度、书签和排版设置都会自动保存。
              </p>
              <div className="empty-library-actions">
                <button type="button" className="btn btn-primary" onClick={openFilePicker}>
                  <Upload size={17} />
                  选择文件
                </button>
                <button type="button" className="btn btn-outline" onClick={importSample}>
                  <Sparkles size={17} />
                  试读样书
                </button>
              </div>
              <span className="empty-library-hint">
                <ShieldCheck size={14} />
                文件只保存在当前浏览器，不会发送到任何服务器
              </span>
            </div>
          ) : filteredBooks.length === 0 ? (
            <div className="empty-library empty-library-small">
              <div className="empty-library-icon">
                <SearchX size={28} strokeWidth={1.5} />
              </div>
              <h3>没有找到符合条件的故事</h3>
              <p>换一个关键词，或者清除{filterLabel === '全部' ? '搜索' : `${filterLabel} 筛选`}再看看。</p>
              <div className="empty-library-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setQuery('')
                    setFilter('all')
                  }}
                >
                  清除筛选
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="book-grid">
                {filteredBooks.map((book) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    onOpen={openBook}
                    onDelete={setDeleteTarget}
                  />
                ))}
              </div>
              <p className="shelf-footnote">
                {query || filter !== 'all'
                  ? `显示 ${filteredBooks.length} / ${books.length} 本`
                  : `共 ${books.length} 本书 · 点击书封开始阅读`}
              </p>
            </>
          )}
        </section>
      </main>

      <footer className="library-footer">
        <div className="library-footer-brand">
          <Brand compact />
          <span>拾页 · 把故事放在一盏灯下</span>
        </div>
        <p>
          由 React、epub.js 与 PDF.js 驱动
          <span aria-hidden="true">·</span>
          数据保存在本机浏览器
        </p>
      </footer>

      <input
        ref={inputRef}
        type="file"
        accept=".epub,.pdf,.txt,application/epub+zip,application/pdf,text/plain"
        multiple
        hidden
        onChange={handleInputChange}
      />

      {dragActive && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-card">
            <span className="drop-icon">
              <Upload size={32} strokeWidth={1.5} />
            </span>
            <strong>松开鼠标，把书放进来</strong>
            <p>支持 EPUB、PDF、TXT，可以一次拖入多本</p>
          </div>
        </div>
      )}

      {isImporting && (
        <div className="import-chip" role="status">
          <LoadingSpinner size={17} />
          <span>
            正在导入 <strong>{importingName}</strong>
          </span>
        </div>
      )}

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null)
        }}
        title="从书架移除"
        subtitle={deleteTarget ? `《${deleteTarget.title}》` : undefined}
        icon={<Trash2 size={18} />}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
            >
              先留着
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void confirmDelete()}
              disabled={isDeleting}
            >
              {isDeleting && <LoadingSpinner size={16} />}
              移除
            </button>
          </>
        }
      >
        <p className="modal-text">
          这本书的原文件、阅读进度和书签都会一起删除，而且无法恢复。你确定要移除它吗？
        </p>
        {deleteTarget && (
          <div className="delete-summary">
            <span className="delete-summary-format">{deleteTarget.format.toUpperCase()}</span>
            <span>{deleteTarget.fileName}</span>
            <span>{formatBytes(deleteTarget.size)}</span>
          </div>
        )}
      </Modal>
    </div>
  )
}
