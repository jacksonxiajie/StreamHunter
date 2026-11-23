// 国内影视爬虫聚合器测试脚本  ——  npm test / node test-crawlers.js [关键词]
const VideoSearchAggregator = require('../src/crawlers');

const keywords = process.argv[2] ? [process.argv[2]] : ['流浪地球', '庆余年', '灌篮高手'];

(async () => {
    const agg = new VideoSearchAggregator();
    for (const kw of keywords) {
        console.log('\n==================== 搜索:', kw, '====================');
        try {
            const { items: results, meta } = await agg.searchWithMeta(kw);
            console.log(`共 ${results.length} 条资源 / ${meta.lines} 条可切换线路`);
            results.slice(0, 8).forEach((it, i) => {
                const srcs = (it.sources || []).map(s => s.name).join(',');
                console.log(`#${i} [${it.source}] ${it.title} | ${it.type} | 集数=${(it.episodes && it.episodes.length) || 1} | 源 ${(it.sources || []).length}: ${srcs}`);
                console.log(`    ${it.url}`);
            });
        } catch (e) {
            console.error('搜索失败:', e.message);
        }
    }
    process.exit(0);
})();
