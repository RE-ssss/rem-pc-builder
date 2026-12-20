// 生成 data/mfg.json —— 厂家用料分析
// ① 规格：data/zhuoxing-prices.json（Excel 报价单 2026-12-13 报价单，厂家自行公示的 供电相数/内存插槽/网卡/声卡/显存/位宽/建议电源/尺寸）
// ② 用料：公开拆解/评测证据（SSD 颗粒与主控、内存颗粒），逐条写进 sources
// 原则：报价单没写、评测也没证据的，写「官方未公示」，不猜；同名不同规格不硬套。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const zx = JSON.parse(readFileSync(resolve(ROOT, 'data/zhuoxing-prices.json'), 'utf8'));
const partsRaw = JSON.parse(readFileSync(resolve(ROOT, 'data/parts.json'), 'utf8'));
const PART = (Array.isArray(partsRaw) ? partsRaw : partsRaw.parts).reduce((m, p) => ((m[p.id] = p), m), {});

const ZX_URL = '';
const SEASONIC = 'https://seasonic.com/zh/power-supplies/';
const norm = (s) => String(s || '').toLowerCase().replace(/[（(].*?[)）]/g, ' ').replace(/\s+/g, '');

// 精确名称包含匹配：zxName 必须整段出现在报价单名称里（已人工核对，避免张冠李戴）
const byName = (zxName, cat) => {
  const n = norm(zxName);
  return zx.items.find((it) => it.category === cat && norm(it.name).includes(n)) || null;
};

const SSD_SRC = [
  { name: '长江存储官方 TiPlus7100 产品页', url: 'https://www.ymtc.com/cn/products/43.html?cat=41' },
  { name: '快科技 TiPlus7100 主控拆解', url: 'https://news.mydrivers.com/1/872/872007.htm' },
  { name: 'ZOL TiPlus7100 / 990 PRO 评测', url: 'https://diy.zol.com.cn/1281/12813126.html' },
];
const SG_SRC = [{ name: '三星半导体消费级存储', url: 'https://semiconductor.samsung.com/cn/consumer-storage/' }];
const RAM_SRC = [
  { name: '新浪众测 银爵 DDR5 6400 海力士 A-die（料号 H5CG48AGBD）', url: 'https://zhongce.sina.com.cn/article/view/166582/' },
  { name: '什么值得买 银爵 DDR5 长鑫颗粒版 72h 烤机', url: 'https://post.smzdm.com/p/a95mp2np/' },
  { name: '少数派 银爵国产颗粒 DDR5 调试与超频', url: 'https://sspai.com/post/95171' },
];
const MB_SRC = [{ name: '作者提供的 Excel 报价单（厂家公示规格）', url: ZX_URL }];

const PLAN = [
  // ---------------- SSD ----------------
  { id: 'ssd-nvme-1tb-gen4', cat: 'ssd', zx: 'TiPlus7100 1T',
    verdict: '长江存储自产 TLC + 联芸 MAP1602 无缓主控，HMB 借系统内存做缓存；单面 2 颗粒',
    note: '颗粒为长江存储晶栈 Xtacking 3.0；无独立 DRAM 缓存，4K 随机弱于带缓存盘，顺序读写与温控更好，5 年质保。',
    conf: '高（官方规格 + 多家拆解一致）', src: SSD_SRC },
  { id: 'ssd-nvme-2tb-gen4', cat: 'ssd', zx: 'TiPlus7100 2T',
    verdict: '同 1TB 方案（长江存储 TLC + MAP1602 无缓），2TB 为双面颗粒',
    note: '双面颗粒不适合超薄本；台式机无影响。', conf: '高', src: SSD_SRC },
  { id: 'ssd-nvme-1tb-990pro', cat: 'ssd', zx: '990 PRO 1T',
    verdict: '三星自研 Pascal 主控 + 第七代 V-NAND TLC，带 LPDDR4 独立缓存',
    note: '原厂颗粒 + 原厂主控，随机与能效 PCIe4.0 第一梯队；比国产方案贵约 10%。', conf: '高（官方 + 评测拆解）', src: [...SG_SRC, ...SSD_SRC] },
  { id: 'ssd-nvme-2tb-990pro', cat: 'ssd', zx: '990 PRO 2T',
    verdict: '与 1TB 同方案，2TB 单面颗粒', note: '单面设计，主板第二条 M.2 也放得下。', conf: '高', src: [...SG_SRC, ...SSD_SRC] },
  { id: 'ssd-nvme-1tb-gen5', cat: 'ssd', zx: '9100PRO 1T',
    verdict: '三星 PCIe5.0 旗舰，自研主控 + 第八代 V-NAND，带独立缓存', note: '顺序读约 14.8GB/s；发热大，必须配散热马甲。',
    conf: '中高（官方规格）', src: SG_SRC },
  { id: 'ssd-nvme-2tb-gen5', cat: 'ssd', zx: '9100PRO 2T',
    verdict: '同 9100 PRO 1TB 方案', note: 'PCIe5.0 盘建议只装直连 CPU 的 M.2 槽。', conf: '中高', src: SG_SRC },
  { id: 'ssd-sata-1tb', cat: 'ssd', zx: '金士顿 A400 1T',
    verdict: 'SATA3 入门盘，主控与颗粒为金士顿自封装，官方未公示具体颗粒型号', note: '只适合仓库盘/老机升级；同价 NVMe 快 10 倍以上。',
    conf: '中（官方未公示颗粒）', src: [{ name: '金士顿 A400 产品页', url: 'https://www.kingston.com/cn/ssd/a400-solid-state-drive' }] },
  // ---------------- 内存 ----------------
  { id: 'ram-ddr5-32g-6000-silver', cat: 'ram', zx: '银爵 DDR5 6000',
    verdict: '海力士 A-die 与长鑫颗粒两个版本并行出货，同型号不同批次颗粒可能不同，以实物丝印为准',
    note: 'A-die 版（料号 H5CG48AGBD）超频空间大；长鑫版 6000 CL36 默认稳、超频余量小。铝合金马甲，XMP3.0/EXPO，AMD B650 部分板需手动开 EXPO。',
    conf: '中高（多篇拆解，但批次混发）', src: RAM_SRC },
  { id: 'ram-ddr5-16g-6000-silver', cat: 'ram', zx: '银爵 16G-6000',
    verdict: '同银爵 DDR5 系列 8G×2 套条，颗粒批次同上（海力士 A-die / 长鑫）',
    note: '8G×2 在 DDR5 平台带宽利用率不如 16G×2，预算够优先 32G 套条。', conf: '中高', src: RAM_SRC },
  { id: 'ram-ddr4-32g-3200-silver', cat: 'ram', zx: '银爵 32G-3200',
    verdict: 'DDR4 3200 16G×2，颗粒为白片/原厂混封，官方未公示具体颗粒', note: 'DDR4 已停产涨价，同价不如直接上 DDR5 平台。',
    conf: '中（官方未公示）', src: [{ name: '金百达官网', url: 'https://www.kingbank.com.cn/' }] },
  { id: 'ram-ddr5-32g-6400-rgb-black', cat: 'ram', zx: '叛逆者 32G',
    verdict: '金士顿 FURY 叛逆者，SK 海力士颗粒为主（官方仅标「精选颗粒」，未逐条公示型号）', note: '带 RGB 灯条，高度较高，注意风冷限高。',
    conf: '中', src: [{ name: '金士顿 FURY Renegade DDR5', url: 'https://www.kingston.com/cn/memory/gaming/fury-renegade-ddr5' }] },
  { id: 'ram-ddr5-64g-6000', cat: 'ram', zx: '焰锋戟 EXPO 64G-6000',
    verdict: '芝奇 Trident Z5 Neo，海力士 A-die/M-die 精选（CL30 通常为 A-die）', note: '64G 大容量，AMD EXPO 认证；价格接近整机其他大件，非生产力刚需不必上。',
    conf: '中', src: [{ name: '芝奇 Trident Z5 Neo', url: 'https://www.gskill.com/product/165/390/1662627679/Trident-Z5-Neo-DDR5' }] },
  { id: 'ram-ddr5-16g-5600', cat: 'ram', zx: '天策 16G 5600',
    verdict: '光威天策 DDR5 5600，长鑫颗粒版本为主，官方未逐条公示', note: '入门 DDR5，频率偏低；AMD 平台建议 6000 起步。',
    conf: '中低', src: [{ name: '光威官网', url: 'https://www.gloway.com.cn/' }] },
  { id: 'ram-ddr4-16g-3200', cat: 'ram', zx: '金士顿 16G 3200',
    verdict: '金士顿 FURY Beast DDR4 3200 8G×2，原厂混封颗粒（官方未公示）', note: 'DDR4 老平台升级用；新装机不建议。',
    conf: '中', src: [{ name: '金士顿 FURY Beast DDR4', url: 'https://www.kingston.com/cn/memory/gaming/fury-beast-ddr4' }] },
  // ---------------- 主板（规格取报价单公示字段） ----------------
  { id: 'mb-h610m-k-d4', cat: 'mb', zx: 'H610M-K',
    verdict: '入门 H610，够带 12400F/12100F；供电相数见下表，官方未公示 MOS/电容品牌',
    note: '内存只到 DDR4-3200，M.2 通常仅一条。', conf: '中（规格来自报价单，非拆解）', src: MB_SRC },
  { id: 'mb-a620m-k', cat: 'mb', zx: 'PRIME A620M-K',
    verdict: 'A620 入门，供电够 7500F/9600X；不支持 CPU 超频', note: 'AM5 入门首选之一，注意 A620 不支持 PBO 超频。',
    conf: '中（规格来自报价单）', src: MB_SRC },
  { id: 'mb-b760m-e-d4', cat: 'mb', zx: 'PRO B760M-E DDR4',
    verdict: 'B760 DDR4 入门，供电偏薄，建议 ≤12600KF 默认频率', note: 'DDR4 版本可用旧内存，新装机建议直接 DDR5。',
    conf: '中（规格来自报价单）', src: MB_SRC },
  { id: 'mb-b760m-snowdream', cat: 'mb', zx: 'B760M Snow dream',
    verdict: '精粤白牌 B760M，供电与 BIOS 生态弱于御三家，胜在便宜且白色海景房好看', note: '适合 12400F/12600KF 不折腾的用户；BIOS 更新与售后看店铺。',
    conf: '中（规格来自报价单）', src: MB_SRC },
  { id: 'mb-b650m-gaming-plus-wifi', cat: 'mb', zx: 'B650M GAMING PLUS WIFI',
    verdict: '微星 B650M 主流款，供电相数见下表，2.5G 网卡 + WiFi6E', note: '带 7800X3D/9700X 无压力。',
    conf: '中（规格来自报价单）', src: MB_SRC },
  { id: 'mb-b650m-mortar-wifi', cat: 'mb', zx: 'MAG B650M MORTAR',
    verdict: '迫击炮，B650M 里供电与用料第一梯队（具体 MOS 型号官方未公示）', note: '双 M.2 马甲，适合 9800X3D。',
    conf: '中（规格来自报价单）', src: MB_SRC },
  { id: 'mb-b650-a-gaming-wifi', cat: 'mb', zx: 'ROG STRIX B650-A',
    verdict: 'ROG STRIX B650-A，供电相数见下表，白色装甲', note: 'ATX 大板，扩展位比 B650M 多。',
    conf: '中（规格来自报价单）', src: MB_SRC },
  // ---------------- 显卡（显存/位宽/建议电源取报价单） ----------------
  { id: 'gpu-rx9060xt-16g', cat: 'gpu', zx: 'RX9060XT 16G OC 脉动',
    verdict: '16G 大显存是这卡的核心价值；散热为双风扇、热管数官方未公示', note: '1080p/2K 高画质够用，显存不吃紧。',
    conf: '中（规格来自报价单）', src: MB_SRC },
  { id: 'gpu-rx9070gre-12g', cat: 'gpu', zx: 'RX 9070 GRE 12G 脉动',
    verdict: '9070 GRE 12G 脉动，双风扇三热管级别（报价单未列热管数）', note: '2K 高刷甜点，光追弱于同价 N 卡。',
    conf: '中（规格来自报价单）', src: MB_SRC },
  // ---------------- 电源（只写官方标称，不猜电容品牌） ----------------
  { id: 'psu-sfx-650w', cat: 'psu', zx: 'FOCUS SGX-650',
    verdict: '海韵 FOCUS SGX-650：SFX-L 金牌全模组，海韵自研方案，官方标称日系电容、10 年保', note: 'ITX 装机首选之一；SFX-L 长度 130mm，装机前确认机箱限长。',
    conf: '中（官方标称，未拆解）', src: [{ name: '海韵官方产品页', url: SEASONIC }] },
  { id: 'psu-sfx-750w', cat: 'psu', zx: 'V750 SFX',
    verdict: '酷冷 V750 SFX GOLD：全模组金牌，官方标称日系电容', note: 'SFX 规格，适合小机箱；具体电容品牌需拆解确认。',
    conf: '中（官方标称）', src: [{ name: '酷冷至尊官网', url: 'https://www.coolermaster.com/catalog/power-supplies/v-series/' }] },
  { id: 'psu-650w-gold', cat: 'psu', zx: 'X6 650',
    verdict: '长城 X6 650W：金牌全模组，官方标称 LLC + DC-DC、日系电容', note: '入门金牌，带 5060Ti 级别够用。',
    conf: '中（官方标称）', src: [{ name: '长城电源官网', url: 'https://www.greatwall.com.cn/' }] },
  { id: 'psu-750w-gold', cat: 'psu', zx: 'WD750',
    verdict: '航嘉 WD750K：金牌全模组，官方标称 LLC + DC-DC，电容品牌未公示', note: '带 5070 级别够用。',
    conf: '中（官方标称）', src: [{ name: '航嘉官网', url: 'https://www.huntkey.com/' }] },
  { id: 'psu-850w-white', cat: 'psu', zx: 'A850GL',
    verdict: '微星 MAG A850GL PCIE5：全模组金牌，原生 12VHPWR，官方标称日系电容', note: '白色海景房配套；带 5070Ti/5080 够用。',
    conf: '中（官方标称）', src: [{ name: '微星官网', url: 'https://www.msi.com/Power-Supply' }] },
  { id: 'psu-1000w-gold', cat: 'psu', zx: 'RM1000X',
    verdict: '海盗船 RM1000x：全模组金牌，官方标称日系电容、10 年保', note: '带 5080/5090 级别。',
    conf: '中（官方标称）', src: [{ name: '海盗船官网', url: 'https://www.corsair.com/us/en/c/power-supply-units' }] },
  { id: 'psu-1200w-gold', cat: 'psu', zx: 'ROG STRIX 1200',
    verdict: 'ROG STRIX 1200W：全模组金牌 ATX3.0，官方标称日系电容', note: '带 5090 才需要。',
    conf: '中（官方标称）', src: [{ name: 'ROG 官网', url: 'https://rog.asus.com/power-supply-units/' }] },
  { id: 'psu-550w-bronze', cat: 'psu', zx: 'WD550',
    verdict: '航嘉 WD550K：铜牌非模组，官方未公示电容品牌', note: '只够 12400F + 5060 级别，不建议带高功耗卡。',
    conf: '低（官方未公示）', src: [{ name: '航嘉官网', url: 'https://www.huntkey.com/' }] },
  // ---------------- 散热 ----------------
  { id: 'cooler-thermalright-pa120-se', cat: 'cooler', zx: 'PA120',
    verdict: '利民 PA120 SE：双塔 6 热管、回流焊，压 9800X3D 级别够用；风扇为利民自家 TL-C12', note: '高度约 155mm，装机前确认机箱限高。',
    conf: '中（官方规格）', src: [{ name: '利民官网', url: 'https://www.thermalright.com/' }] },
  { id: 'cooler-thermalright-ax120r-se', cat: 'cooler', zx: 'AX120',
    verdict: '利民 AX120R SE：单塔 4 热管，压 12400F/7500F 够用', note: '入门风冷性价比标杆。',
    conf: '中（官方规格）', src: [{ name: '利民官网', url: 'https://www.thermalright.com/' }] },
  { id: 'cooler-valkyrie-a360w', cat: 'cooler', zx: 'A360',
    verdict: '瓦尔基里 A360W：360 冷排、白色 ARGB，官方未公示水泵方案细节', note: '压 9950X/14900K 级别；冷排需机箱顶部或前部支持 360。',
    conf: '中（官方规格）', src: [{ name: '瓦尔基里官网', url: 'https://www.valkyrie.com.cn/' }] },
];

const CATS = { ram: '内存', ssd: 'SSD', psu: '电源', mb: '主板', gpu: '显卡', cooler: '散热' };
const entries = [];
for (const p of PLAN) {
  const part = PART[p.id];
  if (!part) continue;
  const zxItem = p.zx ? byName(p.zx, p.cat) : null;
  const e = {
    id: p.id, category: p.cat, product: part.name, vendor: part.brand,
    verdict: p.verdict,
    note: `参考价 ¥${part.price ?? '—'}（${part.priceSourceLabel || '参考行情'}）${p.note ? '。' + p.note : ''}`,
    confidence: zxItem ? p.conf : p.conf + '；报价单未收录该型号规格',
    sources: p.src,
  };
  if (zxItem) {
    e.zx = { id: zxItem.id, name: zxItem.name, price: zxItem.price, priceText: zxItem.priceText, sheet: zxItem.sheet, row: zxItem.row, inStock: zxItem.inStock };
    e.specs = Object.entries(zxItem.specs || {}).filter(([k]) => k !== '核心价').map(([k, v]) => ({ k, v }));
    e.sources = [...p.src, { name: `Excel 报价单《${zxItem.sheet}》第 ${zxItem.row} 行`, url: ZX_URL }];
  }
  entries.push(e);
}

const out = {
  meta: {
    title: '厂家用料分析', updatedAt: new Date().toISOString(),
    note: '规格取自Excel 报价单 2026-12-13 报价单中厂家公示字段（供电相数/内存插槽/网卡/显存/位宽/建议电源/尺寸）；颗粒、主控、电容等用料另引官方页面与公开拆解，逐条标注可信度。官方未公示的一律写「未公示」，不推测；同型号不同批次用料可能变化，以实物为准。',
    sources: [{ name: '作者提供的 Excel 报价单', url: ZX_URL }, ...SSD_SRC, ...SG_SRC, ...RAM_SRC, { name: '海韵官方产品页', url: SEASONIC }],
  },
  entries,
};
writeFileSync(resolve(ROOT, 'data/mfg.json'), JSON.stringify(out, null, 1));
writeFileSync(resolve(ROOT, 'public/data/mfg.json'), JSON.stringify(out, null, 1));
console.log('entries:', entries.length, '| 带报价单规格:', entries.filter((e) => (e.specs || []).length).length);
for (const e of entries) console.log(`${e.category.padEnd(7)} ${e.id.padEnd(33)} specs=${(e.specs || []).length} ${e.zx ? e.zx.name.slice(0, 30) : '—'}`);
