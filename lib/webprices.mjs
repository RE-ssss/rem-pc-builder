// 纯浏览器可用的报价统计与批量导入（无 Node 依赖）
// 与 lib/quotes.mjs 的核心算法保持一致，供网页端/离线本地引擎使用。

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
      partId: part.id, count: 0, source: 'reference', referencePrice: part.price,
      effectivePrice: part.price, avg: null, median: null, min: null, max: null,
      byPlatform: {}, stale: false, latestDate: null,
    };
  }
  const prices = list.map((q) => Number(q.price)).sort((a, b) => a - b);
  const median = prices.length % 2 ? prices[(prices.length - 1) / 2] : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2;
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
    partId: part.id, count: list.length, source: 'quotes', referencePrice: part.price,
    effectivePrice: Math.round(avg), avg: Math.round(avg), median: Math.round(median),
    min: prices[0], max: prices[prices.length - 1], byPlatform, stale, latestDate,
  };
}

export function priceCatalog(parts, quotes) {
  return parts.map((p) => ({ ...p, priceStats: computePartStats(p, quotes) }));
}

export function applyLocalQuotes(parts, quotes, priceMode = 'avg') {
  return priceCatalog(parts, quotes).map((p) => {
    const st = p.priceStats || {};
    const useLowest = priceMode === 'lowest' && st.source === 'quotes' && Number(st.min) > 0;
    return { ...p, price: useLowest ? st.min : (st.effectivePrice ?? p.price), priceBasis: useLowest ? 'lowest' : 'avg' };
  });
}

export function normalizeText(s) {
  return String(s ?? '').toLowerCase().replace(/[\s　\-_()（）¥￥,，。.:：/\\]+/g, '');
}

function modelTokens(part) {
  const tokens = [];
  const name = String(part.name);
  const re = /[A-Za-z]+[-]?[0-9][A-Za-z0-9+-]*|[0-9]+[A-Za-z]+[A-Za-z0-9]*|\d{4,}|[A-Za-z]{2,}\d*[A-Za-z]*/g;
  const matches = name.match(re) ?? [];
  const stop = new Set(['am5', 'am4', 'lga1700', 'lga1851', 'pcie', 'pci', 'nvme', 'sata', 'atx', 'matx', 'itx', 'rgb', 'argb', 'wifi', 'sfx', 'intel', 'amd', 'nvidia', 'geforce', 'radeon', 'core', 'ultra', 'pro', 'max', 'plus', 'se', 'sgx', 'aio', 'rtx', 'gtx', 'rx', 'arc', 'ti', 'super', 'oc', 'gb', 'tb']);
  for (const m of matches) {
    const t = normalizeText(m);
    if (stop.has(t)) continue;
    if (/^\d{1,3}$/.test(t)) continue;
    if (t.length >= 3) tokens.push(t);
  }
  for (const cn of ['银爵', '刃', '战斧', '风暴', '迫击炮', '平头哥', '暴风雪', '白金', '超白金', '脉冲', '脉动', '积木', '木纹', '天策', '焰锋戟', '叛逆者', '风魔', '猛禽', '迫击炮', '雪梦']) {
    if (name.includes(cn)) tokens.push(cn);
  }
  return [...new Set(tokens)];
}

export function resolvePartId(parts, text) {
  const raw = String(text ?? '');
  const norm = normalizeText(raw);
  if (!norm) return { partId: null, error: '空文本' };
  const byId = parts.find((p) => normalizeText(p.id) === norm);
  if (byId) return { partId: byId.id, match: 'id' };
  let best = null;
  for (const p of parts) {
    const n = normalizeText(p.name);
    if (n && norm.includes(n)) {
      const score = n.length;
      if (!best || score > best.score) best = { part: p, score, match: 'name' };
    }
  }
  if (best) return { partId: best.part.id, match: best.match };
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
    const parts0 = line.split(/[|,，\t]+/).map((s) => s.trim()).filter(Boolean);
    if (parts0.length >= 3 && parts.some((p) => normalizeText(p.id) === normalizeText(parts0[0]))) {
      partText = parts0[0];
      platform = parts0[1] || platform;
      price = Number(parts0[2].replace(/[^\d.]/g, ''));
      url = parts0[3] ?? url;
    } else {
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
    added.push({
      id: 'q-web-' + Date.now() + '-' + Math.floor(Math.random() * 10000),
      partId: resolved.partId,
      platform,
      price,
      url,
      condition: /二手|闲鱼|used/i.test(line) ? 'used' : 'new',
      date: new Date().toISOString().slice(0, 10),
      source: 'import',
      note: '网页版批量导入',
    });
  }
  return { added, errors };
}
