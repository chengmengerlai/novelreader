# 框架调研：为什么不从零造轮子

动手之前先看了几类现成方案。结论不是“找一个阅读器改皮”，而是组合成熟的**应用框架 + 阅读引擎**：交互、存储、界面由我们控制，EPUB/PDF 的解析与排版交给专门做这件事的库。

## 1. 看过的完整阅读器

### Readest

- 仓库：[readest/readest](https://github.com/readest/readest)
- 官方架构说明：[apps/readest-app/docs/architecture.md](https://github.com/readest/readest/blob/main/apps/readest-app/docs/architecture.md)
- 形态：同一套 TypeScript + React 代码编译成 Web（Next.js 16 + React 19 + OpenNext / Cloudflare Workers）、桌面与移动端（Tauri v2）。
- 阅读内核：没有自己手写解析器，而是基于 `foliate-js` 的 fork，PDF 部分通过 `pdfjs-dist`。
- 结论：**最值得参考的现代开源阅读器**。但完整仓库包含账号、Supabase、S3、Stripe、AI、同步、翻译、TTS、字典等大量后端与桌面端能力，直接 fork 会引入远超“本地小说阅读器”的复杂度。最终借用了它的架构思路，但没有复制产品。

### Koodo Reader

- 仓库：[koodo-reader/koodo-reader](https://github.com/koodo-reader/koodo-reader)
- 形态：React + Redux + TypeScript + Electron，也有 Web 版。
- 特点：格式覆盖极广（EPUB、PDF、TXT、MOBI、AZW3、FB2、CBZ、DOCX 等），同步、插件、笔记、TTS 等能力非常完整。
- 结论：功能最全，但依赖体系和产品边界都很大。对只想要“上传 EPUB / PDF / TXT 后安静阅读”的网站来说，直接基于它二次开发会带来大量用不到的代码和维护成本。

### foliate-js

- 仓库：[johnfactotum/foliate-js](https://github.com/johnfactotum/foliate-js)
- 定位：浏览器里的电子书渲染引擎（不是完整应用），支持 EPUB、MOBI、KF8/AZW3、FB2、CBZ，以及实验性的 PDF。
- 结论：很棒，Readest 就是基于它。但它的定位更偏“底层渲染器”，接入成本、API 稳定性和文档不及 `epub.js`；本项目也不需要 MOBI/AZW3 等格式，因此没有选它作为主引擎。

## 2. 最后选用的轮子

| 领域 | 选择 | 原因 |
| --- | --- | --- |
| 应用框架 | **React 19 + Vite 7 + TypeScript** | 静态站点、开发启动快、构建产物可直接丢到任意静态托管 |
| 样式 | **Tailwind CSS 4** + 少量组件样式 | 快速搭建响应式界面，同时保留纸张、书封等需要精细控制的 CSS |
| EPUB | **[epub.js](https://github.com/futurepress/epub.js) 0.3.93** | 成熟的浏览器 EPUB 引擎，提供 CFI 定位、分页渲染、目录和位置计算 |
| PDF | **[PDF.js](https://github.com/mozilla/pdf.js)（pdfjs-dist 4.10）** | Firefox 同源的 PDF 渲染引擎，支持 worker、页面渲染、目录大纲、文本提取 |
| TXT | 浏览器 `TextDecoder` + CSS 多栏排版 | 纯文本解析很薄；用真实 DOM 分栏能得到准确页数、精确页码跳转和完整的中文排版控制 |
| 本地存储 | **Dexie.js / IndexedDB** | 原文件、封面、进度、书签都持久化在浏览器，无需后端 |
| 图标 / 字体 | **lucide-react** / **Noto Serif SC、Noto Sans SC（完整 WOFF2 可变字体）** | 统一阅读字形；作为可选预装字体随项目提供，不依赖在线 CDN；默认使用系统字体，宋体 / 黑体只写浏览器通用族，不指定具体中文字体名 |

## 3. 为什么不全用同一个引擎

三种格式的“页”本质上不同：

- **EPUB** 是可重排的。页数会随字号、行距、窗口宽度变化；`epub.js` 用 CFI 精确定位，用 locations 估算整本位置。我们额外展示 `epub.js` 计算出的**本章真实页码**。
- **PDF** 是固定版式，页数由文件决定。PDF.js 能给出精确页数和目录大纲。
- **TXT** 没有天然分页，但排版完全由阅读器决定。因此我们直接把整本书按真实阅读区域的 CSS 多栏布局分页，页码是**当前设置下的精确页**。

所以界面上：

- TXT / PDF：`第 x / y 页` 是精确页码，页面选择器可以直接输入或点选；
- EPUB：主页码是 locations 估算，旁边额外显示 `本章 x / y 页`（由 epub.js 真实分页得到），并在页面选择器里明确说明估算口径。

## 4. 在成熟库之上补了什么

- epub.js 之外补齐：自定义纸张主题与字体覆盖、段落排版、iframe 内点击/触摸/滚轮/键盘翻页、全库搜索（逐 section 读取 + CFI 定位）、插图优化、`unload` 兼容处理。
- PDF.js 之外补齐：高分屏 Canvas 渲染、后台离屏渲染避免白屏、整数页码与页内跳转、目录 fallback、全文文本搜索、缩放与适应宽度。
- 自研部分只有产品层：本地书库、IndexedDB 数据模型、TXT 分页与章节识别、统一阅读器 UI（目录/书签/搜索/设置/选页/进度/时间统计）。

## 5. 参考资料

- [Readest](https://github.com/readest/readest) · [架构文档](https://github.com/readest/readest/blob/main/apps/readest-app/docs/architecture.md)
- [Koodo Reader](https://github.com/koodo-reader/koodo-reader)
- [foliate-js](https://github.com/johnfactotum/foliate-js)
- [epub.js](https://github.com/futurepress/epub.js) · [epub.js API](https://github.com/futurepress/epub.js/blob/master/documentation/md/API.md)
- [PDF.js](https://github.com/mozilla/pdf.js)
- [Vite](https://vite.dev/) · [React](https://react.dev/) · [Tailwind CSS](https://tailwindcss.com/)
- [Dexie.js](https://dexie.org/)
