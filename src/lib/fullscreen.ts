interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null
  webkitFullscreenEnabled?: boolean
  webkitExitFullscreen?: () => Promise<void> | void
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void
}

export function getFullscreenElement(): Element | null {
  const doc = document as FullscreenDocument
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null
}

export function isFullscreenSupported(): boolean {
  const doc = document as FullscreenDocument
  const root = document.documentElement as FullscreenElement
  const canRequest =
    typeof root.requestFullscreen === 'function' ||
    typeof root.webkitRequestFullscreen === 'function'
  const canExit =
    typeof doc.exitFullscreen === 'function' ||
    typeof doc.webkitExitFullscreen === 'function'
  const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true
  return canRequest && canExit && enabled
}

export async function requestDocumentFullscreen(): Promise<void> {
  const root = document.documentElement as FullscreenElement
  if (typeof root.requestFullscreen === 'function') {
    await root.requestFullscreen()
    return
  }
  if (typeof root.webkitRequestFullscreen === 'function') {
    await root.webkitRequestFullscreen()
    return
  }
  throw new Error('Fullscreen API is unavailable')
}

export async function exitDocumentFullscreen(): Promise<void> {
  const doc = document as FullscreenDocument
  if (typeof doc.exitFullscreen === 'function') {
    await doc.exitFullscreen()
    return
  }
  if (typeof doc.webkitExitFullscreen === 'function') {
    await doc.webkitExitFullscreen()
    return
  }
  throw new Error('Fullscreen API is unavailable')
}
