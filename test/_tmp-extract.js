// 临时：从抓取的网页文本中提取 CMS 采集接口候选清单（name|api）
const fs = require('fs');

const files = [
    'C:/Users/春琴夏箫/.qoder-cn/cache/projects/WebPlayer-276af1c9/agent-tools/9446c5fd/1839650d.txt',
];

const out = new Map();
for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const t = fs.readFileSync(f, 'utf8');
    // 形如 "key": "豪华资源", ... "api": "https://hhzyapi.com/api.php/provide/vod/"
    const re = /"(?:key|name)":\s*"([^"]{1,20})"[\s\S]{0,160}?"api":\s*"(https?:\/\/[^"\s]+?)\/?"/g;
    let m;
    while ((m = re.exec(t))) {
        const name = m[1].trim();
        const api = m[2].trim().replace(/\/$/, '');
        if (!/api\.php\/provide\/vod/.test(api)) continue;
        if (!out.has(api)) out.set(api, name);
    }
}

// 补充：正文里裸露的 provide/vod 地址（前面没有 name 上下文）
for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const t = fs.readFileSync(f, 'utf8');
    const re2 = /(https?:\/\/[\w.\-]+(?::\d+)?\/api\.php\/provide\/vod)\/?/g;
    let m;
    while ((m = re2.exec(t))) {
        const api = m[1].replace(/\/$/, '');
        if (!out.has(api)) out.set(api, '(未命名)');
    }
}

const lines = [...out.entries()].map(([api, name]) => `${name}|${api}`);
fs.writeFileSync('test/_cms_candidates.txt', lines.join('\n'), 'utf8');
console.log('candidates=' + lines.length);
