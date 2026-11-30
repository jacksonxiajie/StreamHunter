// 视频搜索聚合器：并行调用 CMS接口爬虫 + 站点网页爬虫，合并去重
// 统一返回结构供 ipc-handlers / 前端使用。
const CmsApiCrawler = require('./cms-api');
const SiteHtmlCrawler = require('./site-html');

class VideoSearchAggregator {
    constructor() {
        this.cms = new CmsApiCrawler();
        this.site = new SiteHtmlCrawler();
        this.cache = new Map();
        this.cacheTtl = 5 * 60 * 1000; // 5 分钟
        this.perSourceLimit = 20;   // 每个采集接口最多取多少条（原先只取 8，容易被切掉）
        this.maxResults = 60;       // 最终返回给前端的资源数上限
    }

    /**
     * @param {string} keyword
     * @param {object} opts { year?: string } 按年份过滤（keyword 为空时生效）
     * @returns {Promise<Array>} 归一化后的资源列表
     */
    async search(keyword, opts = {}) {
        const { items } = await this.searchWithMeta(keyword, opts);
        return items;
    }

    /**
     * 检索所有可用源（CMS 各接口 + 站点网页全部并发跑完，不在拿到结果后提前停止），
     * 并返回本轮覆盖情况，供界面说明"这次到底查了哪些源、各拿了多少"。
     * @returns {Promise<{items: Array, meta: Object}>}
     */
    async searchWithMeta(keyword, opts = {}) {
        const ck = String(keyword || '').trim();
        const year = String(opts.year || '').trim();
        const cacheKey = `${ck}::${year}`;
        const t0 = Date.now();
        if (this.cache.has(cacheKey)) {
            console.log('[聚合器] 命中缓存');
            return this.cache.get(cacheKey);
        }

        const results = [];

        // CMS 接口与站点网页并行；任一失败不影响另一个（内部已 try/catch）
        // 站点爬虫要抓 MB 级网页，给它加截止时间，避免拖垮整体搜索响应
        const [cmsRes, siteItems] = await Promise.all([
            this.cms.searchDetail(ck, this.perSourceLimit, { year })
                .catch(e => { console.error('[聚合器] CMS失败:', e.message); return { items: [], stats: [], elapsed: 0 }; }),
            this.withDeadline(this.site.search(ck), 12000, '站点').catch(e => { console.error('[聚合器] 站点失败:', e.message); return []; }),
        ]);
        const cmsItems = cmsRes.items || [];
        results.push(...cmsItems);
        // 站点爬虫不支持按年份查询，仅在关键词模式下并入结果
        if (ck) results.push(...siteItems);

        const unique = this.mergeByTitle(results);
        // 关键词模式：只保留标题完整包含搜索词的项；年份模式：按 year 字段二次过滤
        let matched;
        if (ck) {
            matched = unique.filter(it => this.titleMatches(it.title, ck));
        } else if (year) {
            matched = unique.filter(it => String(it.year || '').includes(year));
        } else {
            matched = unique;
        }
        // 年份模式：按年份倒序 + 画质高在前；关键词模式：按画质高在前
        const sorted = matched.sort((a, b) => {
            if (!ck && year) {
                const ya = parseInt(a.year, 10) || 0;
                const yb = parseInt(b.year, 10) || 0;
                if (yb !== ya) return yb - ya;
            }
            return (b.qualityRank || 0) - (a.qualityRank || 0);
        });
        const final = sorted.slice(0, this.maxResults);
        // 可切换线路总数：所有资源的名下播放源相加，用于告知用户"合源并未丢弃其他站的同一部片"
        const lines = final.reduce((n, it) => n + ((it.sources || []).length || 1), 0);
        const perSource = cmsRes.stats || [];
        const meta = {
            keyword: ck,
            year,
            cmsSources: this.cms.resources.length,
            cmsResponded: perSource.filter(s => s.count > 0).length,
            cmsItems: cmsItems.length,
            siteItems: siteItems.length,
            merged: unique.length,
            matched: matched.length,
            returned: final.length,
            lines,
            elapsed: Date.now() - t0,
            perSource,
        };

        console.log(`[聚合器] "${ck || year}" ${meta.cmsSources} 个采集接口中 ${meta.cmsResponded} 个有结果：`
            + `CMS ${cmsItems.length} + 站点 ${siteItems.length} → 同名合源 ${unique.length}`
            + ` → 匹配 ${matched.length} → 返回 ${final.length} 个资源/${lines} 条线路（${meta.elapsed}ms）`);

        this.cache.set(cacheKey, { items: final, meta });
        setTimeout(() => this.cache.delete(cacheKey), this.cacheTtl);
        return { items: final, meta };
    }

    /** 超时弃用：支线源太慢时先返回已有结果，不让用户等整个慢源 */
    withDeadline(promise, ms, label) {
        let timer;
        const deadline = new Promise(resolve => {
            timer = setTimeout(() => {
                console.log(`[聚合器] ${label}超时 ${ms}ms，本轮弃用其结果`);
                resolve([]);
            }, ms);
        });
        return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
    }

    /** 按播放地址去重 */
    dedupe(list) {
        const seen = new Set();
        const out = [];
        for (const it of list) {
            if (!it || !it.url) continue;
            if (seen.has(it.url)) continue;
            seen.add(it.url);
            out.push(it);
        }
        return out;
    }

    /**
     * 同名合并：不同采集站常给出同一部片的不同线路，把它们归并为一条可切换的多源资源。
     * 同时起到按标题去重的作用（旧版按 url 去重会把同源不同站丢掉，浪费可切换线路）。
     */
    mergeByTitle(list) {
        const map = new Map();
        for (const it of this.dedupe(list)) {
            const key = String(it.title || '').toLowerCase().replace(/\s+/g, '');
            if (!map.has(key)) {
                map.set(key, Object.assign({}, it, { sources: (it.sources || []).slice() }));
                continue;
            }
            const base = map.get(key);
            const seen = new Set(base.sources.map(s => this.sourceSig(s)));
            for (const src of (it.sources || [])) {
                const sig = this.sourceSig(src);
                if (!sig || seen.has(sig)) continue;
                seen.add(sig);
                base.sources.push(src);
            }
            // 保留更高的画质标注
            if ((it.qualityRank || 0) > (base.qualityRank || 0)) {
                base.quality = it.quality;
                base.qualityRank = it.qualityRank;
            }
        }
        const out = [...map.values()];
        // 默认展示第一个源的集数，避免旧逻辑把多源集数堆叠导致"集数翻倍"
        for (const it of out) {
            if (it.sources && it.sources.length) it.episodes = it.sources[0].episodes;
        }
        return out;
    }

    /** 源指纹：用首集地址判断是否同一条线路 */
    sourceSig(src) {
        if (!src) return '';
        if (src.url) return src.url;
        const ep = (src.episodes || [])[0];
        return ep ? ep.url : '';
    }

    /** 标题是否完整包含搜索词（忽略空白与大小写后的连续子串匹配） */
    titleMatches(title, keyword) {
        const k = String(keyword || '').toLowerCase().replace(/\s+/g, '');
        if (!k) return true;
        const t = String(title || '').toLowerCase().replace(/\s+/g, '');
        return t.includes(k);
    }

    clearCache() {
        this.cache.clear();
    }
}

module.exports = VideoSearchAggregator;
