/**
 * Cover images inside EPUBs can be huge (several MB). We keep a compact JPEG
 * in IndexedDB so the library renders instantly and stays within quota.
 */
export async function imageUrlToCoverDataUrl(
  url: string,
  options: { maxHeight?: number; maxWidth?: number } = {},
): Promise<string | undefined> {
  const { maxHeight = 680, maxWidth = 1000 } = options
  try {
    const response = await fetch(url)
    if (!response.ok) return undefined
    const blob = await response.blob()
    const bitmap = await createImageBitmap(blob)
    try {
      if (!bitmap.width || !bitmap.height) return undefined
      const scale = Math.min(1, maxHeight / bitmap.height, maxWidth / bitmap.width)
      const width = Math.max(1, Math.round(bitmap.width * scale))
      const height = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) return undefined
      context.fillStyle = '#efe4cf'
      context.fillRect(0, 0, width, height)
      context.drawImage(bitmap, 0, 0, width, height)
      return canvas.toDataURL('image/jpeg', 0.84)
    } finally {
      bitmap.close()
    }
  } catch {
    return undefined
  }
}
