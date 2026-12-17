import type { FontKey, FontSource } from '../types'
import notoSansWoff2Url from '../../assets/fonts/noto/NotoSansSC-VF.woff2?url'
import notoSerifWoff2Url from '../../assets/fonts/noto/NotoSerifSC-VF.woff2?url'

export type BundledFontKey = 'serif' | 'sans'

export const BUNDLED_FONT_KEYS: BundledFontKey[] = ['serif', 'sans']
export const FONT_KEYS: FontKey[] = ['serif', 'sans', 'kai', 'fangsong']

/**
 * The default 宋体/黑体 styles start with a generic family, so the browser
 * chooses its default serif/sans-serif first; the named CJK fonts below cover
 * characters (usually Chinese) that the chosen default cannot render.
 * 楷体/仿宋 are explicit style choices and keep their named font first.
 */
export const FONT_STACKS: Record<FontKey, { label: string; stack: string }> = {
  serif: {
    label: '宋体',
    stack:
      'serif, "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC"',
  },
  sans: {
    label: '黑体',
    stack:
      'sans-serif, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "SimHei", "Noto Sans CJK SC"',
  },
  kai: {
    label: '楷体',
    stack:
      '"LXGW WenKai Screen", "Kaiti SC", "STKaiti", "KaiTi", "KaiTi_GB2312", "AR PL UKai CN", serif',
  },
  fangsong: {
    label: '仿宋',
    stack:
      '"FangSong", "STFangsong", "FangSong_GB2312", "AR PL UMing CN", "Songti SC", serif',
  },
}

const BUNDLED_FONT_URLS: Record<BundledFontKey, string> = {
  serif: notoSerifWoff2Url,
  sans: notoSansWoff2Url,
}

const BUNDLED_FONT_WEIGHTS: Record<BundledFontKey, string> = {
  serif: '200 900',
  sans: '100 900',
}

const BUNDLED_FONT_STACKS: Record<BundledFontKey, string> = {
  serif: '"Noto Serif SC Variable", "Songti SC", "STSong", "SimSun", Georgia, serif',
  sans:
    '"Noto Sans SC Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "SimHei", sans-serif',
}

export function isBundledFontKey(key: FontKey): key is BundledFontKey {
  return key === 'serif' || key === 'sans'
}

export function fontStackFor(source: FontSource, key: FontKey) {
  return source === 'bundled' && isBundledFontKey(key)
    ? BUNDLED_FONT_STACKS[key]
    : FONT_STACKS[key].stack
}

/** EPUB renders in an iframe, so it needs its own @font-face declaration. */
export function bundledFontFaceCss(key: FontKey, baseUrl: string) {
  if (!isBundledFontKey(key)) return ''
  const family = key === 'serif' ? 'Noto Serif SC Variable' : 'Noto Sans SC Variable'
  const url = new URL(BUNDLED_FONT_URLS[key], baseUrl).href
  return `
    @font-face {
      font-family: "${family}";
      src: url("${url}") format("woff2");
      font-weight: ${BUNDLED_FONT_WEIGHTS[key]};
      font-style: normal;
      font-display: swap;
    }
  `
}
