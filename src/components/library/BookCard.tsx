import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  MoreHorizontal,
  Trash2,
} from 'lucide-react'
import type { BookMeta } from '../../types'
import { formatRelativeTime } from '../../lib/utils'
import { BookCover } from '../BookCover'

interface BookCardProps {
  book: BookMeta
  onOpen: (book: BookMeta) => void
  onDelete: (book: BookMeta) => void
}

export function BookCard({ book, onOpen, onDelete }: BookCardProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const percent = Math.round(Math.max(0, Math.min(1, book.progress)) * 100)
  const finished = book.finished || percent >= 99
  const started = percent > 0 || Boolean(book.lastReadAt)
  const statusText = finished ? '已读完' : started ? `读至 ${percent}%` : '尚未开始'

  return (
    <article className="book-card">
      <div className="book-cover-wrap">
        <button
          type="button"
          className="book-cover-button"
          onClick={() => onOpen(book)}
          aria-label={`${started ? '继续阅读' : '开始阅读'}《${book.title}》`}
        >
          <BookCover book={book} />
          <span className="book-hover" aria-hidden="true">
            <span>{started ? '继续阅读' : '开始阅读'}</span>
            <ArrowUpRight size={15} />
          </span>
        </button>
        <span className={`format-badge format-badge-${book.format}`}>{book.format.toUpperCase()}</span>
        <div className="book-menu" ref={menuRef}>
          <button
            type="button"
            className="book-menu-button"
            onClick={() => setMenuOpen((value) => !value)}
            aria-label={`更多操作：${book.title}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <MoreHorizontal size={17} />
          </button>
          {menuOpen && (
            <div className="book-menu-pop" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  onOpen(book)
                }}
              >
                <BookOpen size={15} />
                {started ? '继续阅读' : '开始阅读'}
              </button>
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  setMenuOpen(false)
                  onDelete(book)
                }}
              >
                <Trash2 size={15} />
                从书架移除
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="book-info">
        <button type="button" className="book-title-button" onClick={() => onOpen(book)}>
          <h3 title={book.title}>{book.title}</h3>
        </button>
        <p className="book-author" title={book.author}>
          {book.author || '佚名'}
          {book.lastReadAt ? <span> · {formatRelativeTime(book.lastReadAt)}</span> : null}
        </p>
        <div className="book-progress">
          <div className="book-progress-track" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
          <div className="book-progress-meta">
            <span className={finished ? 'is-finished' : undefined}>
              {finished && <CheckCircle2 size={12} />}
              {statusText}
            </span>
            {!finished && <span>{percent}%</span>}
          </div>
        </div>
      </div>
    </article>
  )
}
