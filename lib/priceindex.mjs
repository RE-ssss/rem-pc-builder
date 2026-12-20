// 价格中枢：全软件唯一价格来源。
// data/price-index.json 由 scripts/build-price-index.mjs 生成：
//   channel = 作者提供的 作者报价单 表格（某地区批发报价，2026-12-13）
//   retail  = 网络/渠道参考价（parts.json 或用户自填）
//   band    = 由 channel 推算的「可信零售区间」，只用来判断某个价格是否可信，不直接定价。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_FILE = path.join(ROOT, 'data', 'price-index.json');
const USER_FILE = path.join(ROOT, 'data', 'user-prices.json');

let cache = null;

function readJson(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function loadPriceIndex({ fresh = false } = {}) {
  if (cache && !fresh) return cache;
  const data = readJson(INDEX_FILE, { meta: {}, items: [] });
  const user = readJson(USER_FILE, {});
  const byId = new Map();
  const items = (data.items || []).map((it) => {
    const u = user[it.id];
    if (u && Number(u.price) > 0) {
      return {
        ...it,
        retail: { ...(it.retail || {}), price: Number(u.price), basis: 'user', source: u.note || '用户自填价', updatedAt: u.updatedAt },
        status: 'user',
        note: '用户自填价',
        userPrice: Number(u.price),
      };
    }
    return it;
  });
  for (const it of items) byId.set(it.id, it);
  cache = { meta: data.meta || {}, items, byId, user };
  return cache;
}

export function userPrices() {
  return readJson(USER_FILE, {});
}

export function setUserPrice(id, price, note = '') {
  const all = userPrices();
  const n = Number(price);
  if (!id || !(n > 0)) throw new Error('价格必须是正数');
  all[id] = { price: Math.round(n), note: String(note || '').slice(0, 80), updatedAt: new Date().toISOString() };
  writeFileSync(USER_FILE, JSON.stringify(all, null, 2), 'utf8');
  cache = null;
  return all[id];
}

export function clearUserPrice(id) {
  const all = userPrices();
  delete all[id];
  writeFileSync(USER_FILE, JSON.stringify(all, null, 2), 'utf8');
  cache = null;
}

// 用价格中枢里的「当前有效价」覆盖零件库价格，保证配置生成 / 报价 / 行情共用同一个数字。
export function applyPricesToParts(parts) {
  const idx = loadPriceIndex();
  return parts.map((p) => {
    const meta = idx.byId.get(p.id);
    if (!meta) return p;
    const price = effectivePrice(meta) ?? p.price;
    return {
      ...p,
      price,
      priceMeta: {
        channel: meta.channel ? meta.channel.price : null,
        channelLabel: meta.channel ? meta.channel.label : null,
        band: meta.band || null,
        status: meta.status,
        retailBasis: meta.retail?.basis || null,
        retailSource: meta.retail?.source || null,
        excelRef: meta.excelRef || null,
      },
    };
  });
}

export function effectivePrice(meta) {
  if (!meta) return null;
  if (meta.userPrice) return meta.userPrice;
  if (meta.retail?.price) return meta.retail.price;
  if (meta.channel?.price) return Math.round(meta.channel.price * 1.12); // 渠道价→零售参考，仅当没有网络价时兜底
  return null;
}

// 判断「这个价格是否可信」：只回答是 / 否 / 中性，不替用户定价。
export function checkPrice(id, price) {
  const idx = loadPriceIndex();
  const meta = idx.byId.get(id);
  if (!meta) return { verdict: 'unknown', label: '无基准', detail: '该零件没有可对照的 作者报价单 基准线' };
  const band = meta.band;
  const ch = meta.channel?.price ?? null;
  if (!band || !ch) {
    return { verdict: 'unknown', label: '待核价', detail: '缺少 作者报价单 基准行，建议手动填入或改用有基准的型号' };
  }
  const p = Number(price);
  if (!(p > 0)) return { verdict: 'invalid', label: '无效价', detail: '请填入正数价格' };
  const ratio = p / ch;
  let verdict = 'ok';
  let label = '可信';
  let detail = `作者报价单价 ¥${ch}，该价格是渠道价的 ${ratio.toFixed(2)} 倍`;
  if (p < ch * 0.9) { verdict = 'too-low'; label = '不可能'; detail = `低于 作者报价单价 ¥${ch}（${ratio.toFixed(2)}×），大概率型号或价格抄错`; }
  else if (p < band.lo) { verdict = 'low'; label = '偏低'; detail = `略低于可信区间 ¥${band.lo}–${band.hi}，可接受但要确认成色/保修`; }
  else if (p > band.hi * 1.3) { verdict = 'too-high'; label = '明显偏高'; detail = `高于可信区间上限 ¥${band.hi} 的 1.3 倍，建议换型号或换平台`; }
  else if (p > band.hi) { verdict = 'high'; label = '偏高'; detail = `高于可信区间上限 ¥${band.hi}，可再比比价`; }
  return { verdict, label, detail, band, channel: ch };
}

export function statusLabel(meta) {
  if (!meta) return '';
  if (meta.status === 'user') return '用户价';
  if (meta.status === 'verified') return '已核价';
  if (meta.status === 'pending') return '待核价';
  return meta.status === 'channel-only' ? '渠道价' : '';
}
