# 视频搜索功能说明

本项目通过国内影视采集接口与站点网页解析检索可播放资源，检索结果按标题精确匹配过滤后展示。

## 检索架构（`src/crawlers/`）

- `cms-api.js`：并发调用多个公开的苹果CMS(MacCMS)资源采集接口 `.../api.php/provide/vod/?ac=videolist&wd=关键词`，解析 `vod_play_url`（形如 `源名$m3u8地址#第2集$m3u8地址`）→ 结构化 `{ title, url, episodes, quality, type, ... }`。这是主力源，字段规整、无反爬。
- `site-html.js`：抓取 dmxq/chahubei 等采集站的搜索页与详情页，从 `player_aaaa` 对象兜底提取 m3u8。作为补充源，易受站点改版/反爬影响。
- `index.js`：聚合器，并行执行两路搜索、按播放地址去重，并用 `titleMatches()` 只保留标题完整包含搜索词的项（CMS 的 `wd` 是分词模糊搜索，会命中仅含部分字的无关结果，需二次精确过滤）。

## 请求链路

```
用户输入关键词
    ↓
渲染进程 app.js → window.electronAPI.searchVideos(query)
    ↓
主进程 ipc-handlers.js → VideoSearchAggregator.search(keyword)
    ↓
cms-api + site-html 并行 → 去重 → 标题精确匹配过滤
    ↓
返回结构化资源列表；无结果时直接返回“未找到”
    ↓
前端渲染资源列表，点击播放
```

> 说明：早期版本的“内置静态库兜底”已移除，检索不到时不再返回无关的推荐视频，而是直接提示未找到。

## m3u8 播放

Chromium 原生不支持 HLS，已在渲染进程接入本地 `lib/hls.min.js`；`app.js` 的 `loadVideo()` 对 `.m3u8` 用 hls.js，`.mp4` 走原生 `<video>`。`html/index.html` 的 CSP 相应放宽 `media-src / connect-src`（播放器需跨域拉流，属本地媒体应用的必要放开）。

## 快速开始

```bash
# 安装依赖
npm install

# 启动应用
npm start

# 命令行测试爬虫（可传关键词）
node test/test-crawlers.js 嫁金钗
```

## 维护资源站

采集站域名经常失效/换址，需按可访问情况维护 `src/crawlers/cms-api.js` 顶部的 `this.resources` 列表。

## ⚠️ 合规与稳定性提醒

- 这类采集站绝大多数为盗版聚合，抓取/播放仅供个人学习研究，请自行承担版权与合规风险。
