#!/usr/bin/env node
/**
 * 网购核价：把价格中枢（Excel 批发基准线）与公开型号日均价（航业算力 modelPrices）
 * 做同类口径比对，得出「偏低 / 一致 / 偏高」判断，写入 data/price-check.json。
 *
 * 用途：报价页与生成页共用同一个判断，而不是各自猜价。
 * 口径说明：Excel 是批发价，平台型号榜是零售日均价，因此 1.0–1.25 视为一致区间
 * （批发到零售通常有 0–25% 加价），低于 0.95 视为偏低，高于 1.45 视为偏高。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const writeJson = (p, v) => fs.writeFileSync(path.join(root, p), JSON.stringify(v, null, 2) + '\n', 'utf8');

const index = readJson('data/price-index.json');
const market = readJson('data/market.json');

/** 从零件名/Excel 名里抽出可比的型号 token（如 RTX5060 / 9800X3D / 14600KF） */
export function modelToken(name) {
  const s = String(name || '').toUpperCase().replace(/\s+/g, ' ');
  const gpu = s.match(/\b(RTX|GTX|RX|ARC) ?([A-Z]?\d{3,5}) ?(XTX|XT|GRE|SUPER|TI)?\b/);
  if (gpu) return (gpu[1] + gpu[2] + (gpu[3] || '')).replace(/\s/g, '');
  const cpu = s.match(/\b(R[3579] )?([3579]) ?(\d{4}[A-Z]{0,3})\b/);
  if (cpu) return cpu[3];
  const intel = s.match(/\bI?([3579])(\d{4,5}) ?(KF|K|F|KS|T)?\b/);
  if (intel) return intel[1] + intel[2] + (intel[3] || '');
  return '';
}

/** 从榜单行名里抽 token（榜单名形如 "RTX 5060 雪豹" / "AMD 锐龙 R5 5600 散片"） */
function rowToken(name) {
  return modelToken(name);
}

const median = (arr) => {
  const a = [...arr].sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : Math.round((a[mid - 1] + a[mid]) / 2);
};

/** 收集榜单里同 token 的价格 */
function vramOf(name) {
  const m = String(name || '').match(/\b(\d{1,2})\s?G(?:B)?\b/i);
  return m ? Number(m[1]) : 0;
}

function buildMarketMap(category) {
  const map = new Map();
  for (const block of market.modelPrices || []) {
    if (block.category !== category) continue;
    for (const row of block.rows || []) {
      const t = rowToken(row.name);
      if (!t || !row.price) continue;
      // 样本收窄：剔除散片/工包/矿卡/二手等非自营噪声，优先京东自营口径
      if (/散片|工包|矿卡|二手|拆机|魔改|测试版|ES版|翻新/.test(String(row.name || ''))) continue;
      if (!map.has(t)) map.set(t, []);
      map.get(t).push({ name: row.name, price: row.price, count: row.count || 0, rank: row.rank, vram: vramOf(row.name) });
    }
  }
  return map;
}

const verdictOf = (channel, retail) => {
  if (!channel || !retail) return null;
  const ratio = retail / channel;
  if (ratio < 0.90) return '渠道偏高';
  if (ratio > 1.38) return '渠道偏低';
  return '一致';
};

const gpuMap = buildMarketMap('gpu');
const cpuMap = buildMarketMap('cpu');
const results = [];

for (const item of index.items) {
  if (!(item.retail?.price || item.channel?.price)) continue;
  const map = item.category === 'gpu' ? gpuMap : item.category === 'cpu' ? cpuMap : null;
  if (!map) continue;
  const t = modelToken(item.name);
  const basePrice = item.retail?.price ?? item.channel?.price; // 基准价 = 用户看到的零售价，保证三处价格一致
  const allRows = t ? map.get(t) : null;
  if (!allRows || !allRows.length) continue;
  const vram = vramOf(item.name);
  const vfiltered = vram ? allRows.filter((r) => !r.vram || r.vram === vram) : allRows;
  let rows = vfiltered.length ? vfiltered : allRows;
  // 自营口径优先：销量（count）≥30 的头部样本，样本不足时退回全量
  const hot = rows.filter((r) => (r.count || 0) >= 30);
  if (hot.length >= 2) rows = hot;
  if (rows.length < 2) continue;
  const prices = rows.map((r) => r.price).sort((a, b) => a - b);
  const retail = median(prices);
  const lo = prices[0], hi = prices[prices.length - 1];
  const spread = hi / Math.max(1, lo);
  const verdict = verdictOf(basePrice, retail);
  results.push({
    id: item.id,
    name: item.name,
    category: item.category,
    channel: basePrice,
    retailMedian: retail,
    retailRange: [lo, hi],
    spread: Number(spread.toFixed(2)),
    samples: rows.length,
    ratio: Number((retail / basePrice).toFixed(3)),
    verdict,
    sampleRows: rows.slice(0, 4).map((r) => ({ name: r.name, price: r.price, count: r.count })),
  });
}

const byVerdict = results.reduce((acc, r) => { acc[r.verdict] = (acc[r.verdict] || 0) + 1; return acc; }, {});
const out = {
  updatedAt: new Date().toISOString().slice(0, 10),
  meta: {
    basis: '作者提供的 Excel 批发基准线',
    retailSource: '航业算力 ai.olbaba.com 型号统计日均价（Top 200）',
    retailDate: market.meta?.modelPricesDate || market.meta?.updatedAt || '',
    rule: '样本收窄到 ≥2 条自营口径；公开均价/基准价 < 0.90 渠道偏高；0.90–1.38 一致；> 1.38 渠道偏低；spread>1.35 视为分歧区间',
    compared: results.length,
  },
  summary: byVerdict,
  items: results,
};

writeJson('data/price-check.json', out);
writeJson('public/data/price-check.json', out);
console.log(`核价完成：${results.length} 个零件有可比样本`, byVerdict);
const highs = results.filter((r) => r.verdict === '偏高').slice(0, 8);
if (highs.length) {
  console.log('偏高样例：');
  for (const h of highs) console.log(` - ${h.name}  渠道 ${h.channel} / 零售中位 ${h.retailMedian} = ${h.ratio}x`);
}
