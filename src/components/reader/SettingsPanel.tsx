import type { CSSProperties, ReactNode } from 'react'
import {
  Check,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import type {
  BookFormat,
  FontKey,
  FontSource,
  PageWidth,
  ReaderSettings,
  ReaderThemeName,
} from '../../types'
import {
  DEFAULT_SETTINGS,
  PAGE_WIDTH_PX,
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  PDF_ZOOM_STEP,
  READER_THEME_ORDER,
  THEMES,
} from '../../lib/theme'
import {
  BUNDLED_FONT_KEYS,
  FONT_KEYS,
  FONT_STACKS,
  fontStackFor,
  isBundledFontKey,
} from '../../lib/fonts'
import { clamp, cn } from '../../lib/utils'

interface SettingsPanelProps {
  open: boolean
  format: BookFormat
  settings: ReaderSettings
  onClose: () => void
  onChange: (patch: Partial<ReaderSettings>) => void
  onReset: () => void
}

const PAGE_WIDTH_OPTIONS: { value: PageWidth; label: string; hint: string }[] = [
  { value: 'narrow', label: '窄', hint: `${PAGE_WIDTH_PX.narrow}px` },
  { value: 'standard', label: '适中', hint: `${PAGE_WIDTH_PX.standard}px` },
  { value: 'wide', label: '宽', hint: `${PAGE_WIDTH_PX.wide}px` },
]

const LINE_HEIGHT_OPTIONS = [
  { value: 1.6, label: '紧凑' },
  { value: 1.9, label: '舒适' },
  { value: 2.2, label: '宽松' },
]

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <h3>{title}</h3>
        {hint && <span>{hint}</span>}
      </div>
      {children}
    </section>
  )
}

function Stepper({
  value,
  display,
  onDecrease,
  onIncrease,
  decreaseDisabled,
  increaseDisabled,
}: {
  value: number
  display: string
  onDecrease: () => void
  onIncrease: () => void
  decreaseDisabled?: boolean
  increaseDisabled?: boolean
}) {
  return (
    <div className="stepper" data-value={value}>
      <button
        type="button"
        onClick={onDecrease}
        disabled={decreaseDisabled}
        aria-label="减小"
      >
        <Minus size={15} strokeWidth={2} />
      </button>
      <span className="stepper-value">{display}</span>
      <button type="button" onClick={onIncrease} disabled={increaseDisabled} aria-label="增大">
        <Plus size={15} strokeWidth={2} />
      </button>
    </div>
  )
}

function ThemeCard({
  theme,
  active,
  onSelect,
}: {
  theme: ReaderThemeName
  active: boolean
  onSelect: () => void
}) {
  const palette = THEMES[theme]
  const style = {
    '--swatch-stage': palette.stage,
    '--swatch-paper': palette.paper,
    '--swatch-ink': palette.ink,
    '--swatch-accent': palette.accent,
  } as CSSProperties

  return (
    <button
      type="button"
      className={cn('theme-card', active && 'is-active')}
      onClick={onSelect}
      aria-pressed={active}
      aria-label={`${palette.label}主题：${palette.hint}`}
    >
      <span className="theme-preview" style={style} aria-hidden="true">
        <span className="theme-preview-page">
          <span className="theme-preview-sun" />
          <span className="theme-preview-line theme-preview-line-long" />
          <span className="theme-preview-line" />
          <span className="theme-preview-line theme-preview-line-short" />
        </span>
        {active && (
          <span className="theme-preview-check">
            <Check size={12} strokeWidth={2.6} />
          </span>
        )}
      </span>
      <span className="theme-meta">
        <strong>{palette.label}</strong>
        <span>{palette.hint}</span>
      </span>
    </button>
  )
}

export function SettingsPanel({
  open,
  format,
  settings,
  onClose,
  onChange,
  onReset,
}: SettingsPanelProps) {
  if (!open) return null
  const isPdf = format === 'pdf'
  const fontKeys = settings.fontSource === 'bundled' ? BUNDLED_FONT_KEYS : FONT_KEYS

  const selectFontSource = (fontSource: FontSource) => {
    if (fontSource === settings.fontSource) return
    if (fontSource === 'bundled' && !isBundledFontKey(settings.fontKey)) {
      onChange({ fontSource, fontKey: DEFAULT_SETTINGS.fontKey })
      return
    }
    onChange({ fontSource })
  }

  return (
    <>
      <div className="side-backdrop side-backdrop-right" onClick={onClose} aria-hidden="true" />
      <aside className="side-panel side-panel-right settings-panel" role="dialog" aria-label="阅读设置">
        <header className="side-panel-head">
          <div className="side-panel-title-row">
            <span className="settings-title-icon">
              <SlidersHorizontal size={17} strokeWidth={1.8} />
            </span>
            <strong>阅读设置</strong>
            <button type="button" className="icon-btn icon-btn-quiet" onClick={onClose} aria-label="关闭设置">
              <X size={18} strokeWidth={1.8} />
            </button>
          </div>
        </header>

        <div className="side-panel-body settings-body">
          <Section title="阅读主题" hint="背景、纸色与文字">
            <div className="theme-grid">
              {READER_THEME_ORDER.map((theme) => (
                <ThemeCard
                  key={theme}
                  theme={theme}
                  active={settings.theme === theme}
                  onSelect={() => onChange({ theme })}
                />
              ))}
            </div>
          </Section>

          {isPdf ? (
            <>
              <Section title="翻页方式" hint="仅对 PDF 生效">
                <div className="segmented pdf-page-mode" role="group" aria-label="PDF 翻页方式">
                  <button
                    type="button"
                    className={cn(settings.pdfPageMode === 'vertical' && 'is-active')}
                    onClick={() => onChange({ pdfPageMode: 'vertical' })}
                    aria-pressed={settings.pdfPageMode === 'vertical'}
                  >
                    竖向翻页
                    <small>连续排列</small>
                  </button>
                  <button
                    type="button"
                    className={cn(settings.pdfPageMode === 'horizontal' && 'is-active')}
                    onClick={() => onChange({ pdfPageMode: 'horizontal' })}
                    aria-pressed={settings.pdfPageMode === 'horizontal'}
                  >
                    横向翻页
                    <small>单页显示</small>
                  </button>
                </div>
                <p className="settings-note">
                  {settings.pdfPageMode === 'vertical'
                    ? '页面从上到下连续排列。用滚轮或触摸上下滚动；向上滚到本页顶端后继续向上，会接着显示上一页的页底。← / → 切换整页。'
                    : '一次显示一页。用滚轮、触摸上下滑动或 ← / → 切换页面；放大后先在当前页内滚动，到页底继续向下翻到下一页，到页顶继续向上会翻到上一页页底。'}
                </p>
              </Section>

              <Section title="页面适配" hint="PDF 是固定版式">
                <div className="segmented">
                  <button
                    type="button"
                    className={cn(settings.pdfFit === 'page' && 'is-active')}
                    onClick={() => onChange({ pdfFit: 'page' })}
                    aria-pressed={settings.pdfFit === 'page'}
                  >
                    整页适应
                  </button>
                  <button
                    type="button"
                    className={cn(settings.pdfFit === 'width' && 'is-active')}
                    onClick={() => onChange({ pdfFit: 'width' })}
                    aria-pressed={settings.pdfFit === 'width'}
                  >
                    适应宽度
                  </button>
                </div>
              </Section>

              <Section title="页面缩放" hint="可以放大细读">
                <div className="setting-row">
                  <span>缩放比例</span>
                  <Stepper
                    value={settings.pdfZoom}
                    display={`${Math.round(settings.pdfZoom * 100)}%`}
                    onDecrease={() =>
                      onChange({
                        pdfZoom: clamp(
                          Math.round((settings.pdfZoom - PDF_ZOOM_STEP) * 10) / 10,
                          PDF_ZOOM_MIN,
                          PDF_ZOOM_MAX,
                        ),
                      })
                    }
                    onIncrease={() =>
                      onChange({
                        pdfZoom: clamp(
                          Math.round((settings.pdfZoom + PDF_ZOOM_STEP) * 10) / 10,
                          PDF_ZOOM_MIN,
                          PDF_ZOOM_MAX,
                        ),
                      })
                    }
                    decreaseDisabled={settings.pdfZoom <= PDF_ZOOM_MIN}
                    increaseDisabled={settings.pdfZoom >= PDF_ZOOM_MAX}
                  />
                </div>
              </Section>
            </>
          ) : (
            <>
              <Section
                title="正文字体"
                hint={settings.fontSource === 'bundled' ? '预装 Noto' : '使用本机字体'}
              >
                <div className="segmented font-source" role="group" aria-label="字体来源">
                  <button
                    type="button"
                    className={cn(settings.fontSource === 'bundled' && 'is-active')}
                    onClick={() => selectFontSource('bundled')}
                    aria-pressed={settings.fontSource === 'bundled'}
                  >
                    预装字体
                    <small>随站提供</small>
                  </button>
                  <button
                    type="button"
                    className={cn(settings.fontSource === 'system' && 'is-active')}
                    onClick={() => selectFontSource('system')}
                    aria-pressed={settings.fontSource === 'system'}
                  >
                    系统字体
                    <small>使用本机</small>
                  </button>
                </div>
                <div className={cn('font-grid', settings.fontSource === 'bundled' && 'is-bundled')}>
                  {fontKeys.map((key: FontKey) => (
                    <button
                      key={key}
                      type="button"
                      className={cn('font-card', settings.fontKey === key && 'is-active')}
                      onClick={() => onChange({ fontKey: key })}
                      aria-pressed={settings.fontKey === key}
                    >
                      {/* Preview the bundled face only after it is selected, so
                          opening settings never fetches the other 7.78 MB font. */}
                      <span
                        style={{
                          fontFamily:
                            settings.fontSource === 'bundled' && settings.fontKey === key && isBundledFontKey(key)
                              ? fontStackFor('bundled', key)
                              : FONT_STACKS[key].stack,
                        }}
                      >
                        文
                      </span>
                      <small>
                        {settings.fontSource === 'bundled'
                          ? `Noto ${FONT_STACKS[key].label}`
                          : FONT_STACKS[key].label}
                      </small>
                    </button>
                  ))}
                </div>
                <p className="settings-note">
                  {settings.fontSource === 'bundled'
                    ? '使用随站预装的完整 Noto 可变字体，不依赖本机是否安装。首次使用会下载所选字体。'
                    : '默认宋体 / 黑体仅使用浏览器通用族，由浏览器决定实际字体；楷体 / 仿宋会调用对应的本机字体。不加载预装字体，实际可用性取决于浏览器和已安装的字体。'}
                </p>
              </Section>

              <Section title="字号" hint="更舒服的阅读距离">
                <div className="setting-row">
                  <span>正文大小</span>
                  <Stepper
                    value={settings.fontSize}
                    display={`${settings.fontSize} px`}
                    onDecrease={() =>
                      onChange({ fontSize: clamp(settings.fontSize - 1, 14, 30) })
                    }
                    onIncrease={() =>
                      onChange({ fontSize: clamp(settings.fontSize + 1, 14, 30) })
                    }
                    decreaseDisabled={settings.fontSize <= 14}
                    increaseDisabled={settings.fontSize >= 30}
                  />
                </div>
              </Section>

              <Section title="行距" hint="给文字一点呼吸">
                <div className="segmented">
                  {LINE_HEIGHT_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={cn(
                        Math.abs(settings.lineHeight - option.value) < 0.03 && 'is-active',
                      )}
                      onClick={() => onChange({ lineHeight: option.value })}
                      aria-pressed={Math.abs(settings.lineHeight - option.value) < 0.03}
                    >
                      {option.label}
                      <small>{option.value}</small>
                    </button>
                  ))}
                </div>
              </Section>

              <Section title="页面宽度" hint="每行放多少个字">
                <div className="segmented segmented-3">
                  {PAGE_WIDTH_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={cn(settings.pageWidth === option.value && 'is-active')}
                      onClick={() => onChange({ pageWidth: option.value })}
                      aria-pressed={settings.pageWidth === option.value}
                    >
                      {option.label}
                      <small>{option.hint}</small>
                    </button>
                  ))}
                </div>
              </Section>
            </>
          )}

          <button
            type="button"
            className="settings-reset"
            onClick={onReset}
            disabled={
              JSON.stringify(settings) === JSON.stringify(DEFAULT_SETTINGS)
            }
          >
            <RotateCcw size={15} strokeWidth={1.8} />
            恢复默认设置
          </button>

          <section className="shortcut-card" aria-label="快捷键">
            <h3>顺手的小快捷键</h3>
            <div className="shortcut-grid">
              <span><kbd>←</kbd><kbd>→</kbd></span>
              <span>上一页 / 下一页</span>
              {isPdf && (
                <>
                  <span><kbd>↑</kbd><kbd>↓</kbd></span>
                  <span>滚动当前页；向上翻页停在页底</span>
                </>
              )}
              <span><kbd>空格</kbd></span><span>下一页（Shift 为上一页）</span>
              <span><kbd>B</kbd></span><span>添加或移除当前书签</span>
              <span><kbd>T</kbd><kbd>/</kbd></span><span>目录 / 搜索</span>
              <span><kbd>F</kbd></span><span>全屏阅读</span>
              <span><kbd>Esc</kbd></span><span>关闭面板</span>
            </div>
          </section>
        </div>
      </aside>
    </>
  )
}
