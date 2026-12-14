import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ListTree,
  Maximize2,
  Minimize2,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { cn } from '../../lib/utils'
import type { ReaderStatus } from '../../types'

interface ReaderHeaderProps {
  title: string
  author: string
  chapter?: string
  status: ReaderStatus
  bookmarked: boolean
  panelOpen: boolean
  settingsOpen: boolean
  fullscreen: boolean
  onBack: () => void
  onOpenPanel: (tab: 'toc' | 'search') => void
  onOpenSettings: () => void
  onToggleBookmark: () => void
  onToggleFullscreen: () => void
}

export function ReaderHeader({
  title,
  author,
  chapter,
  status,
  bookmarked,
  panelOpen,
  settingsOpen,
  fullscreen,
  onBack,
  onOpenPanel,
  onOpenSettings,
  onToggleBookmark,
  onToggleFullscreen,
}: ReaderHeaderProps) {
  const subtitle = chapter || author || '佚名'
  const ready = status === 'ready'

  return (
    <header className="reader-header">
      <div className="reader-header-left">
        <button type="button" className="reader-back" onClick={onBack} aria-label="返回书架">
          <ArrowLeft size={19} strokeWidth={1.8} />
          <span>书架</span>
        </button>
      </div>

      <div className="reader-title">
        <h1 title={title}>{title}</h1>
        <p title={subtitle}>{subtitle}</p>
      </div>

      <div className="reader-header-right" role="toolbar" aria-label="阅读工具">
        <button
          type="button"
          className={cn('icon-btn reader-tool', panelOpen && 'is-active')}
          onClick={() => onOpenPanel('toc')}
          aria-label="打开目录"
          title="目录（T）"
        >
          <ListTree size={19} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="icon-btn reader-tool hidden sm:inline-flex"
          onClick={() => onOpenPanel('search')}
          aria-label="搜索书中内容"
          title="搜索（/）"
        >
          <Search size={19} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className={cn('icon-btn reader-tool', bookmarked && 'is-active')}
          onClick={onToggleBookmark}
          disabled={!ready}
          aria-label={bookmarked ? '移除当前页书签' : '为当前页添加书签'}
          aria-pressed={bookmarked}
          title={bookmarked ? '移除书签（B）' : '添加书签（B）'}
        >
          {bookmarked ? (
            <BookmarkCheck size={19} strokeWidth={1.9} />
          ) : (
            <Bookmark size={19} strokeWidth={1.75} />
          )}
        </button>
        <button
          type="button"
          className={cn('icon-btn reader-tool', settingsOpen && 'is-active')}
          onClick={onOpenSettings}
          aria-label="阅读设置"
          title="阅读设置"
        >
          <SlidersHorizontal size={18} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="icon-btn reader-tool hidden lg:inline-flex"
          onClick={onToggleFullscreen}
          aria-label={fullscreen ? '退出全屏' : '进入全屏'}
          title={fullscreen ? '退出全屏（F）' : '全屏阅读（F）'}
        >
          {fullscreen ? (
            <Minimize2 size={18} strokeWidth={1.75} />
          ) : (
            <Maximize2 size={18} strokeWidth={1.75} />
          )}
        </button>
      </div>
    </header>
  )
}
