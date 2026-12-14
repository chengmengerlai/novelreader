import type { RefObject } from 'react'
import type {
  BookMeta,
  BookViewHandle,
  ReaderSettings,
  ReaderViewState,
} from '../../types'

export interface ReaderViewProps {
  book: BookMeta
  blob: Blob
  settings: ReaderSettings
  onStateChange: (state: ReaderViewState) => void
  handleRef: RefObject<BookViewHandle | null>
  /** Optional handler for shortcuts that are pressed while an EPUB iframe has focus. */
  onShortcut?: (key: string) => boolean
}
