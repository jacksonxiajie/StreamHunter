// 影视库筛选维度（值直接传给主进程；"全部" 表示不限制）
const FILTER_GROUPS = [
    { key: 'type', label: '类型', options: ['全部', '电影', '电视剧', '动漫', '综艺', '纪录片', '短剧'] },
    { key: 'genre', label: '题材', options: ['全部', '动作', '喜剧', '爱情', '科幻', '恐怖', '剧情', '战争', '悬疑', '犯罪', '奇幻', '惊悚', '古装', '家庭', '灾难', '武侠', '冒险'] },
    { key: 'area', label: '地区', options: ['全部', '大陆', '香港', '台湾', '美国', '日本', '韩国', '英国', '法国', '泰国'] },
    { key: 'lang', label: '语言', options: ['全部', '国语', '粤语', '英语', '日语', '韩语', '法语', '泰语'] },
    { key: 'year', label: '年份', options: [] }, // 由 renderFilterBoard 填充 2000~今年
    {
        key: 'sort',
        label: '排序',
        options: [{ value: 'time', label: '时间' }, { value: 'hits', label: '人气' }, { value: 'score', label: '评分' }],
    },
];

// 应用主逻辑：搜索视图 + 播放视图双界面
class WebPlayer {
    constructor() {
        this.videoPlayer = null;
        this.currentResource = null;
        this.sources = [];
        this.currentSourceIndex = 0;
        this.episodes = [];
        this.currentEpisodeIndex = 0;
        this.hls = null;
        this.dash = null;
        this.allResults = [];
        this.searchHistory = [];
        this.isElectron = navigator.userAgent.toLowerCase().includes('electron');
        this.page = 1;
        this.pageSize = 20;
        this.browseResults = []; // 分类浏览的全量结果（前端分页）
        this.mode = 'browse';    // browse=筛选浏览，search=关键词搜索
        this.browseToken = 0;    // 分类浏览请求序号，用于丢弃过期响应
        this.filters = { type: '全部', genre: '全部', area: '全部', lang: '全部', year: '全部', sort: 'time' };

        console.log(this.isElectron ? '运行在 Electron 环境' : '运行在浏览器环境');

        this.init();
    }

    init() {
        // 等待DOM加载完成
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => this.setupEventListeners());
        } else {
            this.setupEventListeners();
        }
    }

    setupEventListeners() {
        // 视图容器
        this.searchView = document.getElementById('searchView');
        this.playerView = document.getElementById('playerView');
        this.backBtn = document.getElementById('backBtn');
        this.nowPlayingTitle = document.getElementById('nowPlayingTitle');
        this.episodeSection = document.getElementById('episodeSection');
        this.episodeList = document.getElementById('episodeList');
        this.episodeCount = document.getElementById('episodeCount');

        // 搜索相关
        this.searchInput = document.getElementById('searchInput');
        this.searchBtn = document.getElementById('searchBtn');
        this.resourceList = document.getElementById('resourceList');
        this.infoSection = document.getElementById('infoSection');

        // 播放器与控制
        this.videoPlayer = document.getElementById('videoPlayer');
        this.playPauseBtn = document.getElementById('playPauseBtn');
        this.progress = document.getElementById('progressBar');
        this.currentTimeEl = document.getElementById('currentTime');
        this.durationEl = document.getElementById('duration');
        this.playbackSpeed = document.getElementById('playbackSpeed');
        this.fullscreenBtn = document.getElementById('fullscreenBtn');

        // 画质筛选与结果统计
        this.qualityFilter = document.getElementById('qualityFilter');
        this.filterBoard = document.getElementById('filterBoard');
        this.pager = document.getElementById('pager');
        this.prevPageBtn = document.getElementById('prevPageBtn');
        this.nextPageBtn = document.getElementById('nextPageBtn');
        this.pagerInfo = document.getElementById('pagerInfo');
        this.pagerJump = document.getElementById('pagerJump');
        this.lastMeta = null; // 本轮采集覆盖情况（仅 Electron 爬虫路径有值，不展示在界面上）

        // 渲染分类筛选面板
        this.renderFilterBoard();

        // 播放源切换与实时清晰度
        this.sourceSection = document.getElementById('sourceSection');
        this.sourceList = document.getElementById('sourceList');

        // 音量与小窗
        this.volumeBar = document.getElementById('volumeBar');
        this.volumeValue = document.getElementById('volumeValue');
        this.muteBtn = document.getElementById('muteBtn');
        this.pipBtn = document.getElementById('pipBtn');

        // 搜索事件
        this.searchBtn.addEventListener('click', () => this.handleSearch());
        this.searchInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.handleSearch();
        });
        this.qualityFilter.addEventListener('change', () => this.applyQualityFilter());
        this.prevPageBtn.addEventListener('click', () => this.goPage(this.page - 1));
        this.nextPageBtn.addEventListener('click', () => this.goPage(this.page + 1));
        this.pagerJump.addEventListener('keypress', (e) => {
            if (e.key !== 'Enter') return;
            const p = parseInt(e.target.value, 10);
            if (!p || p < 1) return;
            this.goPage(p);
        });

        // 返回搜索界面
        this.backBtn.addEventListener('click', () => this.backToSearch());

        // 播放控制事件
        this.playPauseBtn.addEventListener('click', () => this.togglePlayPause());
        this.progress.addEventListener('input', (e) => this.handleProgressChange(e));
        this.playbackSpeed.addEventListener('change', (e) => this.handleSpeedChange(e));
        this.fullscreenBtn.addEventListener('click', () => this.toggleFullscreen());
        this.volumeBar.addEventListener('input', (e) => this.handleVolumeChange(e));
        this.muteBtn.addEventListener('click', () => this.toggleMute());
        this.pipBtn.addEventListener('click', () => this.togglePiP());

        // 视频事件
        this.videoPlayer.addEventListener('timeupdate', () => this.updateProgress());
        this.videoPlayer.addEventListener('loadedmetadata', () => this.updateDuration());
        this.videoPlayer.addEventListener('play', () => this.updatePlayPauseIcon(true));
        this.videoPlayer.addEventListener('pause', () => this.updatePlayPauseIcon(false));
        this.videoPlayer.addEventListener('ended', () => this.handleVideoEnded());
        this.videoPlayer.addEventListener('volumechange', () => this.syncVolumeUI());

        // 全屏 / 小窗变化
        document.addEventListener('fullscreenchange', () => this.updateFullscreenIcon());
        document.addEventListener('enterpictureinpicture', () => this.updatePipIcon(true));
        document.addEventListener('leavepictureinpicture', () => this.updatePipIcon(false));

        this.syncVolumeUI();

        // 首次进入界面：按当前筛选条件（默认全部/时间）自动拉取影视库
        this.loadBrowse(1);
    }

    // ===================== 视图切换 =====================

    // 进入播放视图
    switchToPlayerView() {
        this.searchView.style.display = 'none';
        this.playerView.style.display = 'flex';
    }

    // 返回搜索视图：暂停播放，搜索列表与滚动位置因 DOM 常驻而自然保留
    backToSearch() {
        try { this.videoPlayer.pause(); } catch (e) {}
        // 退小窗，避免返回后悬浮窗口仍在播放
        try {
            if (document.pictureInPictureElement) document.exitPictureInPicture();
        } catch (e) {}
        this.playerView.style.display = 'none';
        this.searchView.style.display = 'flex';
    }

    // ===================== 搜索 =====================

    // 处理搜索
    async handleSearch() {
        const query = this.searchInput.value.trim();

        // 空输入：回到分类筛选浏览
        if (!query) {
            return this.loadBrowse(1);
        }

        // 检查是否是直接的视频链接
        if (this.isVideoUrl(query)) {
            this.playDirectVideo(query);
            return;
        }

        // 显示加载状态
        this.setLoading(true);
        this.lastMeta = null;
        this.mode = 'search';
        this.pager.style.display = 'none';

        try {
            // 使用 Electron API 或浏览器模式搜索
            let results;
            if (this.isElectron && window.electronAPI) {
                // Electron 环境，使用爬虫搜索
                console.log('使用 Electron 爬虫搜索...');
                const response = await window.electronAPI.searchVideos(query);
                if (response.success) {
                    results = response.data;
                    this.lastMeta = response.meta || null;
                } else {
                    throw new Error(response.message);
                }
            } else {
                // 浏览器环境，使用备用搜索
                console.log('使用浏览器模式搜索...');
                results = await this.searchVideoResources(query);
            }

            // 显示结果
            this.displaySearchResults(results);

            // 保存到搜索历史
            if (!this.searchHistory.includes(query)) {
                this.searchHistory.unshift(query);
                if (this.searchHistory.length > 10) {
                    this.searchHistory = this.searchHistory.slice(0, 10);
                }
            }
        } catch (error) {
            this.displaySearchResults([]);
            console.error('Search error:', error);
        } finally {
            this.setLoading(false);
        }
    }

    // ===================== 分类筛选（影视库） =====================

    // 渲染筛选面板：类型 / 题材 / 地区 / 语言 / 年份 / 排序
    renderFilterBoard() {
        if (!this.filterBoard) return;
        const years = ['全部'];
        for (let y = new Date().getFullYear(); y >= 2000; y--) years.push(String(y));

        this.filterBoard.innerHTML = '';
        FILTER_GROUPS.forEach(group => {
            const options = group.key === 'year' ? years : group.options;

            const row = document.createElement('div');
            row.className = 'filter-row';

            const label = document.createElement('span');
            label.className = 'filter-label';
            label.textContent = group.label;

            const chips = document.createElement('div');
            chips.className = 'filter-chips';
            options.forEach(opt => {
                const value = typeof opt === 'string' ? opt : opt.value;
                const text = typeof opt === 'string' ? opt : opt.label;
                const chip = document.createElement('button');
                chip.className = 'filter-chip' + (this.filters[group.key] === value ? ' active' : '');
                chip.textContent = text;
                chip.addEventListener('click', () => this.setFilter(group.key, value));
                chips.appendChild(chip);
            });

            row.appendChild(label);
            row.appendChild(chips);
            this.filterBoard.appendChild(row);
        });
    }

    // 切换某个筛选条件：立刻回到第 1 页重新拉取
    setFilter(key, value) {
        if (this.filters[key] === value) return;
        this.filters[key] = value;
        this.renderFilterBoard();
        this.loadBrowse(1);
    }

    // 按当前筛选条件拉取影视库（后端已合并去重并排好序，这里只做前端分页）
    async loadBrowse(page = 1) {
        this.mode = 'browse';
        this.page = page;
        this.setLoading(true);
        this.lastMeta = null;
        const token = ++this.browseToken; // 连点筛选时丢弃过期响应
        try {
            let results = [];
            if (this.isElectron && window.electronAPI && window.electronAPI.browseVideos) {
                const response = await window.electronAPI.browseVideos(this.filters);
                if (token !== this.browseToken) return;
                results = response.success ? response.data : [];
                this.lastMeta = response.meta || null;
                if (!response.success && response.message) {
                    console.log('分类浏览无结果:', response.message);
                }
            } else {
                // 浏览器模式没有主进程爬虫，只能给示例资源
                results = await this.searchVideoResources('');
            }
            if (token !== this.browseToken) return;
            this.browseResults = results;
            this.renderPage();
        } catch (error) {
            if (token !== this.browseToken) return;
            this.browseResults = [];
            this.renderPage();
            console.error('Browse error:', error);
        } finally {
            if (token === this.browseToken) this.setLoading(false);
        }
    }

    // 渲染当前页（每页 20 条）并同步分页控件
    renderPage() {
        const start = (this.page - 1) * this.pageSize;
        this.displaySearchResults(this.browseResults.slice(start, start + this.pageSize));
        this.updatePagerUI();
    }

    // 翻页：仅浏览模式有效
    goPage(page) {
        if (this.mode !== 'browse') return;
        const totalPages = Math.max(1, Math.ceil(this.browseResults.length / this.pageSize));
        const target = Math.min(Math.max(1, page), totalPages);
        if (target === this.page) return;
        this.page = target;
        this.renderPage();
        const area = document.querySelector('.results-area');
        if (area) area.scrollTop = 0;
    }

    // 更新分页控件可见性与按钮状态
    updatePagerUI() {
        const total = this.browseResults.length;
        const totalPages = Math.max(1, Math.ceil(total / this.pageSize));
        // 仅当总结果超过一页时才显示分页条
        this.pager.style.display = totalPages > 1 ? 'flex' : 'none';
        this.prevPageBtn.disabled = this.page <= 1;
        this.nextPageBtn.disabled = this.page >= totalPages;
        this.pagerInfo.textContent = `第 ${this.page} / ${totalPages} 页`;
        this.pagerJump.max = totalPages;
        this.pagerJump.value = '';
    }

    // 检查是否为视频URL
    isVideoUrl(url) {
        const videoExtensions = ['.mp4', '.m3u8', '.webm', '.ogg', '.mov', '.avi'];
        const lowerUrl = url.toLowerCase();
        return videoExtensions.some(ext => lowerUrl.includes(ext)) ||
               lowerUrl.includes('http') && lowerUrl.includes('video');
    }

    // 直接播放视频链接
    playDirectVideo(url) {
        this.currentResource = { title: '自定义链接', url };
        this.sources = [{ name: '自定义链接', episodes: [{ name: '正片', url }] }];
        this.currentSourceIndex = 0;
        this.episodes = this.sources[0].episodes;
        this.nowPlayingTitle.textContent = '自定义视频链接';
        this.renderSources();
        this.renderEpisodes();
        this.switchToPlayerView();
        this.playEpisode(0);
    }

    // 显示搜索结果：缓存当前页结果，再按当前画质筛选渲染
    displaySearchResults(results) {
        this.allResults = Array.isArray(results) ? results : [];

        if (this.allResults.length === 0) {
            this.resourceList.style.display = 'none';
            this.infoSection.style.display = 'block';
            this.showError('当前条件下暂无资源，可放宽筛选条件或换个关键词');
            return;
        }
        this.infoSection.style.display = 'none';
        this.applyQualityFilter();
    }

    /** 按分辨率阈值过滤并渲染：0=全部，2=720P，3=1080P，4=4K */
    applyQualityFilter() {
        const min = parseInt(this.qualityFilter.value, 10) || 0;
        const list = min > 0
            ? this.allResults.filter(it => (it.qualityRank || 0) >= min)
            : this.allResults.slice();

        this.resourceList.style.display = 'grid';
        this.resourceList.innerHTML = '';

        if (list.length === 0) {
            this.resourceList.innerHTML = `<div class="no-results">当前画质条件下无结果（本页共 ${this.allResults.length} 条其他画质资源，可切回“全部画质”）</div>`;
            return;
        }

        list.forEach(result => this.resourceList.appendChild(this.buildResourceCard(result)));
    }

    /** 海报卡片：封面 + 豆瓣评分 + 更新状态 + 片名 + 年份/地区/画质 */
    buildResourceCard(result) {
        const card = document.createElement('div');
        card.className = 'resource-item';

        const poster = document.createElement('div');
        poster.className = 'resource-poster';
        if (result.pic) {
            poster.style.backgroundImage = `url("${String(result.pic).replace(/"/g, '%22')}")`;
        } else {
            poster.classList.add('poster-empty');
            poster.textContent = String(result.title || '?').slice(0, 1);
        }

        const score = this.displayScore(result);
        if (score > 0) {
            const badge = document.createElement('span');
            badge.className = 'poster-score';
            badge.textContent = `豆瓣 ${score.toFixed(1)}`;
            poster.appendChild(badge);
        }
        if (result.remarks) {
            const remark = document.createElement('span');
            remark.className = 'poster-remark';
            remark.textContent = result.remarks;
            poster.appendChild(remark);
        }

        const title = document.createElement('div');
        title.className = 'resource-title';
        title.textContent = result.title;
        title.title = result.title;

        const info = document.createElement('div');
        info.className = 'resource-info';
        const srcCount = (result.sources && result.sources.length) || 1;
        info.textContent = [
            result.year,
            result.area,
            result.quality || '自动',
            srcCount > 1 ? `${srcCount} 源` : '',
        ].filter(Boolean).join(' · ');

        card.appendChild(poster);
        card.appendChild(title);
        card.appendChild(info);
        card.addEventListener('click', () => this.selectResource(result));
        return card;
    }

    /** 评分展示：豆瓣评分优先，其次站内评分 */
    displayScore(it) {
        return (it.doubanScore > 0 ? it.doubanScore : it.score) || 0;
    }

    // 搜索视频资源（浏览器模式备用）
    async searchVideoResources(query) {
        return [
            {
                title: `${query} - Big Buck Bunny`,
                url: `https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4`,
                quality: "1080P",
                type: "movie",
                size: "158MB",
                source: "Google Sample"
            },
            {
                title: `${query} - Elephant Dream`,
                url: `https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4`,
                quality: "720P",
                type: "movie",
                size: "166MB",
                source: "Google Sample"
            },
            {
                title: `${query} - Sintel`,
                url: `https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4`,
                quality: "1080P",
                type: "movie",
                size: "286MB",
                source: "Google Sample"
            }
        ];
    }

    // ===================== 播放与选集 =====================

    // 选择资源：确定播放源、进入播放视图、播放首源第一集
    selectResource(resource) {
        this.currentResource = resource;
        // 兼容无 sources 的资源（如浏览器模式、直链）：从 episodes / url 退化出单源
        this.sources = (resource.sources && resource.sources.length)
            ? resource.sources
            : [{
                name: resource.source || '默认源',
                episodes: (resource.episodes && resource.episodes.length)
                    ? resource.episodes
                    : [{ name: '正片', url: resource.url }],
            }];
        this.currentSourceIndex = 0;
        this.nowPlayingTitle.textContent = resource.title;
        this.nowPlayingTitle.title = resource.title;
        this.renderSources();
        this.useSource(0, 0);
        this.switchToPlayerView();
    }

    // 渲染播放源按钮：仅一个源时隐藏选源区
    renderSources() {
        this.sourceList.innerHTML = '';
        if (this.sources.length <= 1) {
            this.sourceSection.style.display = 'none';
            return;
        }
        this.sourceSection.style.display = 'flex';
        this.sources.forEach((src, i) => {
            const btn = document.createElement('button');
            btn.className = 'source-btn' + (i === this.currentSourceIndex ? ' active' : '');
            btn.textContent = `${src.name}·${src.episodes.length}集`;
            btn.addEventListener('click', () => this.switchSource(i));
            this.sourceList.appendChild(btn);
        });
    }

    /** 切换播放源：尽量停在当前集，目标源集数不够则回落首集 */
    switchSource(index) {
        const src = this.sources[index];
        if (!src) return;
        this.currentSourceIndex = index;
        const keep = Math.min(this.currentEpisodeIndex, src.episodes.length - 1);
        this.renderSources();
        this.useSource(index, keep > 0 ? keep : 0);
        this.showNotice(`已切换到播放源：${src.name}`);
    }

    // 启用指定源的集数列表并播放
    useSource(sourceIndex, episodeIndex) {
        this.episodes = this.sources[sourceIndex].episodes;
        this.renderEpisodes();
        this.playEpisode(episodeIndex || 0);
    }

    // 渲染集数选择区：单集隐藏，多集显示按钮
    renderEpisodes() {
        this.episodeList.innerHTML = '';
        if (this.episodes.length <= 1) {
            this.episodeSection.style.display = 'none';
            return;
        }
        this.episodeSection.style.display = 'flex';
        this.episodeCount.textContent = `共 ${this.episodes.length} 集`;
        this.episodes.forEach((ep, i) => {
            const btn = document.createElement('button');
            btn.className = 'episode-btn';
            btn.textContent = ep.name || `第${i + 1}集`;
            btn.addEventListener('click', () => this.playEpisode(i));
            this.episodeList.appendChild(btn);
        });
    }

    // 播放指定集数
    playEpisode(index) {
        const ep = this.episodes[index];
        if (!ep) return;
        this.currentEpisodeIndex = index;

        // 高亮当前集按钮
        this.episodeList.querySelectorAll('.episode-btn').forEach((el, i) => {
            el.classList.toggle('active', i === index);
        });

        this.videoPlayer.poster = '';
        this.showLoading();
        this.loadVideo(ep.url);

        // 加载成功
        this.videoPlayer.addEventListener('canplay', () => {
            this.hideLoading();
            this.videoPlayer.play().catch(error => {
                console.error('Play error:', error);
                this.showError('视频播放失败，请尝试其他资源');
            });
        }, { once: true });

        // 加载失败：先试下一个播放源，都不可用才提示错
        this.videoPlayer.addEventListener('error', () => {
            this.hideLoading();
            console.error('Video load error');
            this.handlePlayFailure();
        }, { once: true });
    }

    /** 当前源播放失败：自动尝试其他可用源（应对单源卡顿/失效） */
    handlePlayFailure() {
        if (this.sources && this.sources.length > 1) {
            for (let step = 1; step < this.sources.length; step++) {
                const idx = (this.currentSourceIndex + step) % this.sources.length;
                if (this.sources[idx] && this.sources[idx].episodes.length) {
                    this.showNotice(`当前源不可用，已自动切换到：${this.sources[idx].name}`);
                    this.currentSourceIndex = idx;
                    this.episodes = this.sources[idx].episodes;
                    const keep = Math.min(this.currentEpisodeIndex, this.episodes.length - 1);
                    this.renderSources();
                    this.renderEpisodes();
                    this.playEpisode(keep > 0 ? keep : 0);
                    return;
                }
            }
        }
        this.showError('视频加载失败，请尝试其他资源');
    }

    // 统一视频加载：mp4 原生，m3u8 走 hls.js，mpd 走 dash.js
    loadVideo(url) {
        const video = this.videoPlayer;

        // 销毁上一个流媒体实例，避免叠加
        if (this.hls) {
            try { this.hls.destroy(); } catch (e) {}
            this.hls = null;
        }
        if (this.dash) {
            try { this.dash.destroy(); } catch (e) {}
            this.dash = null;
        }
        try { video.pause(); } catch (e) {}

        const lower = typeof url === 'string' ? url.toLowerCase() : '';
        const isHls = lower.includes('.m3u8');
        const isDash = lower.includes('.mpd');

        // DASH：本地 dash.js（Electron/浏览器均支持 MSE）
        if (isDash && window.dashjs) {
            const player = window.dashjs.MediaPlayer().create();
            this.dash = player;
            try {
                player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: true } } } });
            } catch (e) {}
            player.on(window.dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
                this.hideLoading();
                let maxH = 0;
                try {
                    (player.getBitrateInfoListFor('video') || []).forEach(b => { maxH = Math.max(maxH, b.height || 0); });
                } catch (e) {}
                this.reportResolution(maxH);
            });
            player.on(window.dashjs.MediaPlayer.events.PLAYBACK_STARTED, () => this.hideLoading());
            player.on(window.dashjs.MediaPlayer.events.ERROR, (e) => {
                console.error('DASH error:', e);
                this.hideLoading();
                this.handlePlayFailure();
            });
            player.initialize(video, url, true);
            return;
        }

        if (isHls && window.Hls && window.Hls.isSupported()) {
            const Hls = window.Hls;
            this.hls = new Hls({ highBufferWatchdogPeriod: 2, nudgeOffset: 0.1, nudgeMaxRetry: 5 });
            this.hls.loadSource(url);
            this.hls.attachMedia(video);
            this.hls.on(Hls.Events.MANIFEST_PARSED, () => {
                video.play().catch(err => console.error('Play error:', err));
                this.reportMaxLevel();
            });
            this.hls.on(Hls.Events.LEVEL_SWITCHED, () => this.reportMaxLevel());
            this.hls.on(Hls.Events.ERROR, (event, data) => {
                if (data && data.fatal) {
                    console.error('HLS fatal error:', data);
                    this.hideLoading();
                    this.handlePlayFailure();
                    try { this.hls.destroy(); } catch (e) {}
                    this.hls = null;
                }
            });
        } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = url;
            video.play().catch(err => console.error('Play error:', err));
        } else {
            video.src = url;
            video.load();
        }
    }

    /** 取 HLS 最高可用档位作为实测清晰度 */
    reportMaxLevel() {
        if (!this.hls || !this.hls.levels || !this.hls.levels.length) return;
        const maxH = this.hls.levels.reduce((m, l) => Math.max(m, l.height || 0), 0);
        this.reportResolution(maxH);
    }

    /** 将流真实分辨率映射为画质 rank，并回写到结果供画质筛选复用（不再展示徽标） */
    reportResolution(height) {
        if (!height) return;
        const label = height >= 2000 ? '4K'
            : height >= 1000 ? '1080P'
            : height >= 700 ? '720P'
            : height >= 400 ? '480P' : `${height}P`;

        // 采集站普遍不标注分辨率，用实测值修正当前资源（rank: 4K=4/1080P=3/720P=2）
        const rank = { '4K': 4, '1080P': 3, '720P': 2, '480P': 1 }[label] || 0;
        if (this.currentResource && this.currentResource.title) {
            const hit = this.allResults.find(it => it.title === this.currentResource.title);
            if (hit && (hit.qualityRank || 0) < rank) {
                hit.quality = label;
                hit.qualityRank = rank;
            }
        }
    }

    // 播放器上的加载提示
    showLoading() {
        if (document.getElementById('loadingMessage')) return;
        const loadingMsg = document.createElement('div');
        loadingMsg.id = 'loadingMessage';
        loadingMsg.style.cssText = `
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: rgba(0, 0, 0, 0.8);
            color: white;
            padding: 20px 40px;
            border-radius: 8px;
            font-size: 16px;
            z-index: 1000;
        `;
        loadingMsg.innerHTML = '<span class="loading" style="margin-right: 10px;"></span>正在加载视频...';
        this.videoPlayer.parentElement.appendChild(loadingMsg);
    }

    hideLoading() {
        const msg = document.getElementById('loadingMessage');
        if (msg) msg.remove();
    }

    // ===================== 播放控制 =====================

    // 播放/暂停切换
    togglePlayPause() {
        if (!this.currentResource && !this.videoPlayer.currentSrc) {
            this.showError('请先搜索并选择一个资源');
            return;
        }
        if (this.videoPlayer.paused) {
            this.videoPlayer.play();
        } else {
            this.videoPlayer.pause();
        }
    }

    // 更新播放/暂停图标
    updatePlayPauseIcon(isPlaying) {
        const playIcon = document.getElementById('playIcon');
        const pauseIcon = document.getElementById('pauseIcon');

        if (isPlaying) {
            playIcon.style.display = 'none';
            pauseIcon.style.display = 'block';
        } else {
            playIcon.style.display = 'block';
            pauseIcon.style.display = 'none';
        }
    }

    // 更新进度条
    updateProgress() {
        if (this.videoPlayer.duration) {
            const percent = (this.videoPlayer.currentTime / this.videoPlayer.duration) * 100;
            this.progress.value = percent;
            this.currentTimeEl.textContent = this.formatTime(this.videoPlayer.currentTime);
        }
    }

    // 更新时长
    updateDuration() {
        this.durationEl.textContent = this.formatTime(this.videoPlayer.duration);
    }

    // 格式化时间
    formatTime(seconds) {
        if (isNaN(seconds)) return '00:00';

        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }

    // 处理进度条变化
    handleProgressChange(e) {
        if (this.videoPlayer.duration) {
            const time = (e.target.value / 100) * this.videoPlayer.duration;
            this.videoPlayer.currentTime = time;
        }
    }

    // 处理速度变化
    handleSpeedChange(e) {
        this.videoPlayer.playbackRate = parseFloat(e.target.value);
    }

    // ===================== 音量与小窗 =====================

    // 音量滑条 0-100 映射到 video.volume（滑到 0 相当于静音）
    handleVolumeChange(e) {
        const v = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
        this.videoPlayer.volume = v / 100;
        if (v > 0 && this.videoPlayer.muted) this.videoPlayer.muted = false;
        this.volumeValue.textContent = v;
        this.updateVolumeIcon(v === 0 || this.videoPlayer.muted);
    }

    toggleMute() {
        this.videoPlayer.muted = !this.videoPlayer.muted;
        this.syncVolumeUI();
    }

    // 统一把当前音量状态反写到 UI（包含视频自身事件触发的情境）
    syncVolumeUI() {
        if (!this.volumeBar || !this.videoPlayer) return;
        const v = Math.round((this.videoPlayer.muted ? 0 : this.videoPlayer.volume || 0) * 100);
        this.volumeBar.value = v;
        this.volumeValue.textContent = v;
        this.updateVolumeIcon(this.videoPlayer.muted || v === 0);
    }

    updateVolumeIcon(showMute) {
        const vol = document.getElementById('volumeIcon');
        const mute = document.getElementById('muteIcon');
        if (!vol || !mute) return;
        vol.style.display = showMute ? 'none' : 'block';
        mute.style.display = showMute ? 'block' : 'none';
    }

    // 小窗弹出播放（原生 PiP）
    async togglePiP() {
        try {
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
                return;
            }
            if (!document.pictureInPictureEnabled) {
                this.showError('当前环境不支持小窗播放');
                return;
            }
            await this.videoPlayer.requestPictureInPicture();
        } catch (e) {
            console.error('PiP error:', e);
            this.showError('小窗播放失败：' + (e.message || e.name));
        }
    }

    updatePipIcon(active) {
        if (this.pipBtn) this.pipBtn.classList.toggle('active', !!active);
    }

    // 全屏切换
    toggleFullscreen() {
        if (!document.fullscreenElement) {
            this.videoPlayer.requestFullscreen().catch(err => {
                console.error('Fullscreen error:', err);
            });
        } else {
            document.exitFullscreen();
        }
    }

    // 更新全屏图标
    updateFullscreenIcon() {
        // 可以根据全屏状态更新图标
    }

    // 视频播放结束
    handleVideoEnded() {
        this.updatePlayPauseIcon(false);
        this.progress.value = 100;
    }

    // 设置搜索按钮加载状态
    setLoading(isLoading) {
        const btnText = this.searchBtn.querySelector('.btn-text');
        const loading = this.searchBtn.querySelector('.loading');

        if (isLoading) {
            btnText.style.display = 'none';
            loading.style.display = 'inline-block';
            this.searchBtn.disabled = true;
        } else {
            btnText.style.display = 'inline';
            loading.style.display = 'none';
            this.searchBtn.disabled = false;
        }
    }

    // 显示操作提示（切源、自动降级等非错误信息）
    showNotice(message) {
        const old = document.querySelector('.notice-message');
        if (old) old.remove();

        const tip = document.createElement('div');
        tip.className = 'notice-message';
        tip.textContent = message;
        const head = document.querySelector('.sidebar-head');
        if (head) head.insertAdjacentElement('afterend', tip);
        setTimeout(() => tip.remove(), 2600);
    }

    // 显示错误信息（插入到搜索区下方）
    showError(message) {
        const existingError = document.querySelector('.error-message');
        if (existingError) {
            existingError.remove();
        }

        const errorDiv = document.createElement('div');
        errorDiv.className = 'error-message';
        errorDiv.textContent = message;

        const searchSection = document.querySelector('.search-section');
        if (searchSection) {
            searchSection.insertAdjacentElement('afterend', errorDiv);
        }

        // 3秒后自动移除
        setTimeout(() => {
            errorDiv.remove();
        }, 3000);
    }
}

// 启动应用
const app = new WebPlayer();
