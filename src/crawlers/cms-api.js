// CMS 采集接口爬虫（苹果CMS / MacCMS provide/vod 标准接口）
// 大米星球、茶狐杯这类影视站本质是"采集站"：视频不放在自己服务器上，
// 而是定时从上游"资源采集API"把 片名 + vod_play_url(m3u8/mp4) 采进自己的数据库。
// 相比抓网页，直接调用这些公开的 provide/vod 接口拿 JSON 更稳定、字段规整、无反爬。
//
// 注意：资源站域名经常失效/换址，下面列表仅作示例，需按可访问情况自行增删维护。
const axios = require('axios');
const cheerio = require('cheerio');

class CmsApiCrawler {
    constructor() {
        this.timeout = 8000;
        // 单个源的整体预算（含多形态重试），到点即弃用该源，避免慢源拖住整轮搜索
        this.sourceBudget = 12000;

        this.headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'application/json, text/xml, text/html;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        };

        // 公开的资源采集接口（每个会自动尝试 JSON，失败回退 XML）
        // 2026-11-22 实测：探测 55 个公开接口，下列 9 个 ac=videolist 关键词搜索可用（括号内为单次耗时）。
        // 资源站域名经常失效/换址，需按可访问情况维护；复测脚本见 doc/feature-status.md。
        // 分类目录缓存（ac=list）：按源缓存 30 分钟，供"分类浏览"把 UI 类型名映射成各源的 type_id
        this.classCache = new Map();
        this.classTtl = 30 * 60 * 1000;

        this.resources = [
            { name: '速播资源', api: 'https://suboziyuan.com/api.php/provide/vod' },      // 20条/1.4s
            { name: '360资源', api: 'https://360zy.com/api.php/provide/vod' },            // 20条/1.6s
            { name: '豪华资源', api: 'https://hhzyapi.com/api.php/provide/vod' },          // 20条/2.2s
            { name: '金鹰资源', api: 'https://jinyingzy.com/api.php/provide/vod' },         // 20条/3.2s
            { name: '最大资源', api: 'https://api.zuidapi.com/api.php/provide/vod' },       // 20条/1.7s，忽略 wd 返回最新，靠标题过滤
            { name: '魔都资源', api: 'https://www.mdzyapi.com/api.php/provide/vod' },       // 15条/1.1s
            { name: '非凡资源', api: 'https://api.ffzyapi.com/api.php/provide/vod' },       // 13条/1.0s
            { name: '百度云资源', api: 'https://api.apibdzy.com/api.php/provide/vod' },     // 10条/2.0s
            { name: 'U酷资源', api: 'https://api.ukuapi88.com/api.php/provide/vod' },       // 6条/1.2s
        ];

        // 本机网络下不可用，留作换网/日后复测备用（不进 resources，免得每轮白等）：
        // 光速 api.guangsuapi.com(搜索 403) / 量子 cj.lziapi.com / 红牛 hongniu2 / 索尼 suoniapi
        // 暴风 bfzyapi / 天空 tiankongapi / 电影天堂 dyttzyapi / 如意 rycjapi / iKun ikunzyapi(连接重置)
        // 天涯 tyyszy、丫丫 yayazy、牛牛 niuniuzy、茅台 maotaizy（接口明确返回"暂不支持搜索/禁关键词搜索"）
    }

    /**
     * 并发查询所有资源接口（不串行、不"拿到一个就停"）
     * @param {string} keyword 搜索关键词
     * @param {number} limit 每个资源最多返回条数
     * @param {object} opts 额外参数：year 按年份过滤、page 分页
     */
    async search(keyword, limit = 20, opts = {}) {
        const { items } = await this.searchDetail(keyword, limit, opts);
        return items;
    }

    /**
     * 同 search，但额外返回每个源的命中数/耗时/失败原因，供上层做"检索覆盖"展示。
     * @returns {Promise<{items: Array, stats: Array, elapsed: number}>}
     */
    async searchDetail(keyword, limit = 20, opts = {}) {
        const started = Date.now();
        const stats = [];
        const groups = await Promise.all(this.resources.map(async (res, idx) => {
            const t0 = Date.now();
            let items = [];
            let err = '';
            try {
                items = await this.withBudget(this.searchOne(res, keyword, limit, opts), res.name);
            } catch (e) {
                err = e.message;
            }
            stats[idx] = { name: res.name, count: items.length, ms: Date.now() - t0, err };
            return items;
        }));
        // 交错合并，避免某个源霸榜
        return { items: this.roundRobin(groups), stats, elapsed: Date.now() - started };
    }

    /** 单源整体超时：慢源到点弃用，不影响其他源已拿到的结果 */
    withBudget(promise, label) {
        let timer;
        const deadline = new Promise(resolve => {
            timer = setTimeout(() => {
                console.log(`[CMS:${label}] 超出 ${this.sourceBudget}ms 预算，本轮弃用`);
                resolve([]);
            }, this.sourceBudget);
        });
        return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
    }

    async searchOne(res, keyword, limit, opts = {}) {
        const qs = [];
        if (keyword && keyword.trim()) qs.push(`wd=${encodeURIComponent(keyword.trim())}`);
        if (opts.year) qs.push(`year=${encodeURIComponent(opts.year)}`);
        qs.push(`limit=${limit}`);
        const query = qs.join('&');
        // 形态顺序按实测调整：已配置的几个源都用 plain(`api?ac=videolist`) 命中，
        // 先试 at/json 对它们只会多一次失败往返（光速/360/最大/百度/非凡 plain 才通）。
        const urls = [
            `${res.api}?ac=videolist&${query}`,
            `${res.api}/at/json/?ac=videolist&${query}`,
            `${res.api}/at/xml/?ac=videolist&${query}`,
        ];
        for (const url of urls) {
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    const resp = await axios.get(url, { headers: this.headers, timeout: this.timeout, responseType: 'text' });
                    const items = this.parse(resp.data, res.name);
                    if (items.length > 0) {
                        console.log(`[CMS:${res.name}] 命中 ${items.length} 条`);
                        return items;
                    }
                    // 能连上但被站点限流（如光速"服务器繁忙"）：稍等后重试一次同一 URL
                    if (attempt === 0 && this.isThrottled(resp.data)) {
                        await this.sleep(2000);
                        continue;
                    }
                    break; // 该 URL 形态确实无结果，试下一个形态
                } catch (e) {
                    // 域名已死/连接被拒/超时：属于站点级故障，再试其他形态只会白等
                    if (this.isDead(e)) {
                        console.log(`[CMS:${res.name}] 不可达(${e.code || e.message})，跳过`);
                        return [];
                    }
                    break; // 其他异常（如非 JSON），试下一个形态
                }
            }
        }
        console.log(`[CMS:${res.name}] 无结果`);
        return [];
    }

    /**
     * 分类目录（ac=list）：拿到该源的 {type_id, type_pid, type_name} 列表，
     * 用于把 UI 的"电影/电视剧/动作…"映射成各源自己的 type_id。
     */
    async getClasses(res) {
        const hit = this.classCache.get(res.name);
        if (hit && Date.now() - hit.ts < this.classTtl) return hit.list;
        try {
            const resp = await axios.get(`${res.api}?ac=list`, {
                headers: this.headers, timeout: this.timeout, responseType: 'text',
            });
            const list = this.parseClasses(resp.data);
            if (list.length) this.classCache.set(res.name, { ts: Date.now(), list });
            return list;
        } catch (e) {
            console.log(`[CMS:${res.name}] 分类目录获取失败(${e.code || e.message})`);
            return [];
        }
    }

    parseClasses(body) {
        const text = (typeof body === 'string' ? body : JSON.stringify(body)).trim();
        if (!text) return [];
        if (text.startsWith('{') || text.startsWith('[')) {
            try {
                const data = JSON.parse(text);
                const arr = data.class || data.categories || [];
                return arr.map(c => ({
                    id: String(c.type_id != null ? c.type_id : c.id || ''),
                    pid: String(c.type_pid != null ? c.type_pid : c.pid || 0),
                    name: this.cleanText(c.type_name || c.name),
                })).filter(c => c.id && c.name);
            } catch (e) {
                return [];
            }
        }
        if (text.startsWith('<')) {
            const $ = cheerio.load(text, { xml: true });
            const out = [];
            $('class ty').each((_, el) => {
                const name = this.cleanText($(el).text());
                const id = String($(el).attr('id') || '');
                if (id && name) out.push({ id, pid: '0', name });
            });
            return out;
        }
        return [];
    }

    /**
     * 分类浏览取一页（20 条，接口侧 limit 上限约 20，翻页靠 pg）。
     * 只有分类(t)与年份(year)在所有源上稳定生效；地区(area)/语言(lang)部分源会忽略，
     * 因此调用方仍需在本地再过滤一遍。
     */
    async browsePage(res, opts = {}) {
        const qs = ['ac=videolist'];
        if (opts.typeId) qs.push(`t=${encodeURIComponent(opts.typeId)}`);
        if (opts.year) qs.push(`year=${encodeURIComponent(opts.year)}`);
        if (opts.area) qs.push(`area=${encodeURIComponent(opts.area)}`);
        if (opts.lang) qs.push(`lang=${encodeURIComponent(opts.lang)}`);
        qs.push(`pg=${opts.page || 1}`, 'limit=20');
        const url = `${res.api}?${qs.join('&')}`;

        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const resp = await axios.get(url, { headers: this.headers, timeout: this.timeout, responseType: 'text' });
                const items = this.parse(resp.data, res.name);
                if (items.length) return items;
                if (attempt === 0 && this.isThrottled(resp.data)) {
                    await this.sleep(1500);
                    continue;
                }
                return [];
            } catch (e) {
                if (this.isDead(e)) return [];
            }
        }
        return [];
    }

    /** 是否为站点级不可达（重试其他 URL 形态无意义） */
    isDead(e) {
        const code = (e && e.code) || '';
        return ['ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED'].includes(code)
            || /timeout of|ECONN/i.test(String(e && e.message));
    }

    /** 站点侧限流提示（搜索接口按 IP 限速，非接口失效） */
    isThrottled(body) {
        return /服务器繁忙|请稍后|频繁|too many|禁止/.test(String(body || '').slice(0, 500));
    }

    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /** 自动识别 JSON / XML 并解析 */
    parse(body, resName) {
        const text = (typeof body === 'string' ? body : JSON.stringify(body)).trim();
        if (!text) return [];
        if (text.startsWith('{') || text.startsWith('[')) {
            try {
                return this.parseJson(JSON.parse(text), resName);
            } catch (e) {
                return [];
            }
        }
        if (text.startsWith('<')) {
            return this.parseXml(text, resName);
        }
        return [];
    }

    parseJson(data, resName) {
        const list = data && (data.list || data.result || data.vod);
        const arr = Array.isArray(list) ? list : (data && data.list ? data.list : []);
        const out = [];
        for (const v of (arr || [])) {
            const item = this.normalize(v.vod_name || v.name, v.vod_play_url || v.play_url, resName, {
                pic: v.vod_pic || v.pic,
                year: v.vod_year || v.year,
                type: v.type_name || v.vod_class || v.type,
                // vod_play_from 与 vod_play_url 的 $$$ 分组一一对应，用于"切换视频源"
                from: v.vod_play_from || v.play_from,
                remarks: v.vod_remarks || v.remarks,
                // 分类浏览需要的维度字段
                area: v.vod_area,
                lang: v.vod_lang,
                classTags: v.vod_class,
                typeId: v.type_id,
                typeId1: v.type_id_1,
                score: v.vod_score,
                doubanScore: v.vod_douban_score,
                hits: v.vod_hits,
                updatedAt: v.vod_time,
            });
            if (item) out.push(item);
        }
        return out;
    }

    parseXml(xml, resName) {
        const $ = cheerio.load(xml, { xml: true });
        const out = [];
        $('video').each((_, el) => {
            const $el = $(el);
            const name = $el.find('name').first().text();
            // <dl><dd flag="源名">集名$URL#集名$URL</dd>…</dl>：每个 dd 即一个播放源
            const flags = [];
            const groups = [];
            $el.find('dd').each((_, dd) => {
                const text = $(dd).text().trim();
                if (!text) return;
                flags.push($(dd).attr('flag') || '');
                groups.push(text);
            });
            const item = this.normalize(name, groups.join('$$$'), resName, {
                pic: $el.find('pic').first().text(),
                year: $el.find('year').first().text(),
                type: $el.find('type').first().text(),
                from: flags.join('$$$'),
                remarks: $el.find('note').first().text(),
                area: $el.find('area').first().text(),
                lang: $el.find('lang').first().text(),
            });
            if (item) out.push(item);
        });
        return out;
    }

    /**
     * 把一条资源规范化成前端可用的 { title, url, episodes, sources, ... }
     */
    normalize(name, playUrl, resName, extra = {}) {
        const title = this.cleanText(name);
        if (!title) return null;

        const sources = this.parseSources(playUrl || '', extra.from || '');
        if (sources.length === 0) return null;

        // 默认播放第一个源；episodes 保持扁平以兼容旧调用方
        const episodes = sources[0].episodes;
        const first = episodes[0].url;
        // 单集且时长信息缺失 -> 多为电影；多集 -> 剧集/综艺
        const type = this.detectType(title, extra.type, episodes.length);
        const quality = this.detectQuality(title, first, extra.remarks);

        return {
            title,
            url: first,
            episodes,
            sources,
            quality,
            qualityRank: this.qualityRank(quality),
            type,
            size: episodes.length > 1 ? `${episodes.length} 集` : '未知',
            source: `采集·${resName}`,
            description: `来自 ${resName} 采集接口 · ${sources.length} 个播放源${extra.year ? ' · ' + extra.year : ''}`,
            pic: extra.pic || '',
            year: extra.year || '',
            // 分类浏览维度：类型名 / 地区 / 语言 / 题材标签 / 评分 / 更新时间
            typeName: this.cleanText(extra.type),
            area: this.cleanMeta(extra.area),
            lang: this.cleanMeta(extra.lang),
            classTags: this.cleanText(extra.classTags),
            typeId: String(extra.typeId || ''),
            typeId1: String(extra.typeId1 || ''),
            score: parseFloat(extra.score) || 0,
            doubanScore: parseFloat(extra.doubanScore) || 0,
            hits: parseInt(extra.hits, 10) || 0,
            updatedAt: extra.updatedAt || '',
            remarks: this.cleanText(extra.remarks),
            playable: true,
            matchType: 'exact',
        };
    }

    /** 分组切分：苹果CMS 标准用 $$$ 分隔多播放源，少数站点用 +++ / + */
    splitGroups(s) {
        if (!s) return [];
        return String(s).split(/\$\$\$|\+\+\+|\+/).map(x => x.trim()).filter(Boolean);
    }

    /**
     * 解析多播放源，返回 [{ name, episodes: [{name, url}] }]
     * 实测（光速）：
     *   vod_play_from = "gsyun$$$gsm3u8"
     *   vod_play_url  = "正片$https://v.x.com/play/abc$$$正片$https://v.x.com/play/abc/index.m3u8"
     * 两个字段按 $$$ 分组下标对齐，据此可还原"片名 -> 多个可切换播放源"。
     * 只保留地址本身可直接播放（m3u8/mp4/mpd…）的源，播放页 HTML 链接无法直接喂给 video。
     */
    parseSources(playUrl, playFrom) {
        const groups = this.splitGroups(playUrl);
        const names = this.splitGroups(playFrom);
        const out = [];
        groups.forEach((group, i) => {
            const episodes = this.parseEpisodes(group);
            if (episodes.length === 0) return;
            out.push({ name: this.cleanText(names[i]) || `源${i + 1}`, episodes });
        });
        return out;
    }

    /** 解析单个播放源内的集数列表："集名$URL#集名$URL" */
    parseEpisodes(group) {
        const eps = [];
        for (const part of String(group).split('#')) {
            const seg = part.trim();
            if (!seg) continue;
            // URL 自身可能含 '$'，取第一个以 http 开头的分段作为地址，其余作为集名
            const segs = seg.split('$');
            const urlIdx = segs.findIndex(s => /^https?:\/\//i.test(s.trim()));
            if (urlIdx === -1) continue;
            const url = segs[urlIdx].trim();
            const epName = urlIdx > 0 ? segs.slice(0, urlIdx).join(' ').trim() : '';
            if (this.isVideoUrl(url)) {
                eps.push({ name: epName || `第${eps.length + 1}集`, url });
            }
        }
        return eps;
    }

    /** 兼容旧接口：把第一个可用源的集数扁平返回 */
    parsePlayUrl(playUrl) {
        const sources = this.parseSources(playUrl || '', '');
        return sources.length ? sources[0].episodes : [];
    }

    isVideoUrl(url) {
        if (!url) return false;
        const u = url.toLowerCase();
        if (!u.startsWith('http')) return false;
        return ['.m3u8', '.mp4', '.mkv', '.avi', '.flv', '.mpd', '/video'].some(k => u.includes(k));
    }

    detectType(title, typeName, epCount) {
        const t = `${title} ${typeName || ''}`.toLowerCase();
        if (epCount > 1) return 'series';
        if (/剧|综|第.+集|episode|tv|动漫|动画/.test(t)) return 'series';
        return 'movie';
    }

    /**
     * 画质识别：标题/备注里的显式标记优先，其次 URL 关键字
     * 采集站普遍用 "4K / 蓝光 / 高清 / 超清 / 720P" 等词标注在片名或 remarks 上
     */
    detectQuality(title, url, remarks) {
        const text = `${title || ''} ${remarks || ''}`.toLowerCase();
        const u = String(url || '').toLowerCase();
        if (/4k|2160|uhd/.test(text) || u.includes('4k') || u.includes('2160')) return '4K';
        if (/1080|蓝光|remux|超清/.test(text) || u.includes('1080')) return '1080P';
        if (/720|准高清|\bhd\b|高清/.test(text) || u.includes('720')) return '720P';
        if (/480|标清|低清|\btc\b/.test(text) || u.includes('480')) return '480P';
        return this.guessQuality(url);
    }

    guessQuality(url) {
        const u = String(url || '').toLowerCase();
        if (u.includes('4k') || u.includes('2160')) return '4K';
        if (u.includes('1080')) return '1080P';
        if (u.includes('720')) return '720P';
        if (u.includes('480')) return '480P';
        return '自动';
    }

    /** 画质排序权重：越高越优先，未知（自适应流）记 0 */
    qualityRank(quality) {
        return { '4K': 4, '1080P': 3, '720P': 2, '480P': 1 }[quality] || 0;
    }

    cleanText(s) {
        if (!s) return '';
        // 去掉苹果CMS标题里常见的 <em>高亮</em> 等标签
        return String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    }

    /** 清理地区/语言等短字段：个别源会带 ": 中国大陆" 这类前缀标点 */
    cleanMeta(s) {
        return this.cleanText(s).replace(/^[：:\-·|,\s]+/, '');
    }

    roundRobin(groups) {
        const max = Math.max(...groups.map(g => g.length), 0);
        const out = [];
        for (let i = 0; i < max; i++) {
            for (const g of groups) {
                if (g[i]) out.push(g[i]);
            }
        }
        return out;
    }
}

module.exports = CmsApiCrawler;
