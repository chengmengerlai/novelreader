import { ChevronLeft, ChevronRight, LayoutGrid } from 'lucide-react'
import type { ReaderViewState } from '../../types'
import { clamp, formatPercent } from '../../lib/utils'

interface ReaderDockProps {
  state: ReaderViewState
  onPrev: () => void
  onNext: () => void
  onOpenPicker: () => void
}

export function ReaderDock({ state, onPrev, onNext, onOpenPicker }: ReaderDockProps) {
  const ready = state.status === 'ready'
  const hasPageNumbers = state.totalPages > 0
  const percent = clamp(state.percent, 0, 1)
  const atStart = hasPageNumbers ? state.currentPage <= 1 : percent <= 0.0005
  const atEnd = hasPageNumbers ? state.currentPage >= state.totalPages : percent >= 0.9995
  const chapterPage =
    state.pagesEstimated && state.chapterPage && state.chapterPages
      ? `${state.chapterPage} / ${state.chapterPages} 页`
      : null

  let label: string
  if (!ready) label = '正在打开书页…'
  else if (hasPageNumbers) {
    label = `${state.pagesEstimated ? '约' : ''}第 ${state.currentPage} / ${state.totalPages} 页`
  } else {
    label = `阅读进度 ${formatPercent(percent)}`
  }

  return (
    <div className="reader-dock" role="group" aria-label="翻页控制">
      <button
        type="button"
        className="dock-arrow"
        onClick={onPrev}
        disabled={!ready || atStart}
        aria-label="上一页"
        title="上一页（← / PageUp）"
      >
        <ChevronLeft size={21} strokeWidth={1.8} />
      </button>

      <button
        type="button"
        className="dock-position"
        onClick={onOpenPicker}
        disabled={!ready}
        aria-label={hasPageNumbers ? `${label}，点击选择页面` : `${label}，点击跳转`}
        title="选择页面"
      >
        <LayoutGrid size={14} strokeWidth={1.8} />
        <span className="dock-label">
          {label}
          {chapterPage && <span className="dock-label-chapter"> · 本章 {chapterPage}</span>}
        </span>
        <span className="dock-progress" aria-hidden="true">
          <span style={{ width: `${percent * 100}%` }} />
        </span>
      </button>

      <button
        type="button"
        className="dock-arrow"
        onClick={onNext}
        disabled={!ready || atEnd}
        aria-label="下一页"
        title="下一页（→ / PageDown / 空格）"
      >
        <ChevronRight size={21} strokeWidth={1.8} />
      </button>
    </div>
  )
}
