interface SpinnerMessage {
  canvas: OffscreenCanvas
  size: number
  dpr: number
  color: string
  duration: number
}

self.addEventListener('message', (event) => {
  const { canvas, size, dpr, color, duration } = event.data as SpinnerMessage
  const context = canvas.getContext('2d')
  if (!context) return

  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  const strokeWidth = Math.max(1.35, size / 12)
  const radius = size / 2 - strokeWidth / 2 - Math.max(0.6, size * 0.03)
  const startedAt = performance.now()
  let ready = false

  const paint = (now: number) => {
    const angle = (((now - startedAt) % duration) / duration) * Math.PI * 2
    context.clearRect(0, 0, size, size)
    context.beginPath()
    context.arc(
      size / 2,
      size / 2,
      radius,
      -Math.PI / 2 + angle,
      -Math.PI / 2 + angle + Math.PI * 1.5,
    )
    context.strokeStyle = color
    context.lineWidth = strokeWidth
    context.lineCap = 'round'
    context.stroke()
    if (!ready) {
      ready = true
      self.postMessage('ready')
    }
    requestAnimationFrame(paint)
  }

  requestAnimationFrame(paint)
})
