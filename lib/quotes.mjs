// 多平台报价聚合、批量导入、适配器状态与自定义 API 刷新
import { addQuote, loadQuotes, loadCatalog } from './store.mjs';

export const PLATFORMS = ['京东', '淘宝', '拼多多', '闲鱼', '手动录入'];

function listOf(quotes) {
  if (Array.isArray(quotes)) return quotes;
  if (Array.isArray(quotes?.quotes)) return quotes.quotes;
  return [];
}

export function computePartStats(part, quotes) {
  const list = listOf(quotes).filter((q) => q.partId === part.id && Number.isFinite(Number(q.price)));
  if (!list.length) {
    return {
      partId: part.id,
      count: 0,
      source: 'reference',
      referencePrice: part.price,
      effectivePrice: part.price,
      avg: null, median: null, min: null, max: null,
      byPlatform: {},
      stale: false,
      latestDate: null,
    };
  }
  const prices = list.map((q) => Number(q.price)).sort((a, b) => a - b);
  const median = prices.length % 2 ? prices[(prices.length - 1) / 2] : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2;
  // 稳健均价：剔除与中位数偏离超过 2 倍的极端值；少于 3 条时不剔除
  let used = prices;
  if (prices.length >= 3) {
    const filtered = prices.filter((p) => p >= median / 2 && p <= median * 2);
    if (filtered.length) used = filtered;
  }
  const avg = used.reduce((s, p) => s + p, 0) / used.length;
  const byPlatform = {};
  for (const q of list) {
    const key = q.platform || '手动录入';
    if (!byPlatform[key]) byPlatform[key] = { count: 0, sum: 0, min: Infinity, max: -Infinity };
    const b = byPlatform[key];
    b.count += 1; b.sum += Number(q.price); b.min = Math.min(b.min, Number(q.price)); b.max = Math.max(b.max, Number(q.price));
  }
  for (const k of Object.keys(byPlatform)) {
    byPlatform[k].avg = Math.round(byPlatform[k].sum / byPlatform[k].count);
    delete byPlatform[k].sum;
  }
  const dates = list.map((q) => q.date).filter(Boolean).sort();
  const latestDate = dates[dates.length - 1] ?? null;
  const stale = latestDate ? (Date.now() - new Date(latestDate).getTime()) > 7 * 24 * 3600 * 1000 : false;
  return {
    partId: part.id,
    count: list.length,
    source: 'quotes',
    referencePrice: part.price,
    effectivePrice: Math.round(avg),
    avg: Math.round(avg),
    median: Math.round(median),
    min: prices[0],
    max: prices[prices.length - 1],
    byPlatform,
    stale,
    latestDate,
  };
}

export function priceCatalog(parts, quotes) {
  return parts.map((p) => ({
    ...p,
    priceStats: computePartStats(p, quotes),
  }));
}

// 按文本解析零件（用于批量导入）
export function normalizeText(s) {
  return String(s ?? '').toLowerCase().replace(/[\s　\-_()（）¥￥,，。.:：/\\]+/g, '');
}

function modelTokens(part) {
  const tokens = [];
  const name = String(part.name);
  // 英文/数字混合型号
  const re = /[A-Za-z]+[-]?[0-9][A-Za-z0-9+-]*|[0-9]+[A-Za-z]+[A-Za-z0-9]*|\d{4,}|[A-Za-z]{2,}\d*[A-Za-z]*/g;
  const matches = name.match(re) ?? [];
  const stop = new Set(['am5', 'am4', 'lga1700', 'lga1851', 'pcie', 'pci', 'nvme', 'sata', 'atx', 'matx', 'itx', 'rgb', 'argb', 'wifi', 'sfx', 'intel', 'amd', 'nvidia', 'geforce', 'radeon', 'core', 'ultra', 'pro', 'max', 'plus', 'se', 'sgx', 'aio', 'rtx', 'gtx', 'rx', 'arc', 'ti', 'super', 'oc', 'gb', 'tb']);
  for (const m of matches) {
    const t = normalizeText(m);
    if (stop.has(t)) continue;
    // 保留 4 位以上纯型号数字（如 5060/7500），过滤 3 位以内纯数字
    if (/^\d{1,3}$/.test(t)) continue;
    if (t.length >= 3) tokens.push(t);
  }
  // 中文品牌/系列关键词
  for (const cn of ['银爵', '刃', '战斧', '风暴', '迫击炮', '平头哥', '暴风雪', '白金', '超白金', '脉冲', '脉动', '积木', '木纹', '天策', '焰锋戟', '叛逆者', '风魔', '猛禽', '迫击炮', '雪梦']) {
    if (name.includes(cn)) tokens.push(cn);
  }
  return [...new Set(tokens)];
}

export function resolvePartId(parts, text) {
  const raw = String(text ?? '');
  const norm = normalizeText(raw);
  if (!norm) return { partId: null, error: '空文本' };
  // 1. 精确 id
  const byId = parts.find((p) => normalizeText(p.id) === norm);
  if (byId) return { partId: byId.id, match: 'id' };
  // 2. 完整名称包含
  let best = null;
  for (const p of parts) {
    const n = normalizeText(p.name);
    if (n && norm.includes(n)) {
      const score = n.length;
      if (!best || score > best.score) best = { part: p, score, match: 'name' };
    }
  }
  if (best) return { partId: best.part.id, match: best.match };
  // 3. 型号 token 匹配
  const candidates = [];
  for (const p of parts) {
    const tokens = modelTokens(p);
    if (!tokens.length) continue;
    const matched = tokens.filter((t) => norm.includes(t));
    if (!matched.length) continue;
    const score = matched.reduce((s, t) => s + t.length, 0) + (p.name.length > 0 && norm.includes(normalizeText(p.brand)) ? 1 : 0);
    candidates.push({ part: p, score, matched });
  }
  candidates.sort((a, b) => b.score - a.score || a.part.price - b.part.price);
  if (!candidates.length) return { partId: null, error: '未匹配到零件' };
  const top = candidates[0];
  const second = candidates[1];
  if (second && second.score === top.score) {
    return { partId: null, ambiguous: candidates.slice(0, 3).map((c) => ({ id: c.part.id, name: c.part.name })), error: '匹配到多个零件，请写得更具体或直接使用零件 ID' };
  }
  return { partId: top.part.id, match: 'token', matched: top.matched };
}

function detectPlatform(line) {
  const t = String(line);
  const standalone = (abbr) => new RegExp(`(^|[^A-Za-z0-9])${abbr}(?![A-Za-z0-9])`, 'i').test(t);
  if (/京东|天猫|淘宝|Taobao|TB/i.test(t)) {
    if (/京东|JD/i.test(t)) return '京东';
    if (/淘宝|天猫|Taobao/i.test(t) || standalone('TB')) return '淘宝';
  }
  if (/拼多多|多多|PDD/i.test(t) || standalone('PDD')) return '拼多多';
  if (/闲鱼|Xianyu/.test(t)) return '闲鱼';
  return '手动录入';
}

function parsePrice(text) {
  const t = String(text);
  const withYuan = t.match(/[¥￥]\s*(\d+(?:\.\d+)?)/) || t.match(/(\d+(?:\.\d+)?)\s*(?:元|块)/);
  if (withYuan) return Number(withYuan[1]);
  const nums = [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  if (!nums.length) return null;
  // 优先取 2 位以上的价格
  const p = [...nums].reverse().find((n) => n >= 10);
  return p ?? nums[nums.length - 1];
}

export function importQuotesText(parts, text) {
  const added = [];
  const errors = [];
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (line.startsWith('#')) continue;
    let platform = detectPlatform(line);
    let url = '';
    const urlMatch = line.match(/https?:\/\/\S+/);
    if (urlMatch) url = urlMatch[0];
    let partText = '';
    let price = null;

    // 支持分隔格式：partId, platform, price, url
    const parts0 = line.split(/[|,，\t]+/).map((s) => s.trim()).filter(Boolean);
    if (parts0.length >= 3 && parts.some((p) => normalizeText(p.id) === normalizeText(parts0[0]))) {
      partText = parts0[0];
      platform = parts0[1] || platform;
      price = Number(parts0[2].replace(/[^\d.]/g, ''));
      url = parts0[3] ?? url;
    } else {
      // 平台 + 零件 + 价格：价格必须在行尾（允许「元/块」），避免把型号里的数字当价格
      let working = line;
      if (url) working = working.replace(url, ' ');
      const tail = working.match(/([¥￥]?\s*\d+(?:\.\d+)?)\s*(?:元|块)?\s*$/);
      if (!tail || !Number.isFinite(Number(tail[1].replace(/[^\d.]/g, '')))) {
        errors.push({ line, error: '无法识别价格' });
        continue;
      }
      price = Number(tail[1].replace(/[^\d.]/g, ''));
      partText = working
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/(?<![A-Za-z0-9])(?:京东|淘宝|天猫|拼多多|闲鱼|手动录入|JD|Taobao|TB|PDD|Xianyu)(?![A-Za-z0-9])/gi, ' ')
        .replace(/[¥￥]?\s*\d+(?:\.\d+)?\s*(?:元|块)?\s*$/, ' ')
        .replace(/[|,，\t]+/g, ' ')
        .trim();
      if (!price) { errors.push({ line, error: '无法识别价格' }); continue; }
    }
    const resolved = resolvePartId(parts, partText || line);
    if (!resolved.partId) {
      errors.push({ line, error: resolved.error, ambiguous: resolved.ambiguous });
      continue;
    }
    const quote = addQuote({
      partId: resolved.partId,
      platform,
      price,
      url,
      condition: /二手|闲鱼|used/i.test(line) ? 'used' : 'new',
      date: new Date().toISOString().slice(0, 10),
      source: 'import',
      note: '批量导入',
    });
    added.push(quote);
  }
  return { added, errors };
}

export function adapterStatuses() {
  const has = (name) => Boolean(process.env[name]);
  return [
    {
      id: 'jd-union', name: '京东联盟', platform: '京东',
      configured: has('JD_UNION_APP_KEY') && has('JD_UNION_APP_SECRET'),
      mode: 'official-api',
      hint: '需在京东联盟开放平台申请 AppKey/AppSecret（并绑定推广位）。配置环境变量 JD_UNION_APP_KEY / JD_UNION_APP_SECRET 后，可将官方接口返回的报价写入导入接口。',
    },
    {
      id: 'taobao-tbk', name: '淘宝客 / 淘宝联盟', platform: '淘宝',
      configured: has('TAOBAO_APP_KEY') && has('TAOBAO_APP_SECRET'),
      mode: 'official-api',
      hint: '需阿里妈妈淘宝联盟 AppKey/AppSecret。配置 TAOBAO_APP_KEY / TAOBAO_APP_SECRET。',
    },
    {
      id: 'pdd-jinbao', name: '多多进宝', platform: '拼多多',
      configured: has('PDD_CLIENT_ID') && has('PDD_CLIENT_SECRET'),
      mode: 'official-api',
      hint: '需拼多多开放平台 ClientID/ClientSecret。配置 PDD_CLIENT_ID / PDD_CLIENT_SECRET。',
    },
    {
      id: 'xianyu', name: '闲鱼', platform: '闲鱼',
      configured: false,
      mode: 'manual',
      hint: '闲鱼无公开免鉴权聚合接口，个人卖家价格波动大；建议通过「批量导入」粘贴你有意购买的商品链接与价格，或按成色手动录入。',
    },
    {
      id: 'custom-api', name: '自定义价格 API', platform: '自定义',
      configured: has('CUSTOM_PRICE_API_URL'),
      mode: 'http-json',
      hint: '设置 CUSTOM_PRICE_API_URL 指向返回 JSON 的服务：{"items":[{"title":"AMD 锐龙 5 7500F","price":779,"platform":"京东","url":"..."}]}，点击刷新行情即可批量写入报价。',
    },
  ];
}

export async function refreshCustomApiQuotes() {
  const url = process.env.CUSTOM_PRICE_API_URL;
  if (!url) return { ok: false, refreshed: 0, message: '未配置 CUSTOM_PRICE_API_URL，无法刷新。' };
  const { parts } = loadCatalog();
  let data;
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    return { ok: false, refreshed: 0, message: `刷新失败：${err.message}` };
  }
  const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  let refreshed = 0;
  const errors = [];
  for (const it of items) {
    const price = Number(it.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const resolved = resolvePartId(parts, it.partId || it.title || it.name || '');
    if (!resolved.partId) { errors.push({ title: it.title, error: resolved.error }); continue; }
    addQuote({
      partId: resolved.partId,
      platform: it.platform || '自定义',
      price,
      url: it.url || '',
      condition: it.condition === 'used' ? 'used' : 'new',
      date: it.date || new Date().toISOString().slice(0, 10),
      source: 'custom-api',
      note: it.note || '自定义 API 刷新',
    });
    refreshed += 1;
  }
  return { ok: true, refreshed, total: items.length, errors, message: `已从自定义 API 导入 ${refreshed} 条报价。` };
}

export function quotesForPart(partId, quotes) {
  return listOf(quotes).filter((q) => q.partId === partId).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}
