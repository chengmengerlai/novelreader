import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { ArrowRight, LayoutGrid } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { clamp, formatPercent } from '../../lib/utils'

interface PagePickerModalProps {
  open: boolean
  onClose: () => void
  currentPage: number
  totalPages: number
  percent: number
  pagesEstimated?: boolean
  onJumpPage: (page: number) => void
  onJumpPercent: (percent: number) => void
}

const TILE_COUNT = 60

export function PagePickerModal({
  open,
  onClose,
  currentPage,
  totalPages,
  percent,
  pagesEstimated,
  onJumpPage,
  onJumpPercent,
}: PagePickerModalProps) {
  const [selected, setSelected] = useState(1)
  const [input, setInput] = useState('1')
  const [percentValue, setPercentValue] = useState(0)
  const usePageNumbers = totalPages > 0

  useEffect(() => {
    if (!open) return
    const page = totalPages > 0 ? clamp(currentPage || 1, 1, totalPages) : 1
    setSelected(page)
    setInput(String(page))
    setPercentValue(Math.round(clamp(percent, 0, 1) * 100))
  }, [currentPage, open, percent, totalPages])

  const tiles = useMemo(() => {
    if (!usePageNumbers) return []
    const count = Math.min(TILE_COUNT, totalPages)
    let start = 1
    if (totalPages > count) {
      start = clamp(selected - Math.floor(count / 2), 1, totalPages - count + 1)
      start = Math.max(1, Math.min(totalPages - count + 1, Math.floor((start - 1) / 10) * 10 + 1))
    }
    return Array.from({ length: count }, (_, index) => start + index)
  }, [selected, totalPages, usePageNumbers])

  const commitPage = (page: number) => {
    if (!usePageNumbers) return
    onJumpPage(clamp(Math.round(page), 1, totalPages))
  }

  const commitInput = (event: FormEvent) => {
    event.preventDefault()
    if (!usePageNumbers) {
      onJumpPercent(clamp(percentValue, 0, 100) / 100)
      return
    }
    const parsed = Number.parseInt(input, 10)
    commitPage(Number.isFinite(parsed) ? parsed : selected)
  }

  const quickPage = (fraction: number) => {
    if (!usePageNumbers) return
    commitPage(
      fraction <= 0
        ? 1
        : fraction >= 1
          ? totalPages
          : Math.max(1, Math.round(totalPages * fraction)),
    )
  }

  const pageFill = totalPages > 1 ? ((selected - 1) / (totalPages - 1)) * 100 : 0

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="选择页面"
      subtitle={usePageNumbers ? `第 ${selected} 页 · 共 ${totalPages} 页` : '按进度定位'}
      icon={<LayoutGrid size={18} />}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (usePageNumbers) commitPage(selected)
              else onJumpPercent(clamp(percentValue, 0, 100) / 100)
            }}
          >
            跳转到{usePageNumbers ? `第 ${selected} 页` : ` ${percentValue}%`}
            <ArrowRight size={16} />
          </button>
        </>
      }
    >
      {usePageNumbers ? (
        <>
          <form className="page-jump-form" onSubmit={commitInput}>
            <label htmlFor="page-picker-input">跳到</label>
            <div className="page-input-wrap">
              <span>第</span>
              <input
                id="page-picker-input"
                data-autofocus
                type="number"
                inputMode="numeric"
                min={1}
                max={totalPages}
                value={input}
                onChange={(event) => {
                  const raw = event.target.value
                  setInput(raw)
                  const parsed = Number.parseInt(raw, 10)
                  if (Number.isFinite(parsed)) setSelected(clamp(parsed, 1, totalPages))
                }}
                onBlur={() => setInput(String(selected))}
                aria-label={`页码，1 到 ${totalPages}`}
              />
              <span>页</span>
            </div>
            <button type="submit" className="btn btn-outline btn-sm">
              定位
            </button>
          </form>

          <div className="page-slider-row">
            <span>1</span>
            <input
              type="range"
              min={1}
              max={totalPages}
              step={1}
              value={selected}
              style={{ '--range-fill': `${pageFill}%` } as CSSProperties}
              onChange={(event) => {
                const next = Number(event.target.value)
                setSelected(next)
                setInput(String(next))
              }}
              aria-label="页码滑块"
            />
            <span>{totalPages}</span>
          </div>

          <div className="page-quick-row">
            <button type="button" onClick={() => quickPage(0)}>开头</button>
            <button type="button" onClick={() => quickPage(0.25)}>四分之一</button>
            <button type="button" onClick={() => quickPage(0.5)}>一半</button>
            <button type="button" onClick={() => quickPage(0.75)}>四分之三</button>
            <button type="button" onClick={() => quickPage(1)}>结尾</button>
          </div>

          <div className="page-grid" role="group" aria-label="选择页码">
            {tiles.map((page) => (
              <button
                type="button"
                key={page}
                className={[
                  'page-tile',
                  page === selected ? 'is-selected' : '',
                  page === currentPage ? 'is-current' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => commitPage(page)}
                aria-label={`跳到第 ${page} 页`}
                aria-current={page === currentPage ? 'page' : undefined}
              >
                {page}
              </button>
            ))}
          </div>

          {pagesEstimated && (
            <p className="page-picker-note">
              EPUB 的整本页码按内容位置估算，会随字号与窗口大小变化；翻页栏会另外显示本章的页码，也可以用目录来定位。
            </p>
          )}
        </>
      ) : (
        <>
          <div className="percent-picker-value" aria-live="polite">
            {percentValue}
            <small>%</small>
          </div>
          <p className="page-picker-pending">
            页码还在计算中，先按阅读进度跳转吧。当前位于全书约 {formatPercent(percent)} 处。
          </p>
          <div className="page-slider-row">
            <span>0%</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={percentValue}
              style={{ '--range-fill': `${percentValue}%` } as CSSProperties}
              onChange={(event) => setPercentValue(Number(event.target.value))}
              aria-label="阅读进度百分比"
            />
            <span>100%</span>
          </div>
          <div className="page-quick-row">
            {[0, 25, 50, 75, 100].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setPercentValue(value)}
              >
                {value}%
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
