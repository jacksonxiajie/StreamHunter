# WebPlayer 功能实现状态核对

> 本文档记录 [develop-guid.md](develop-guid.md)（需求基线 / PRD 概要）中各功能项的**实现状态、代码位置与实测依据**，属于实现侧的跟踪文档，不修改基线内容。
>
> 状态说明：✅ 已实现并验证 / ⚠️ 部分实现（见备注）/ ❌ 未实现。
> 核对范围：`src/crawlers/*`、`src/app.js`、`src/main/ipc-handlers.js`、`html/index.html`、`css/player.css`、`lib/*`。
> 最近核对与更新：2026-11-21。

## 1、检索功能（基线第 5 节「自主检索可用网络视频资源地址」）

- ✅ 真实视频资源 URL 搜索，返回列表（`aggregator.search` → `cms-api.js`）
- ✅ 关键词搜索电影 / 电视剧（`ac=videolist&wd=`）
- ✅ 自动识别直链（`isVideoUrl` / `playDirectVideo`）
- ✅ 资源地址均来自境内域名
- ✅ 一键免安装 exe（`npm run build:win` → `dist/WebPlayer 1.0.0.exe`）
- ✅ Google 测试视频源仅保留在浏览器降级模式 `searchVideoResources`，Electron 模式不走该分支
- ✅ `parsePlayUrl` 支持苹果CMS `$$$` 多播放源分隔符（此前仅支持 `+`，曾导致 0 条命中）

### 聚合检索来源（2026-11-21 复测，`ac=list` 实测计数）

| 支线 | 配置位置 | 状态 | 实测 |
|------|----------|------|------|
| 光速资源 | `cms-api.js` resources | ✅ 可达 | 118926 条，约 2.0s |
| 速播资源 | `cms-api.js` resources | ✅ 可达 | 118853 条，约 2.0s |
| 360资源 | `cms-api.js` resources | ✅ 可达 | 75542 条，约 0.9s |
| 量子资源 | `cms-api.js` resources | ❌ 本机不可达 | ECONNABORTED，留作换网备用 |
| 红牛资源 | `cms-api.js` resources | ❌ 本机不可达 | ECONNRESET，留作换网备用 |
| 速播站点（HTML） | `site-html.js` sites | ✅ 可达 | 命中 2 条真实 m3u8，5.1s |

- 原基线列出的「银河 / 最大 / 极速 / 猛虎 / 天空 / 新浪 / 金鹰」经验证均已失效（域名不存在 / 403 / 返回 HTML），已从配置移除
- 原「大米星球」（ECONNRESET）与「茶狐杯」（ENOTFOUND）站点已失效，HTML 支线换为速播资源站 `suboziyuan.com`
- 稳定性处理：站点级不可达（`isDead`）立即跳过，不再尝试其他 URL 形态；搜索接口被按 IP 限流（`isThrottled`，返回"服务器繁忙，请稍后搜索"）时延时 2s 重试一次；单请求超时 12s→8s；HTML 支线整体由 `withDeadline(12s)` 保护，超时弃用其结果但不阻塞 CMS 结果返回
- 兼容速播站两种伪静态：`/voddetail/{id}.html`（播放页含 `player_aaaa`）与 `/index.php/vod/detail/id/{id}.html`（播放页反爬，改由详情页内嵌 m3u8 兜底）

## 2、分辨率与格式支持

- ✅ 分辨率 1080P / 4K
  - `detectQuality` 综合片名 / `vod_remarks` / URL 关键字识别档位（4K/1080P/720P/480P/自动），输出 `qualityRank` 供排序与筛选
  - 搜索栏画质下拉（全部 / ≥720P / ≥1080P / 仅 4K，`#qualityFilter` + `applyQualityFilter`），结果按画质降序优先
  - 播放时读取 HLS `levels` 与 DASH `getBitrateInfoListFor('video')` 峰值分辨率，显示"实测清晰度"徽标并回写结果缓存（`reportResolution`）
  - ⚠️ 采集接口本身不返回分辨率字段，多数结果初始标注为"自动"，筛选精度受片名标注影响，实测值仅播放后可修正
- ✅ 视频格式 m3u8 / mp4 / dash
  - m3u8：`lib/hls.min.js`，`loadVideo` 走 hls.js
  - mp4：原生 `<video>` 直接播放
  - dash：`lib/dash.all.min.js`（831 KB，产物取自 devDependencies 中的 dashjs，不打进包），`loadVideo` 按 `.mpd` 分支，`isVideoUrl` 已识别 `.mpd` / `.flv`，切换视频时销毁上一实例

## 3、播放控制

- ✅ 播放 / 暂停（`togglePlayPause`）
- ✅ 进度条显示与拖拽（`updateProgress` / `handleProgressChange`）
- ✅ 时间与总时长 MM:SS（`formatTime`）
- ✅ 倍速 0.5x–2x（`playbackSpeed`）
- ✅ 全屏（`toggleFullscreen`）/ 嵌入（默认内嵌 `<video>`）/ 小窗 PiP
  - PiP：`#pipBtn` → `togglePiP()` 调用 `requestPictureInPicture`，监听 `enterpictureinpicture` / `leavepictureinpicture` 同步按钮态，环境不支持时提示，返回搜索界面自动退出小窗
  - ⚠️ 本轮因外部测试视频未加载完 metadata，未能截图验证小窗弹出，代码路径与事件接线已确认
- ✅ 音量 0-100：`#muteBtn` / `#volumeBar` / `#volumeValue`；`handleVolumeChange` 映射到 `video.volume`，`syncVolumeUI` 监听 `volumechange`，静音归零、取消恢复原值（实测 35% / 静音 / 恢复均生效）

## 4、播放功能

- ✅ 选集播放与 6×6 矩阵
  - `renderEpisodes` / `playEpisode`，多集按钮可切换、当前集高亮，单集自动隐藏选集区
  - `.episode-list` 为 `grid-template-columns: repeat(6, minmax(0, 1fr))` 固定 6 列（窄屏 ≤768px 降 4 列），按钮文本溢出省略，区域超高内部滚动（实测计算样式列数 = 6）
- ✅ 切换视频源
  - `parseSources` 按 `$$$` 保留源分组，并与 `vod_play_from` 源名按下标对齐（`gsyun$$$gsm3u8` → 两个源），不再把所有源集数平铺（修复 24 集显示成 72 集）
  - `mergeByTitle` 合并同名跨站结果的播放源（实测「唐探1900」得到 gsm3u8 / subm3u8 / 360zy 三源可切换）
  - 播放视图 `#sourceSection` / `renderSources`，按钮显示"源名·集数"，切换保持当前集号并提示"已切换到播放源：xxx"，单源自动隐藏
  - `handlePlayFailure` 在 HLS / DASH 错误事件上依次尝试其他源，全部失败才报错

## 5、系统功能与 UI 设计

- ✅ 双视图 + Flex 视口自适应，窗口最大化后无页面级滚动条（实测 `scrollHeight == clientHeight`）
- ✅ 搜索耗时 8~10s（原 36s）；HTML 支线单独 5.1s
- ✅ 修复 `.loading` 默认 `display: inline-block` 导致转圈常显（改为 `none`，由 `setLoading` 切换）
- ✅ 搜索视图 / 播放视图互斥切换（`#searchView` / `#playerView`，`backBtn` 返回并保留列表状态）
- ✅ 结果区宫格自适应（`repeat(auto-fill, minmax(240px, 1fr))`）
- ✅ 上下 1:9：`.search-section` 固定高度 + `.results-area` `flex:1`，为近似上下分区（非严格比例）；用户 2026-11-21 确认按"效果达标"计为完成
- ✅ 上中下 9:1:4：`.player-section` `flex:1` + `.player-bottom` 固定不缩放，为近似布局（非严格数值比例）；同上口径计为完成
- ✅ 搜索按钮"动图背景"：按钮背景保持纯色，搜索中显示内置 `loading` 旋转动画（`spin` keyframes），实现方式与描述不同但效果等价；同上口径计为完成

## 6、打包与体积优化（2026-11-21）

1. **`dashjs` / `hls.js` 从 dependencies 移到 devDependencies**
   - 依据：全局 `require('dashjs')` / `require('hls.js')` 匹配 0 次，两者只在渲染进程以 `<script src="../lib/*.js">` 引入，产物已拷到 `lib/`
   - 效果：不再打进 `app.asar`（dashjs 包体 131 MB、hls.js 包体 31 MB）
   - 保留在 devDependencies 的作用：刷新 `lib/` 产物时 `npm install` 仍会拉取，命令见 [lib/README.md](../lib/README.md)
2. **`build.files` 排除规则修正**
   - 原 `!test*.js` 匹配不到 `test/test-crawlers.js`（此前打包会误带测试脚本），改为 `!test/**`；同时把 `!doc/*.md` 扩为 `!doc/**`，并新增 `!*.md`、`!build-log.txt`、`!lib/README.md`
   - 顺带修正 `npm test` 脚本路径：`node test-crawlers.js` → `node test/test-crawlers.js`（此前报 MODULE_NOT_FOUND），实测 `npm test -- 唐探` 退出码 0、返回 4 条结果

| 指标 | 优化前 | 优化后 | 变化 |
|------|--------|--------|------|
| `dist\win-unpacked\resources\app.asar` | 182,170,912 B | 9,757,225 B | −94.6% |
| `dist\WebPlayer 1.0.0.exe` | 77,894,459 B | 71,146,634 B | −6.75 MB |
| asar 条目数 | 上万级 | 1,375 | 仅保留运行时文件 |

验证：asar 列表已无 `test/`、`doc/`、`*.md`、`node_modules\dashjs`、`node_modules\hls.js`；`lib\hls.min.js` 与 `lib\dash.all.min.js` 仍在包内；`node_modules` 只剩 axios + cheerio；启动 `dist\win-unpacked\WebPlayer.exe` 后主/渲染共 4 个进程均 `Responding=True` 且输出"IPC 处理器已注册"。

## 7、仍需持续维护

- 资源站域名失效是常态，`cms-api.js` 的 `resources` 与 `site-html.js` 的 `sites` 需按可访问情况增删。
- 采集接口不提供分辨率字段，画质筛选精度受片名标注影响；播放后实测可回写修正，但筛选发生在播放前，无法完全避免。
- 光速等站搜索接口按 IP 限流，已加 2s 重试一次；若需更高吞吐可改为串行 + 请求间隔。
- 界面比例（1:9、9:1:4）与搜索按钮动画均为近似实现，已按用户"效果达标即完成"口径验收；若后续要严格满足数值比例，需改为固定比例容器并处理极端窗口尺寸下的可用性。
