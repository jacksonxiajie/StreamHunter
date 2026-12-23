# WebPlayer 功能实现状态核对

> 本文档记录 [develop-guid.md](develop-guid.md)（需求基线 / PRD 概要）中各功能项的**实现状态、代码位置与实测依据**，属于实现侧的跟踪文档，不修改基线内容。
>
> 状态说明：✅ 已实现并验证 / ⚠️ 部分实现（见备注）/ ❌ 未实现。
> 核对范围：`src/crawlers/*`、`src/app.js`、`src/main/ipc-handlers.js`、`html/index.html`、`css/player.css`、`lib/*`。
> 最近核对与更新：2026-12-23。

## 1、检索功能（基线第 5 节「自主检索可用网络视频资源地址」）

- ✅ 真实视频资源 URL 搜索，返回列表（`aggregator.search` → `cms-api.js`）
- ✅ 关键词搜索电影 / 电视剧（`ac=videolist&wd=`）
- ✅ 自动识别直链（`isVideoUrl` / `playDirectVideo`）
- ✅ 资源地址均来自境内域名
- ✅ 一键免安装 exe（`npm run build:win` → `dist/WebPlayer 1.0.0.exe`）
- ✅ Google 测试视频源仅保留在浏览器降级模式 `searchVideoResources`，Electron 模式不走该分支
- ✅ `parsePlayUrl` 支持苹果CMS `$$$` 多播放源分隔符（此前仅支持 `+`，曾导致 0 条命中）

### 聚合检索来源（2026-11-22 探活：`npm run test:sources`，关键词「狂飙」）

| 采集接口 | 地址（`cms-api.js` resources） | 实测 |
|----------|-------------------------------|------|
| 速播资源 | suboziyuan.com | ✅ 20 条 / 1.5s |
| 360资源 | 360zy.com | ✅ 20 条 / 1.0s |
| 豪华资源 | hhzyapi.com | ✅ 20 条 / 1.6s |
| 金鹰资源 | jinyingzy.com | ✅ 20 条 / 2.3s |
| 最大资源 | api.zuidapi.com | ✅ 20 条 / 4.7s（忽略 `wd` 返回最近更新，靠标题过滤兜住） |
| 魔都资源 | www.mdzyapi.com | ✅ 15 条 / 1.4s |
| 非凡资源 | api.ffzyapi.com | ✅ 13 条 / 1.4s（镜像 ffzy5.tv 0.4s，列为备用） |
| 百度云资源 | api.apibdzy.com | ✅ 10 条 / 2.8s |
| U酷资源 | api.ukuapi88.com | ✅ 6 条 / 1.0s |
| 速播站点（HTML） | `site-html.js` sites | ✅ 2 条真实 m3u8，约 5s |

本轮共探活 55 个公开 `provide/vod` 接口，并对其中 26 个换 `Referer`/UA 复测；除上表 9 个外均不可用，原因分布为 403 拒绝、连接重置、超时、以及接口明确返回「暂不支持搜索 / 禁关键词搜索」（天涯、丫丫、牛牛、茅台）。失效名单已写在 `cms-api.js` 构造函数注释中备用。

可播放性抽检（`唐探1900`，逐源首集地址实拉）：9 个源返回的地址全部是 `index.m3u8` 真实 HLS 播放列表（200/206，`application/vnd.apple.mpegURL`），无 HTML 播放页冒充；仅 最大/百度云 的个别 CDN 节点偶发超时。

### 检索覆盖改造（2026-11-22）

- ✅ 每轮并发检索全部已配置接口（9 个 CMS + HTML 站点），任一源命中不会提前停止；单源整体预算 `sourceBudget = 12s`（`withBudget`），慢源到点弃用而不拖住整轮
- ✅ 单源返回条数 `limit` 8 → 20（聚合器 `perSourceLimit`），结果上限 `maxResults` 40 → 60
- ✅ 请求形态顺序改为 plain → at/json → at/xml（实测所有可用源均为 plain 命中，旧顺序每源多付一次失败往返）
- ✅ 新增 `aggregator.searchWithMeta()` 与 `cms.searchDetail()`，返回每源命中数/耗时/失败原因；`ipc-handlers` 透出 `meta`，搜索栏统计行显示「本轮检索 N 个采集接口（M 个有结果，共 X 条）+ 站点 Y 条｜合并后可切换线路 Z 条｜耗时」
- ✅ `test/test-cms-sources.js`（`npm run test:sources [关键词]`）为常驻探活脚本：检查已配置接口是否失效，并报告备用池里哪些地址已恢复可补进配置

同一批关键词的改造前后实测（旧=5 源/limit8，新=9 源/limit20）：

| 关键词 | 改造前 | 改造后 |
|--------|--------|--------|
| 狂飙 | 2/5 源有结果 → 28 个资源 / 39 条线路（8.1s） | 9/9 源 → 47 个资源 / 123 条线路（6.3s） |
| 唐探1900 | 1/5 源 → 3 个资源 / 3 条线路（10.2s） | 9/9 源 → 3 个资源 / 10 条线路，主卡片 8 源可切换（5.4s） |
| 庆余年 | 2/5 源 → 8 个资源 / 11 条线路（8.0s） | 9/9 源 → 12 个资源 / 43 条线路（5.5s） |

- 说明：单部影片的**资源卡片数**不会随源数线性增长——同一部片在各采集站是同一标题，会被 `mergeByTitle` 合并成一张卡片，多站的线路变成卡片内的「切换视频源」（基线第 5 节要求），因此要看**线路数**而非卡片数；卡片右上角的「N 源」即该片的可切换线路数
- 严格标题过滤保留：被丢弃的都是 最大资源 忽略 `wd` 返回的最近更新噪声（两京十五日/德甲解说等），无正片被误杀

- 基线曾点名的采集源里，本轮复测结果：最大（api.zuidapi.com）已恢复可用并已列入配置；量子（cj.lziapi.com）、极速（jszyapi.com 返回 403）、天空（tiankongapi 超时/返回 HTML）仍不可用；银河、猛虎 未能找到可访问的接口域名
- 原「大米星球」（ECONNRESET）与「茶狐杯」（ENOTFOUND）站点已失效，HTML 支线换为速播资源站 `suboziyuan.com`
- 稳定性处理：站点级不可达（`isDead`）立即跳过，不再尝试其他 URL 形态；搜索接口被按 IP 限流（`isThrottled`，返回"服务器繁忙，请稍后搜索"）时延时 2s 重试一次；单请求超时 12s→8s，单源整体预算 12s；HTML 支线单独 12s 截止，超时弃用其结果但不阻塞 CMS 结果返回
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
- ✅ 搜索耗时 5~6s（改造前 8~10s，最早 36s）；HTML 支线单独 5.1s
- ✅ 修复 `.loading` 默认 `display: inline-block` 导致转圈常显（改为 `none`，由 `setLoading` 切换）
- ✅ 搜索视图 / 播放视图互斥切换（`#searchView` / `#playerView`，`backBtn` 返回并保留列表状态）
- ✅ 结果区宫格自适应（`repeat(auto-fill, minmax(240px, 1fr))`）
- ✅ 上下 1:9：`.search-section` 固定高度 + `.results-area` `flex:1`，为近似上下分区（非严格比例）；用户 2026-11-21 确认按"效果达标"计为完成
- ✅ 左右 9:2：`.player-view` 横排，`.player-section` `flex:9` + `.player-sidebar` `flex:2`（侧栏 min 200px / max 320px），左侧播放器铺满高度；侧栏自上而下依次为返回按钮、片名、播放源、选集，自定义播放控制区保持隐藏（2026-11-23 完成，1200×800 实测侧栏 205px、播放器 766px 高，选集 2 列内部滚动）
- ✅ 侧栏头部 1:9 同行：`.sidebar-head` 用 `grid-template-columns: 1fr 9fr`，返回按钮收为箭头方形按钮（title 提示"返回搜索"），片名单行省略并设 `title` 悬浮显示全名，清晰度徽标紧随其下；实测 19px : 173px ≈ 1:9.1
- ✅ 主界面去菜单栏与滚动条：`Menu.setApplicationMenu(null)` + `autoHideMenuBar`；搜索页 `.results-area` 隐藏滚动条并压缩间距，1200×800 实测 `scrollHeight == clientHeight`、无溢出
- ✅ 搜索按钮"动图背景"：按钮背景保持纯色，搜索中显示内置 `loading` 旋转动画（`spin` keyframes），实现方式与描述不同但效果等价；同上口径计为完成
- ✅ 空输入按年份自动检索：进入界面即按当前年份（取系统年）调用 `search-by-year` IPC，CMS 接口用 `year=` 参数直查，前端按年份倒序、每年分页 20 条（`yearPageSize=20`），统计行显示"年份 X：共 N 个资源，第 P/TotalPages 页（本页 M 个）"（2026-11-30 完成）→ **2026-12-23 已升级为分类筛选影视库（见第 7 节），年份改为筛选面板中的一行，默认「全部」**
- ✅ 年份下拉 + 分页控件：搜索栏新增 `yearFilter`（2000~当前年倒序、默认当前年），切换年份即触发 `handleYearBrowse(y, 1)`；结果超过一页时显示分页条（上一页 / 页码输入回车跳转 / 下一页），按钮在首尾页自动 disabled（2026-11-30 完成）→ **2026-12-23 `yearFilter` / `handleYearBrowse` 已被筛选面板 + `loadBrowse()/goPage()` 取代**
- ✅ 取消检索统计信息 + 分页栏位置调整：删除搜索栏下方的 `search-meta` 行（及对应 `updateSearchMeta` 方法、`.search-meta` 样式），界面更干净；分页栏从搜索区下方移到 `.results-area` 内部、`.resource-list` 之后，水平居中贴底部（2026-11-30 完成）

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

### 2026-11-22 重新打包（纳入 9 个采集接口与检索覆盖统计）

- `npm run build:win` 退出正常：`app.asar` 9,757,225 → 9,762,966 B（+5.7 KB），`dist\WebPlayer 1.0.0.exe` 71,146,634 → 71,147,507 B（+0.9 KB）
- 包内校验：9 个新接口域名（`suboziyuan` / `360zy` / `hhzyapi` / `jinyingzy` / `api.zuidapi` / `mdzyapi` / `ffzyapi` / `apibdzy` / `ukuapi88`）与 `sourceBudget` 均在 asar 中命中；`_tmp-*` 临时脚本残留 0 次，`test/`、`doc/`、`*.md` 仍被排除

## 7、分类筛选 / 影视库（2026-12-23）

原「年份下拉」只能按年取到 20 条最新资源，检索面过窄。改为参照影视站的分类库：六行筛选 + 海报网格 + 分页。

- ✅ UI：`html/index.html` 的 `#filterBoard` + `app.js` 的 `FILTER_GROUPS` / `renderFilterBoard()` / `setFilter()`，六行条件为 类型 / 题材 / 地区 / 语言 / 年份 / 排序；任一条件切换立刻回第 1 页重新拉取（`browseToken` 丢弃过期响应）
- ✅ 结果：海报网格（`buildResourceCard`，封面取 `vod_pic`、左上角豆瓣分、右下角更新状态、底部年份/地区/画质），每页 20 条，底部 `上一页 / 页码 / 下一页`
- ✅ 后端：`aggregator.browse(filters)` + IPC `browse-videos`（原 `search-by-year` 移除）；关键词搜索路径保持 `search-videos` 不变
- ✅ 分类目录：`cms.getClasses()` 取 `ac=list` 并按源缓存 30 分钟，用于把 UI 类型名映射成该源的 `type_id`
- ⚠️ 接口能力实测（这是本轮最关键的发现）：
  - `year=` 各源均生效；`t=` 只认**叶子分类**（`t=6`→动作片 20 条，`t=1`/`t=2` 返回空或仅返回分类本身）；`t=6,7` 不支持 OR（仍只回动作片）
  - `area=` 仅部分源生效（非凡生效，速播忽略）；`lang=` 基本被忽略 —— 因此地区/语言统一在本地按关键词过滤（大陆/内地/国产、国语/普通话/汉语）
  - `order=hits/score` 不被支持，排序全部在本地完成（时间取 `vod_time`，人气取 `vod_hits`，评分取 `vod_douban_score` 优先）
- ✅ 取样策略：类型筛选 → 对该类型下每个叶子分类各取最新 1 页（池内并发 3，避免限流）；题材 → 直接用叶子 `t` 翻 1~4 页；无分类可用（源分类目录扁平或不可达）→ 退回全局分页
- ✅ 结果合并沿用 `mergeByTitle`（同名跨站合成一张卡片，多线路进「切换视频源」），最终上限 300 个资源

| 筛选组合 | 合源后命中 | 接口原始条数 | 耗时 |
|----------|-----------|-------------|------|
| 默认（全部/时间） | 157 | 320 | 3.4s |
| 电影 | 748（返回上限 300，15 页） | 1345 | 4.6s |
| 动漫 | 185 | 348 | 2.6s |
| 电影+大陆 | 321 | 1337 | 5.3s |
| 电影+喜剧+2025 | 215 | 483 | 6.7s |
| 日本+日语 | 84 | 640 | 4.7s |

- 魔都资源（mdzyapi.com）本轮全接口 ECONNRESET（分类目录与 videolist 均失败），按源级不可达跳过，不影响其他 8 源；恢复后无需改代码。

## 8、仍需持续维护

- 资源站域名失效是常态：定期跑 `npm run test:sources`，按输出把失效项从 `cms-api.js` 的 `resources` 移除、把恢复的备用项补进来；`site-html.js` 的 `sites` 同理。
- 多数采集站已把 `wd` 关键词搜索改为授权功能（403 / 禁搜索），公开可用的接口数量会持续波动。
- 采集接口不提供分辨率字段，画质筛选精度受片名标注影响；播放后实测可回写修正，但筛选发生在播放前，无法完全避免。
- 部分站搜索接口按 IP 限流（返回"服务器繁忙，请稍后搜索"），已加 2s 重试一次；若需更高吞吐可改为串行 + 请求间隔。
- 界面比例（1:9、9:1:4）与搜索按钮动画均为近似实现，已按用户"效果达标即完成"口径验收；若后续要严格满足数值比例，需改为固定比例容器并处理极端窗口尺寸下的可用性。
