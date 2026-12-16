import { useCallback, useEffect, useState } from 'react'
import type {
  FontKey,
  PageWidth,
  PdfFit,
  ReaderSettings,
  ReaderThemeName,
} from '../types'
import {
  DEFAULT_SETTINGS,
  FONT_STACKS,
  PAGE_WIDTH_PX,
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  READER_SETTINGS_KEY,
  READER_THEME_ORDER,
  THEMES,
} from '../lib/theme'
import { clamp } from '../lib/utils'

function sanitize(raw: Partial<ReaderSettings> | null | undefined): ReaderSettings {
  const value = raw ?? {}
  const theme = READER_THEME_ORDER.includes(value.theme as ReaderThemeName)
    ? (value.theme as ReaderThemeName)
    : DEFAULT_SETTINGS.theme
  const fontKey = value.fontKey && value.fontKey in FONT_STACKS ? (value.fontKey as FontKey) : DEFAULT_SETTINGS.fontKey
  const pageWidth =
    value.pageWidth && value.pageWidth in PAGE_WIDTH_PX
      ? (value.pageWidth as PageWidth)
      : DEFAULT_SETTINGS.pageWidth
  const pdfFit: PdfFit = value.pdfFit === 'width' ? 'width' : 'page'
  return {
    theme: theme in THEMES ? theme : 'paper',
    fontKey,
    fontSize: clamp(Number(value.fontSize) || DEFAULT_SETTINGS.fontSize, 14, 30),
    lineHeight: clamp(Number(value.lineHeight) || DEFAULT_SETTINGS.lineHeight, 1.4, 2.5),
    pageWidth,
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
