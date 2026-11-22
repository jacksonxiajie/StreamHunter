# 依赖库管理

本目录用于存放项目所需的所有依赖库，避免污染主机环境。

## 当前状态

✅ **已本地化两个流媒体播放库（渲染进程 `<script>` 直接引入）**

| 文件 | 来源 npm 包 | 引入位置 | 用途 |
|------|------------|----------|------|
| `lib/hls.min.js` | `hls.js` | `html/index.html` | 播放 `.m3u8`（Chromium 不原生支持 HLS） |
| `lib/dash.all.min.js` | `dashjs` | `html/index.html` | 播放 `.mpd`（MPEG-DASH） |

注意：这两个包在 `package.json` 中**列为 devDependencies**，仅用于取其中的 UMD 产物更新本目录；运行时代码不 `require` 它们，因此不会被打进 `app.asar`（`dashjs` 包体 131 MB、`hls.js` 包体 31 MB，排除后安装包明显减小）。

## 更新库文件的方法

```powershell
# dash.js（UMD 产物在 dist/modern/umd 下，不是 dist 根目录）
Copy-Item node_modules\dashjs\dist\modern\umd\dash.all.min.js lib\dash.all.min.js -Force
# hls.js
Copy-Item node_modules\hls.js\dist\hls.min.js lib\hls.min.js -Force
```

更新后需重新执行 `npm run build:win` 打包。

## 未来可能添加的库

### 字幕支持
- **vtt.js** - WebVTT 字幕解析
  - 文件：`lib/vtt.min.js`
  - 用途：加载和显示字幕文件

### UI 增强
- **Font Awesome** - 图标库（可选，当前使用内联 SVG）
  - 文件：`lib/fontawesome/css/all.min.css`
  - 用途：提供更丰富的图标

## 使用说明

如果需要使用新的库，请：

1. 下载对应的库文件到此目录（不依赖 CDN，符合开发指南“依赖库存入项目工作目录”的要求）
2. 在 `index.html` 中通过 `<script>` 或 `<link>` 标签引入
3. 更新此文档说明已添加的库

## 本地化优势

- ✅ 无需网络连接即可运行（除视频资源外）
- ✅ 避免 CDN 故障导致的加载失败
- ✅ 加快页面加载速度
- ✅ 确保版本稳定性
- ✅ 符合开发指南要求

## 更新日志

**2026-11-21**
- 校准文档：`hls.min.js` / `dash.all.min.js` 已就位，说明其作为 devDependencies 只为取产物、不进包
- 修正历史路径笔误 `libs/` → `lib/`

**2026-11-08**
- 创建 lib 目录
- 当时保持纯前端实现，无外部依赖
