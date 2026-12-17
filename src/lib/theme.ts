import type { CSSProperties } from 'react'
import type { FontKey, PageWidth, ReaderSettings, ReaderThemeName } from '../types'

export interface ThemePalette {
  label: string
  hint: string
  stage: string
  paper: string
  ink: string
  inkSoft: string
  muted: string
  accent: string
  accentStrong: string
  accentSoft: string
  line: string
  selection: string
  dock: string
  dockBorder: string
}

export const THEMES: Record<ReaderThemeName, ThemePalette> = {
  paper: {
    label: '米黄',
    hint: '温暖纸张',
    stage: '#efe7d5',
    paper: '#fcf7ec',
    ink: '#352e26',
    inkSoft: '#5c5041',
    muted: '#897b67',
    accent: '#b55738',
    accentStrong: '#984329',
    accentSoft: 'rgba(181, 87, 56, 0.12)',
    line: 'rgba(88, 67, 39, 0.14)',
    selection: 'rgba(193, 113, 72, 0.25)',
    dock: '#fbf5e9',
    dockBorder: 'rgba(88, 67, 39, 0.12)',
  },
  sage: {
    label: '护眼',
    hint: '青苔与晨光',
    stage: '#e3e7d9',
    paper: '#f5f7ee',
    ink: '#2f3529',
    inkSoft: '#4d5643',
    muted: '#7a846e',
    accent: '#9b5a3d',
    accentStrong: '#82472e',
    accentSoft: 'rgba(155, 90, 61, 0.12)',
    line: 'rgba(56, 68, 44, 0.16)',
    selection: 'rgba(155, 90, 61, 0.22)',
    dock: '#f4f6ea',
    dockBorder: 'rgba(56, 68, 44, 0.14)',
  },
  night: {
    label: '夜读',
    hint: '只留一盏灯',
    stage: '#15120f',
    paper: '#211d18',
    ink: '#d9cebc',
    inkSoft: '#b7aa94',
    muted: '#8e826f',
    accent: '#d98f66',
    accentStrong: '#e9a27b',
    accentSoft: 'rgba(217, 143, 102, 0.16)',
    line: 'rgba(235, 220, 195, 0.14)',
    selection: 'rgba(217, 143, 102, 0.35)',
    dock: '#26211b',
    dockBorder: 'rgba(235, 220, 195, 0.12)',
  },
}

export const READER_THEME_ORDER: ReaderThemeName[] = ['paper', 'sage', 'night']

export const FONT_STACKS: Record<FontKey, { label: string; stack: string }> = {
  serif: {
    label: '宋体',
    stack:
      '"Noto Serif SC Variable", "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif',
  },
  sans: {
    label: '黑体',
    stack:
      '"Noto Sans SC Variable", "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "SimHei", sans-serif',
  },
  kai: {
    label: '楷体',
    stack: '"LXGW WenKai Screen", "Kaiti SC", "STKaiti", "KaiTi", "KaiTi_GB2312", "Noto Serif SC Variable", serif',
  },
  fangsong: {
    label: '仿宋',
    stack: '"FangSong", "STFangsong", "FangSong_GB2312", "Noto Serif SC Variable", serif',
  },
}

export const PAGE_WIDTH_PX: Record<PageWidth, number> = {
  narrow: 640,
  standard: 760,
  wide: 920,
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: 'paper',
  fontKey: 'serif',
  fontSize: 19,
  lineHeight: 1.9,
  pageWidth: 'standard',
  pdfFit: 'page',
  pdfZoom: 1,
}

export const PDF_ZOOM_MIN = 0.6
export const PDF_ZOOM_MAX = 2.4
export const PDF_ZOOM_STEP = 0.1

export const READER_SETTINGS_KEY = 'shiye-reader-settings-v1'

export function readerCssVars(theme: ReaderThemeName): CSSProperties {
  const palette = THEMES[theme]
  return {
    '--reader-stage': palette.stage,
    '--reader-paper': palette.paper,
    '--reader-ink': palette.ink,
    '--reader-ink-soft': palette.inkSoft,
    '--reader-muted': palette.muted,
    '--reader-accent': palette.accent,
    '--reader-accent-strong': palette.accentStrong,
    '--reader-accent-soft': palette.accentSoft,
    '--reader-line': palette.line,
    '--reader-selection': palette.selection,
    '--reader-dock': palette.dock,
    '--reader-dock-border': palette.dockBorder,
    colorScheme: theme === 'night' ? 'dark' : 'light',
  } as CSSProperties
}
