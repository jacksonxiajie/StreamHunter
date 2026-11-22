// Electron 桥接脚本 - 用于渲染进程与主进程通信

// 检查是否在 Electron 环境中运行
const isElectron = navigator.userAgent.toLowerCase().includes('electron');

if (isElectron) {
    console.log('Running in Electron environment');
    
    // 获取应用版本
    async function getAppVersion() {
        if (window.electronAPI) {
            const version = await window.electronAPI.getAppVersion();
            console.log('App version:', version);
            return version;
        }
        return 'Browser mode';
    }
    
    // 在页面加载完成后获取版本
    window.addEventListener('DOMContentLoaded', () => {
        getAppVersion();
    });
} else {
    console.log('Running in Browser environment');
}

// 导出工具函数
window.WebPlayerUtils = {
    isElectron,
    getAppVersion: isElectron ? getAppVersion : () => 'Browser mode'
};
