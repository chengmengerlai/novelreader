import { useCallback, useEffect, useState } from 'react'
import type {
  FontKey,
  FontSource,
  PageWidth,
  PdfFit,
  PdfPageMode,
  ReaderSettings,
  ReaderThemeName,
} from '../types'
import {
  DEFAULT_SETTINGS,
  PAGE_WIDTH_PX,
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  READER_SETTINGS_KEY,
  READER_THEME_ORDER,
  THEMES,
} from '../lib/theme'
import { FONT_STACKS, isBundledFontKey } from '../lib/fonts'
import { clamp } from '../lib/utils'

function sanitize(raw: Partial<ReaderSettings> | null | undefined): ReaderSettings {
  const value = raw ?? {}
  const theme = READER_THEME_ORDER.includes(value.theme as ReaderThemeName)
    ? (value.theme as ReaderThemeName)
    : DEFAULT_SETTINGS.theme
  const requestedFontKey =
    value.fontKey && value.fontKey in FONT_STACKS ? (value.fontKey as FontKey) : undefined
  let fontKey = requestedFontKey ?? DEFAULT_SETTINGS.fontKey
  const fontSource: FontSource =
    value.fontSource === 'bundled' || value.fontSource === 'system'
      ? value.fontSource
      : requestedFontKey && !isBundledFontKey(requestedFontKey)
        ? 'system'
        : DEFAULT_SETTINGS.fontSource
  if (fontSource === 'bundled' && !isBundledFontKey(fontKey)) {
    fontKey = DEFAULT_SETTINGS.fontKey
  }
  const pageWidth =
    value.pageWidth && value.pageWidth in PAGE_WIDTH_PX
      ? (value.pageWidth as PageWidth)
      : DEFAULT_SETTINGS.pageWidth
  const pdfPageMode: PdfPageMode =
    value.pdfPageMode === 'horizontal' ? 'horizontal' : DEFAULT_SETTINGS.pdfPageMode
  const pdfFit: PdfFit = value.pdfFit === 'width' ? 'width' : 'page'
  return {
    theme: theme in THEMES ? theme : 'paper',
    fontSource,
    fontKey,
    fontSize: clamp(Number(value.fontSize) || DEFAULT_SETTINGS.fontSize, 14, 30),
    lineHeight: clamp(Number(value.lineHeight) || DEFAULT_SETTINGS.lineHeight, 1.4, 2.5),
    pageWidth,
    pdfPageMode,
    pdfFit,
    pdfZoom: clamp(
      Number(value.pdfZoom) || DEFAULT_SETTINGS.pdfZoom,
      PDF_ZOOM_MIN,
      PDF_ZOOM_MAX,
    ),
  }
}

function loadSettings() {
  try {
    const raw = window.localStorage.getItem(READER_SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    return sanitize(JSON.parse(raw) as Partial<ReaderSettings>)
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function useReaderSettings() {
  const [settings, setSettings] = useState<ReaderSettings>(loadSettings)

  useEffect(() => {
    try {
      window.localStorage.setItem(READER_SETTINGS_KEY, JSON.stringify(settings))
    } catch {
      // Private mode or full storage — reading still works for this session.
    }
  }, [settings])

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((current) => sanitize({ ...current, ...patch }))
  }, [])

  const resetSettings = useCallback(() => {
    setSettings({ ...DEFAULT_SETTINGS })
  }, [])

  return { settings, updateSettings, resetSettings }
}
