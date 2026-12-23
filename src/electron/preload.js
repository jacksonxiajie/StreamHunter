const { contextBridge, ipcRenderer } = require('electron');

// 向渲染进程暴露安全的 API
contextBridge.exposeInMainWorld('electronAPI', {
    // 获取应用版本
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),
    
    // 搜索视频资源
    searchVideos: (keyword) => ipcRenderer.invoke('search-videos', keyword),

    // 分类浏览（类型/题材/地区/语言/年份/排序）
    browseVideos: (filters) => ipcRenderer.invoke('browse-videos', filters),

    // 清理缓存
    clearCache: () => ipcRenderer.invoke('clear-cache'),
    
    // 获取应用信息
    getAppInfo: () => ipcRenderer.invoke('get-app-info')
});
