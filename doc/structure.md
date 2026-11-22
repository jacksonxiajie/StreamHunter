# 项目结构说明

## 架构概览

本项目采用 **Electron + Node.js** 架构，是一个桌面应用程序。

```
Electron 应用 = 主进程 + 渲染进程

主进程 (Node.js 环境)
├── 可以访问操作系统 API
├── 可以读写文件系统
├── 可以创建系统菜单、托盘
└── 通过 IPC 与渲染进程通信

渲染进程 (浏览器环境)
├── 显示网页内容
├── 使用浏览器 API (DOM, Video 等)
└── 通过 preload.js 安全访问 Node.js 功能
```

## 目录结构

```
WebPlayer/
├── package.json            # Node.js 项目配置
│
├── html/                   # HTML 文件目录
│   └── index.html         # 主页面（入口文件）
│
├── css/                    # 样式文件目录
│   └── player.css         # 播放器样式
│
├── src/                    # 源代码文件目录
│   ├── main/              # Electron 主进程
│   │   ├── main.js        # 主进程入口
│   │   ├── preload.js     # 预加载脚本（安全桥接）
│   │   └── ipc-handlers.js# IPC 处理器
│   ├── crawlers/          # 影视资源爬虫
│   ├── app.js             # 核心业务逻辑
│   └── electron-bridge.js # Electron 桥接脚本
│
├── lib/                    # 本地依赖库目录
│   └── README.md          # 依赖管理说明
│
├── assets/                 # 资源文件目录
│   └── icon.png           # 应用图标
│
├── doc/                    # 文档目录
│   ├── develop-guid.md    # 开发指南
│   └── structure.md       # 本文件
│
└── README.md              # 项目说明
```

## 目录职责

### `/html` - HTML 文件
- 存放所有 HTML 页面文件
- 当前包含：`index.html`（主入口）
- 未来可能添加：其他页面（如设置页面、关于页面等）

### `/css` - 样式文件
- 存放所有 CSS 样式文件
- 当前包含：`player.css`（主样式）
- 未来可能添加：
  - `responsive.css`（响应式样式）
  - `dark-mode.css`（深色模式）
  - `animations.css`（动画效果）

### `/src` - 源代码
- 存放所有 JavaScript 源代码文件
- 当前包含：`app.js`（核心逻辑）
- 未来可能拆分：
  - `player.js`（播放器控制）
  - `search.js`（搜索功能）
  - `api.js`（API 调用）
  - `utils.js`（工具函数）

### `/lib` - 依赖库
- 存放项目所需的所有依赖库
- **重要**：避免污染主机环境，渲染进程不依赖 CDN
- 当前内容（`html/index.html` 以 `<script>` 本地引入）：
  - `hls.min.js`（HLS / `.m3u8` 播放）
  - `dash.all.min.js`（MPEG-DASH / `.mpd` 播放）
  - `README.md`（产物来源与刷新方式）
- 说明：HTTP 请求走主进程/Node 侧的 `axios`（node_modules 生产依赖），不需拷入 `lib/`

### `/doc` - 文档
- 存放项目相关文档
- 包含：
  - `develop-guid.md`（开发指南）
  - `structure.md`（本文件）

## 文件命名规范

### HTML 文件
- 使用小写字母
- 使用有意义的名称（如 `index.html`, `settings.html`）

### CSS 文件
- 使用小写字母
- 使用连字符分隔（如 `player.css`, `dark-mode.css`）

### JavaScript 文件
- 使用小写字母
- 使用驼峰命名（如 `app.js`, `videoPlayer.js`）

### 库文件
- 保留原始文件名
- 添加版本号后缀（如 `hls-1.0.0.min.js`）

## 路径引用规则

### HTML 中引用 CSS
```html
<link rel="stylesheet" href="../css/player.css">
```

### HTML 中引用 JavaScript
```html
<script src="../src/app.js"></script>
```

### JavaScript 中引用库
```html
<script src="../lib/hls.min.js"></script>
```

## 开发流程

1. **添加新页面**
   - 在 `/html` 目录创建 `.html` 文件
   - 在 `/css` 目录创建对应样式文件
   - 在 `/src` 目录创建对应脚本文件

2. **添加新功能**
   - 在 `/src` 目录创建功能模块
   - 在 `/html/index.html` 中引入
   - 更新文档说明

3. **添加依赖库**
   - 下载库文件到 `/lib` 目录
   - 在 `/lib/README.md` 中记录
   - 在 HTML 中引入使用

## 注意事项

- ✅ 所有依赖库必须存放在 `/lib` 目录
- ✅ 保持目录结构清晰，不要随意放置文件
- ✅ 遵循文件命名规范
- ✅ 及时更新文档
- ❌ 不要在项目根目录放置代码文件
- ❌ 不要使用 CDN 链接（除非特殊需要）

## 优势

1. **结构清晰** - 按功能分层，易于维护
2. **依赖本地化** - 不污染主机环境
3. **可扩展性** - 便于添加新功能
4. **团队协作** - 统一的代码组织方式
5. **版本控制** - 便于 Git 管理
