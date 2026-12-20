// 2026-12-19 用户口述实价入库（source=用户实价），并补齐 2000-8000 档所需的入门/二手 SKU。
// 幂等：按 id / 名称匹配更新；新增项不存在才插入；同时同步 public/data/parts.json。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const P = path.join(ROOT, 'data/parts.json');
const doc = JSON.parse(fs.readFileSync(P, 'utf8'));
const parts = doc.parts;
const byId = new Map(parts.map((p) => [p.id, p]));
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

const DATE = '2026-12-19';
const SOURCE = '用户实价 2026-12-19';

function setPrice(p, price, extra = {}) {
  p.price = price;
  p.seedPrice = price;
  p.priceBasis = 'user-quote';
  p.priceSource = SOURCE;
  p.priceSourceLabel = SOURCE;
  p.priceDate = DATE;
  Object.assign(p, extra);
}

// 1) 价格更新（名称包含匹配，按顺序命中第一条）
const updates = [
  ['AMD 锐龙 5 5600', 560],
  ['i5-12600KF', 1050],
  ['i5-14600KF', 1120],
  ['锐龙 7 9800X3D', 2300],
  ['锐龙 5 9600X', 1025],
  ['锐龙 7 9700X', 1350],
  ['RTX 5060 Ti VENTUS 2X 8G', 3800],
  ['RTX 5060 Ti Ultra W OC 16G', 6398],
  ['RX 9070 GRE 12G', 4000],
  ['RTX 5070 VENTUS 3X OC 12G', 6800],
  ['RTX 5070 Ti VENTUS 3X 16G', 10000],
  ['战斧 RTX 5060 8G', 3300],
  ['iGame RTX 5060 Ultra W OC 8G', 3300],
  ['RX 9060 XT 16GB', 4999],
  ['RX 9060 XT 8G', 3199],
  ['银爵 32GB(16G×2) DDR4 3200', 1050],
  ['银爵 32GB(16G×2) DDR5 6000', 3000],
  ['银爵 16GB(8G×2) DDR5 6000', 1500],
  ['TiPlus7100 1TB', 750],
  ['TiPlus7100 2TB', 1300],
  ['X6 650W 金牌', 300],
  ['WD750K 750W', 399],
];
for (const [needle, price] of updates) {
  const p = parts.find((x) => String(x.name) === needle) || parts.find((x) => String(x.name).includes(needle));
  if (p) setPrice(p, price);
  else console.warn('未命中价格更新:', needle);
}

// 2) 新增 SKU（克隆同类别模板，覆盖关键字段）
function cloneTpl(category, tplNeedle) {
  const t = parts.find((x) => x.category === category && String(x.name).includes(tplNeedle));
  if (!t) throw new Error('模板缺失 ' + category + ' ' + tplNeedle);
  return JSON.parse(JSON.stringify(t));
}

function addPart(p) {
  if (byId.has(p.id)) return;
  parts.push(p);
  byId.set(p.id, p);
}

const cpuTpl = () => cloneTpl('cpu', '锐龙 5 5600');
{
  const p = cpuTpl();
  p.id = 'amd-r5-5600x'; p.name = 'AMD 锐龙 5 5600X'; p.price = 620;
  p.spec = { ...p.spec, gamePerf: 72, multiPerf: 66 };
  p.notes = 'AM4 高频版，散片价差小，预算够就换。';
  setPrice(p, 620); addPart(p);
}
{
  const p = cpuTpl();
  p.id = 'amd-r5-5700x'; p.name = 'AMD 锐龙 7 5700X'; p.price = 780;
  p.spec = { ...p.spec, cores: 8, threads: 16, gamePerf: 76, multiPerf: 74, tdp: 65 };
  p.notes = '8 核 16 线程，D4 平台的性价比之选。';
  setPrice(p, 780); addPart(p);
}

const gpuTpl = () => cloneTpl('gpu', '战斧 RTX 5060 8G');
const gpuSeeds = [
  { id: 'gpu-750ti', name: 'GTX 750Ti 2G（二手）', price: 280, perf: 20, tdp: 75, len: 180, vram: 2 },
  { id: 'gpu-1060-3g', name: 'GTX 1060 3G（二手）', price: 450, perf: 30, tdp: 120, len: 250, vram: 3 },
  { id: 'gpu-rx580-8g', name: 'RX 580 8G（二手）', price: 650, perf: 34, tdp: 185, len: 280, vram: 8 },
  { id: 'gpu-1660s', name: 'GTX 1660S 6G（二手）', price: 750, perf: 40, tdp: 125, len: 240, vram: 6 },
  { id: 'gpu-2060', name: 'RTX 2060 6G（二手）', price: 1100, perf: 46, tdp: 160, len: 250, vram: 6 },
  { id: 'gpu-3060-8g', name: 'RTX 3060 8G（二手）', price: 1500, perf: 52, tdp: 170, len: 280, vram: 8 },
  { id: 'gpu-3060-12g', name: 'RTX 3060 12G（二手）', price: 1900, perf: 54, tdp: 170, len: 280, vram: 12 },
  { id: 'gpu-3060ti', name: 'RTX 3060Ti 8G（二手）', price: 1890, perf: 60, tdp: 200, len: 280, vram: 8 },
  { id: 'gpu-3070', name: 'RTX 3070 8G（二手）', price: 1750, perf: 62, tdp: 220, len: 300, vram: 8 },
  { id: 'gpu-3070ti', name: 'RTX 3070Ti 8G（二手）', price: 2250, perf: 68, tdp: 290, len: 300, vram: 8 },
  { id: 'gpu-4060', name: 'RTX 4060 8G（二手）', price: 2300, perf: 60, tdp: 115, len: 240, vram: 8 },
  { id: 'gpu-4060ti', name: 'RTX 4060Ti 8G（二手）', price: 3000, perf: 72, tdp: 160, len: 250, vram: 8 },
  { id: 'gpu-5050', name: 'RTX 5050 8G', price: 3000, perf: 62, tdp: 130, len: 240, vram: 8 },
];
for (const g of gpuSeeds) {
  if (byId.has(g.id)) continue;
  const p = gpuTpl();
  p.id = g.id; p.name = g.name; p.brand = g.name.split(' ')[0]; p.color = 'black'; p.rgb = false;
  p.spec = { ...p.spec, tdp: g.tdp, lengthMm: g.len, vram: g.vram, gamePerf: g.perf };
  p.notes = g.id.includes('二手') ? '二手行情价，成色/保修按平台确认。' : '新卡，按公开价。';
  p.tags = ['二手', '性价比'];
  setPrice(p, g.price);
  addPart(p);
}

// 内存 / 固态 / 电源 / 机箱 / 散热 的入门款
{
  const p = cloneTpl('ram', '16GB(8G×2) DDR4 3200');
  p.id = 'ram-ddr4-16-3200-budget'; p.name = 'DDR4 16G(8G×2) 3200 入门条'; p.price = 400;
  p.spec = { ...p.spec, sticks: 2, capacity: 16, memoryType: 'DDR4' };
  setPrice(p, 400); addPart(p);
}
{
  const p = cloneTpl('ram', '银爵 32GB(16G×2) DDR4 3200');
  p.id = 'ram-ddr4-32-3200-budget'; p.name = 'DDR4 32G(16G×2) 3200 入门条'; p.price = 1050;
  p.spec = { ...p.spec, sticks: 2, capacity: 32, memoryType: 'DDR4' };
  setPrice(p, 1050); addPart(p);
}
{
  const p = cloneTpl('ssd', 'TiPlus5000 512GB');
  p.id = 'ssd-512-budget'; p.name = '512G NVMe TLC 入门'; p.price = 350;
  p.spec = { ...p.spec, capacity: 512 };
  setPrice(p, 350); addPart(p);
}
{
  const p = cloneTpl('ssd', 'TiPlus5000 512GB');
  p.id = 'ssd-512-used'; p.name = '512G NVMe（二手）'; p.price = 300;
  p.spec = { ...p.spec, capacity: 512 };
  p.tags = ['二手']; setPrice(p, 300); addPart(p);
}
{
  const p = cloneTpl('psu', 'WD550K 550W');
  p.id = 'psu-500-basic'; p.name = '500W 普通电源'; p.price = 120;
  p.spec = { ...p.spec, wattage: 500 };
  setPrice(p, 120); addPart(p);
}
{
  const p = cloneTpl('psu', 'WD550K 550W');
  p.id = 'psu-500-bronze'; p.name = '500W 铜牌电源'; p.price = 200;
  p.spec = { ...p.spec, wattage: 500 };
  setPrice(p, 200); addPart(p);
}
{
  const p = cloneTpl('case', '平头哥');
  p.id = 'case-100'; p.name = '百元机箱'; p.price = 120;
  setPrice(p, 120); addPart(p);
}
{
  const p = cloneTpl('case', '暴风雪');
  p.id = 'case-sea-250'; p.name = '海景房机箱（黑白可选）'; p.price = 250;
  setPrice(p, 250); addPart(p);
}

{
  const p = cloneTpl('mb', 'B550M PRO-VDH');
  p.id = 'mb-a520m-budget'; p.name = 'A520M 入门主板'; p.price = 350;
  p.spec = { ...p.spec, formFactor: 'mATX', socket: 'AM4', memoryType: 'DDR4' };
  setPrice(p, 350); addPart(p);
}
{
  const p = cloneTpl('mb', 'B550M PRO-VDH');
  p.id = 'mb-b450m-budget'; p.name = 'B450M 入门主板'; p.price = 320;
  p.spec = { ...p.spec, formFactor: 'mATX', socket: 'AM4', memoryType: 'DDR4' };
  setPrice(p, 320); addPart(p);
}

// 3) 写回
doc.meta = { ...(doc.meta || {}), priceUpdatedAt: DATE, priceUpdateNote: '用户口述实价入库（2026-12-19）' };
fs.writeFileSync(P, JSON.stringify(doc, null, 1));
fs.copyFileSync(P, path.join(ROOT, 'public/data/parts.json'));
console.log('parts:', parts.length, '| updated/added ok');



