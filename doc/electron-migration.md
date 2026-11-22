# Electron 架构迁移指南

## 📋 从纯前端到 Electron 桌面应用

### 为什么选择 Electron？

1. **桌面应用体验**
   - 独立窗口，不依赖浏览器
   - 可以访问操作系统 API
   - 可以读写本地文件系统
   - 支持系统通知、托盘菜单等

2. **跨平台**
   - 一套代码，多平台运行
   - 支持 Windows、macOS、Linux

3. **安全性**
   - 主进程和渲染进程隔离
   - 通过 preload.js 安全暴露 API
   - 更好的权限控制

### 架构变化

#### 之前的架构（纯前端）

```
浏览器
└── 加载 index.html
    ├── 执行 app.js
    ├── 应用 CSS 样式
    └── 使用浏览器 API (DOM, Video)
```

#### 现在的架构（Electron）

```
Electron 应用
├── 主进程 (main.js)
│   ├── 创建窗口
│   ├── 管理应用生命周期
│   └── 访问系统 API
│
└── 渲染进程
    ├── 加载 index.html
    ├── 执行 app.js + electron-bridge.js
    ├── 使用浏览器 API
    └── 通过 preload.js 与主进程通信
```

### 新增文件说明

#### 1. `main.js` - 主进程入口

```javascript
const { app, BrowserWindow } = require('electron');

function createWindow() {
    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });
    
    win.loadFile('html/index.html');
}

app.whenReady().then(createWindow);
```

**职责**：
- 创建和管理应用窗口
- 处理应用生命周期
- 访问操作系统 API
- 与渲染进程通信

#### 2. `preload.js` - 预加载脚本

```javascript
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    getAppVersion: () => ipcRenderer.invoke('get-app-version')
});
```

**职责**：
- 安全地暴露 Node.js API 给渲染进程
- 作为主进程和渲染进程之间的桥梁
- 保证应用安全性

#### 3. `package.json` - 项目配置

```json
{
  "name": "webplayer",
  "version": "1.0.0",
  "main": "main.js",
  "scripts": {
    "start": "electron .",
    "dev": "electron . --dev",
    "build": "electron-builder"
  },
  "dependencies": {
    "axios": "^1.6.0"
  },
  "devDependencies": {
    "electron": "^28.0.0",
    "electron-builder": "^24.9.1"
  }
}
```

**职责**：
- 定义项目元信息和依赖
- 配置 npm 脚本
- 配置打包参数

#### 4. `src/electron-bridge.js` - 环境检测

```javascript
const isElectron = navigator.userAgent.toLowerCase().includes('electron');

if (isElectron) {
    console.log('Running in Electron environment');
    // 可以使用 Electron 特有功能
} else {
    console.log('Running in Browser environment');
    // 降级处理
}
```

**职责**：
- 检测运行环境
- 提供环境适配的工具函数
- 保证代码兼容性

### 运行方式对比

#### 之前（浏览器打开）

```bash
# 直接打开 HTML 文件
双击 html/index.html
# 或拖拽到浏览器窗口
```

#### 现在（Electron 应用）

```bash
# 1. 安装依赖
npm install

# 2. 运行应用
npm start
# 或
npm run dev  # 开发模式

# 3. 打包应用
npm run build
```

### 开发调试

#### 浏览器模式

- 按 `F12` 打开开发者工具
- 查看 Console、Network、Elements 等
- 调试 JavaScript 代码

#### Electron 模式

- 按 `Ctrl+Shift+I` (Windows/Linux) 或 `Cmd+Option+I` (macOS)
- 同样可以查看 Console、Network 等
- 可以调试主进程和渲染进程

### 功能对比

| 功能 | 浏览器版本 | Electron 版本 |
|------|-----------|--------------|
| 视频播放 | ✅ | ✅ |
| 搜索资源 | ✅ | ✅ |
| 播放控制 | ✅ | ✅ |
| 访问本地文件 | ❌ | ✅ |
| 系统通知 | ❌ | ✅ |
| 系统托盘 | ❌ | ✅ |
| 快捷键 | 部分支持 | ✅ 完全支持 |
| 离线运行 | 需要缓存 | ✅ 原生支持 |
| 自动更新 | ❌ | ✅ |

### 迁移步骤

1. **安装 Node.js 和 npm**
   ```bash
   # 检查是否已安装
   node --version
   npm --version
   
   # 如未安装，下载地址：
   # https://nodejs.org/
   ```

2. **安装项目依赖**
   ```bash
   npm install
   ```

3. **运行应用**
   ```bash
   npm start
   ```

4. **调试和开发**
   - 修改代码后保存
   - 重新运行 `npm start` 查看效果
   - 使用开发者工具调试

5. **打包发布**
   ```bash
   npm run build:win    # Windows
   npm run build:mac    # macOS
   npm run build:linux  # Linux
   ```

### 注意事项

#### ✅ 优势

- 更好的用户体验（独立窗口）
- 可以访问本地资源
- 跨平台部署
- 更强大的功能扩展性

#### ⚠️ 注意

- 应用体积较大（约 150MB）
- 需要安装 Node.js 环境进行开发
- 打包后的应用体积较大
- 需要学习 Electron API

#### 🔒 安全

- 使用 `contextIsolation: true`
- 使用 `nodeIntegration: false`
- 通过 `preload.js` 安全暴露 API
- 不要直接暴露 Node.js 给渲染进程

### 下一步

1. 阅读 `main.js` 了解主进程逻辑
2. 阅读 `preload.js` 了解安全桥接
3. 阅读 `package.json` 了解项目配置
4. 运行 `npm start` 体验桌面应用
5. 尝试添加新功能（如系统通知、托盘菜单等）

---

**总结**：从浏览器迁移到 Electron 让 WebPlayer 从网页应用升级为桌面应用，获得了更多系统能力和更好的用户体验！🎉
