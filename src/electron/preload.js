const { contextBridge, ipcRenderer } = require('electron');

// 向渲染进程暴露安全的 API
contextBridge.exposeInMainWorld('electronAPI', {
    // 获取应用版本
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),
    
    // 搜索视频资源
    searchVideos: (keyword) => ipcRenderer.invoke('search-videos', keyword),

    // 按年份检索（空输入自动触发）
    searchByYear: (year) => ipcRenderer.invoke('search-by-year', year),

    // 清理缓存
    clearCache: () => ipcRenderer.invoke('clear-cache'),
    
    // 获取应用信息
    getAppInfo: () => ipcRenderer.invoke('get-app-info')
});
