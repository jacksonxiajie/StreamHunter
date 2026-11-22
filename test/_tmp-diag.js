// 临时：诊断聚合链路各级数量，定位结果被砍在哪一步
const Agg = require('../src/crawlers');
const fs = require('fs');

(async () => {
    const agg = new Agg();
    const kws = ['唐探1900', '狂飙', '庆余年', '让子弹飞'];
    const out = [];

    for (const kw of kws) {
        const t0 = Date.now();
        const perSource = [];
        const raw = [];
        // 逐源串行统计，看清每个源各自能贡献多少条（limit 放大到 30）
        for (const res of agg.cms.resources) {
            const items = await agg.cms.searchOne(res, kw, 30);
            perSource.push({ name: res.name, count: items.length, titles: items.map(i => i.title).slice(0, 30) });
            raw.push(...items);
        }
        const unique = agg.mergeByTitle(raw);
        const strict = unique.filter(it => agg.titleMatches(it.title, kw));
        // 被严格匹配丢弃的标题样本：用于判断过滤是否过严
        const dropped = unique.filter(it => !agg.titleMatches(it.title, kw)).map(it => it.title);

        out.push({
            kw, ms: Date.now() - t0,
            perSource: perSource.map(s => `${s.name}=${s.count}`),
            rawTotal: raw.length,
            merged: unique.length,
            strictMatched: strict.length,
            droppedSample: dropped.slice(0, 12),
            matchedTitles: strict.map(i => i.title),
        });
    }

    fs.writeFileSync('test/_diag.json', JSON.stringify(out, null, 2), 'utf8');
    console.log('diag done');
})();
