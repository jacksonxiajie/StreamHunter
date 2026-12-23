# WebPlayer - 在线视频播放器

基于 **Electron + Node.js** 的现代化桌面视频播放器，支持搜索网络视频资源并播放。

## 📁 项目结构

```
WebPlayer/
├── package.json            # Node.js 项目配置
├── html/                   # HTML 文件目录
│   └── index.html         # 主页面
├── css/                    # 样式文件目录
│   └── player.css         # 播放器样式
├── src/                    # 源代码文件目录
│   ├── main.js            # Electron 主进程入口（唯一入口）
│   ├── electron/          # Electron 主进程模块
│   │   ├── ipc-handlers.js# IPC 处理器
│   │   └── preload.js     # 预加载脚本（安全桥接）
│   ├── ui/                # 渲染进程业务
│   │   ├── app.js         # 核心业务逻辑
│   │   └── electron-bridge.js # Electron 桥接脚本
│   └── crawlers/         # 影视资源爬虫
├── lib/                    # 本地依赖库目录
│   └── README.md          # 依赖管理说明
├── assets/                 # 资源文件目录
│   └── icon.png           # 应用图标
├── doc/                    # 文档目录
│   ├── develop-guid.md    # 需求基线（用户给出的开发向导，不随实现改动）
│   ├── feature-status.md  # 功能实现状态核对与实测记录
│   └── structure.md       # 项目结构说明
└── README.md              # 项目说明
```

## 📸 功能特性

### ✅ 已实现功能

1. **智能搜索**
   - 支持关键词搜索视频资源
   - 自动识别视频链接（.mp4, .m3u8, .webm 等）
   - 搜索历史记录（最多保存10条）

2. **资源选择**
   - 展示多个视频资源供选择
   - 显示视频质量（1080P/720P/480P）
   - 区分电影和电视剧类型
   - 显示文件大小信息

3. **播放控制**
   - ▶️ 播放/暂停切换
   - 🎚️ 进度条显示与拖拽
   - ⏱️ 当前时间/总时长显示
   - 🚀 播放速度调节（0.5x - 2x）
   - 🖥️ 全屏播放

4. **界面设计**
   - 响应式布局，支持移动端
   - 渐变紫色主题，现代美观
   - 平滑动画效果
   - 友好的错误提示

## 🚀 快速开始

### 环境准备

1. 安装 [Node.js](https://nodejs.org/) (推荐 v18+)
2. 安装 npm (随 Node.js 一起安装)

### 换机器/部署新项目（依赖恢复）

依赖声明已全部纳入 Git 仓库，换机器只需 3 步即可恢复开发环境，无需手工逐条安装：

```bash
# 1. 克隆仓库
git clone git@github.com:jacksonxiajie/StreamHunter.git
cd StreamHunter

# 2. 安装依赖（读取 package-lock.json 自动还原精确版本）
**关于依赖文件说明**：
- `package.json`：声明直接依赖（运行时 `axios`/`cheerio`，开发时 `electron`/`electron-builder`/`hls.js`/`dashjs`）
- `package-lock.json`：锁定每个依赖的精确版本与子依赖树，保证换机后安装结果与本机一致
- `node_modules/` 不进 Git（体积约数百 MB），由 `npm install` 自动重建

**国内网络提示**：Electron 安装时需从 github.com 下载约 100MB 预编译二进制，若 `npm install` 卡在下载 Electron，先执行一次镜像配置再重试：

```bash
npm config set electron_mirror https://npmmirror.com/mirrors/electron/
npm install
```

# 3. 启动开发
npm start
```

### 安装依赖

```bash
# 在项目根目录执行
npm install
```

**注意**：依赖会安装到项目根目录的 `node_modules/` 文件夹，不会污染全局环境。

### 运行应用

```bash
# 开发模式运行
npm run dev

# 或生产模式运行
npm start
```

### 打包应用

```bash
# 打包 Windows 版本
npm run build:win

# 打包 macOS 版本
npm run build:mac

# 打包 Linux 版本
npm run build:linux
```

打包后的应用会在 `dist/` 目录中。

### 检索与测试

```bash
# 用真实采集接口跑一次聚合搜索
npm test -- 庆余年

# 探活 CMS 采集接口（域名失效时用它判断哪些源还能用）
npm run test:sources 狂飙
```

## 📖 使用说明

### 搜索视频

1. 在搜索框中输入关键词（如电影名称、电视剧名称）
2. 点击"搜索资源"按钮或按 Enter 键
3. 等待搜索结果加载

### 播放视频

**方式一：选择搜索结果**
1. 在搜索结果列表中点击任意资源
2. 视频自动加载并开始播放

**方式二：直接播放链接**
1. 在搜索框中粘贴视频直链（支持 .mp4, .m3u8, .webm 等格式）
2. 按 Enter 键直接播放

**注意**：如果直接打开 HTML 文件时遇到视频跨域问题，可以将项目文件夹放到任意 Web 服务器目录下，或通过浏览器的"允许本地文件访问"设置解决。

### 播放控制

- **播放/暂停**：点击播放按钮或视频画面
- **进度调整**：拖动进度条到想要的位置
- **播放速度**：点击速度下拉框选择（0.5x - 2x）
- **全屏播放**：点击全屏按钮
- **时间显示**：自动显示当前播放时间和总时长

## 🎯 技术栈

- **桌面框架**：Electron 28+
- **后端运行时**：Node.js 18+
- **前端**：HTML5 + CSS3 + JavaScript (ES6+)
- **HTTP 客户端**：axios
- **打包工具**：electron-builder
- **架构**：主进程 + 渲染进程分离

## 📂 目录说明

### `/html` - HTML 文件
存放所有 HTML 页面文件

### `/css` - 样式文件
存放所有 CSS 样式文件

### `/src` - 源代码
存放所有 JavaScript 源代码文件

### `/lib` - 依赖库
存放项目所需的所有本地依赖库，避免污染主机环境，渲染进程不走 CDN。

当前已包含 `hls.min.js`（`.m3u8`）与 `dash.all.min.js`（`.mpd`），由 `html/index.html` 以 `<script>` 引入。
两者对应的 npm 包仅列为 devDependencies（只为取产物，不进安装包），刷新方法见 [lib/README.md](lib/README.md)。

### `/doc` - 文档
存放项目相关文档

## 📝 注意事项

1. **跨域问题**：如果加载外部视频源遇到 CORS 错误，需要配置后端代理
2. **版权提醒**：请确保播放的视频内容符合版权要求
3. **学习用途**：本项目仅供学习参考使用

## 📄 更新日志

### 2026-12-23
- ✅ 新增「影视库」分类筛选：类型 / 题材 / 地区 / 语言 / 年份 / 排序 六行筛选，替换原「年份下拉」，默认全部条件（不再只按当前年份取 20 条）
- ✅ 采集层新增 `ac=list` 分类目录缓存（30 分钟），把 UI 类型映射成各源自己的 `type_id`
- ✅ 实测发现采集接口只认叶子分类（`t=动作片` 有效、`t=电影` 返回空）：类型筛选改为「对每个叶子分类各取最新一页」，地区/语言在本地按关键词兜底过滤，排序也在本地完成
- ✅ 结果卡片改为海报网格（封面 + 豆瓣评分 + 更新状态 + 年份/地区/画质），每页 20 条、底部翻页
- ✅ 实测（2026-12-23）：电影 748 部合源（返回上限 300，第 1/15 页）、动漫 185 部、电影+大陆 321 部、电影+喜剧+2025 215 部；默认浏览约 3~5s
- ✅ `build.electronDist` 指向本地 `node_modules/electron/dist`，`npm run build:win` 不再联网下载 Electron

### 2026-11-22
- ✅ 采集接口由 5 个（实际可用 3 个）扩充到 9 个全部可用：新增 豪华/金鹰/最大/魔都/非凡/百度云/U酷（探活 55 个公开接口后实测选出）
- ✅ 每轮搜索并发跑完全部已配置源，不在命中后提前停止；单源 12s 预算、单源条数 8→20、结果上限 40→60
- ✅ 搜索栏新增检索覆盖统计（多少个接口有结果 / 共多少条可切换线路 / 耗时）
- ✅ 新增 `npm run test:sources` 采集接口探活脚本；实测“狂飙”由 39 条线路提升至 123 条、“庆余年”由 11 条提升至 43 条
- ✅ 重新打包 `dist\WebPlayer 1.0.0.exe`（体积与上轮持平，已含 9 源配置）

### 2026-11-21
- ✅ 完成需求基线待办项：dash.js 接入、音量 0-100、PiP 小窗、多播放源切换、画质筛选、集数 6 列网格、站点数据源更换、CMS 多源合并
- ✅ 搜索耗时由 36s 降至 8~10s
- ✅ 体积优化：`app.asar` 182 MB → 9.8 MB，EXE 77.9 MB → 71.1 MB
- 📝 实现状态与实测数据改记于 [doc/feature-status.md](doc/feature-status.md)，`doc/develop-guid.md` 保持为需求基线不再改动

### 2026-11-08
- ✅ 重新组织项目结构，按 src、lib、css、html 分层
- ✅ 修复视频无法播放问题（使用真实可用的 Google 测试视频源）
- ✅ 优化加载体验（添加加载提示和错误处理）
- ✅ 依赖本地化（创建 lib 目录，编写管理文档）
- ✅ 修正使用方式（直接打开 HTML 文件，无需服务器）

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

## 📄 许可证

MIT License - 仅供学习使用

---

**享受您的 WebPlayer！** 🎬🍿
