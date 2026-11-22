// 临时：CMS 采集接口探活 —— 可达性 / 搜索结果量 / 首集地址可播放性 三段实测
const fs = require('fs');
const axios = require('axios');

const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/xml, text/html;q=0.9,*/*;q=0.8',
    'Referer': '',
};

// 1) 从候选清单文件读取
const list = [];
const seen = new Set();
function add(name, api) {
    const a = String(api || '').trim().replace(/\/+$/, '');
    if (!a || seen.has(a)) return;
    seen.add(a);
    list.push({ name, api: a });
}
if (fs.existsSync('test/_cms_candidates.txt')) {
    for (const line of fs.readFileSync('test/_cms_candidates.txt', 'utf8').split(/\r?\n/)) {
        const i = line.indexOf('|');
        if (i < 0) continue;
        add(line.slice(0, i).replace(/站$/, ''), line.slice(i + 1));
    }
}
// 2) 额外常见公开源
[
    ['天空资源', 'https://m3u8.tiankongapi.com/api.php/provide/vod'],
    ['天空资源2', 'https://tkzy1.com/api.php/provide/vod'],
    ['皮索资源', 'https://pisoapi.com/api.php/provide/vod'],
    ['四步资源', 'https://sbzy-api.com/api.php/provide/vod'],
    ['飞速资源', 'https://www.feisuzyapi.com/api.php/provide/vod'],
    ['麒麟资源', 'https://www.qilinzyz.com/api.php/provide/vod'],
    ['大鱼资源', 'https://www.bigeszy.com/api.php/provide/vod'],
    ['三九资源', 'https://www.03f.cn/extend/api.php/provide/vod'],
    ['淘片资源', 'https://taopianapi.com/home/cjapi/as/mc10/vod/xml'],
    ['金盾资源', 'https://www.jdsurv.com/api.php/provide/vod'],
    ['华为资源', 'https://hwzy.tv/api.php/provide/vod'],
    ['阳光资源', 'https://yghe.net/api.php/provide/vod'],
    ['小猫资源', 'https://xmaozy.com/api.php/provide/vod'],
    ['乐播资源', 'https://lbzyapi.com/api.php/provide/vod'],
    ['番茄资源', 'https://fqzy.tv/api.php/provide/vod'],
].forEach(([n, a]) => add(n, a));

const t = (ms) => new Promise(r => setTimeout(r, ms));

// 兼容 JSON / XML 两种返回
function parseList(body) {
    const text = String(body || '').trim();
    if (text.startsWith('{') || text.startsWith('[')) {
        try {
            const d = JSON.parse(text);
            const arr = Array.isArray(d.list) ? d.list : (Array.isArray(d.result) ? d.result : []);
            return { total: d.total || d.pager ? (d.total || d.pager.total || 0) : arr.length, arr };
        } catch (e) { return { total: 0, arr: [] }; }
    }
    if (text.startsWith('<')) {
        const arr = [];
        const rxs = /<video>([\s\S]*?)<\/video>/g;
        let m;
        while ((m = rxs.exec(text))) {
            const blk = m[1];
            const g = (tag) => { const r = new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`); const x = blk.match(r); return x ? x[1].trim() : ''; };
            arr.push({ vod_name: g('name'), vod_play_url: g('dl'), vod_year: g('year'), type_name: g('type') });
        }
        const tm = text.match(/<list[^>]*total="(\d+)"/);
        return { total: tm ? +tm[1] : arr.length, arr };
    }
    return { total: 0, arr: [], raw: text.slice(0, 120) };
}

function urlVariants(api, qs) {
    return [`${api}/at/json/?${qs}`, `${api}?${qs}`, `${api}/at/xml/?${qs}`];
}

async function fetchFirst(api, qs, timeout) {
    for (const u of urlVariants(api, qs)) {
        try {
            const r = await axios.get(u, { headers: HEADERS, timeout, responseType: 'text', maxContentLength: 20 * 1024 * 1024 });
            return { url: u, data: r.data };
        } catch (e) {
            if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ECONNABORTED|CERT|timeout of/i.test(`${e.code || ''}${e.message || ''}`)) {
                if (/ENOTFOUND|ECONNREFUSED/i.test(e.code || '')) return { err: e.code, url: u };
                continue;
            }
            continue;
        }
    }
    return { err: 'ALL_FORMS_FAIL' };
}

async function probe(src) {
    const rec = { name: src.name, api: src.api };
    const t0 = Date.now();
    // 阶段1：ac=list 探活（响应小）
    const a = await fetchFirst(src.api, 'ac=list&t=1&pg=1', 6000);
    if (a.err) { rec.dead = a.err; rec.ms = Date.now() - t0; return rec; }
    const pa = parseList(a.data);
    rec.listOk = pa.arr.length > 0;
    rec.total = pa.total || 0;
    rec.msList = Date.now() - t0;

    // 阶段2：关键词搜索（剧集 + 电影各一次）
    rec.search = [];
    for (const kw of ['狂飙', '唐探1900']) {
        const s0 = Date.now();
        const b = await fetchFirst(src.api, `ac=videolist&wd=${encodeURIComponent(kw)}&limit=20`, 8000);
        if (b.err) { rec.search.push({ kw, err: b.err }); continue; }
        const pb = parseList(b.data);
        const throttled = /服务器繁忙|请稍后|频繁|too many|禁止/.test(String(b.data).slice(0, 300));
        rec.search.push({
            kw,
            ms: Date.now() - s0,
            count: pb.arr.length,
            throttled,
            titles: pb.arr.slice(0, 12).map(v => v.vod_name),
            urls: pb.arr.slice(0, 3).map(v => String(v.vod_play_url || '').slice(0, 200)),
        });
        await t(200);
    }
    rec.ms = Date.now() - t0;
    return rec;
}

// 阶段3：抽一条首集地址验证可播放
async function verify(rec) {
    const s = (rec.search || []).find(x => x.count > 0 && !x.throttled);
    if (!s) return null;
    const raw = s.urls[0] || '';
    const m = raw.match(/https?:\/\/[^$\s#]+/i);
    if (!m) return null;
    let u = m[0];
    if (!/\.(m3u8|mp4|mpd|mkv|flv|avi)|\/video/i.test(u)) u += '';
    const t0 = Date.now();
    try {
        const r = await axios.get(u, { headers: Object.assign({}, HEADERS, { Range: 'bytes=0-1024' }), timeout: 7000, responseType: 'text' });
        return { url: u.slice(0, 90), status: r.status, ct: r.headers['content-type'], ms: Date.now() - t0, head: String(r.data).slice(0, 40).replace(/\s+/g, ' ') };
    } catch (e) {
        return { url: u.slice(0, 90), err: e.code || e.message, ms: Date.now() - t0 };
    }
}

async function pool(items, worker, size) {
    const out = new Array(items.length);
    let i = 0;
    const runners = new Array(size).fill(0).map(async () => {
        while (i < items.length) {
            const idx = i++;
            try { out[idx] = await worker(items[idx], idx); }
            catch (e) { out[idx] = { name: items[idx].name, api: items[idx].api, err: e.message }; }
        }
    });
    await Promise.all(runners);
    return out;
}

(async () => {
    console.log('probing ' + list.length + ' endpoints...');
    const recs = await pool(list, probe, 8);
    for (const r of recs) {
        if (r.search && r.search.some(s => s.count > 0)) r.verify = await verify(r);
    }
    const alive = recs.filter(r => !r.dead && r.listOk);
    const searchable = recs.filter(r => (r.search || []).some(s => s.count > 0));
    const playable = recs.filter(r => r.verify && r.verify.status < 400);
    fs.writeFileSync('test/_cms_probe.json', JSON.stringify({ at: new Date().toISOString(), total: list.length, alive: alive.length, searchable: searchable.length, playable: playable.length, recs }, null, 2), 'utf8');

    const lines = [];
    lines.push(`候选 ${list.length} | ac=list 可达 ${alive.length} | 搜索有结果 ${searchable.length} | 首集地址可取 ${playable.length}`);
    lines.push('');
    lines.push('== 搜索可用（按关键词命中条数排序）==');
    searchable.sort((a, b) => Math.max(...b.search.map(s => s.count)) - Math.max(...a.search.map(s => s.count)));
    for (const r of searchable) {
        const s = r.search.map(x => `${x.kw}:${x.count}条/${x.ms}ms${x.throttled ? '(限流)' : ''}`).join('  ');
        const v = r.verify ? (r.verify.status ? `播放校验 ${r.verify.status} ${r.verify.ct || ''}` : `播放校验失败 ${r.verify.err}`) : '播放校验 无';
        lines.push(`${r.name.padEnd(10)} ${s}  ${v}\n    ${r.api}`);
    }
    lines.push('');
    lines.push('== ac=list 可达但搜索无结果 ==');
    for (const r of alive.filter(x => !searchable.includes(x))) lines.push(`${r.name.padEnd(10)} ${r.api}`);
    lines.push('');
    lines.push('== 不可达 ==');
    for (const r of recs.filter(x => x.dead)) lines.push(`${r.name.padEnd(10)} ${r.dead} ${r.ms}ms ${r.api}`);
    fs.writeFileSync('test/_cms_probe.txt', lines.join('\n'), 'utf8');
    console.log('done. searchable=' + searchable.length);
})();
