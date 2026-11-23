// CMS 采集接口探活脚本 —— node test/test-cms-sources.js [关键词]
// 用途：资源站域名经常失效/换址，定期跑本脚本可判断
//   1) src/crawlers/cms-api.js 里配置的接口是否还能返回搜索结果；
//   2) 候选池里的备用接口哪些已经恢复可用，可以补进 resources。
// 判定标准：ac=videolist&wd= 能返回条目（ac=list 能通但没有搜索结果的不算可用，
//           例如茅台/天涯/丫丫会明确返回"暂不支持搜索/禁关键词搜索"）。
const axios = require('axios');
const CmsApiCrawler = require('../src/crawlers/cms-api');

const KEYWORD = process.argv[2] || '狂飙';
const TIMEOUT = 10000;
const CONCURRENCY = 8;

const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/xml, text/html;q=0.9,*/*;q=0.8',
};

// 候选池：已配置之外的备用接口，按可访问情况决定是否补进 cms-api.js 的 resources
const BACKUP = [
    ['光速资源', 'https://api.guangsuapi.com/api.php/provide/vod'],
    ['量子资源', 'https://cj.lziapi.com/api.php/provide/vod'],
    ['红牛资源', 'https://www.hongniuzy2.com/api.php/provide/vod'],
    ['索尼资源', 'https://suoniapi.com/api.php/provide/vod'],
    ['暴风资源', 'https://bfzyapi.com/api.php/provide/vod'],
    ['天空资源', 'https://m3u8.tiankongapi.com/api.php/provide/vod'],
    ['电影天堂', 'https://caiji.dyttzyapi.com/api.php/provide/vod'],
    ['如意资源', 'http://cj.rycjapi.com/api.php/provide/vod'],
    ['iKun资源', 'https://ikunzyapi.com/api.php/provide/vod'],
    ['极速资源', 'https://jszyapi.com/api.php/provide/vod'],
    ['虎牙资源', 'https://www.huyaapi.com/api.php/provide/vod'],
    ['金鹰主域', 'https://jyzyapi.com/api.php/provide/vod'],
    ['无尽资源', 'https://api.wujinapi.me/api.php/provide/vod'],
    ['豆瓣资源', 'https://dbzy.tv/api.php/provide/vod'],
    ['卧龙资源', 'https://wolongzyw.com/api.php/provide/vod'],
    ['魔爪资源', 'https://mozhuazy.com/api.php/provide/vod'],
    ['天涯资源', 'https://tyyszy.com/api.php/provide/vod'],
    ['茅台资源', 'https://caiji.maotaizy.cc/api.php/provide/vod'],
    ['非凡备用', 'http://ffzy5.tv/api.php/provide/vod'],
    ['U酷主域', 'https://api.ukuapi.com/api.php/provide/vod'],
    ['速播备用', 'https://subocaiji.com/api.php/provide/vod'],
    ['魔都备用', 'https://caiji.moduapi.cc/api.php/provide/vod'],
    ['最大备用', 'http://zuidazy.me/api.php/provide/vod'],
    ['CK资源', 'https://ckzy.me/api.php/provide/vod'],
    ['閃電资源', 'https://sdzyapi.com/api.php/provide/vod'],
];

/** 兼容 JSON 与 XML 两种返回，取出条目数 */
function parseCount(body) {
    const text = String(body || '').trim();
    if (text.startsWith('{') || text.startsWith('[')) {
        try {
            const d = JSON.parse(text);
            const arr = Array.isArray(d.list) ? d.list : (Array.isArray(d.result) ? d.result : []);
            return { n: arr.length, titles: arr.slice(0, 5).map(v => v.vod_name || v.name) };
        } catch (e) {
            return { n: 0, note: 'JSON解析失败' };
        }
    }
    if (text.startsWith('<')) return { n: (text.match(/<video>/g) || []).length };
    return { n: 0, note: text.replace(/\s+/g, ' ').slice(0, 30) || '空响应' };
}

/** 依次尝试常见 URL 形态，返回第一个有结果的形态 */
async function probeSource(src) {
    const wd = encodeURIComponent(KEYWORD);
    const forms = [
        ['plain', `${src.api}?ac=videolist&wd=${wd}&limit=20`],
        ['at/json', `${src.api}/at/json/?ac=videolist&wd=${wd}&limit=20`],
        ['at/xml', `${src.api}/at/xml/?ac=videolist&wd=${wd}&limit=20`],
    ];
    const rec = { name: src.name, api: src.api, configured: src.configured, tries: [] };
    for (const [form, url] of forms) {
        const t0 = Date.now();
        try {
            const r = await axios.get(url, { headers: HEADERS, timeout: TIMEOUT, responseType: 'text', maxContentLength: 30 * 1024 * 1024 });
            const c = parseCount(r.data);
            rec.tries.push({ form, ms: Date.now() - t0, n: c.n, note: c.note, status: r.status });
            if (c.n > 0) {
                rec.ok = true; rec.form = form; rec.count = c.n; rec.ms = Date.now() - t0; rec.titles = c.titles;
                return rec;
            }
        } catch (e) {
            const why = e.response ? `${e.response.status}/${e.code || e.message}` : (e.code || e.message);
            rec.tries.push({ form, ms: Date.now() - t0, n: 0, note: why });
        }
    }
    rec.ok = false;
    rec.reason = (rec.tries[rec.tries.length - 1] || {}).note || '无结果';
    return rec;
}

async function pool(items, size) {
    const out = new Array(items.length);
    let i = 0;
    await Promise.all(new Array(size).fill(0).map(async () => {
        while (i < items.length) {
            const idx = i++;
            out[idx] = await probeSource(items[idx]);
        }
    }));
    return out;
}

(async () => {
    const current = new CmsApiCrawler().resources.map(r => Object.assign({ configured: true }, r));
    const backup = BACKUP.map(([name, api]) => ({ name, api, configured: false }));
    console.log(`关键词「${KEYWORD}」探活：已配置 ${current.length} 个 + 备用 ${backup.length} 个\n`);

    const results = (await pool(current, CONCURRENCY)).concat(await pool(backup, CONCURRENCY));
    const cur = results.filter(r => r.configured);
    const bak = results.filter(r => !r.configured);

    console.log('== 已配置接口（cms-api.js resources）==');
    for (const r of cur) {
        console.log(`${r.ok ? '✅ 可用  ' : '❌ 失效  '} ${r.name.padEnd(10)} ${r.ok ? `${r.count}条 ${r.ms}ms via ${r.form}` : r.reason}`);
        if (!r.ok) console.log(`    ${r.api}`);
    }

    const revived = bak.filter(r => r.ok);
    console.log(`\n== 备用接口：${revived.length} 个已恢复可补进配置 ==`);
    for (const r of revived) console.log(`✅ ${String(r.name).padEnd(10)} ${r.count}条 ${r.ms}ms via ${r.form}  ${r.api}`);
    for (const r of bak.filter(x => !x.ok)) console.log(`❌ ${String(r.name).padEnd(10)} ${r.reason}`);

    if (revived.length) {
        console.log('\n把上面这些地址加进 src/crawlers/cms-api.js 的 this.resources 即可生效。');
    }
    process.exit(cur.every(r => r.ok) ? 0 : 1);
})();
