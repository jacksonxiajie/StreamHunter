// 站点网页爬虫（方案B）：对只有网页、没开采集接口的苹果CMS(MacCMS) 站做补充拓源。
// 这类站视频本体同样在上游CDN，网页里通过
// var player_aaaa={...,"url":"xxx.m3u8",...} 注入播放信息。
// 思路：搜索页 -> 详情页/播放页 -> 提取 player_aaaa -> 解析 m3u8。
// 相比 CMS 接口更贴近"站点真实资源"，但受改版/反爬/换域名影响，作为补充源。
// 注：原配置的大米星球(dmxq.cc)/茶狐杯(chahubei.com) 2026-11 实测已不可达（ECONNRESET/ENOTFOUND），已更换。
const axios = require('axios');
const cheerio = require('cheerio');

class SiteHtmlCrawler {
    constructor() {
        // 详情页体积较大（实测 ~1MB），限制页数；本类站详情页已内嵌 m3u8，无需再试播放页
        this.timeout = 8000;
        this.detailLimit = 2;

        this.baseHeaders = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        };

        // 每个站点：搜索URL模板(可多个) + 结果链接选择器
        // 2026-11 实测：速播站可访问；它的伪静态是 /vod/detail/id/xxx.html（非典型 MacCMS 的 /voddetail/xxx），
        // 播放页有反爬，但详情页内嵌了 m3u8，故靠正则兜底提取。
        this.sites = [
            {
                name: '速播资源',
                origin: 'https://suboziyuan.com',
                searchPaths: ['/vodsearch/{kw}-------------.html', '/index.php/vodsearch/{kw}-------------.html'],
                resultSelector: 'a[href*="/voddetail/"], a[href*="/vod/detail/id/"]',
            },
        ];
    }

    async search(keyword) {
        const tasks = this.sites.map(site => this.searchSite(site, keyword));
        const groups = await Promise.all(tasks);
        return groups.flat();
    }

    async searchSite(site, keyword) {
        const kw = encodeURIComponent(keyword);
        let html = '';
        for (const p of site.searchPaths) {
            const url = site.origin + p.replace('{kw}', kw);
            try {
                const resp = await axios.get(url, { headers: { ...this.baseHeaders, Referer: site.origin }, timeout: this.timeout });
                if (resp.data && resp.data.length > 200) { html = resp.data; break; }
            } catch (e) { /* 试下一个路径 */ }
        }
        if (!html) { console.log(`[站点:${site.name}] 搜索页获取失败`); return []; }

        const detailUrls = this.collectDetailUrls(html, site);
        const results = [];
        for (const entry of detailUrls.slice(0, this.detailLimit)) {
            try {
                const item = await this.parseDetail(entry, site, keyword);
                if (item) results.push(item);
            } catch (e) { /* 单条失败忽略 */ }
        }
        console.log(`[站点:${site.name}] 命中 ${results.length} 条`);
        return results;
    }

    collectDetailUrls(html, site) {
        const $ = cheerio.load(html);
        const ids = new Set();
        const items = [];
        $(site.resultSelector).each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = this.extractId(href);
            if (!id || ids.has(id)) return;
            ids.add(id);
            const detail = this.absolutize(href, site);
            // 先试播放页（带 player_aaaa），被拦则退回详情页（页面内常直接内嵌 m3u8）
            items.push({ candidates: this.playCandidates(href, site, detail).concat([detail]), title: $(el).text().trim() });
        });
        return items;
    }

    /** 兼容两种 MacCMS 伪静态：/voddetail/123.html 与 /vod/detail/id/123.html */
    extractId(href) {
        const m = String(href || '').match(/(?:voddetail|detail)\/(?:id\/)?(\d+)/);
        return m ? m[1] : '';
    }

    absolutize(href, site) {
        const h = String(href || '').replace(/\?.*$/, '');
        return h.startsWith('http') ? h : site.origin + h;
    }

    /** 由详情链接推导播放页链接 */
    playCandidates(href, site, detail) {
        // 典型 MacCMS（/voddetail/）：播放页有 player_aaaa，优先试
        if (/\/voddetail\/\d+/.test(href)) {
            return [this.absolutize(href.replace('voddetail', 'vodplay'), site)];
        }
        // /vod/detail/id/ 类模板（如速播）：播放页实测直接拒绝响应，而详情页已含 m3u8，不必白耗一次往返
        return [];
    }

    async parseDetail(entry, site, keyword) {
        // 依次试播放页 / 详情页，直到提出可用直链
        for (const u of entry.candidates) {
            try {
                const resp = await axios.get(u, { headers: { ...this.baseHeaders, Referer: site.origin + '/' }, timeout: this.timeout });
                const parsed = this.extractPlayer(resp.data, u);
                if (parsed) {
                    const title = parsed.title || entry.title || keyword;
                    const eps = parsed.episodes;
                    const sources = parsed.sources && parsed.sources.length
                        ? parsed.sources
                        : [{ name: '页面提取', episodes: eps }];
                    if (!eps.length) continue;
                    return {
                        title: this.cleanTitle(title, keyword),
                        url: eps[0].url,
                        episodes: eps,
                        sources: sources,
                        quality: this.detectQuality(title, eps[0].url),
                        qualityRank: this.qualityRank(this.detectQuality(title, eps[0].url)),
                        type: eps.length > 1 ? 'series' : 'movie',
                        size: eps.length > 1 ? `${eps.length} 集` : '未知',
                        source: `站点·${site.name}`,
                        description: `来自 ${site.name} 网页解析`,
                        pic: parsed.pic || '',
                        playable: true,
                        matchType: 'exact',
                    };
                }
            } catch (e) { /* 下一个URL */ }
        }
        return null;
    }

    // 提取 player_aaaa JSON，兼容 URL 编码与正则兜底
    extractPlayer(html, pageUrl) {
        if (!html) return null;
        let data = null;

        const m = html.match(/player_aaaa\s*=\s*(\{[\s\S]*?\})\s*(?:<\/script>|;|\n)/);
        if (m) {
            try {
                data = JSON.parse(m[1]);
            } catch (e) {
                // player_aaaa 有时带尾逗号或注释，粗清理再试
                try { data = JSON.parse(m[1].replace(/,\s*([}\]])/g, '$1')); } catch (e2) { data = null; }
            }
        }

        if (data) {
            const parsedSources = this.parsePlayerSources(data);
            const title = data.title || data.name || this.titleFromHtml(html);
            // 没有 player_aaaa 里的可用直链时，回退到页面正则扫 m3u8
            const fallback = parsedSources.episodes.length ? [] : this.regexM3u8(html, pageUrl);
            return {
                title,
                pic: data.pic || '',
                sources: fallback.length ? [{ name: '页面提取', episodes: fallback }] : parsedSources.sources,
                episodes: fallback.length ? fallback : parsedSources.episodes,
            };
        }
        const eps = this.regexM3u8(html, pageUrl);
        return { title: this.titleFromHtml(html), sources: [{ name: '页面提取', episodes: eps }], episodes: eps };
    }

    /** 分组切分：$$$ 分隔多播放源（与苹果CMS 一致），少数站用 +++ / , */
    splitGroups(s) {
        if (!s) return [];
        return String(s).split(/\$\$\$|\+\+\+|\+/).map(x => x.trim()).filter(Boolean);
    }

    /**
     * player_aaaa 里的多源存放方式：
     *   playurl: "第01集$URL#第02集$URL$$$第01集$URL…"（$$$ 分源，# 分集）
     *   playfrom: 与分组对齐的源名（部分站用逗号分隔）
     */
    parsePlayerSources(data) {
        const groups = this.splitGroups(data.playurl || data.url || '');
        const rawFrom = data.playfrom || data.from || '';
        let names = [];
        if (rawFrom) {
            names = rawFrom.includes('$$$')
                ? this.splitGroups(rawFrom)
                : String(rawFrom).split(/[,，]/).map(s => s.trim()).filter(Boolean);
        }
        const sources = [];
        groups.forEach((group, i) => {
            const episodes = this.parseEpisodeGroup(group);
            if (!episodes.length) return;
            sources.push({
                name: this.cleanText(names[i]) || `源${i + 1}`,
                episodes,
            });
        });
        return { sources, episodes: sources.length ? sources[0].episodes : [] };
    }

    /** 解析单个播放源内的集数："集名$URL#集名$URL" */
    parseEpisodeGroup(group) {
        const out = [];
        for (const part of String(group).split('#')) {
            const seg = part.trim();
            if (!seg) continue;
            const segs = seg.split('$');
            const urlIdx = segs.findIndex(s => /^https?:\/\//i.test(s.trim()));
            if (urlIdx === -1) continue;
            const url = segs[urlIdx].trim();
            const epName = urlIdx > 0 ? segs.slice(0, urlIdx).join(' ').trim() : '';
            if (this.isVideoUrl(url)) {
                out.push({ name: epName || `第${out.length + 1}集`, url });
            }
        }
        return out;
    }

    regexM3u8(html, pageUrl) {
        const out = [];
        const re = /(https?:)?\/\/[^"'\\\s)]+\.m3u8[^"'\\\s)]*/g;
        let mm;
        while ((mm = re.exec(html)) !== null && out.length < 40) {
            let url = mm[0];
            if (url.startsWith('//')) url = 'https:' + url;
            if (this.isVideoUrl(url) && !out.some(e => e.url === url)) {
                out.push({ name: `第${out.length + 1}集`, url });
            }
        }
        return out;
    }

    titleFromHtml(html) {
        const m = (html || '').match(/<title>([^<]+)<\/title>/i);
        return m ? m[1].replace(/\s+/g, ' ').trim() : '';
    }

    cleanText(s) {
        if (!s) return '';
        return String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    }

    cleanTitle(title, keyword) {
        let t = String(title || '');
        // 去掉 "--某资源" / "—某影院" 这类站点后缀
        t = t.replace(/\s*[-—]+\s*[^-—|｜]*(资源|影院|影视|在线观看|免费观看|播放)[^-—|｜]*$/g, '');
        // 去掉页面标题里紧跟片名的模板词
        t = t.replace(/(剧情介绍|剧情简介|在线观看|全集观看|在线观看|首播|更新说明)$/g, '');
        t = t.replace(/_?播放(页)?|_?在线观看|_?高清|_?全集|电影在线观看/g, '');
        t = t.replace(/\s+/g, ' ').trim();
        return t || keyword;
    }

    isVideoUrl(url) {
        if (!url) return false;
        const u = url.toLowerCase();
        return u.startsWith('http') && ['.m3u8', '.mp4', '.mpd', '.flv', '.ts', '/video'].some(k => u.includes(k));
    }

    /** 画质识别：标题关键字优先，其次 URL */
    detectQuality(title, url) {
        const text = String(title || '').toLowerCase();
        if (/4k|2160|蓝光/.test(text)) return '4K';
        if (/1080|超清/.test(text)) return '1080P';
        if (/720/.test(text)) return '720P';
        return this.guessQuality(url);
    }

    qualityRank(quality) {
        return { '4K': 4, '1080P': 3, '720P': 2, '480P': 1 }[quality] || 0;
    }

    guessQuality(url) {
        const u = url.toLowerCase();
        if (u.includes('4k') || u.includes('2160')) return '4K';
        if (u.includes('1080')) return '1080P';
        if (u.includes('720')) return '720P';
        return '自动';
    }
}

module.exports = SiteHtmlCrawler;
