import type { CSSProperties } from 'react'
import type { BookMeta } from '../types'
import { cn } from '../lib/utils'

const COVER_PALETTES = [
  { bg: '#3f4b3a', ink: '#f4ead5', subtle: 'rgba(244, 234, 213, 0.62)', accent: '#d68459', orb: 'rgba(214, 132, 89, 0.92)' },
  { bg: '#864334', ink: '#f9eedf', subtle: 'rgba(249, 238, 223, 0.64)', accent: '#e4b178', orb: 'rgba(228, 177, 120, 0.9)' },
  { bg: '#283c49', ink: '#f0e8d8', subtle: 'rgba(240, 232, 216, 0.62)', accent: '#cba76c', orb: 'rgba(203, 167, 108, 0.88)' },
  { bg: '#d8c39d', ink: '#392e23', subtle: 'rgba(57, 46, 35, 0.62)', accent: '#9b4b37', orb: 'rgba(155, 75, 55, 0.88)' },
  { bg: '#e8dfca', ink: '#3f392f', subtle: 'rgba(63, 57, 47, 0.58)', accent: '#6e7d5c', orb: 'rgba(110, 125, 92, 0.86)' },
  { bg: '#5d5148', ink: '#f4ebdd', subtle: 'rgba(244, 235, 221, 0.6)', accent: '#d89c6e', orb: 'rgba(216, 156, 110, 0.9)' },
  { bg: '#3c3d55', ink: '#f1e6d3', subtle: 'rgba(241, 230, 211, 0.6)', accent: '#ca9062', orb: 'rgba(202, 144, 98, 0.88)' },
  { bg: '#6c7d6a', ink: '#fbf2e1', subtle: 'rgba(251, 242, 225, 0.68)', accent: '#f0c18a', orb: 'rgba(240, 193, 138, 0.88)' },
  { bg: '#b75b3d', ink: '#fbf0e0', subtle: 'rgba(251, 240, 224, 0.64)', accent: '#f2c28f', orb: 'rgba(242, 194, 143, 0.9)' },
] as const

function hashText(text: string) {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

interface BookCoverProps {
  book: Pick<BookMeta, 'title' | 'author' | 'format' | 'cover'>
  className?: string
  priority?: boolean
}

export function BookCover({ book, className, priority = false }: BookCoverProps) {
  if (book.cover) {
    return (
      <span className={cn('cover cover-photo', className)} aria-label={`《${book.title}》封面`} role="img">
        <img
          src={book.cover}
          alt=""
          loading={priority ? 'eager' : 'lazy'}
          draggable={false}
        />
        <span className="cover-photo-sheen" aria-hidden="true" />
      </span>
    )
  }

  const palette = COVER_PALETTES[hashText(`${book.title}${book.author}${book.format}`) % COVER_PALETTES.length]
  const title = book.title || '未命名'
  const titleScale =
    title.length > 18 ? 0.68 : title.length > 12 ? 0.78 : title.length > 8 ? 0.9 : 1
  const style = {
    '--cover-bg': palette.bg,
    '--cover-ink': palette.ink,
    '--cover-subtle': palette.subtle,
    '--cover-accent': palette.accent,
    '--cover-orb': palette.orb,
    '--title-scale': titleScale,
  } as CSSProperties

  return (
    <span
      className={cn('cover cover-art', className)}
      style={style}
      role="img"
      aria-label={`《${book.title}》封面`}
    >
      <span className="cover-grain" aria-hidden="true" />
      <span className="cover-orb" aria-hidden="true" />
      <span className="cover-ring" aria-hidden="true" />
      <span className="cover-top">
        <span className="cover-format">{book.format.toUpperCase()}</span>
        <span className="cover-series">拾页文库</span>
      </span>
      <span className="cover-title-wrap">
        <span className="cover-kicker" aria-hidden="true">
          A STORY TO KEEP
        </span>
        <span className="cover-title">{title}</span>
      </span>
      <span className="cover-foot">
        <span className="cover-rule" aria-hidden="true" />
        <span className="cover-author">{book.author || '佚名'}</span>
        <span className="cover-brand" aria-hidden="true">
          拾页
        </span>
      </span>
    </span>
  )
}
