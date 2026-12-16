import { useEffect, useRef } from 'react'
import { Loader2 } from 'lucide-react'
import SpinnerWorker from '../../workers/loading-spinner.worker?worker'
import { cn } from '../../lib/utils'

interface LoadingSpinnerProps {
  size?: number
  className?: string
}

/**
 * Give the offscreen spinner a chance to start and paint before a large book
 * starts its heavy layout work. If the browser has no OffscreenCanvas support,
 * the timeout is the only cost and the CSS fallback keeps showing.
 */
export async function waitForLoadingSpinnerPaint(timeoutMs = 240) {
  const startedAt = performance.now()
  const readySelector = '.reader-status-overlay .loading-spinner[data-offscreen="true"]'
  while (performance.now() - startedAt < timeoutMs) {
    if (document.querySelector(readySelector)) break
    await new Promise((resolve) => window.setTimeout(resolve, 8))
  }
  await new Promise<void>((resolve) => {
    let frames = 0
    const tick = () => {
      frames += 1
      if (frames >= 2) resolve()
      else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

/**
 * Loading indicators must keep moving while a big book is being laid out.
 * OffscreenCanvas draws the ring on a worker thread, independent of the main
 * thread where TXT parsing and pagination run. Browsers without support keep
 * using the CSS-animated SVG fallback.
 */
export function LoadingSpinner({ size = 16, className }: LoadingSpinnerProps) {
  const hostRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const canvas = document.createElement('canvas')
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
    const pixels = Math.round(size * dpr)
    canvas.width = pixels
    canvas.height = pixels
    canvas.style.width = `${size}px`
    canvas.style.height = `${size}px`
    canvas.style.display = 'block'
    canvas.setAttribute('aria-hidden', 'true')
    if (typeof canvas.transferControlToOffscreen !== 'function') return

    let worker: Worker | null = null
    const showFallback = () => {
      worker?.terminate()
      worker = null
      canvas.remove()
      delete host.dataset.offscreen
    }

    try {
      const offscreen = canvas.transferControlToOffscreen()
      worker = new SpinnerWorker()
      worker.addEventListener('message', (event) => {
        if (event.data === 'ready') {
          host.append(canvas)
          host.dataset.offscreen = 'true'
        }
      })
      worker.addEventListener('error', showFallback)
      worker.postMessage(
        {
          canvas: offscreen,
          size,
          dpr,
          color: getComputedStyle(host).color,
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1400 : 1000,
        },
        [offscreen],
      )
    } catch {
      showFallback()
    }

    return () => {
      worker?.terminate()
      worker = null
      canvas.remove()
      delete host.dataset.offscreen
    }
  }, [size])

  return (
    <span
      ref={hostRef}
      className={cn('loading-spinner', className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <Loader2 size={size} className="animate-spin loading-spinner-fallback" />
    </span>
  )
}
