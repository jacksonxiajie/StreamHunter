const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('path');
const { registerIPCHandlers } = require('./ipc-handlers');

// 本文件位于 src/main/，向上两级即项目根目录（html/、assets/ 等静态资源所在处）
const projectRoot = path.join(__dirname, '..', '..');

// 保持对窗口对象的全局引用，防止被垃圾回收
let mainWindow;

function createWindow() {
    // 创建浏览器窗口
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        },
        icon: path.join(projectRoot, 'assets', 'icon.png')
    });

    // 隐藏窗口菜单栏
    mainWindow.setMenuBarVisibility(false);

    // 加载应用的主页面
    mainWindow.loadFile(path.join(projectRoot, 'html', 'index.html'));

    // 打开开发工具（可选）
    // mainWindow.webContents.openDevTools();

    // 当窗口关闭时触发
    mainWindow.on('closed', function () {
        mainWindow = null;
    });
}

// 当 Electron 完成初始化并准备创建浏览器窗口时调用此方法
app.whenReady().then(() => {
    // 去掉默认应用菜单（macOS 保留系统级菜单）
    if (process.platform !== 'darwin') {
        Menu.setApplicationMenu(null);
    }

    // 注册 IPC 处理器
    registerIPCHandlers();
    
    createWindow();

    // 在 macOS 上，当关闭所有窗口时，应用通常会退出
    // 在 Windows 和 Linux 上，应用通常会退出
    app.on('activate', function () {
        // 在 macOS 上，当点击 dock 图标并且没有其他窗口打开时，
        // 通常在应用程序中重新创建一个窗口
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

// 当所有窗口关闭时退出应用（macOS 除外）
app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
});

// IPC 通信处理（主进程和渲染进程之间的通信）
ipcMain.handle('get-app-version', () => {
    return app.getVersion();
});

// 可以添加更多的 IPC 处理器
