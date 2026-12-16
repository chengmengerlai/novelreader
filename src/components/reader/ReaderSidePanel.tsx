import { useEffect, useRef, useState } from 'react'
import {
  BookMarked,
  Bookmark,
  ListTree,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { Bookmark as BookmarkType, SearchHit, TocItem } from '../../types'
import { cn, formatBookmarkDate } from '../../lib/utils'
import { LoadingSpinner } from '../ui/LoadingSpinner'

export type SidePanelTab = 'toc' | 'bookmarks' | 'search'

interface ReaderSidePanelProps {
  open: boolean
  tab: SidePanelTab
  bookTitle: string
  toc: TocItem[]
  activeTocId?: string
  bookmarks: BookmarkType[]
  ready: boolean
  onTabChange: (tab: SidePanelTab) => void
  onClose: () => void
  onTocSelect: (item: TocItem) => void
  onBookmarkSelect: (bookmark: BookmarkType) => void
  onBookmarkDelete: (id: string) => void
  onSearch: (query: string) => Promise<SearchHit[]>
  onSearchSelect: (hit: SearchHit) => void
}

const TABS: { value: SidePanelTab; label: string; icon: typeof ListTree }[] = [
  { value: 'toc', label: '目录', icon: ListTree },
  { value: 'bookmarks', label: '书签', icon: BookMarked },
  { value: 'search', label: '搜索', icon: Search },
]

function SearchPane({
  enabled,
  onSearch,
  onSelect,
}: {
  enabled: boolean
  onSearch: (query: string) => Promise<SearchHit[]>
  onSelect: (hit: SearchHit) => void
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const tokenRef = useRef(0)
  const onSearchRef = useRef(onSearch)
  onSearchRef.current = onSearch

  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 80)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed || !enabled) {
      setResults(null)
      setSearching(false)
      tokenRef.current += 1
      return
    }
    const token = ++tokenRef.current
    setSearching(true)
    setResults(null)
    const timer = window.setTimeout(() => {
      onSearchRef.current(trimmed)
        .then((hits) => {
          if (token !== tokenRef.current) return
          setResults(hits)
          setSearching(false)
        })
        .catch(() => {
          if (token !== tokenRef.current) return
          setResults([])
          setSearching(false)
        })
    }, 400)
    return () => window.clearTimeout(timer)
  }, [enabled, query])

  useEffect(() => {
    return () => {
      tokenRef.current += 1
    }
  }, [])

  return (
    <div className="search-pane">
      <label className="search-field">
        <Search size={17} strokeWidth={1.8} aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={enabled ? '在整本书里搜索…' : '书还在打开，请稍候…'}
          disabled={!enabled}
          aria-label="在书中搜索"
          spellCheck={false}
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="清空搜索">
            <X size={14} />
          </button>
        )}
      </label>

      <div className="search-summary" aria-live="polite">
        {searching ? (
          <>
            <LoadingSpinner size={13} />
            正在翻找书页…
          </>
        ) : results ? (
          `找到 ${results.length} 处`
        ) : (
          '搜索整本书的文字'
        )}
      </div>

      {!query.trim() ? (
        <div className="panel-empty">
          <span className="panel-empty-icon">
            <Search size={24} strokeWidth={1.5} />
          </span>
          <strong>在故事里找一句话</strong>
          <p>输入两三个字，我们会从目录和正文里帮你找到它。</p>
        </div>
      ) : searching ? (
        <div className="panel-empty panel-empty-soft">
          <LoadingSpinner size={24} />
          <p>正在一页一页地找…</p>
        </div>
      ) : results && results.length === 0 ? (
        <div className="panel-empty">
          <span className="panel-empty-icon">
            <Search size={24} strokeWidth={1.5} />
          </span>
          <strong>没有找到 “{query.trim()}”</strong>
          <p>换个写法，或者少输入几个字试试。</p>
        </div>
      ) : (
        <div className="search-results">
          {results?.map((hit) => (
            <button
              type="button"
              key={hit.id}
              className="search-hit"
              onClick={() => onSelect(hit)}
            >
              <span className="search-hit-meta">
                {hit.chapter && <span>{hit.chapter}</span>}
                {hit.pageLabel && <span>{hit.pageLabel}</span>}
              </span>
              <span className="search-hit-excerpt">{hit.excerpt}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ReaderSidePanel({
  open,
  tab,
  bookTitle,
  toc,
  activeTocId,
  bookmarks,
  ready,
  onTabChange,
  onClose,
  onTocSelect,
  onBookmarkSelect,
  onBookmarkDelete,
  onSearch,
  onSearchSelect,
}: ReaderSidePanelProps) {
  const listRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!open) return
    if (tab === 'toc') {
      const timer = window.setTimeout(() => {
        const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]')
        active?.scrollIntoView({ block: 'nearest' })
      }, 80)
      return () => window.clearTimeout(timer)
    }
  }, [activeTocId, open, tab])

  useEffect(() => {
    if (open) {
      const timer = window.setTimeout(() => panelRef.current?.focus({ preventScroll: true }), 60)
      return () => window.clearTimeout(timer)
    }
  }, [open])

  if (!open) return null

  return (
    <>
      <div className="side-backdrop" onClick={onClose} aria-hidden="true" />
      <aside ref={panelRef} className="side-panel" role="dialog" aria-label="目录、书签与搜索" tabIndex={-1}>
        <header className="side-panel-head">
          <div className="side-panel-title-row">
            <span className="side-panel-kicker">正在阅读</span>
            <strong title={bookTitle}>{bookTitle}</strong>
            <button type="button" className="icon-btn icon-btn-quiet" onClick={onClose} aria-label="关闭侧栏">
              <X size={18} strokeWidth={1.8} />
            </button>
          </div>
          <div className="side-tabs" role="tablist" aria-label="侧栏内容">
            {TABS.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.value}
                  className={cn('side-tab', tab === item.value && 'is-active')}
                  onClick={() => onTabChange(item.value)}
                >
                  <Icon size={15} strokeWidth={1.8} />
                  {item.label}
                  {item.value === 'bookmarks' && bookmarks.length > 0 && (
                    <span className="side-tab-count">{bookmarks.length}</span>
                  )}
                </button>
              )
            })}
          </div>
        </header>

        <div className="side-panel-body">
          {tab === 'toc' && (
            <div ref={listRef} className="toc-list">
              {toc.length === 0 ? (
                <div className="panel-empty">
                  <span className="panel-empty-icon">
                    <ListTree size={24} strokeWidth={1.5} />
                  </span>
                  <strong>这本书没有目录</strong>
                  <p>你仍然可以用页码或进度来跳转。</p>
                </div>
              ) : (
                toc.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={cn('toc-item', item.id === activeTocId && 'is-active')}
                    style={{ paddingLeft: `${14 + Math.min(item.depth, 4) * 15}px` }}
                    onClick={() => onTocSelect(item)}
                    data-active={item.id === activeTocId ? 'true' : 'false'}
                    aria-current={item.id === activeTocId ? 'location' : undefined}
                  >
                    <span className="toc-bullet" aria-hidden="true" />
                    <span className="toc-label">{item.label}</span>
                    {item.page != null && <span className="toc-page">{item.page}</span>}
                  </button>
                ))
              )}
            </div>
          )}

          {tab === 'bookmarks' && (
            <div className="bookmark-list">
              {bookmarks.length === 0 ? (
                <div className="panel-empty">
                  <span className="panel-empty-icon">
                    <BookMarked size={24} strokeWidth={1.5} />
                  </span>
                  <strong>还没有书签</strong>
                  <p>读到想记住的地方，点一下顶部的书签按钮，它就会出现在这里。</p>
                </div>
              ) : (
                bookmarks.map((bookmark) => (
                  <div className="bookmark-row" key={bookmark.id}>
                    <button
                      type="button"
                      className="bookmark-main"
                      onClick={() => onBookmarkSelect(bookmark)}
                    >
                      <span className="bookmark-icon">
                        <Bookmark size={15} strokeWidth={1.8} />
                      </span>
                      <span className="bookmark-copy">
                        <strong>{bookmark.label}</strong>
                        <span>
                          {bookmark.pageLabel} · {formatBookmarkDate(bookmark.createdAt)}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="bookmark-delete"
                      onClick={() => onBookmarkDelete(bookmark.id)}
                      aria-label={`删除书签：${bookmark.label}`}
                    >
                      <Trash2 size={15} strokeWidth={1.7} />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'search' && (
            <SearchPane enabled={ready} onSearch={onSearch} onSelect={onSearchSelect} />
          )}
        </div>
      </aside>
    </>
  )
}
