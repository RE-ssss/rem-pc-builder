#!/usr/bin/env node
/**
 * Excel 报价单报价表 → data/zhuoxing-prices.json（v3）
 * 输入 work/_zx_cells.json：[row, col, text, color]
 * 规则：价格列 → 左侧最近名称列；表头标签 → 规格列；纵向表（型号在行/价格在下）单独处理。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = process.argv[2] || path.join(ROOT, '..', '_zx_cells.json');
const OUT = path.join(ROOT, 'data', 'zhuoxing-prices.json');
const DEBUG = process.env.DEBUG_SHEET || '';

const PRICE_RE = /^(?:特价)?\s*[:：]?\s*[¥￥]?\s*(\d{2,6}(?:\.\d+)?)\s*元?$/;
const IN_STOCK = new Set(['FFFF0000', 'FFC00000']);
const SPEC_LABEL = /供电|内存插槽|芯片组|显存|位宽|尺寸|接口|频率|建议电源|颗粒|容量|核心|线程|针脚|插槽|PCIe|无线|网卡|声卡/;
const BAD_NAME = /^(批发价|官方零售价|零售价|单价|价格|型号|图片|详细参数|产品图片|商品全名.*|核心价|机箱型号|主板兼容|系列|芯片组|物料号|.*价[:：]?$)/;
const hasCJK = (s) => /[\u4e00-\u9fa5]/.test(s);
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const priceValue = (t) => {
  const m = clean(t).match(PRICE_RE);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 20 && n <= 200000 ? n : null;
};
const isText = (t) => {
  const s = clean(t);
  if (!s) return false;
  if (/^[\d\s.,:：¥￥\/-]+$/.test(s)) return false;
  return hasCJK(s) || /[A-Za-z]{2,}/.test(s);
};
const numIn = (s) => [...String(s).matchAll(/\d{2,6}/g)].map((m) => Number(m[0])).filter((n) => n >= 20 && n <= 200000);

const raw = JSON.parse(fs.readFileSync(SRC, 'utf8'));

function gridOf(cells) {
  const g = new Map();
  let maxR = 0, maxC = 0;
  for (const [r, c, t, color] of cells) {
    const text = String(t ?? '').replace(/\r/g, '').trim();
    if (!text) continue;
    g.set(`${r},${c}`, { r, c, text, color: color || null });
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  }
  return { g, maxR, maxC };
}

function parseTransposed(g, maxR, maxC) {
  const out = [];
  let nameRow = 0, nameCol = 0;
  outer: for (let r = 1; r <= Math.min(20, maxR); r++) {
    for (let c = 1; c <= maxC; c++) {
      const t = clean(g.get(`${r},${c}`)?.text).replace(/\s+/g, '');
      if (/^(机箱型号|产品型号|型号|键鼠型号|散热器型号|显示器型号|商品名称|产品名称)$/.test(t)) { nameRow = r; nameCol = c; break outer; }
    }
  }
  if (!nameRow) return out;
  let priceRow = 0;
  for (let r = nameRow + 1; r <= maxR; r++) {
    if (/^(价格|单价|批发价|零售价|核心价)/.test(clean(g.get(`${r},${nameCol}`)?.text).replace(/\s+/g, ''))) { priceRow = r; break; }
  }
  if (!priceRow) return out;
  for (let c = nameCol + 1; c <= maxC; c++) {
    const nm = clean(g.get(`${nameRow},${c}`)?.text);
    if (!nm || nm.length < 2) continue;
    const pc = g.get(`${priceRow},${c}`);
    if (!pc) continue;
    const nums = numIn(pc.text);
    if (!nums.length) continue;
    out.push({
      name: nm, price: Math.min(...nums), priceText: clean(pc.text), priceLabel: '表内批发价',
      altPrices: [], inStock: false, row: nameRow, col: c, specs: {}, section: '',
    });
  }
  return out;
}

function parseHorizontal(g, maxR, maxC) {
  const texts = [], prices = [];
  for (let c = 1; c <= maxC; c++) {
    let p = 0, t = 0, cjk = 0;
    for (let r = 1; r <= maxR; r++) {
      const cell = g.get(`${r},${c}`);
      if (!cell) continue;
      if (priceValue(cell.text) !== null) p++;
      else if (isText(cell.text) && cell.text.length >= 4) { t++; if (hasCJK(cell.text)) cjk++; }
    }
    texts[c] = t; prices[c] = p;
  }
  const isPriceCol = (c) => prices[c] >= 3;
  const isNameCol = (c) => texts[c] >= 3 && !isPriceCol(c);

  // 表头标签（优先取靠下/更靠右的说明行）
  const label = {};
  for (let r = 1; r <= Math.min(6, maxR); r++) {
    for (let c = 1; c <= maxC; c++) {
      const t = clean(g.get(`${r},${c}`)?.text);
      if (t && t.length <= 14 && hasCJK(t) && !PRICE_RE.test(t)) label[c] = t.replace(/\s+/g, '');
    }
  }

  // 价格列 → 左侧最近名称列（4 列内）
  const blockOf = {};
  for (let c = 1; c <= maxC; c++) {
    if (!isPriceCol(c)) continue;
    for (let k = c - 1; k >= Math.max(1, c - 4); k--) {
      if (isNameCol(k)) { blockOf[c] = k; break; }
    }
  }
  const blocks = new Map();
  for (const [pc, nc] of Object.entries(blockOf)) {
    if (!blocks.has(nc)) blocks.set(nc, []);
    blocks.get(nc).push(Number(pc));
  }

  // 起始行：表头行之后
  let startRow = 1;
  for (let r = 1; r <= Math.min(15, maxR); r++) {
    let hit = false;
    for (const nc of blocks.keys()) {
      if (/商品全名|型号|名称|商品名称|品牌\+型号/.test(clean(g.get(`${r},${nc}`)?.text))) { hit = true; break; }
    }
    if (hit) { startRow = r + 1; break; }
  }

  const items = [];
  let section = '';
  for (let r = startRow; r <= maxR; r++) {
    const rowCells = [];
    for (let c = 1; c <= maxC; c++) { const cell = g.get(`${r},${c}`); if (cell) rowCells.push(cell); }
    if (!rowCells.length) continue;
    if (rowCells.length === 1 && isText(rowCells[0].text)) {
      const t = clean(rowCells[0].text);
      if (t.length >= 2 && t.length <= 60 && !/^https?:|总代理|声明/.test(t)) section = t;
      continue;
    }
    for (const [nc, pcs] of blocks) {
      const nameCell = g.get(`${r},${nc}`);
      if (!nameCell) continue;
      const name = clean(nameCell.text);
      if (name.length < 3 || BAD_NAME.test(name)) continue;
      if (/^https?:|关注|详情|联系方式|总代理|声明|备注[:：]/.test(name)) continue;
      const got = [];
      for (const pc of pcs.sort((a, b) => a - b)) {
        const cell = g.get(`${r},${pc}`);
        if (!cell) continue;
        const v = priceValue(cell.text);
        if (v === null) continue;
        const lb = label[pc] && hasCJK(label[pc]) && !/价/.test(label[pc]) ? label[pc] : (label[pc] || '');
        got.push({ v, label: lb, raw: cell.text, color: cell.color });
      }
      if (!got.length) continue;
      const specs = {};
      for (let c = nc + 1; c <= maxC; c++) {
        const cell = g.get(`${r},${c}`);
        if (!cell) continue;
        const lb = label[c];
        if (!lb || !SPEC_LABEL.test(lb)) continue;
        if (priceValue(cell.text) !== null) continue;
        const v = clean(cell.text);
        if (v.length && v.length <= 40 && !specs[lb]) specs[lb] = v;
      }
      const stock = got.some((p) => p.color && IN_STOCK.has(p.color)) || (nameCell.color && IN_STOCK.has(nameCell.color));
      items.push({
        name, price: got[0].v, priceText: clean(got[0].raw),
        priceLabel: got[0].label, altPrices: got.slice(1).map((x) => ({ label: x.label, price: x.v })),
        inStock: !!stock, row: r, col: nc, specs, section,
      });
    }
  }
  return items;
}

function classify(sheet, name) {
  const s = sheet.trim();
  if (/CPU/.test(s)) return 'cpu';
  if (/显卡/.test(s)) return 'gpu';
  if (/主板/.test(s)) return 'mb';
  if (/显示器|一体机/.test(s)) return 'monitor';
  if (/键鼠/.test(s)) return /鼠标/.test(name) ? 'mouse' : 'kb';
  if (/散热/.test(s)) return 'cooler';
  if (/机箱电源/.test(s)) {
    if (/电源/.test(name)) return 'psu';
    if (/风扇|散热/.test(name)) return 'cooler';
    return 'case';
  }
  if (/电源/.test(s)) return 'psu';
  if (/内存|固态|硬盘|U盘/.test(s)) {
    if (/SSD|固态/.test(name)) return /移动/.test(name) ? 'hdd' : 'ssd';
    if (/移动硬盘/.test(name)) return 'hdd';
    if (/U盘|TF卡|存储卡/.test(name)) return 'flash';
    if (/内存|条/.test(name)) return 'ram';
    return 'other';
  }
  if (/整机/.test(s)) return 'build';
  return 'other';
}
const CATEGORY_LABELS = {
  cpu: 'CPU 处理器', gpu: '显卡', mb: '主板', ram: '内存', ssd: '固态硬盘', hdd: '移动存储',
  flash: 'U盘/存储卡', psu: '电源', case: '机箱', cooler: '散热', monitor: '显示器',
  kb: '键盘', mouse: '鼠标', build: '整机方案', other: '其他',
};
const BRANDS = ['威刚', '金士顿', '金百达', '光威', '芝奇', '三星', '致态', '铠侠', '西数', '西部数据',
  '华硕', '技嘉', '微星', '七彩虹', '影驰', '索泰', '铭瑄', '耕升', '蓝宝石', '迪兰', '昂达', '精粤',
  '爱国者', '骨伽', '游戏风暴', '天极风', '蝰蛇', '创维', '飞利浦', 'AOC', 'HKC', '九州风神', '利民',
  '长城', '航嘉', '鑫谷', '先马', '安钛克', '海韵', '振华', '乔思伯', '迎广', '追风者', '海盗船',
  '英睿达', '海力士', '宏碁', '雷克沙', '浦科特', '创见', '台电', '朗科', '闪迪', '东芝', 'ROG',
  '华擎', '映泰', '梅捷', '丽台', '蓝戟', '瀚铠'];
const brandOf = (name) => BRANDS.find((b) => name.includes(b)) || (/^XPG/i.test(name) ? 'XPG' : '');

const all = [];
const seen = new Set();
for (const [sheet, cells] of Object.entries(raw)) {
  if (/联系我们/.test(sheet)) continue;
  const { g, maxR, maxC } = gridOf(cells);
  let items = parseHorizontal(g, maxR, maxC);
  const trans = parseTransposed(g, maxR, maxC);
  if (trans.length) items = items.concat(trans);
  if (DEBUG && sheet.trim().includes(DEBUG)) console.error(sheet, 'parsed', items.length);
  for (const it of items) {
    const category = classify(sheet, it.name);
    const key = `${category}|${it.name.replace(/\s+/g, '')}|${it.price}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push({
      id: `zx-${all.length + 1}`,
      sheet: sheet.trim(), section: it.section || '',
      row: it.row, col: it.col,
      name: it.name, category, categoryLabel: CATEGORY_LABELS[category],
      brand: brandOf(it.name),
      price: it.price, priceText: it.priceText, priceLabel: it.priceLabel,
      altPrices: it.altPrices || [],
      specs: it.specs && Object.keys(it.specs).length ? it.specs : undefined,
      inStock: it.inStock,
    });
  }
}

const counts = {};
for (const it of all) counts[it.category] = (counts[it.category] || 0) + 1;
const out = {
  meta: {
    title: '昆明Excel 报价单电脑批发平台综合报价',
    date: '2026-12-13', priceDate: '2026-12-13',
    generatedAt: new Date().toISOString(),
    file: '2026-12-13昆明Excel 报价单电脑批发平台综合报价.xlsx',
    source: '昆明Excel 报价单电脑批发平台 2026-12-13 综合报价表（用户提供 Excel）',
    note: '数字为该渠道 2026-12-13 报价单原文；「特价」为表内标注，红色字体=当日有现货。渠道批发价≠零售价，不同地区/时间会有差异。',
    currency: 'CNY', unit: '元', itemCount: all.length, counts,
  },
  items: all,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out), 'utf8');
fs.mkdirSync(path.join(ROOT, 'public', 'data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'public', 'data', 'zhuoxing-prices.json'), JSON.stringify(out), 'utf8');
console.log('items', all.length, JSON.stringify(counts), 'bytes', fs.statSync(OUT).size);
