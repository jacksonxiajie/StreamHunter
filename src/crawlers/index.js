// 视频搜索聚合器：并行调用 CMS接口爬虫 + 站点网页爬虫，合并去重
// 统一返回结构供 ipc-handlers / 前端使用。
const CmsApiCrawler = require('./cms-api');
const SiteHtmlCrawler = require('./site-html');

// ===== 分类浏览词表 =====
// 顶级类型：UI 选项 -> 各采集源分类名（用于映射 type_id，并在源忽略参数时本地兜底）
const TYPE_ALIASES = {
    '电影': ['电影', '电影片', '4K电影'],
    '电视剧': ['电视剧', '连续剧'],
    '动漫': ['动漫', '动漫片'],
    '综艺': ['综艺', '综艺片'],
    '纪录片': ['纪录片', '记录片'],
    '短剧': ['短剧'],
};

// 题材：叶子分类名或资源题材标签（vod_class）里出现即命中
const GENRE_TOKENS = {
    '动作': ['动作'], '喜剧': ['喜剧'], '爱情': ['爱情'], '科幻': ['科幻'],
    '恐怖': ['恐怖'], '剧情': ['剧情'], '战争': ['战争'], '悬疑': ['悬疑'],
    '犯罪': ['犯罪'], '奇幻': ['奇幻'], '惊悚': ['惊悚'], '古装': ['古装', '历史'],
    '家庭': ['家庭'], '灾难': ['灾难'], '武侠': ['武侠'], '冒险': ['冒险'],
};

// 地区/语言：各源写法不一致（中国大陆/大陆/国产、普通话/国语…），统一按关键词匹配
const AREA_TOKENS = {
    '大陆': ['大陆', '内地', '国产'],
    '香港': ['香港', '港'],
    '台湾': ['台湾', '台'],
    '美国': ['美国', '美'],
    '日本': ['日本', '日'],
    '韩国': ['韩国', '韩'],
    '英国': ['英国', '英'],
    '法国': ['法国', '法'],
    '泰国': ['泰国', '泰'],
};

const LANG_TOKENS = {
    '国语': ['国语', '普通话', '汉语'],
    '粤语': ['粤语', '粤'],
    '英语': ['英语', '英文', '英'],
    '日语': ['日语', '日'],
    '韩语': ['韩语', '韩'],
    '法语': ['法语', '法'],
    '泰语': ['泰语', '泰'],
};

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

    /**
     * 分类浏览：类型 / 题材 / 地区 / 语言 / 年份 + 排序。
     * 采集接口只有「分类(t)」与「年份(year)」在各源上稳定生效，地区/语言多数源会直接忽略，
     * 因此：接口参数尽量带上 → 每个源多拉几页样本 → 本地按地区/语言/题材再过滤一遍 → 本地排序。
     * @param {object} filters { type, genre, area, lang, year, sort:'time'|'hits'|'score' }
     * @returns {Promise<{items: Array, meta: Object}>}
     */
    async browse(filters = {}) {
        const started = Date.now();
        const f = {
            type: this.pick(filters.type),
            genre: this.pick(filters.genre),
            area: this.pick(filters.area),
            lang: this.pick(filters.lang),
            year: this.pick(filters.year),
            sort: ['time', 'hits', 'score'].includes(filters.sort) ? filters.sort : 'time',
        };
        const cacheKey = `browse::${JSON.stringify(f)}`;
        if (this.cache.has(cacheKey)) {
            console.log('[聚合器] 命中缓存（分类浏览）');
            return this.cache.get(cacheKey);
        }

        // 地区/语言/题材只能本地过滤，需要更大的样本池（接口每页上限 20 条）
        const localOnly = !!(f.area || f.lang || f.genre);
        const pages = localOnly ? 4 : 2;
        const groups = await Promise.all(this.cms.resources.map(res =>
            this.withDeadline(this.browseSource(res, f, pages), 25000, res.name).catch(() => [])
        ));
        const raw = [].concat(...groups);
        const unique = this.mergeByTitle(raw);
        const matched = unique.filter(it => this.matchFilters(it, f));
        const sorted = matched.sort(this.sorter(f.sort));
        const final = sorted.slice(0, this.maxResults * 5);

        const meta = {
            filters: f,
            pages,
            sources: this.cms.resources.length,
            responded: groups.filter(g => g.length > 0).length,
            raw: raw.length,
            merged: unique.length,
            matched: matched.length,
            returned: final.length,
            lines: final.reduce((n, it) => n + ((it.sources || []).length || 1), 0),
            elapsed: Date.now() - started,
        };
        console.log(`[聚合器] 分类浏览 ${JSON.stringify(f)}：${meta.responded}/${meta.sources} 个源有结果，`
            + `原始 ${meta.raw} → 同名合源 ${meta.merged} → 筛选命中 ${meta.matched} → 返回 ${meta.returned}（${meta.elapsed}ms）`);

        this.cache.set(cacheKey, { items: final, meta });
        setTimeout(() => this.cache.delete(cacheKey), this.cacheTtl);
        return { items: final, meta };
    }

    /**
     * 单源分类浏览。
     * 实测：接口的 t 只认「叶子分类」（如"动作片"=6），顶级分类（电影/电视剧）传 t 返回空，
     * 所以类型筛选改为「对顶级分类下每个叶子分类各取最新一页」，既走服务端分类又不会串类。
     */
    async browseSource(res, f, pages) {
        const needClasses = !!(f.type || f.genre);
        const classes = needClasses ? await this.cms.getClasses(res) : [];
        const typeIds = f.type ? this.resolveTypeIds(classes, f.type) : { all: [] };
        const genreId = f.genre ? (this.resolveIds(classes, GENRE_TOKENS[f.genre], true)[0] || '') : '';
        const base = { year: f.year, area: f.area, lang: f.lang };

        let items = [];
        if (genreId) {
            // 题材：接口 t 直接命中叶子分类，按页取
            items = await this.fetchPages(res, { ...base, typeId: genreId }, pages);
        } else if (f.type && typeIds.leaves && typeIds.leaves.length) {
            // 类型：按该类型下的叶子分类（动作片/爱情片…）分别取最新 1 页
            const lists = await this.pool(typeIds.leaves, 3, leafId =>
                this.fetchPages(res, { ...base, typeId: leafId }, 1));
            items = [].concat(...lists);
        } else {
            // 无分类可用（源分类目录扁平/不可达）时退回全局分页
            items = await this.fetchPages(res, base, pages);
        }
        return f.type ? items.filter(it => this.hitType(it, typeIds.all, f.type)) : items;
    }

    /** 串行拉取若干页（同源并发太高容易被采集站限流） */
    async fetchPages(res, params, pages) {
        const items = [];
        for (let p = 1; p <= pages; p++) {
            const list = await this.cms.browsePage(res, { ...params, page: p }).catch(() => []);
            if (!list.length) break;
            items.push(...list);
        }
        return items;
    }

    /** 有限并发映射：叶子分类较多时不一次性打爆采集站 */
    async pool(list, limit, fn) {
        const out = new Array(list.length);
        let cursor = 0;
        const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
            while (cursor < list.length) {
                const i = cursor++;
                out[i] = await fn(list[i], i);
            }
        });
        await Promise.all(workers);
        return out;
    }

    /** 某顶级类型在该源下的 id：顶级 id + 其所有子分类 id */
    resolveTypeIds(classes, type) {
        const aliases = TYPE_ALIASES[type] || [type];
        const tops = classes.filter(c => c.pid === '0' && aliases.some(a => c.name.includes(a)));
        const topIds = tops.map(c => c.id);
        const leaves = classes.filter(c => topIds.includes(c.pid)).map(c => c.id);
        return { all: [...new Set([...topIds, ...leaves])], leaves };
    }

    /** 在源分类目录里找名字匹配的 type_id（leafOnly=true 时只认子分类，如"动作片"） */
    resolveIds(classes, tokens, leafOnly = false) {
        if (!tokens || !tokens.length) return [];
        const hits = classes.filter(c => {
            if (leafOnly && c.pid === '0') return false;
            return tokens.some(t => c.name.includes(t));
        });
        // 顶级分类（pid=0）优先作为分类入口
        hits.sort((a, b) => (a.pid === '0' ? 0 : 1) - (b.pid === '0' ? 0 : 1));
        return hits.map(c => c.id);
    }

    hitType(it, ids, type) {
        if (ids.length) return ids.includes(it.typeId) || ids.includes(it.typeId1);
        // 分类目录没取到（源故障）时退回按分类名判断，避免把整源结果都放进来
        const aliases = TYPE_ALIASES[type] || [type];
        return aliases.some(a => String(it.typeName || '').includes(a));
    }

    /** 本地过滤：年份精确、题材/地区/语言按关键词（兼容各源不同写法） */
    matchFilters(it, f) {
        if (f.year && String(it.year || '') !== f.year) return false;
        if (f.genre && !this.hitTokens(`${it.classTags || ''} ${it.typeName || ''}`, GENRE_TOKENS[f.genre] || [f.genre])) return false;
        if (f.area && !this.hitTokens(it.area, AREA_TOKENS[f.area] || [f.area])) return false;
        if (f.lang && !this.hitTokens(it.lang, LANG_TOKENS[f.lang] || [f.lang])) return false;
        return true;
    }

    hitTokens(value, tokens) {
        const s = String(value || '');
        if (!s) return false;
        return tokens.some(t => s.includes(t));
    }

    /** 排序：时间（更新时间倒序）/ 人气（点击量）/ 评分（豆瓣优先） */
    sorter(sort) {
        const ts = s => {
            const t = Date.parse(String(s || '').replace(/-/g, '/'));
            return isNaN(t) ? 0 : t;
        };
        if (sort === 'hits') return (a, b) => (b.hits || 0) - (a.hits || 0) || ts(b.updatedAt) - ts(a.updatedAt);
        if (sort === 'score') return (a, b) => this.rankScore(b) - this.rankScore(a) || ts(b.updatedAt) - ts(a.updatedAt);
        return (a, b) => ts(b.updatedAt) - ts(a.updatedAt);
    }

    rankScore(it) {
        return (it.doubanScore > 0 ? it.doubanScore : it.score) || 0;
    }

    /** UI 传 "全部" 时视为不限制 */
    pick(v) {
        const s = String(v == null ? '' : v).trim();
        return s === '全部' ? '' : s;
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
