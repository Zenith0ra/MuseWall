# MuseWall

> Local-first, cross-device aesthetic gallery exhibition board for your personal photos, illustrations, photo sets, and videos.

让硬盘里吃灰的存图真正“活起来”的本地跨端画廊展板。支持直接挂载原有文件夹（默认不修改原图，也支持通过网页端上传新媒体到指定图库/子文件夹），电脑和手机（局域网 / Tailscale）打开浏览器就能像刷画廊一样美观浏览。

---

## ✨ 核心特性

- **加权随机发现展板（「发现」首页）**
  - 采用**两级加权随机算法**：先按图库权重抽图库，再在图库内抽图，避免某个大文件夹霸屏。
  - 内置**子文件夹均衡抽样**：即使某个子文件夹有几百张图，也不会淹没几十张的小相册。
  - 单次随机流 **0 重复**，点击「换一批」即切换全新随机种子；支持一键预设（如「全库均等」或自定义组合）。
- **多图库展厅 & 文件夹封面墙**
  - 首页自动识别根目录下的子文件夹，也支持在 `data/config.json` 或网页设置面板里自由映射任意目录。
  - 每个图库以 **3 图拼贴封面卡片** 展示，进入后可切换：**随机漫游 / 文件夹封面墙 / 最新 / 名称顺序**。
- **沉浸式灯箱 & 长图/写真阅读器**
  - 全屏灯箱支持键盘方向键、`Space` 自动轮播、`F` 收藏、滚轮/双击缩放、手机左右滑动切图。
  - **写真长图模式**：一键将任意子文件夹以竖向无缝瀑布流展开（适合成套 Cos / 插画图集），支持窄/适中/全宽切换。
  - **视频流式播放**：原生支持 HTTP `Range` (`206 Partial Content`)，手机端拖动 `.mp4` 进度条同样丝滑。
- **轻量高性能 & 实时监听**
  - 启动仅扫描目录树（毫秒级），图片真实宽高与 EXIF 方向通过 `sharp` 异步解析并缓存在 `data/index-cache.json`。
  - 按需生成并缓存 WebP 缩略图至 `data/thumbs/`，不改动原图。
  - 内置 `fs.watch` 实时监听（3 秒防抖）：往文件夹里丢新图或新建套图目录后自动增量索引。
- **漫游放映厅（ReelView）**：支持竖向滑动浏览、多种策展相框主题、自动播放与双击收藏。
- **网页端上传与访问密码保护**：支持多文件上传至指定图库或新建子文件夹；可设置访问密码（`MUSEWALL_PASSWORD` 或设置页配置），本机直连免密，远程访问需登录。
- **跨端 PWA & 双主题**
  - 响应式适配桌面端与手机端（底部导航栏 + `manifest.webmanifest` 可添加到手机主屏幕）。
  - 自动探测并展示本机、局域网与 Tailscale 访问地址。
  - 支持 **深色展厅 / 浅色画廊** 一键切换、关键词即时搜索、瀑布流密度调节与本地收藏夹。

---

## 🚀 快速开始

### 环境要求
- Node.js `>= 18`（推荐 `>= 20`）

### 安装与启动

```bash
git clone https://github.com/<your-username>/MuseWall.git
cd MuseWall
npm install
npm run build
npm start
```

启动后终端会打印：
- 本机地址：`http://localhost:3845`
- 局域网 / Tailscale 地址：`http://<ip>:3845`

### Windows 独立桌面应用模式（无浏览器标签栏 / 无黑框）
构建完成后，双击根目录的 `MuseWall.vbs` 或 `start-gallery.bat`（或运行 `npm run app`），即可静默启动后台服务并打开**一体化无边框桌面窗口**（Electron 壳，顶栏与窗口标题栏完全融合，支持深浅色同步、Windows 11 分屏贴靠、专属图标、无黑框；未安装 Electron 时自动回退为 Chrome/Edge 独立窗口）。
- 关闭桌面窗口后，后台服务会继续保持运行，手机通过局域网 / Tailscale 仍可随时访问。
- 如需彻底关闭后台服务，双击 `stop-gallery.bat` 即可。

---

## ⚙️ 配置说明

首次运行时，程序会自动生成私有的 `data/config.json`（已被 `.gitignore` 忽略，不会误传到 Git）。

默认情况下，它会读取环境变量 `GALLERY_ROOT`（未设置时默认为系统 `~/Pictures` 目录），并**自动发现**里面的所有文件夹。你也可以参考根目录的 [`config.example.json`](./config.example.json) 自定义图库映射、忽略目录和权重预设，或直接在网页端打开 **「权重设置」** 进行可视化调整。

### 环境变量

| 变量 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `PORT` | 服务监听端口 | `3845` |
| `GALLERY_ROOT` | 首次生成配置时的默认图片根目录 | `~/Pictures` |

---

## 📱 手机端访问（LAN / Tailscale）

1. 确保电脑和手机处于同一局域网，或已连接 **Tailscale**。
2. 在网页端「权重设置 → 图库与目录管理」中复制检测到的局域网 / Tailscale 地址并在手机浏览器打开。
3. （可选）在手机浏览器菜单中选择 **「添加到主屏幕」**，即可作为独立 PWA 应用全屏浏览。

---

## 🛠️ 技术栈

- **后端**：Node.js, Express 5, `sharp`（元数据与 WebP 缩略图缓存）
- **前端**：React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons

---

## 📄 开源协议

基于 [MIT License](./LICENSE) 开源。
