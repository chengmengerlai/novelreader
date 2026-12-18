import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const artifacts = path.join(root, '.tools', 'screenshots')
fs.mkdirSync(artifacts, { recursive: true })
for (const name of fs.readdirSync(artifacts)) {
  if (name.endsWith('.png')) fs.rmSync(path.join(artifacts, name), { force: true })
}

const baseUrl = process.env.APP_URL || 'http://127.0.0.1:5173/'
const sampleDir = path.join(root, 'samples')
const sampleTxt = path.join(sampleDir, '纸上的灯.txt')
const sampleEpub = path.join(sampleDir, '纸上的灯.epub')
const samplePdf = path.join(sampleDir, '纸上的灯.pdf')

const failures = []
const consoleErrors = []
const consoleWarnings = []
let shotIndex = 0

function fail(message) {
  failures.push(message)
  console.error(`FAIL: ${message}`)
}

function check(condition, message) {
  if (!condition) fail(message)
  else console.log(`ok: ${message}`)
}

function attachDiagnostics(page, label) {
  page.on('pageerror', (error) => {
    consoleErrors.push(`[${label}] pageerror: ${error.stack || error.message}`)
  })
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(`[${label}] console.error: ${message.text()}`)
    } else if (message.type() === 'warning') {
      consoleWarnings.push(`[${label}] console.warn: ${message.text()}`)
    }
  })
}

async function shot(page, name, options = {}) {
  shotIndex += 1
  const file = path.join(artifacts, `${String(shotIndex).padStart(2, '0')}-${name}.png`)
  await page.screenshot({ path: file, ...options })
  return file
}

async function waitForNoOverlay(page, format) {
  await page.waitForSelector(`.reader-root[data-format="${format}"]`, { timeout: 15000 })
  await page.waitForFunction(
    () => !document.querySelector('.reader-root .reader-status-overlay'),
    undefined,
    { timeout: 45000 },
  )
}

async function dockLabel(page) {
  return (await page.locator('.dock-label').innerText()).replace(/\s+/g, ' ').trim()
}

async function waitForDockPage(page, expected) {
  await page.waitForFunction(
    (number) => {
      const label = document.querySelector('.dock-label')?.textContent || ''
      const match = label.match(/第\s*(\d+)\s*\//)
      return Boolean(match && Number(match[1]) === number)
    },
    expected,
    { timeout: 10000 },
  )
}

async function pdfScrollMetrics(page) {
  return page.locator('.pdf-viewport').evaluate((element) => ({
    top: element.scrollTop,
    max: Math.max(0, element.scrollHeight - element.clientHeight),
  }))
}

async function swipeTouch(page, cdp, startX, startY, endX, endY) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: startX, y: startY }],
  })
  for (let step = 1; step <= 8; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        {
          x: startX + ((endX - startX) * step) / 8,
          y: startY + ((endY - startY) * step) / 8,
        },
      ],
    })
    await page.waitForTimeout(16)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

async function txtColumnsAligned(page) {
  return page.evaluate(() => {
    const scroll = document.querySelector('.txt-scroll')
    if (!scroll) return false
    const bounds = scroll.getBoundingClientRect()
    for (const element of scroll.querySelectorAll('.txt-flow p, .txt-flow h2')) {
      for (const rect of element.getClientRects()) {
        if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) continue
        const visible = Math.min(rect.right, bounds.right) - Math.max(rect.left, bounds.left)
        if (visible > 1 && (rect.left < bounds.left - 1 || rect.right > bounds.right + 1)) {
          return false
        }
      }
    }
    return true
  })
}

async function closeSidePanel(page) {
  if (await page.locator('.side-panel').count()) {
    await page.keyboard.press('Escape')
    await page.waitForSelector('.side-panel', { state: 'detached', timeout: 5000 }).catch(() => {})
  }
}

async function closeSettings(page) {
  if (await page.locator('.settings-panel').count()) {
    await page.locator('.settings-panel button[aria-label="关闭设置"]').click()
    await page.waitForSelector('.settings-panel', { state: 'detached', timeout: 5000 }).catch(() => {})
  }
}

async function backToLibrary(page) {
  await page.getByRole('button', { name: '返回书架' }).click()
  await page.waitForSelector('.library-page', { timeout: 10000 })
  await page.waitForTimeout(250)
}

async function openBookByFormat(page, format) {
  const card = page.locator('.book-card').filter({ has: page.locator(`.format-badge-${format}`) })
  await card.first().waitFor({ state: 'visible', timeout: 15000 })
  await card.first().locator('.book-cover-button').click()
  await waitForNoOverlay(page, format)
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const page = await context.newPage()
  attachDiagnostics(page, 'desktop')

  await page.goto(baseUrl, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForSelector('.library-page')
  await page.waitForTimeout(400)
  await shot(page, 'library-empty', { fullPage: true })
  const rootFonts = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement)
    return {
      sans: style.getPropertyValue('--font-sans').trim(),
      display: style.getPropertyValue('--font-display').trim(),
    }
  })
  check(
    rootFonts.sans === 'sans-serif' && rootFonts.display === 'serif',
    'interface typography uses browser serif/sans-serif generics without named font overrides',
  )

  // Add the built-in sample, then import the EPUB and PDF sample files through the file input.
  await page.getByRole('button', { name: '试读样书' }).first().click()
  await page.waitForSelector('.book-card', { timeout: 30000 })
  await page.waitForFunction(() => !document.querySelector('.import-chip'), undefined, { timeout: 30000 })
  check((await page.locator('.book-card').count()) === 1, 'sample TXT can be added from the empty state')

  await page.locator('input[type=file]').setInputFiles([sampleEpub, samplePdf])
  await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 3, undefined, {
    timeout: 90000,
  })
  await page.waitForFunction(() => !document.querySelector('.import-chip'), undefined, { timeout: 30000 })
  await page.waitForTimeout(500)
  check((await page.locator('.format-badge-epub').count()) === 1, 'EPUB file imported')
  check((await page.locator('.format-badge-pdf').count()) === 1, 'PDF file imported')
  check((await page.locator('.book-cover-wrap img').count()) >= 2, 'EPUB/PDF covers were extracted')
  await page.waitForTimeout(3400)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300)
  await shot(page, 'library-filled')

  // Library search and format filters.
  await page.locator('.shelf-search input').fill('纸上')
  check((await page.locator('.book-card').count()) === 3, 'library search matches imported books')
  await page.locator('.shelf-search input').fill('没有这本书')
  await page.waitForSelector('.empty-library-small')
  check((await page.locator('.book-card').count()) === 0, 'library search shows an empty state')
  await page.locator('.shelf-search button[aria-label="清空搜索"]').click()
  await page.locator('.filter-chip', { hasText: 'PDF' }).click()
  check((await page.locator('.book-card').count()) === 1, 'format filter narrows the shelf to PDF')
  await page.locator('.filter-chip', { hasText: '全部' }).click()
  check((await page.locator('.book-card').count()) === 3, 'clearing filters restores the shelf')

  // ---------- TXT ----------
  await openBookByFormat(page, 'txt')
  await page.waitForSelector('.txt-flow p', { timeout: 15000 })
  await page.waitForTimeout(500)
  const systemSerif = await page.evaluate(() => {
    return {
      fontFamily: getComputedStyle(document.querySelector('.txt-flow')).fontFamily,
      settings: JSON.parse(localStorage.getItem('shiye-reader-settings-v1') || '{}'),
      loadedFaces: Array.from(document.fonts)
        .filter((face) => face.status === 'loaded')
        .map((face) => face.family.replace(/["']/g, '')),
      fontAssets: performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((url) => /\.woff2(?:[?#]|$)/i.test(url)),
    }
  })
  check(
    systemSerif.settings.fontSource === 'system' &&
      systemSerif.settings.fontKey === 'serif' &&
      systemSerif.fontFamily.trim() === 'serif' &&
      !systemSerif.fontFamily.includes('Noto Serif SC Variable') &&
      !systemSerif.loadedFaces.includes('Noto Serif SC Variable') &&
      systemSerif.fontAssets.length === 0,
    'new readers default to system serif without downloading a bundled font',
  )
  const txtStart = await dockLabel(page)
  console.log('TXT dock:', txtStart)
  check(/第 1 \/ \d+ 页/.test(txtStart), 'TXT opens on page 1 with a page count')
  check((await page.locator('.txt-chapter-title').count()) === 5, 'TXT chapter detection finds 5 chapters')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(300)
  check((await dockLabel(page)) === txtStart, 'ArrowDown does not turn TXT pages')
  await shot(page, 'reader-txt')

  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(450)
  const txtNext = await dockLabel(page)
  check(txtNext !== txtStart, 'ArrowRight turns a TXT page')
  const scrollLeft = await page.locator('.txt-scroll').evaluate((element) => element.scrollLeft)
  check(scrollLeft > 0, 'TXT columns scroll horizontally when turning pages')

  // Fractional reading widths used to accumulate a per-page column offset.
  await page.setViewportSize({ width: 1152, height: 864 })
  await page.waitForTimeout(600)
  await page.locator('.dock-position').click()
  await page.waitForSelector('.modal-card')
  await page.getByRole('button', { name: '跳到第 8 页' }).click()
  await page.waitForSelector('.modal-card', { state: 'detached' })
  await page.waitForTimeout(450)
  check(await txtColumnsAligned(page), 'TXT page columns stay aligned at fractional widths')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.waitForTimeout(500)

  await page.getByRole('button', { name: '打开目录' }).click()
  await page.waitForSelector('.side-panel')
  await page.waitForTimeout(340)
  check((await page.locator('.toc-item').count()) === 5, 'TXT TOC lists all chapters')
  await page.locator('.toc-item', { hasText: '第二章 雨夜来客' }).click()
  await page.waitForTimeout(450)
  const afterToc = await dockLabel(page)
  check(afterToc !== txtNext, 'clicking a TOC entry jumps to that chapter')
  await shot(page, 'reader-txt-toc')
  await closeSidePanel(page)

  await page.locator('.dock-position').click()
  await page.waitForSelector('.modal-card')
  await page.waitForTimeout(320)
  await shot(page, 'page-picker')
  await page.locator('#page-picker-input').fill('3')
  await page.locator('.modal-foot .btn-primary').click()
  await page.waitForSelector('.modal-card', { state: 'detached' })
  await page.waitForTimeout(400)
  const afterPicker = await dockLabel(page)
  check(/第 3 \/ \d+ 页/.test(afterPicker), 'page picker jumps to page 3')

  // Bookmark the current page, then verify the bookmark list.
  await page.locator('.reader-tool[aria-label*="添加书签"]').click()
  await page.waitForTimeout(350)
  check((await page.locator('.reader-tool[aria-label*="移除当前页书签"]').count()) === 1, 'bookmark button toggles on')
  await page.getByRole('button', { name: '打开目录' }).click()
  await page.getByRole('tab', { name: /^书签/ }).click()
  await page.waitForSelector('.bookmark-row')
  await page.waitForTimeout(300)
  check((await page.locator('.bookmark-row').count()) === 1, 'bookmark appears in the bookmark tab')
  await shot(page, 'reader-bookmarks')
  await closeSidePanel(page)

  // Search TXT.
  await page.getByRole('button', { name: '搜索书中内容' }).click()
  await page.waitForSelector('.search-field input')
  await page.waitForTimeout(300)
  await page.locator('.search-field input').fill('旧书')
  await page.waitForSelector('.search-hit', { timeout: 8000 })
  const txtHits = await page.locator('.search-hit').count()
  check(txtHits > 0, 'TXT search returns results')
  await shot(page, 'reader-search')
  await page.locator('.search-hit').first().click()
  await page.waitForTimeout(450)
  await closeSidePanel(page)

  // Settings: switch to night mode, then back.
  await page.getByRole('button', { name: '阅读设置' }).click()
  await page.waitForSelector('.settings-panel')
  await page.waitForTimeout(340)
  await shot(page, 'reader-settings')
  await page.getByRole('button', { name: /^夜读主题/ }).click()
  await page.waitForTimeout(350)
  check((await page.locator('.reader-root').getAttribute('data-theme')) === 'night', 'night theme applies')
  await closeSettings(page)
  await page.waitForTimeout(350)
  await shot(page, 'reader-txt-night')
  await page.getByRole('button', { name: '阅读设置' }).click()
  await page.waitForSelector('.settings-panel')
  await page.getByRole('button', { name: /^米黄主题/ }).click()
  check(
    (await page.locator('.font-source button', { hasText: '预装字体' }).count()) === 1 &&
      (await page.locator('.font-source button', { hasText: '打包字体' }).count()) === 0 &&
      (await page.locator('.font-source button', { hasText: '系统字体' }).getAttribute('aria-pressed')) === 'true' &&
      (await page.locator('.pdf-page-mode').count()) === 0,
    'settings name the embedded fonts 预装字体 and default to system fonts',
  )
  await page.getByRole('button', { name: /预装字体/ }).click()
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.txt-flow')).fontFamily.includes('Noto Serif SC Variable'),
  )
  await page.locator('.font-card', { hasText: '黑体' }).click()
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.txt-flow')).fontFamily.includes('Noto Sans SC Variable'),
  )
  const bundledSans = await page.evaluate(async () => {
    await document.fonts.load('700 18px "Noto Sans SC Variable"', '思源黑体')
    const fontFaces = Array.from(document.fonts).filter(
      (face) =>
        face.family.replace(/["']/g, '') === 'Noto Sans SC Variable' &&
        face.status === 'loaded',
    )
    const fontAssets = performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((url) => /notosanssc-vf[^/]*\.woff2/i.test(url))
    return {
      loadedFaces: fontFaces.length,
      fontAssets: fontAssets.length,
      allLocal:
        fontAssets.length > 0 &&
        fontAssets.every((url) => new URL(url).origin === location.origin),
    }
  })
  check(
    bundledSans.loadedFaces > 0 &&
      bundledSans.fontAssets > 0 &&
      bundledSans.allLocal,
    'bundled Noto Sans SC WOFF2 loads locally for the sans reader font',
  )
  await page.getByRole('button', { name: /系统字体/ }).click()
  await page.waitForFunction(() => {
    const family = getComputedStyle(document.querySelector('.txt-flow')).fontFamily
    return !family.includes('Noto Sans SC Variable') && !family.includes('Noto Serif SC Variable')
  })
  await page.locator('.font-card', { hasText: '楷体' }).click()
  const systemFont = await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem('shiye-reader-settings-v1') || '{}')
    return {
      fontFamily: getComputedStyle(document.querySelector('.txt-flow')).fontFamily,
      fontSource: settings.fontSource,
      fontKey: settings.fontKey,
    }
  })
  check(
    systemFont.fontSource === 'system' &&
      systemFont.fontKey === 'kai' &&
      systemFont.fontFamily.includes('KaiTi') &&
      !systemFont.fontFamily.includes('Noto Serif SC Variable') &&
      !systemFont.fontFamily.includes('Noto Sans SC Variable'),
    'system font mode applies local KaiTi without referencing bundled Noto fonts',
  )
  await page.getByRole('button', { name: /预装字体/ }).click()
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.txt-flow')).fontFamily.includes('Noto Serif SC Variable'),
  )
  const bundledAgain = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('shiye-reader-settings-v1') || '{}'),
  )
  check(
    bundledAgain.fontSource === 'bundled' && bundledAgain.fontKey === 'serif',
    'switching from a system-only font to 预装字体 uses Noto Serif',
  )
  await page.locator('.font-card', { hasText: '宋体' }).click()
  await closeSettings(page)

  await backToLibrary(page)
  await page.waitForSelector('.book-card')

  // ---------- EPUB ----------
  await openBookByFormat(page, 'epub')
  await page.waitForSelector('.epub-surface iframe', { timeout: 20000 })
  await page.waitForTimeout(600)
  const epubStart = await dockLabel(page)
  console.log('EPUB dock:', epubStart)
  const epubIframe = page.frameLocator('.epub-surface iframe').first()
  check((await epubIframe.locator('body').count()) === 1, 'EPUB renders inside an iframe')
  await shot(page, 'reader-epub')

  await page.getByRole('button', { name: '打开目录' }).click()
  await page.waitForSelector('.side-panel')
  await page.waitForTimeout(340)
  check((await page.locator('.toc-item').count()) === 5, 'EPUB TOC lists all chapters')
  await shot(page, 'reader-epub-toc')
  await page.locator('.toc-item', { hasText: '序章' }).click()
  await page.waitForTimeout(800)
  const epubChapter = page.frameLocator('.epub-surface iframe').first()
  const chapterTitle = await epubChapter.locator('h1').first().innerText().catch(() => '')
  check(chapterTitle.includes('序章') || chapterTitle.includes('灯亮之前'), 'EPUB TOC jump renders the chosen chapter')
  await closeSidePanel(page)

  // EPUB page turning, including after location generation.
  await page
    .waitForFunction(
      () => /\/\s*\d+\s*页/.test(document.querySelector('.dock-label')?.textContent || ''),
      undefined,
      { timeout: 15000 },
    )
    .catch(() => {})
  await page.waitForTimeout(350)
  const epubBeforeTurn = await dockLabel(page)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(800)
  const epubAfterTurn = await dockLabel(page)
  check(epubAfterTurn !== epubBeforeTurn, 'EPUB ArrowRight turns a page')

  // Focus inside the EPUB iframe should still support keyboard page turns.
  await page.frameLocator('.epub-surface iframe').first().locator('body').click({
    position: { x: 300, y: 360 },
  })
  await page.waitForTimeout(300)
  const epubBeforeIframeTurn = await dockLabel(page)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(800)
  const epubAfterIframeTurn = await dockLabel(page)
  check(
    epubAfterIframeTurn !== epubBeforeIframeTurn,
    'EPUB keyboard page turn works while the iframe has focus',
  )

  // EPUB font-size reflow.
  await page.getByRole('button', { name: '阅读设置' }).click()
  await page.waitForSelector('.settings-panel')
  await page.waitForTimeout(320)
  const increase = page.locator('.settings-panel button[aria-label="增大"]')
  await increase.click()
  await increase.click()
  await page.waitForTimeout(900)
  const epubAfterFont = await dockLabel(page)
  console.log('EPUB dock after font change:', epubAfterFont)
  check(/\/\s*\d+\s*页/.test(epubAfterFont), 'EPUB still has a valid page count after reflow')
  await closeSettings(page)
  await page.waitForTimeout(500)
  const epubBeforeReflowTurn = await dockLabel(page)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(800)
  const epubAfterReflowTurn = await dockLabel(page)
  const epubStillRendered = (await page.locator('.epub-surface iframe').count()) > 0
  check(
    epubAfterReflowTurn !== epubBeforeReflowTurn && epubStillRendered,
    'EPUB page turning still works after font-size reflow',
  )
  await page.getByRole('button', { name: '阅读设置' }).click()
  await page.waitForSelector('.settings-panel')
  await page.getByRole('button', { name: '恢复默认设置' }).click()
  await closeSettings(page)

  // EPUB search.
  await page.getByRole('button', { name: '搜索书中内容' }).click()
  await page.waitForSelector('.search-field input')
  await page.waitForTimeout(300)
  await page.locator('.search-field input').fill('旧书')
  await page.waitForSelector('.search-hit', { timeout: 20000 })
  const epubHits = await page.locator('.search-hit').count()
  check(epubHits > 0, 'EPUB full-text search returns results')
  await shot(page, 'reader-epub-search')
  await page.locator('.search-hit').first().click()
  await page.waitForTimeout(700)
  await closeSidePanel(page)

  await backToLibrary(page)
  await page.waitForSelector('.book-card')

  // ---------- PDF ----------
  await openBookByFormat(page, 'pdf')
  await page.waitForSelector('.pdf-stack-page[data-page-number="1"] .pdf-canvas.is-ready', {
    timeout: 30000,
  })
  await page.waitForFunction(() => document.querySelectorAll('.pdf-stack-page').length === 9)
  await page.waitForTimeout(500)
  const pdfStart = await dockLabel(page)
  console.log('PDF dock:', pdfStart)
  check(/第 1 \/ 9 页/.test(pdfStart), 'PDF opens on page 1 of 9')
  const initialPdfMode = await page.evaluate(() => {
    const viewport = document.querySelector('.pdf-viewport')
    const settings = JSON.parse(localStorage.getItem('shiye-reader-settings-v1') || '{}')
    const pages = Array.from(document.querySelectorAll('.pdf-stack-page'))
    const stack = document.querySelector('.pdf-page-stack')
    return {
      mode: viewport?.dataset.pageMode,
      setting: settings.pdfPageMode,
      pageCount: pages.length,
      direction: stack ? getComputedStyle(stack).flexDirection : '',
      borders: pages.map((element) => ({
        top: element.offsetTop,
        bottom: element.offsetTop + element.offsetHeight,
        height: element.offsetHeight,
        left: element.offsetLeft,
        width: element.offsetWidth,
      })),
    }
  })
  check(
    initialPdfMode.mode === 'vertical' &&
      initialPdfMode.setting === 'vertical' &&
      initialPdfMode.pageCount === 9 &&
      initialPdfMode.direction === 'column' &&
      initialPdfMode.borders.every(
        (rect, index) =>
          index === 0 ||
          (rect.top >= initialPdfMode.borders[index - 1].bottom &&
            Math.abs(rect.left + rect.width / 2 - (initialPdfMode.borders[0].left + initialPdfMode.borders[0].width / 2)) < 2),
      ),
    'PDF defaults to a vertically stacked, ordered page layout with a PDF-only mode setting',
    initialPdfMode,
  )
  await shot(page, 'reader-pdf')

  // PDF.js paints a text layer over the canvas. Verify it stays aligned and
  // that real browser selection + Ctrl+C still copies the page's text.
  await page.locator('.reader-dock .dock-arrow[aria-label="下一页"]').click()
  await waitForDockPage(page, 2)
  await page.waitForSelector('.pdf-stack-page[data-page-number="2"] .pdf-canvas.is-ready', {
    timeout: 10000,
  })
  await page.waitForSelector('.pdf-stack-page[data-page-number="2"] .pdf-text-layer span', {
    timeout: 10000,
  })
  await page.waitForTimeout(400)
  const secondPagePosition = await page.evaluate(() => {
    const viewport = document.querySelector('.pdf-viewport')
    const page = document.querySelector('.pdf-stack-page[data-page-number="2"]')
    return {
      pageTop: page.getBoundingClientRect().top - viewport.getBoundingClientRect().top,
      scrollTop: viewport.scrollTop,
      dock: document.querySelector('.dock-label')?.textContent || '',
    }
  })
  check(
    secondPagePosition.scrollTop > 50 &&
      secondPagePosition.pageTop > 10 &&
      secondPagePosition.pageTop < 40,
    'vertical PDF navigation scrolls the target page into view',
    secondPagePosition,
  )
  const pdfTextGeometry = await page.evaluate(() => {
    const page = document.querySelector('.pdf-stack-page[data-page-number="2"]')
    const canvas = page.querySelector('.pdf-canvas').getBoundingClientRect()
    const layer = page.querySelector('.pdf-text-layer').getBoundingClientRect()
    return {
      canvas: { x: canvas.x, y: canvas.y, width: canvas.width, height: canvas.height },
      layer: { x: layer.x, y: layer.y, width: layer.width, height: layer.height },
      spans: page.querySelectorAll('.pdf-text-layer span').length,
    }
  })
  check(
    pdfTextGeometry.spans > 0 &&
      Math.abs(pdfTextGeometry.canvas.x - pdfTextGeometry.layer.x) < 1.5 &&
      Math.abs(pdfTextGeometry.canvas.y - pdfTextGeometry.layer.y) < 1.5 &&
      Math.abs(pdfTextGeometry.canvas.width - pdfTextGeometry.layer.width) < 2 &&
      Math.abs(pdfTextGeometry.canvas.height - pdfTextGeometry.layer.height) < 2,
    'PDF text layer is laid out over the matching canvas area',
  )
  const pageTwoTextLayer = page.locator(
    '.pdf-stack-page[data-page-number="2"] .pdf-text-layer',
  )
  const pdfSelected = await pageTwoTextLayer.evaluate((layer) => {
    const range = document.createRange()
    range.selectNodeContents(layer)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    return selection?.toString() || ''
  })
  await page.keyboard.press('Control+C')
  await page.waitForTimeout(250)
  const pdfCopied = await page.evaluate(() =>
    navigator.clipboard.readText().catch(() => ''),
  )
  check(
    pdfSelected.trim().length > 20 && pdfCopied.trim().length > 20,
    'PDF text can be selected and copied with Ctrl+C',
  )
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await page.locator('.reader-dock .dock-arrow[aria-label="上一页"]').click()
  await page.waitForFunction(
    () => (document.querySelector('.dock-label')?.textContent || '').includes('第 1 / 9 页'),
    undefined,
    { timeout: 10000 },
  )
  await page.waitForTimeout(350)

  await page.getByRole('button', { name: '打开目录' }).click()
  await page.waitForSelector('.side-panel')
  await page.waitForTimeout(340)
  const pdfToc = await page.locator('.toc-item').count()
  check(pdfToc >= 5, 'PDF outline is exposed as the TOC')
  await shot(page, 'reader-pdf-toc')
  await page.locator('.toc-item', { hasText: '第二章' }).click()
  await page.waitForTimeout(900)
  const pdfAfterToc = await dockLabel(page)
  check(pdfAfterToc !== pdfStart, 'PDF TOC entry jumps to a different page')
  await closeSidePanel(page)

  await page.locator('.dock-position').click()
  await page.waitForSelector('.modal-card')
  await page.locator('#page-picker-input').fill('5')
  await page.locator('.modal-foot .btn-primary').click()
  await page.waitForSelector('.modal-card', { state: 'detached' })
  await page.waitForTimeout(900)
  const pdfPageFive = await dockLabel(page)
  check(/第 5 \/ 9 页/.test(pdfPageFive), 'PDF page picker jumps to page 5')

  // PDF reading settings: fit mode and zoom.
  await page.getByRole('button', { name: '阅读设置' }).click()
  await page.waitForSelector('.settings-panel')
  await page.waitForTimeout(320)
  check(
    (await page.locator('.pdf-page-mode button', { hasText: '竖向翻页' }).getAttribute('aria-pressed')) === 'true' &&
      (await page.locator('.pdf-page-mode button', { hasText: '横向翻页' }).getAttribute('aria-pressed')) === 'false' &&
      (await page.locator('.font-source').count()) === 0,
    'PDF settings expose a page-mode choice separate from the text-only font controls',
  )
  await page.getByRole('button', { name: '适应宽度' }).click()
  await page.waitForSelector('.pdf-stack-page[data-page-number="5"] .pdf-canvas.is-ready', {
    timeout: 10000,
  })
  await page.locator('.settings-panel button[aria-label="增大"]').click()
  await page.waitForTimeout(700)
  await shot(page, 'reader-pdf-settings')
  check(
    (await page.locator('.pdf-stack-page[data-page-number="5"] .pdf-canvas.is-ready').count()) === 1 &&
      /第 5 \/ 9 页/.test(await dockLabel(page)),
    'PDF fit width and zoom keep the current stacked page rendered',
  )
  await closeSettings(page)
  await page.getByRole('button', { name: '阅读设置' }).click()
  await page.waitForSelector('.settings-panel')
  await page.getByRole('button', { name: '恢复默认设置' }).click()
  await page.waitForFunction(() => {
    const settings = JSON.parse(localStorage.getItem('shiye-reader-settings-v1') || '{}')
    return settings.pdfPageMode === 'vertical' && settings.pdfFit === 'page' && settings.pdfZoom === 1
  })
  await closeSettings(page)
  await page.waitForSelector('.pdf-stack-page[data-page-number="5"] .pdf-canvas.is-ready', {
    timeout: 10000,
  })
  await page.waitForTimeout(500)

  const pageFiveCanvas = page.locator('.pdf-stack-page[data-page-number="5"] .pdf-canvas')
  const { width: pdfWidthBeforeToolbarZoom } = await pageFiveCanvas.boundingBox()
  await page.getByRole('button', { name: '放大 PDF' }).click()
  await page.waitForFunction(() => document.querySelector('.pdf-zoom-value')?.textContent?.trim() === '110%')
  await page.waitForFunction(
    (width) =>
      (document.querySelector('.pdf-stack-page[data-page-number="5"] .pdf-canvas')
        ?.getBoundingClientRect().width || 0) > width * 1.05,
    pdfWidthBeforeToolbarZoom,
    { timeout: 10000 },
  )
  await page.waitForSelector('.pdf-stack-page[data-page-number="5"] .pdf-canvas.is-ready', {
    timeout: 10000,
  })
  await page.waitForTimeout(350)
  const toolbarZoom = await page.evaluate(() => {
    const page = document.querySelector('.pdf-stack-page[data-page-number="5"]')
    const canvas = page.querySelector('.pdf-canvas')
    const layer = page.querySelector('.pdf-text-layer')
    const canvasRect = canvas.getBoundingClientRect()
    const layerRect = layer.getBoundingClientRect()
    return {
      label: document.querySelector('.pdf-zoom-value')?.textContent?.trim(),
      layerAligned:
        Math.abs(canvasRect.x - layerRect.x) < 1.5 &&
        Math.abs(canvasRect.y - layerRect.y) < 1.5 &&
        Math.abs(canvasRect.width - layerRect.width) < 2 &&
        Math.abs(canvasRect.height - layerRect.height) < 2,
      textLayerVisible: getComputedStyle(layer).visibility === 'visible',
      dock: document.querySelector('.dock-label')?.textContent || '',
    }
  })
  const { width: pdfWidthAfterToolbarZoom } = await pageFiveCanvas.boundingBox()
  check(
    toolbarZoom.label === '110%' &&
      Math.abs(pdfWidthAfterToolbarZoom / pdfWidthBeforeToolbarZoom - 1.1) < 0.02 &&
      toolbarZoom.layerAligned &&
      toolbarZoom.textLayerVisible &&
      /第 5 \/ 9 页/.test(toolbarZoom.dock),
    'PDF zoom toolbar enlarges the page and its text layer proportionally',
  )
  await page.getByRole('button', { name: /当前缩放 110%/ }).click()
  await page.waitForFunction(
    (width) =>
      Math.abs(
        (document.querySelector('.pdf-stack-page[data-page-number="5"] .pdf-canvas')
          ?.getBoundingClientRect().width || 0) - width,
      ) < 1.5,
    pdfWidthBeforeToolbarZoom,
    { timeout: 10000 },
  )
  await page.waitForSelector('.pdf-stack-page[data-page-number="5"] .pdf-canvas.is-ready', {
    timeout: 10000,
  })
  await page.waitForTimeout(350)
  check(
    (await page.locator('.pdf-zoom-value').innerText()).trim() === '100%',
    'PDF zoom percentage restores the page to 100%',
  )

  // Vertical mode is a real continuous stack: the wheel scrolls native page
  // positions, arrows scroll too, and crossing upward reveals the previous
  // page's bottom without a top reset.
  await page.locator('.dock-position').click()
  await page.waitForSelector('#page-picker-input')
  await page.locator('#page-picker-input').fill('5')
  await page.locator('.modal-foot .btn-primary').click()
  await page.waitForSelector('.modal-card', { state: 'detached' })
  await waitForDockPage(page, 5)
  await page.waitForSelector('.pdf-stack-page[data-page-number="5"] .pdf-canvas.is-ready', {
    timeout: 10000,
  })
  await page.waitForTimeout(300)
  const pdfWheelBox = await page.locator('.pdf-viewport').boundingBox()
  await page.mouse.move(
    pdfWheelBox.x + pdfWheelBox.width / 2,
    pdfWheelBox.y + pdfWheelBox.height / 2,
  )
  const verticalScrollStart = await pdfScrollMetrics(page)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(400)
  const verticalAfterDown = await pdfScrollMetrics(page)
  check(
    verticalAfterDown.top > verticalScrollStart.top + 100 &&
      /第 5 \/ 9 页/.test(await dockLabel(page)),
    'vertical PDF wheel scrolls through the stacked pages without a page swap',
  )
  await page.mouse.wheel(0, -300)
  await page.waitForTimeout(400)
  const verticalAfterRoundTrip = await pdfScrollMetrics(page)
  check(
    Math.abs(verticalAfterRoundTrip.top - verticalScrollStart.top) <= 4,
    'vertical PDF wheel scrolls back to the same continuous position',
  )
  await page.mouse.wheel(0, -600)
  await waitForDockPage(page, 4)
  await page.waitForTimeout(300)
  const previousPageLanding = await page.evaluate(() => {
    const viewport = document.querySelector('.pdf-viewport')
    const previous = document.querySelector('.pdf-stack-page[data-page-number="4"]')
    const current = document.querySelector('.pdf-stack-page[data-page-number="5"]')
    const viewportRect = viewport.getBoundingClientRect()
    const previousRect = previous.getBoundingClientRect()
    const currentRect = current.getBoundingClientRect()
    return {
      viewportHeight: viewport.clientHeight,
      previousTop: previousRect.top - viewportRect.top,
      previousBottom: previousRect.bottom - viewportRect.top,
      currentTop: currentRect.top - viewportRect.top,
      dock: document.querySelector('.dock-label')?.textContent || '',
    }
  })
  check(
    /第 4 \/ 9 页/.test(previousPageLanding.dock) &&
      previousPageLanding.previousTop < 0 &&
      previousPageLanding.previousBottom > 0 &&
      previousPageLanding.previousBottom < previousPageLanding.viewportHeight &&
      previousPageLanding.currentTop > previousPageLanding.previousBottom,
    'vertical PDF wheel upward reaches the previous stacked page and reveals its bottom edge',
    previousPageLanding,
  )
  await page.mouse.wheel(0, 600)
  await waitForDockPage(page, 5)
  await page.waitForTimeout(300)

  const beforeVerticalArrow = await pdfScrollMetrics(page)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(250)
  const afterVerticalArrowDown = await pdfScrollMetrics(page)
  check(
    afterVerticalArrowDown.top > beforeVerticalArrow.top + 20 &&
      /第 5 \/ 9 页/.test(await dockLabel(page)),
    'ArrowDown scrolls inside the vertically stacked PDF without forcing a page swap',
  )
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(250)
  const afterVerticalArrowUp = await pdfScrollMetrics(page)
  check(
    afterVerticalArrowUp.top < afterVerticalArrowDown.top - 20 &&
      /第 5 \/ 9 页/.test(await dockLabel(page)),
    'ArrowUp scrolls the vertically stacked PDF back without forcing a page swap',
  )
  await page.waitForTimeout(300)

  // The other PDF mode: one page at a time, with a vertical wheel/gesture
  // turning pages. Text-only formats never render these controls.
  await page.getByRole('button', { name: '阅读设置' }).click()
  await page.waitForSelector('.settings-panel')
  await page.locator('.pdf-page-mode button', { hasText: '横向翻页' }).click()
  await page.waitForFunction(() => document.querySelector('.pdf-viewport')?.dataset.pageMode === 'horizontal')
  await page.waitForSelector('.pdf-page-frame .pdf-canvas.is-ready', { timeout: 10000 })
  await page.waitForTimeout(500)
  const horizontalMode = await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem('shiye-reader-settings-v1') || '{}')
    return {
      setting: settings.pdfPageMode,
      mode: document.querySelector('.pdf-viewport')?.dataset.pageMode,
      stackPages: document.querySelectorAll('.pdf-stack-page').length,
      frames: document.querySelectorAll('.pdf-page-frame').length,
      dock: document.querySelector('.dock-label')?.textContent || '',
    }
  })
  check(
    horizontalMode.setting === 'horizontal' &&
      horizontalMode.mode === 'horizontal' &&
      horizontalMode.stackPages === 0 &&
      horizontalMode.frames === 1 &&
      /第 5 \/ 9 页/.test(horizontalMode.dock),
    'PDF settings switch to horizontal single-page mode without changing the current page',
    horizontalMode,
  )
  await closeSettings(page)

  const horizontalWheelBox = await page.locator('.pdf-viewport').boundingBox()
  await page.mouse.move(
    horizontalWheelBox.x + horizontalWheelBox.width / 2,
    horizontalWheelBox.y + horizontalWheelBox.height / 2,
  )
  await page.mouse.wheel(0, 240)
  await waitForDockPage(page, 6)
  check(/第 6 \/ 9 页/.test(await dockLabel(page)), 'horizontal PDF wheel turns one page forward')
  await page.waitForTimeout(520)
  await page.mouse.wheel(0, -240)
  await waitForDockPage(page, 5)
  check(/第 5 \/ 9 页/.test(await dockLabel(page)), 'horizontal PDF wheel turns one page back')
  await page.waitForTimeout(520)
  await page.keyboard.press('ArrowDown')
  await waitForDockPage(page, 6)
  await page.waitForTimeout(400)
  await page.keyboard.press('ArrowUp')
  await waitForDockPage(page, 5)
  check(
    /第 5 \/ 9 页/.test(await dockLabel(page)),
    'ArrowUp and ArrowDown turn a horizontal PDF page that fits its viewport',
  )
  await page.waitForTimeout(400)

  // On a zoomed PDF the arrow keys scroll inside the page first. Reaching an
  // edge alone does not turn; the next press at that edge does.
  for (const percent of [110, 120, 130, 140, 150, 160]) {
    await page.getByRole('button', { name: '放大 PDF' }).click()
    await page.waitForFunction(
      (expected) => document.querySelector('.pdf-zoom-value')?.textContent?.trim() === `${expected}%`,
      percent,
      { timeout: 10000 },
    )
  }
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.pdf-text-layer')).visibility === 'visible',
    undefined,
    { timeout: 10000 },
  )
  await page.waitForTimeout(450)
  await page.locator('.pdf-viewport').evaluate((element) => {
    element.scrollTop = 0
  })

  // Regression: wheeling upward at the top of a zoomed horizontal page must
  // land on the previous page's bottom, not snap it to the top.
  await page.mouse.move(
    horizontalWheelBox.x + horizontalWheelBox.width / 2,
    horizontalWheelBox.y + horizontalWheelBox.height / 2,
  )
  await page.mouse.wheel(0, -240)
  await waitForDockPage(page, 4)
  await page.waitForFunction(
    () => {
      const viewport = document.querySelector('.pdf-viewport')
      return (
        Boolean(viewport) &&
        viewport.scrollHeight - viewport.clientHeight > 50 &&
        viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2
      )
    },
    undefined,
    { timeout: 10000 },
  )
  const horizontalWheelUp = await pdfScrollMetrics(page)
  check(
    /第 4 \/ 9 页/.test(await dockLabel(page)) &&
      horizontalWheelUp.max > 50 &&
      horizontalWheelUp.top >= horizontalWheelUp.max - 2,
    'horizontal PDF wheel upward at the top lands on the previous page bottom',
  )
  await page.locator('.reader-dock .dock-arrow[aria-label="下一页"]').click()
  await waitForDockPage(page, 5)
  await page.waitForFunction(
    () => document.querySelector('.pdf-page-frame .pdf-canvas')?.getAttribute('aria-label') === '第 5 页',
    undefined,
    { timeout: 10000 },
  )
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.pdf-text-layer')).visibility === 'visible',
    undefined,
    { timeout: 10000 },
  )
  await page.waitForTimeout(550)
  await page.locator('.pdf-viewport').evaluate((element) => {
    element.scrollTop = 0
  })
  const arrowScrollStart = await pdfScrollMetrics(page)
  check(arrowScrollStart.max > 50, 'zoomed desktop PDF has room to scroll with arrow keys')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(180)
  const arrowAfterFirstDown = await pdfScrollMetrics(page)
  check(
    arrowAfterFirstDown.top > 10 && /第 5 \/ 9 页/.test(await dockLabel(page)),
    'ArrowDown scrolls down inside a tall PDF page without turning it',
  )
  let arrowDownPresses = 0
  while (arrowDownPresses < 30) {
    const position = await pdfScrollMetrics(page)
    if (position.top >= position.max - 2) break
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(50)
    arrowDownPresses += 1
  }
  const arrowAtBottom = await pdfScrollMetrics(page)
  check(
    arrowAtBottom.max > 50 &&
      arrowAtBottom.top >= arrowAtBottom.max - 2 &&
      /第 5 \/ 9 页/.test(await dockLabel(page)),
    'ArrowDown keeps scrolling a zoomed PDF to the bottom before turning',
  )
  await page.keyboard.press('ArrowDown')
  await waitForDockPage(page, 6)
  await page.waitForTimeout(450)
  const arrowAfterBottomTurn = await pdfScrollMetrics(page)
  check(
    /第 6 \/ 9 页/.test(await dockLabel(page)) && arrowAfterBottomTurn.top <= 2,
    'ArrowDown at the bottom turns the PDF page and resets to the new page top',
  )

  let arrowToBottomPresses = 0
  while (arrowToBottomPresses < 30) {
    const position = await pdfScrollMetrics(page)
    if (position.top >= position.max - 2) break
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(50)
    arrowToBottomPresses += 1
  }
  const beforeArrowUp = await pdfScrollMetrics(page)
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(180)
  const afterArrowUp = await pdfScrollMetrics(page)
  check(
    beforeArrowUp.top > 50 &&
      afterArrowUp.top < beforeArrowUp.top - 10 &&
      /第 6 \/ 9 页/.test(await dockLabel(page)),
    'ArrowUp scrolls up inside a tall PDF page without turning it',
  )
  let arrowUpPresses = 0
  while (arrowUpPresses < 30) {
    const position = await pdfScrollMetrics(page)
    if (position.top <= 2) break
    await page.keyboard.press('ArrowUp')
    await page.waitForTimeout(50)
    arrowUpPresses += 1
  }
  check(
    (await pdfScrollMetrics(page)).top <= 2 && /第 6 \/ 9 页/.test(await dockLabel(page)),
    'ArrowUp scrolls a zoomed PDF back to the top before turning',
  )
  await page.keyboard.press('ArrowUp')
  await waitForDockPage(page, 5)
  await page.waitForFunction(
    () => {
      const viewport = document.querySelector('.pdf-viewport')
      return (
        !!viewport &&
        viewport.scrollHeight - viewport.clientHeight > 50 &&
        viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2
      )
    },
    undefined,
    { timeout: 10000 },
  )
  const previousPageBottom = await pdfScrollMetrics(page)
  check(
    /第 5 \/ 9 页/.test(await dockLabel(page)) &&
      previousPageBottom.max > 50 &&
      previousPageBottom.top >= previousPageBottom.max - 2,
    'ArrowUp at the top turns to the previous PDF page at its bottom edge',
  )
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(180)
  const afterPreviousPageUp = await pdfScrollMetrics(page)
  check(
    afterPreviousPageUp.top < previousPageBottom.top - 10 &&
      /第 5 \/ 9 页/.test(await dockLabel(page)),
    'the next ArrowUp scrolls the previous PDF page upward instead of turning again',
  )

  // At the end of the book there is no next page to turn to; keep the last
  // page at its bottom edge instead of snapping it back to the top.
  await page.locator('.dock-position').click()
  await page.waitForSelector('#page-picker-input')
  await page.locator('#page-picker-input').fill('9')
  await page.locator('.modal-foot .btn-primary').click()
  await page.waitForSelector('.modal-card', { state: 'detached' })
  await waitForDockPage(page, 9)
  await page.waitForTimeout(500)
  let lastPageScrollPresses = 0
  while (lastPageScrollPresses < 30) {
    const position = await pdfScrollMetrics(page)
    if (position.top >= position.max - 2) break
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(50)
    lastPageScrollPresses += 1
  }
  const lastPageBottom = await pdfScrollMetrics(page)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(250)
  const lastPageAfterExtraDown = await pdfScrollMetrics(page)
  check(
    lastPageBottom.max > 50 &&
      lastPageAfterExtraDown.top >= lastPageBottom.max - 2 &&
      /第 9 \/ 9 页/.test(await dockLabel(page)),
    'ArrowDown at the last PDF page bottom stays on the last page without resetting scroll',
  )

  await page.getByRole('button', { name: /当前缩放 160%/ }).click()
  await page.waitForFunction(
    () => document.querySelector('.pdf-zoom-value')?.textContent?.trim() === '100%',
    undefined,
    { timeout: 10000 },
  )
  await page.waitForTimeout(500)
  await page.locator('.pdf-viewport').evaluate((element) => {
    element.scrollTop = 0
  })

  await page.getByRole('button', { name: '搜索书中内容' }).click()
  await page.waitForSelector('.search-field input')
  await page.waitForTimeout(300)
  await page.locator('.search-field input').fill('旧书')
  await page.waitForSelector('.search-hit', { timeout: 20000 })
  const pdfHits = await page.locator('.search-hit').count()
  check(pdfHits > 0, 'PDF text search returns results')
  await shot(page, 'reader-pdf-search')
  await closeSidePanel(page)

  // Jump back to page 5 and reload to test restoration.
  await page.locator('.dock-position').click()
  await page.locator('#page-picker-input').fill('5')
  await page.locator('.modal-foot .btn-primary').click()
  await page.waitForSelector('.modal-card', { state: 'detached' })
  await page.waitForTimeout(900)
  const readerUrl = page.url()
  await page.reload({ waitUntil: 'networkidle' })
  await waitForNoOverlay(page, 'pdf')
  await page.waitForSelector('.pdf-canvas.is-ready', { timeout: 30000 })
  await page.waitForTimeout(500)
  const restored = await dockLabel(page)
  const restoredPdfMode = await page.locator('.pdf-viewport').getAttribute('data-page-mode')
  check(/第 5 \/ 9 页/.test(restored), 'PDF page is restored after a reload')
  check(restoredPdfMode === 'horizontal', 'PDF page mode survives a reload')
  check(page.url() === readerUrl, 'reader route survives a reload')

  await backToLibrary(page)
  await page.waitForSelector('.book-card')
  await page.waitForTimeout(300)
  await shot(page, 'library-after-reading')

  // Delete flow.
  const txtCard = page.locator('.book-card').filter({ has: page.locator('.format-badge-txt') })
  await txtCard.locator('.book-menu-button').click()
  await page.waitForSelector('.book-menu-pop')
  await page.getByRole('menuitem', { name: '从书架移除' }).click()
  await page.waitForSelector('.modal-card')
  await page.waitForTimeout(320)
  await shot(page, 'delete-confirm')
  await page.locator('.modal-foot .btn-danger').click()
  await page.waitForSelector('.modal-card', { state: 'detached', timeout: 10000 })
  await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 2, undefined, {
    timeout: 10000,
  })
  check((await page.locator('.book-card').count()) === 2, 'removing a book deletes it from the shelf')

  // ---------- Mobile ----------
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const mobile = await mobileContext.newPage()
  const mobileCdp = await mobileContext.newCDPSession(mobile)
  attachDiagnostics(mobile, 'mobile')
  await mobile.goto(baseUrl, { waitUntil: 'networkidle' })
  await mobile.evaluate(() => document.fonts.ready)
  await mobile.waitForSelector('.library-page')
  await mobile.waitForTimeout(400)
  const overflow = await mobile.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  check(overflow <= 1, 'mobile library has no horizontal overflow')
  await shot(mobile, 'library-mobile', { fullPage: true })

  await mobile.getByRole('button', { name: '试读样书' }).first().click()
  await mobile.waitForSelector('.book-card', { timeout: 30000 })
  await mobile.waitForFunction(() => !document.querySelector('.import-chip'), undefined, { timeout: 30000 })
  await mobile.waitForTimeout(3400)
  await shot(mobile, 'library-mobile-filled', { fullPage: true })
  await mobile.locator('.book-card .book-cover-button').first().click()
  await waitForNoOverlay(mobile, 'txt')
  await mobile.waitForSelector('.txt-flow p')
  await mobile.waitForTimeout(500)
  await shot(mobile, 'reader-mobile-txt')

  // The fullscreen control is available on phones and reflects the real browser state.
  const mobileFullscreen = mobile.getByRole('button', { name: '进入全屏' })
  check(await mobileFullscreen.isVisible(), 'mobile reader shows the fullscreen button')
  await mobileFullscreen.click()
  await mobile.waitForFunction(() => Boolean(document.fullscreenElement), undefined, {
    timeout: 5000,
  })
  check(
    (await mobile.getByRole('button', { name: '退出全屏' }).count()) === 1,
    'mobile fullscreen button enters browser fullscreen',
  )
  await shot(mobile, 'reader-mobile-fullscreen')
  await mobile.getByRole('button', { name: '退出全屏' }).click()
  await mobile.waitForFunction(() => !document.fullscreenElement, undefined, { timeout: 5000 })
  check(
    (await mobile.getByRole('button', { name: '进入全屏' }).count()) === 1,
    'mobile fullscreen button exits browser fullscreen',
  )

  const mobileStart = await dockLabel(mobile)
  await mobile.locator('.dock-arrow[aria-label="下一页"]').click()
  await mobile.waitForTimeout(450)
  const mobileNext = await dockLabel(mobile)
  check(mobileNext !== mobileStart, 'mobile next-page button works')
  await mobile.getByRole('button', { name: '打开目录' }).click()
  await mobile.waitForSelector('.side-panel')
  await mobile.waitForTimeout(380)
  await shot(mobile, 'reader-mobile-toc')
  await mobile.getByRole('tab', { name: /^搜索/ }).click()
  await mobile.waitForSelector('.search-field input')
  await mobile.waitForTimeout(300)
  await mobile.locator('.search-field input').fill('灯')
  await mobile.waitForSelector('.search-hit', { timeout: 8000 })
  check((await mobile.locator('.search-hit').count()) > 0, 'mobile search works in the side panel')
  await shot(mobile, 'reader-mobile-search')
  await mobile.getByRole('button', { name: '关闭侧栏' }).click()

  // Simulate a browser without the Fullscreen API and verify the mobile-friendly hint.
  await mobile.evaluate(() => {
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      value: undefined,
      configurable: true,
    })
    Object.defineProperty(document.documentElement, 'webkitRequestFullscreen', {
      value: undefined,
      configurable: true,
    })
  })
  await mobile.getByRole('button', { name: '进入全屏' }).click()
  await mobile.waitForSelector('.toast-message', { timeout: 5000 })
  const fullscreenTip = await mobile.locator('.toast-message').last().innerText()
  check(
    fullscreenTip.includes('不支持网页全屏') &&
      !(await mobile.evaluate(() => Boolean(document.fullscreenElement))),
    'unsupported mobile browsers get a fullscreen hint',
  )
  await shot(mobile, 'reader-mobile-fullscreen-unsupported')
  await mobile.locator('.toast-close').last().click()
  await mobile.waitForSelector('.toast', { state: 'detached', timeout: 5000 })

  // Loading indicators must keep moving even when the phone asks for reduced motion.
  await mobile.emulateMedia({ reducedMotion: 'reduce' })
  const spinner = await mobile.evaluate(async () => {
    const probe = document.createElement('div')
    probe.className = 'animate-spin'
    probe.style.cssText =
      'position:fixed;left:0;top:0;width:16px;height:16px;opacity:0;pointer-events:none'
    document.body.append(probe)
    const style = () => getComputedStyle(probe)
    await new Promise((resolve) => setTimeout(resolve, 120))
    const firstTransform = style().transform
    await new Promise((resolve) => setTimeout(resolve, 280))
    const result = {
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      animationName: style().animationName,
      animationDuration: style().animationDuration,
      iterationCount: style().animationIterationCount,
      isRotating: firstTransform !== style().transform,
    }
    probe.remove()
    return result
  })
  check(
    spinner.reduced &&
      spinner.animationName === 'spin' &&
      spinner.animationDuration === '1.4s' &&
      spinner.iterationCount === 'infinite' &&
      spinner.isRotating,
    'loading spinner keeps rotating when reduced motion is enabled',
  )
  await mobile.emulateMedia({ reducedMotion: 'no-preference' })

  await mobile.locator('.dock-position').click()
  await mobile.waitForSelector('.modal-card')
  await mobile.waitForTimeout(320)
  await shot(mobile, 'reader-mobile-page-picker')

  // Mobile PDF: text stays copyable and proportional zoom scrolls inside the
  // viewer instead of widening the reader page or moving the toolbar offscreen.
  await mobile.locator('.modal-foot .btn-outline').click()
  await mobile.waitForSelector('.modal-card', { state: 'detached' })
  await backToLibrary(mobile)
  await mobile.locator('input[type=file]').setInputFiles(samplePdf)
  await mobile.waitForFunction(() => document.querySelectorAll('.book-card').length === 2, undefined, {
    timeout: 90000,
  })
  await mobile.waitForFunction(() => !document.querySelector('.import-chip'), undefined, {
    timeout: 30000,
  })
  await mobile.locator('.book-card').filter({ has: mobile.locator('.format-badge-pdf') }).first()
    .locator('.book-cover-button').click()
  await waitForNoOverlay(mobile, 'pdf')
  await mobile.waitForSelector('.pdf-stack-page[data-page-number="1"] .pdf-canvas.is-ready', {
    timeout: 30000,
  })
  await mobile.waitForFunction(() => document.querySelectorAll('.pdf-stack-page').length === 9)
  await mobile.locator('.reader-dock .dock-arrow[aria-label="下一页"]').click()
  await waitForDockPage(mobile, 2)
  await mobile.waitForSelector('.pdf-stack-page[data-page-number="2"] .pdf-canvas.is-ready', {
    timeout: 10000,
  })
  await mobile.waitForSelector('.pdf-stack-page[data-page-number="2"] .pdf-text-layer span', {
    timeout: 10000,
  })
  await mobile.waitForTimeout(400)
  const mobilePageTwoLayer = mobile.locator(
    '.pdf-stack-page[data-page-number="2"] .pdf-text-layer',
  )
  const mobilePdfSelection = await mobilePageTwoLayer.evaluate((layer) => {
    const range = document.createRange()
    range.selectNodeContents(layer)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    return selection?.toString() || ''
  })
  await mobile.keyboard.press('Control+C')
  await mobile.waitForTimeout(250)
  const mobilePdfClipboard = await mobile.evaluate(() =>
    navigator.clipboard.readText().catch(() => ''),
  )
  check(
    mobilePdfSelection.trim().length > 20 && mobilePdfClipboard.trim().length > 20,
    'PDF text remains selectable and copyable in the mobile viewport',
  )
  await mobile.evaluate(() => window.getSelection()?.removeAllRanges())

  const phoneViewportBox = await mobile.locator('.pdf-viewport').boundingBox()
  const phoneCenterX = phoneViewportBox.x + phoneViewportBox.width / 2
  const phoneCenterY = phoneViewportBox.y + phoneViewportBox.height / 2
  const mobileVerticalStart = await mobile.locator('.pdf-viewport').evaluate((element) => ({
    top: element.scrollTop,
    mode: element.dataset.pageMode,
  }))
  check(
    mobileVerticalStart.mode === 'vertical' && mobileVerticalStart.top > 50,
    'mobile PDF defaults to the vertical page stack',
    mobileVerticalStart,
  )
  await swipeTouch(mobile, mobileCdp, phoneCenterX, phoneCenterY + 100, phoneCenterX, phoneCenterY - 100)
  await mobile.waitForTimeout(600)
  const mobileVerticalDown = await mobile.locator('.pdf-viewport').evaluate((element) => ({
    top: element.scrollTop,
    dock: document.querySelector('.dock-label')?.textContent || '',
  }))
  check(
    mobileVerticalDown.top > mobileVerticalStart.top + 30 &&
      /第 [23] \/ 9 页/.test(mobileVerticalDown.dock),
    'mobile PDF swipe scrolls through the vertically stacked pages',
    mobileVerticalDown,
  )
  await swipeTouch(mobile, mobileCdp, phoneCenterX, phoneCenterY - 100, phoneCenterX, phoneCenterY + 100)
  await mobile.waitForTimeout(600)
  const mobileVerticalBack = await mobile.locator('.pdf-viewport').evaluate((element) => element.scrollTop)
  check(
    mobileVerticalBack < mobileVerticalDown.top - 30,
    'mobile PDF swipe back scrolls upward through the continuous pages',
  )

  // Position exactly at page 2's top, then scroll upward to enter page 1's
  // bottom naturally. This is the touch counterpart of the wheel regression.
  const mobilePageTwoTop = await mobile.evaluate(() => {
    const page = document.querySelector('.pdf-stack-page[data-page-number="2"]')
    return Math.max(0, page.offsetTop - 22)
  })
  await mobile.locator('.pdf-viewport').evaluate((element, top) => {
    element.scrollTo({ top, left: element.scrollLeft })
  }, mobilePageTwoTop)
  await mobile.waitForTimeout(400)
  await swipeTouch(mobile, mobileCdp, phoneCenterX, phoneCenterY - 180, phoneCenterX, phoneCenterY + 200)
  await mobile.waitForTimeout(700)
  const mobilePreviousLanding = await mobile.evaluate(() => {
    const viewport = document.querySelector('.pdf-viewport')
    const previous = document.querySelector('.pdf-stack-page[data-page-number="1"]')
    const viewportRect = viewport.getBoundingClientRect()
    const previousRect = previous.getBoundingClientRect()
    return {
      scrollTop: viewport.scrollTop,
      dock: document.querySelector('.dock-label')?.textContent || '',
      previousBottom: previousRect.bottom - viewportRect.top,
      viewportHeight: viewport.clientHeight,
    }
  })
  check(
    mobilePreviousLanding.scrollTop < mobilePageTwoTop - 100 &&
      /第 1 \/ 9 页/.test(mobilePreviousLanding.dock) &&
      mobilePreviousLanding.previousBottom > 0 &&
      mobilePreviousLanding.previousBottom <= mobilePreviousLanding.viewportHeight + 2,
    'mobile PDF swipe upward reaches the previous page and shows its bottom edge',
    mobilePreviousLanding,
  )

  // Switch to horizontal mode for the remaining single-page swipe and zoom
  // checks. The option is available for PDFs on phones as well.
  await mobile.getByRole('button', { name: '阅读设置' }).click()
  await mobile.waitForSelector('.settings-panel')
  await mobile.locator('.pdf-page-mode button', { hasText: '横向翻页' }).click()
  await mobile.waitForFunction(() => document.querySelector('.pdf-viewport')?.dataset.pageMode === 'horizontal')
  await mobile.waitForSelector('.pdf-page-frame .pdf-canvas.is-ready', { timeout: 10000 })
  await mobile.locator('.settings-panel button[aria-label="关闭设置"]').click()
  await mobile.waitForSelector('.settings-panel', { state: 'detached' })
  await mobile.locator('.dock-position').click()
  await mobile.waitForSelector('#page-picker-input')
  await mobile.locator('#page-picker-input').fill('2')
  await mobile.locator('.modal-foot .btn-primary').click()
  await mobile.waitForSelector('.modal-card', { state: 'detached' })
  await waitForDockPage(mobile, 2)
  await mobile.waitForFunction(
    () => getComputedStyle(document.querySelector('.pdf-text-layer')).visibility === 'visible',
    undefined,
    { timeout: 10000 },
  )
  await mobile.waitForTimeout(450)
  await swipeTouch(mobile, mobileCdp, phoneCenterX, phoneCenterY + 100, phoneCenterX, phoneCenterY - 100)
  await waitForDockPage(mobile, 3)
  await mobile.waitForTimeout(500)
  check(/第 3 \/ 9 页/.test(await dockLabel(mobile)), 'mobile horizontal PDF swipe up turns to the next page')
  await swipeTouch(mobile, mobileCdp, phoneCenterX, phoneCenterY - 100, phoneCenterX, phoneCenterY + 100)
  await waitForDockPage(mobile, 2)
  await mobile.waitForTimeout(500)
  check(/第 2 \/ 9 页/.test(await dockLabel(mobile)), 'mobile horizontal PDF swipe down turns to the previous page')

  const { width: mobilePdfStartWidth } = await mobile.locator('.pdf-canvas').boundingBox()
  for (const percent of [110, 120, 130, 140, 150, 160]) {
    await mobile.getByRole('button', { name: '放大 PDF' }).click()
    await mobile.waitForFunction(
      (expected) => document.querySelector('.pdf-zoom-value')?.textContent?.trim() === `${expected}%`,
      percent,
      { timeout: 10000 },
    )
  }
  await mobile.waitForFunction(
    () => getComputedStyle(document.querySelector('.pdf-text-layer')).visibility === 'visible',
    undefined,
    { timeout: 10000 },
  )
  await mobile.waitForTimeout(450)
  const mobilePdfZoom = await mobile.evaluate((startWidth) => {
    const viewport = document.querySelector('.pdf-viewport')
    const canvas = document.querySelector('.pdf-canvas')
    const layer = document.querySelector('.pdf-text-layer')
    const toolbar = document.querySelector('.pdf-zoom-bar')
    const canvasRect = canvas.getBoundingClientRect()
    const layerRect = layer.getBoundingClientRect()
    const toolbarRect = toolbar.getBoundingClientRect()
    viewport.scrollLeft = 120
    return {
      ratio: canvasRect.width / startWidth,
      label: document.querySelector('.pdf-zoom-value')?.textContent?.trim(),
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      scrollWidth: viewport.scrollWidth,
      clientWidth: viewport.clientWidth,
      scrollLeft: viewport.scrollLeft,
      toolbarInside:
        toolbarRect.left >= 0 &&
        toolbarRect.right <= window.innerWidth &&
        toolbarRect.top >= 0 &&
        toolbarRect.bottom <= window.innerHeight,
      textAligned:
        Math.abs(canvasRect.x - layerRect.x) < 1.5 &&
        Math.abs(canvasRect.y - layerRect.y) < 1.5 &&
        Math.abs(canvasRect.width - layerRect.width) < 1.5 &&
        Math.abs(canvasRect.height - layerRect.height) < 1.5,
      spans: layer.querySelectorAll('span').length,
    }
  }, mobilePdfStartWidth)
  check(
    mobilePdfZoom.label === '160%' &&
      Math.abs(mobilePdfZoom.ratio - 1.6) < 0.04 &&
      mobilePdfZoom.spans > 0 &&
      mobilePdfZoom.textAligned,
    'mobile PDF zoom enlarges both canvas and copyable text layer proportionally',
  )
  check(
    mobilePdfZoom.documentWidth <= mobilePdfZoom.viewportWidth + 1 &&
      mobilePdfZoom.scrollWidth > mobilePdfZoom.clientWidth &&
      mobilePdfZoom.scrollLeft > 0,
    'mobile PDF zoom scrolls inside the viewer without widening the page',
  )
  check(mobilePdfZoom.toolbarInside, 'mobile PDF zoom toolbar stays inside the viewport at 160%')
  await shot(mobile, 'reader-mobile-pdf-zoomed')

  await mobile.locator('.pdf-viewport').evaluate((element) => {
    element.scrollTop = 0
    window.getSelection()?.removeAllRanges()
  })
  await swipeTouch(mobile, mobileCdp, phoneCenterX, phoneCenterY + 110, phoneCenterX, phoneCenterY - 110)
  await mobile.waitForTimeout(650)
  const mobilePdfAfterScroll = await mobile.locator('.pdf-viewport').evaluate((element) => ({
    scrollTop: element.scrollTop,
    label: document.querySelector('.dock-label')?.textContent || '',
  }))
  check(
    /第 2 \/ 9 页/.test(mobilePdfAfterScroll.label) && mobilePdfAfterScroll.scrollTop > 10,
    'zoomed mobile PDF swipes scroll inside the page before turning',
  )
  await mobile.locator('.pdf-viewport').evaluate((element) => {
    element.scrollTop = element.scrollHeight
    window.getSelection()?.removeAllRanges()
  })
  await mobile.waitForTimeout(150)
  await swipeTouch(mobile, mobileCdp, phoneCenterX, phoneCenterY + 110, phoneCenterX, phoneCenterY - 110)
  await waitForDockPage(mobile, 3)
  await mobile.waitForTimeout(550)
  const mobilePdfAfterEdgeTurn = await mobile.locator('.pdf-viewport').evaluate((element) => ({
    scrollTop: element.scrollTop,
    label: document.querySelector('.dock-label')?.textContent || '',
  }))
  check(
    /第 3 \/ 9 页/.test(mobilePdfAfterEdgeTurn.label) && mobilePdfAfterEdgeTurn.scrollTop <= 2,
    'zoomed mobile PDF turns to the next page at the bottom edge and resets its scroll',
  )
  await swipeTouch(mobile, mobileCdp, phoneCenterX, phoneCenterY - 110, phoneCenterX, phoneCenterY + 110)
  await waitForDockPage(mobile, 2)
  await mobile.waitForTimeout(500)
  check(/第 2 \/ 9 页/.test(await dockLabel(mobile)), 'zoomed mobile PDF turns back at the top edge')

  await browser.close()
}

main()
  .then(() => {
    if (consoleWarnings.length) {
      console.log('\nConsole warnings:')
      for (const warning of consoleWarnings.slice(0, 20)) console.log(warning)
    }
    if (consoleErrors.length) {
      console.error('\nConsole/page errors:')
      for (const error of consoleErrors) console.error(error)
    }
    if (failures.length || consoleErrors.length) {
      console.error(`\n${failures.length} check(s) failed, ${consoleErrors.length} browser error(s).`)
      process.exitCode = 1
    } else {
      console.log('\nAll E2E checks passed.')
      console.log(`Screenshots saved in ${artifacts}`)
    }
  })
  .catch((error) => {
    console.error('E2E run crashed:', error)
    if (consoleErrors.length) {
      console.error('Browser errors:')
      for (const item of consoleErrors) console.error(item)
    }
    // A launch/setup failure can happen before the normal browser.close().
    // Exit explicitly so the failed test does not leave Chromium alive.
    process.exit(1)
  })
