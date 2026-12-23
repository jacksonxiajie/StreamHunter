// 主进程 IPC 处理器
const { ipcMain } = require('electron');
const path = require('path');
const VideoSearchAggregator = require('../crawlers');

// 采集爬虫聚合器（真实影视资源）
const aggregator = new VideoSearchAggregator();

/**
 * 注册所有 IPC 处理器
 */
function registerIPCHandlers() {

    // 搜索视频资源
    ipcMain.handle('search-videos', async (event, keyword) => {
        try {
            console.log('收到搜索请求:', keyword);

            // 1) 优先走采集爬虫（CMS接口 + 站点网页），拿国内影视真实 m3u8
            let results = [];
            let meta = null;
            try {
                const r = await aggregator.searchWithMeta(keyword);
                results = r.items;
                meta = r.meta;
            } catch (e) {
                console.error('爬虫搜索异常:', e.message);
                results = [];
            }

            // 2) 爬虫无结果：直接返回未找到（内置模拟库已移除）
            if (results.length === 0) {
                return {
                    success: false,
                    data: [],
                    message: `未找到"${keyword}"的相关资源，请尝试其他关键词`
                };
            }

            console.log(`搜索完成，返回 ${results.length} 个结果`);
            return {
                success: true,
                data: results,
                meta: meta,
                message: `检索到 ${results.length} 个可播放资源` + (meta
                    ? `（${meta.cmsResponded}/${meta.cmsSources} 个采集接口有结果，共 ${meta.lines} 条可切换线路）`
                    : '（采集接口 + 站点解析）')
            };

        } catch (error) {
            console.error('搜索失败:', error);
            return {
                success: false,
                data: [],
                message: '搜索失败: ' + error.message
            };
        }
    });

    // 清理缓存
    ipcMain.handle('clear-cache', async () => {
        aggregator.clearCache();
        return { success: true, message: '缓存已清理' };
    });

    // 分类浏览（类型/题材/地区/语言/年份/排序）
    ipcMain.handle('browse-videos', async (event, filters) => {
        try {
            const f = filters || {};
            console.log('收到分类浏览请求:', JSON.stringify(f));
            const r = await aggregator.browse(f);
            return {
                success: r.items.length > 0,
                data: r.items,
                meta: r.meta,
                message: r.items.length
                    ? `筛选命中 ${r.items.length} 个资源（${r.meta.responded}/${r.meta.sources} 个采集接口有结果，共 ${r.meta.lines} 条线路）`
                    : '当前筛选条件下暂无资源，可放宽条件后重试',
            };
        } catch (error) {
            console.error('分类浏览失败:', error);
            return { success: false, data: [], message: '分类浏览失败: ' + error.message };
        }
    });

    // 获取应用信息
    ipcMain.handle('get-app-info', async () => {
        const { app } = require('electron');
        return {
            name: app.getName(),
            version: app.getVersion(),
            path: app.getAppPath()
        };
    });

    console.log('IPC 处理器已注册');
}

module.exports = { registerIPCHandlers };
