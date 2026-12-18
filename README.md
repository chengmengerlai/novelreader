# 拾页 · 本地小说阅读器

把 EPUB、PDF、TXT 小说收进一个米黄色的书房里。打开即读，文件只留在自己的浏览器中。

![书架界面](docs/screenshots/library.png)

## 功能

- **上传即读**：支持 `.epub`、`.pdf`、`.txt`，可多选、可拖拽导入，自动识别重复文件。
- **本地书库**：自动提取标题、作者、封面和格式；支持搜索、格式筛选、排序、阅读进度与统计。
- **完整阅读器**
  - 目录（TXT 章节识别 / EPUB 嵌套目录 / PDF 大纲，无大纲时回退到页码列表）
  - 快速翻页（按钮、方向键、PageUp/PageDown、空格、滚轮、触摸滑动、边缘点击）；PDF 可选竖向 / 横向翻页：竖向把页面从上到下连续排列，滚轮或触摸向上会自然滚回上一页页底；横向一次显示一页，到页顶继续向上翻页也会落在上一页页底
  - **选择页面**：页码输入框、滑块、快捷比例、页码网格；EPUB 同时显示本章真实页码
  - 书签（添加、列表、跳转、删除）
  - 全书搜索（TXT 章节定位、EPUB CFI 定位、PDF 文本扫描）
  - 阅读设置：米黄 / 护眼 / 夜读主题，字体来源（默认系统字体：宋体 / 黑体仅用浏览器通用族，由浏览器决定实际字体；楷体 / 仿宋调用对应本机字体 / 可选预装 Noto WOFF2）、字号、行距、页宽；PDF 竖向 / 横向翻页、缩放、适应宽度与文字选中复制
  - 阅读进度、阅读时长自动保存；刷新或重新打开浏览器后恢复位置
  - 全屏阅读（手机上也有全屏按钮；浏览器不支持网页全屏时会给出提示）
- **中文友好**：TXT 自动识别 UTF-8 / GBK(GB18030) / Big5 / UTF-16；章节自动识别；中文书名与作者提取。
- **本地优先**：没有账号、没有后端、没有上传。书、封面、进度、书签都保存在当前浏览器的 IndexedDB 中，阅读设置保存在 localStorage。
- **响应式**：桌面、平板和手机都能使用。

![TXT 阅读界面](docs/screenshots/read-txt.png)

![EPUB 阅读界面](docs/screenshots/read-epub.png)

![页面选择器](docs/screenshots/page-picker.png)

## 技术选型

先调研了 [Readest](https://github.com/readest/readest)、[Koodo Reader](https://github.com/koodo-reader/koodo-reader)、[foliate-js](https://github.com/johnfactotum/foliate-js)、[epub.js](https://github.com/futurepress/epub.js) 和 [PDF.js](https://github.com/mozilla/pdf.js)，最终选择“成熟的阅读引擎 + 自己的产品层”，而不是 fork 一个完整的桌面阅读器。

完整调研记录见 [docs/framework-research.md](docs/framework-research.md)。

实际使用：

- **React 19 + Vite 7 + TypeScript**
- **Tailwind CSS 4**
- **epub.js 0.3.93**：EPUB 解析、CFI 定位、分页、目录
- **pdfjs-dist 4.10**：PDF 解析、Canvas 渲染、目录大纲、文本提取
- **Dexie.js / IndexedDB**：原文件与阅读数据
- **lucide-react**：图标
- **Noto Serif SC / Noto Sans SC（完整 WOFF2 可变字体）**：作为预装字体随项目提供的中文衬线 / 无衬线正文字体，不依赖系统是否安装。默认使用系统字体：宋体 / 黑体只写 `serif` / `sans-serif`，不指定宋体、雅黑等具体字体，完全由浏览器按自己的设置选择字体并补足字形，不请求预装字体；需要稳定字形时可在设置中切换
- **TXT**：浏览器 `TextDecoder` + CSS 多栏真实分页（精确页码）

## 快速开始

需要 Node.js 20.19+（或 22.12+），推荐使用 pnpm。

```bash
pnpm install
pnpm dev        # http://127.0.0.1:5173
```

生产构建与预览：

```bash
pnpm build
pnpm preview    # http://127.0.0.1:4173
```

> pnpm 11 的构建脚本审批写在 `pnpm-workspace.yaml` 的 `allowBuilds` 中，已包含 esbuild、core-js 等本项目需要的依赖。

## 部署

推送到 `main` 后，GitHub Actions 会自动把 `dist` 发布到 GitHub Pages。

- [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml)
- 自定义域名：[public/CNAME](public/CNAME)
- 正式地址：<https://novelreader.euarne.com/>

### 设置说明

1. 在仓库的 **Settings → Pages → Build and deployment** 中，将 **Source** 设为 **GitHub Actions**。
2.  **Custom domain** 为 `novelreader.euarne.com`。
3. 推送 `main`，或在 **Actions** 中手动运行 `Deploy to GitHub Pages`。

> 书库保存在 IndexedDB，按域名隔离。本地预览 `127.0.0.1:4173` 和正式域名 `novelreader.euarne.com` 各自拥有独立书库，打开正式站时需重新导入书籍。

## 浏览器测试

项目带有一套真实浏览器 E2E 检查，覆盖导入、书架搜索、三种格式阅读、目录、翻页、选页、书签、搜索、设置、移动端与删除流程。

```bash
pnpm exec playwright install chromium   # 首次需要
pnpm dev                                 # 另开一个终端，保持运行
pnpm e2e
```

脚本默认访问 `http://127.0.0.1:5173/`；可以用 `APP_URL` 环境变量覆盖。截图输出到 `.tools/screenshots/`。测试用到的样书在 `samples/` 中。

## 使用说明

### 导入

- 点击页面上的“导入小说”，或把 EPUB、PDF、TXT 文件拖进页面。
- 空书架里点击“试读样书”会放入内置短篇《纸上的灯》。
- `samples/` 里也有同名的三种格式样书，可用于拖拽导入或测试 PDF 目录、EPUB 封面和真实分页。

### 快捷键

| 按键 | 功能 |
| --- | --- |
| `←` / `→`、`PageUp` / `PageDown` | 上一页 / 下一页 |
| `↑` / `↓` | 仅 PDF：先上下滚动当前页；到达页底后再按 `↓` 翻到下一页，到达页顶后再按 `↑` 翻到上一页并停在页底 |
| `空格` / `Shift + 空格` | 下一页 / 上一页 |
| `B` | 添加或移除当前页书签 |
| `T` | 打开目录 |
| `/` | 打开搜索 |
| `F` | 进入 / 退出全屏 |
| `Esc` | 关闭侧栏、设置或弹窗 |

### 全屏阅读

点击阅读页右上角的全屏按钮，桌面端也可以按 `F` 进入或退出全屏。如果当前浏览器不支持网页全屏（例如部分 iPhone 上的 Safari），会提示改用横屏阅读等替代方式。

### 三种格式的“页码”口径

| 格式 | 是否精确 | 说明 |
| --- | --- | --- |
| TXT | 精确 | 按当前字体、行距、页宽和窗口大小做 CSS 多栏分页，页码即真实页 |
| PDF | 精确 | 固定版式，页数来自 PDF 本身 |
| EPUB | 整本估算 + 本章精确 | 可重排格式没有固定页数；整本页码由 epub.js locations 估算，翻页栏另显示由实际排版得到的“本章 x/y 页”。页面选择器会说明这一点 |

### 数据存放

- IndexedDB（数据库名 `shiye-reader`）：原文件、书籍元数据、书签。
- localStorage（`shiye-reader-settings-v1`）：阅读主题、字体来源、字体风格、字号、行距、页宽、PDF 翻页方式、缩放。
- 清除站点数据会删除书架；目前没有云同步或账号。换设备请带上原文件重新导入。

## 已知限制

- 不支持 DRM 保护的 EPUB、带打开密码的 PDF。
- 扫描版 PDF 没有文本层，搜索不会命中，也无法划词复制；可提取文字的 PDF 支持选中复制。
- 暂未实现批注/高亮、手写笔记、TTS、多端同步。
- EPUB 的整本页码是估算值（可重排格式的固有特性）；本章页码来自 epub.js 实际分页。
- 浏览器存储空间决定可导入文件的总大小，超大文件可能在存储时提示空间不足。

## 项目结构

```text
src/
  pages/
    LibraryPage.tsx       书架、上传、搜索、筛选、统计
    ReaderPage.tsx        阅读器壳层：目录/书签/搜索/设置/选页/快捷键
  components/
    BookCover.tsx         程序化书封 + 真实封面
    library/BookCard.tsx  书架卡片
    reader/
      TxtView.tsx         TXT 多栏分页阅读器
      EpubView.tsx        epub.js 封装
      PdfView.tsx         PDF.js 封装
      ReaderHeader.tsx / ReaderDock.tsx
      ReaderSidePanel.tsx / SettingsPanel.tsx / PagePickerModal.tsx
  lib/
    db.ts                 Dexie 数据模型
    importBook.ts         导入与元数据提取
    txt.ts                TXT 解码、章节识别、搜索
    pdf.ts                PDF 封面、目录、文本
    theme.ts              主题与字体
  hooks/useReaderSettings.ts
scripts/e2e.mjs           Playwright E2E
samples/                  三种格式样书
docs/framework-research.md
```

## 说明

界面中的品牌名为“拾页”，只是一个演示用的阅读器名字。所有书籍数据都在你的浏览器本地，没有服务端接口。

调研与实现中参考的开源项目：

- [Readest](https://github.com/readest/readest) / [架构文档](https://github.com/readest/readest/blob/main/apps/readest-app/docs/architecture.md)
- [Koodo Reader](https://github.com/koodo-reader/koodo-reader)
- [foliate-js](https://github.com/johnfactotum/foliate-js)
- [epub.js](https://github.com/futurepress/epub.js)
- [PDF.js](https://github.com/mozilla/pdf.js)
