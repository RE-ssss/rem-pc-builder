// 网页实时抓取：京东 / 淘宝 / 拼多多 / 闲鱼
// 纯 Node 模式：只用 fetch 拉公开搜索页并解析内嵌数据（京东公开页可解析；登录墙平台在桌面端登录窗口里抓）
// 桌面端（Electron）模式：通过 globalThis.__PC_BUILDER_BRIDGE__ 使用带登录态的隐藏浏览器窗口抓取
import { mkdirSync, writeFileSync, readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { loadCatalog, loadQuotes, addQuote, loadPriceMemory, savePriceMemory, DATA_DIR } from './store.mjs';
import { resolvePartId } from './quotes.mjs';
import { annotateListings, rememberPrices, pickBestDeal, analyzePrices } from './xianyu.mjs';

/** 抓取结果落盘目录：data/live-sessions（可用环境变量 PC_BUILDER_DATA_DIR 改根目录） */
export const LIVE_SESSION_DIR = path.join(DATA_DIR, 'live-sessions');

function safeSessionName(name) {
  const base = String(name ?? '').replace(/[^\w.\-\u4e00-\u9fa5]/g, '');
  return base.endsWith('.json') && !base.includes('..') ? base : '';
}

/**
 * 把一次抓取（原始列表 + 各平台结果）完整写到磁盘，返回保存位置。
 * 数据不会只存在内存里：每次抓取都生成一个 JSON 文件，可随时查看/导出。
 */
export function saveLiveSession(payload) {
  mkdirSync(LIVE_SESSION_DIR, { recursive: true });
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
  const slug = String(payload.query ?? 'query').replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 40) || 'query';
  const name = `${stamp}_${slug}.json`;
  const file = path.join(LIVE_SESSION_DIR, name);
  const body = { savedAt: now.toISOString(), ...payload };
  writeFileSync(file, JSON.stringify(body, null, 2), 'utf8');
  return { file, name, dir: LIVE_SESSION_DIR, bytes: Buffer.byteLength(JSON.stringify(body, null, 2)) };
}

export function listLiveSessions(limit = 50) {
  try {
    return readdirSync(LIVE_SESSION_DIR)
      .filter((n) => n.endsWith('.json'))
      .map((n) => {
        const f = path.join(LIVE_SESSION_DIR, n);
        const st = statSync(f);
        let meta = {};
        try {
          const head = JSON.parse(readFileSync(f, 'utf8'));
          meta = { query: head.query ?? '', total: head.total ?? head.items?.length ?? 0, savedAt: head.savedAt ?? '' };
        } catch { /* 文件损坏时仍列出 */ }
        return { name: n, bytes: st.size, mtime: st.mtime.toISOString(), ...meta };
      })
      .sort((a, b) => String(b.name).localeCompare(String(a.name)))
      .slice(0, limit);
  } catch {
    return [];
  }
}

export function readLiveSession(name) {
  const safe = safeSessionName(name);
  if (!safe) return null;
  const file = path.join(LIVE_SESSION_DIR, safe);
  if (!existsSync(file)) return null;
  return { name: safe, file, json: readFileSync(file, 'utf8') };
}

export const LIVE_PLATFORMS = [
  {
    id: 'jd', name: '京东',
    loginUrl: 'https://passport.jd.com/new/login.aspx',
    baseUrl: 'https://www.jd.com',
    searchUrl: (q) => `https://search.jd.com/Search?keyword=${encodeURIComponent(q)}&enc=utf-8`,
    cookieNames: ['pt_key', 'thor', 'pin'],
  },
  {
    id: 'taobao', name: '淘宝',
    loginUrl: 'https://login.taobao.com/',
    baseUrl: 'https://www.taobao.com',
    searchUrl: (q) => `https://s.taobao.com/search?q=${encodeURIComponent(q)}`,
    cookieNames: ['cookie2', '_tb_token_', 'unb'],
  },
  {
    id: 'pdd', name: '拼多多',
    loginUrl: 'https://mobile.yangkeduo.com/login.html',
    baseUrl: 'https://mobile.yangkeduo.com',
    searchUrl: (q) => `https://mobile.yangkeduo.com/search_result.html?search_key=${encodeURIComponent(q)}`,
    cookieNames: ['pdd_user_id', 'pdd_user_uin', 'PDDAccessToken'],
  },
  {
    id: 'xianyu', name: '闲鱼',
    loginUrl: 'https://www.goofish.com/',
    baseUrl: 'https://www.goofish.com',
    searchUrl: (q) => `https://www.goofish.com/search?q=${encodeURIComponent(q)}&sortField=price`,
    cookieNames: ['cookie2', 'unb', 'sgcookie', 'munb'],
  },
  {
    id: 'suning', name: '苏宁易购',
    loginUrl: 'https://passport.suning.com/ids/login',
    baseUrl: 'https://www.suning.com',
    searchUrl: (q) => `https://search.suning.com/${encodeURIComponent(q)}/`,
    cookieNames: ['sn_user', 'custNum', 'authId', 'saveToken'],
  },
  {
    id: 'douyin', name: '抖音',
    loginUrl: 'https://www.douyin.com/',
    baseUrl: 'https://www.douyin.com',
    searchUrl: (q) => `https://www.douyin.com/search/${encodeURIComponent(q)}?type=video`,
    cookieNames: ['sessionid', 'sessionid_ss', 'sid_tt', 'ttwid', 'uid_tt'],
    reviewOnly: true,
  },
];

export function livePlatform(id) {
  return LIVE_PLATFORMS.find((p) => p.id === id || p.name === id) ?? null;
}

export function bridge() {
  return globalThis.__PC_BUILDER_BRIDGE__ ?? null;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

function cleanText(s) {
  return decodeEntities(String(s ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function parsePrice(raw) {
  const n = Number(String(raw ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function absUrl(base, href) {
  try {
    const u = new URL(href, base);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.href;
  } catch { return ''; }
}

/** 京东公开搜索页解析（服务端渲染） */
export function parseJdHtml(html) {
  const items = [];
  const chunks = String(html ?? '').split(/<li[^>]+class="[^"]*gl-item[^"]*"/i).slice(1);
  for (const chunk of chunks) {
    const title = cleanText(chunk.match(/<em>([\s\S]*?)<\/em>/i)?.[1] ?? chunk.match(/title="([^"]{4,120})"/i)?.[1] ?? '');
    const priceRaw = chunk.match(/<i[^>]*>([\d.]+)<\/i>/i)?.[1] ?? chunk.match(/data-price="([\d.]+)"/i)?.[1];
    const price = parsePrice(priceRaw);
    const sku = chunk.match(/data-sku="(\d+)"/i)?.[1] ?? chunk.match(/item\.jd\.com\/(\d+)\.html/i)?.[1];
    const href = chunk.match(/href="(https?:)?\/\/(item\.jd\.com\/\d+\.html|\/\/item\.m\.jd\.com\/product\/\d+\.html)"/i)?.[0]?.replace(/^href="/, '').replace(/"$/, '');
    const shop = cleanText(chunk.match(/class="[^"]*curr-shop[^"]*"[^>]*title="([^"]*)"/i)?.[1] ?? '');
    const sales = cleanText(chunk.match(/class="[^"]*p-commit[^"]*"[\s\S]*?<strong[^>]*>([\s\S]*?)<\/strong>/i)?.[1] ?? '');
    if (!title || !price) continue;
    items.push({
      title, price, platformId: 'jd', platform: '京东',
      url: sku ? `https://item.jd.com/${sku}.html` : absUrl('https://www.jd.com', href || ''),
      shop, sales,
    });
    if (items.length >= 30) break;
  }
  return items;
}

function walkJson(obj, out, seen) {
  if (!obj || typeof obj !== 'object' || seen.size > 4000) return;
  if (seen.has(obj)) return;
  seen.add(obj);
  if (Array.isArray(obj)) { for (const it of obj) walkJson(it, out, seen); return; }
  const title = obj.raw_title ?? obj.title ?? obj.goodsName ?? obj.itemName ?? obj.name;
  const price = obj.view_price ?? obj.price ?? obj.minGroupPrice ?? obj.soldPrice ?? obj.currentPrice;
  if (typeof title === 'string' && title.length > 4 && (typeof price === 'string' || typeof price === 'number')) {
    out.push({ title: cleanText(title), rawPrice: price, url: obj.detail_url ?? obj.url ?? obj.link ?? obj.itemUrl ?? obj.h5Url ?? '', shop: obj.nick ?? obj.shopName ?? obj.mallName ?? '', sales: obj.view_sales ?? obj.sales ?? obj.soldQuantity ?? obj.salesTip ?? '' });
    if (out.length > 200) return;
  }
  for (const v of Object.values(obj)) walkJson(v, out, seen);
}

function parseEmbeddedJson(html) {
  const text = String(html ?? '');
  const candidates = [];
  const scripts = text.match(/<script[^>]*>([\s\S]*?)<\/script>/gi) ?? [];
  for (const s of scripts) {
    const body = s.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    const m = body.match(/=\s*(\{[\s\S]{100,}\})\s*;?\s*$/);
    if (m) candidates.push(m[1]);
    const m2 = body.match(/window\.__[A-Z_]+__\s*=\s*(\{[\s\S]*\});?\s*$/);
    if (m2) candidates.push(m2[1]);
  }
  const objs = [];
  for (const c of candidates.slice(0, 30)) {
    const j = safeJson(c);
    if (j) objs.push(j);
  }
  return objs;
}

function decodeUnicodeEscapes(s) {
  return String(s ?? '').replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** 通用：从内嵌 JSON 或正则里提取商品列表（淘宝/拼多多/闲鱼） */
export function parseGenericHtml(platformId, html) {
  const platform = livePlatform(platformId);
  const out = [];
  const seen = new Set();
  for (const obj of parseEmbeddedJson(html)) walkJson(obj, out, new Set());
  // 兜底：从脚本里直接抓 raw_title/view_price 之类的字段对（被转义的 JSON 片段）
  const raw = String(html ?? '');
  const patterns = [
    /"raw_title"\s*:\s*"((?:[^"\\]|\\.)*)"[\s\S]{0,400}?"view_price"\s*:\s*"?([\d.]+)/g,
    /"goodsName"\s*:\s*"((?:[^"\\]|\\.)*)"[\s\S]{0,600}?"(?:minGroupPrice|price)"\s*:\s*"?([\d.]+)/g,
    /"title"\s*:\s*"((?:[^"\\]|\\.)*)"[\s\S]{0,400}?"(?:soldPrice|price)"\s*:\s*"?([\d.]+)/g,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(raw)) !== null) {
      out.push({ title: decodeUnicodeEscapes(m[1]).replace(/\\"/g, '"'), rawPrice: m[2], url: '', shop: '', sales: '' });
      if (out.length > 300) break;
    }
  }
  const items = [];
  const seen2 = new Set();
  for (const it of out) {
    let price = parsePrice(it.rawPrice);
    if (!price) continue;
    if (platformId === 'pdd' && price > 5000 && !String(it.rawPrice).includes('.')) price = price / 100;
    const title = cleanText(it.title);
    if (!title) continue;
    const key = title + '|' + price;
    if (seen2.has(key)) continue;
    seen2.add(key);
    items.push({
      title, price, platformId, platform: platform?.name ?? platformId,
      url: it.url ? absUrl(platform?.baseUrl ?? 'https://www.taobao.com', String(it.url).startsWith('//') ? 'https:' + it.url : it.url) : '',
      shop: cleanText(it.shop), sales: cleanText(String(it.sales ?? '')),
    });
    if (items.length >= 30) break;
  }
  return items;
}

export function parseLiveHtml(platformId, html) {
  if (platformId === 'jd') {
    const jd = parseJdHtml(html);
    return jd.length ? jd : parseGenericHtml(platformId, html);
  }
  return parseGenericHtml(platformId, html);
}

/** 纯 Node 抓取：直接请求搜索页 HTML（无登录态；京东公开页可用） */
export async function fetchPlatformSearch(platformId, query) {
  const platform = livePlatform(platformId);
  if (!platform) throw new Error('不支持的平台');
  const q = String(query ?? '').trim();
  if (!q) throw new Error('请输入搜索关键词');
  const br = bridge();
  if (br && typeof br.search === 'function') {
    const res = await br.search(platform.id, q);
    if (res && Array.isArray(res.items)) return res;
  }
  const url = platform.searchUrl(q);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const resp = await fetch(url, {
      headers: {
        'user-agent': UA,
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9',
      },
      signal: ctrl.signal,
      redirect: 'follow',
    });
    const html = await resp.text();
    const items = parseLiveHtml(platform.id, html);
    const needLogin = !items.length && /login|登录|验证码|验证/.test(html.slice(0, 3000));
    return {
      ok: true, engine: 'node-fetch', platformId: platform.id, platform: platform.name, url,
      httpStatus: resp.status, items, htmlSize: html.length,
      note: items.length ? `已抓取 ${items.length} 条公开结果` : (needLogin ? '需要登录后才能抓取（请在桌面应用里点“登录平台”）' : '页面未解析到商品，可能需要登录或页面结构已变化'),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** 平台登录状态（桌面端由 Electron 提供；纯 Node 无法读浏览器登录态） */
export async function liveStatuses() {
  const br = bridge();
  if (br && typeof br.statuses === 'function') {
    try {
      const s = await br.statuses();
      if (Array.isArray(s)) return s;
    } catch { /* ignore */ }
  }
  return LIVE_PLATFORMS.map((p) => ({
    id: p.id, name: p.name, loggedIn: false, engine: 'node-fetch',
    note: p.id === 'jd' ? '可抓取公开搜索页' : '需在桌面应用里登录平台后抓取',
  }));
}

export async function openPlatformLogin(platformId) {
  const platform = livePlatform(platformId);
  if (!platform) return { ok: false, error: '不支持的平台' };
  const br = bridge();
  if (!br || typeof br.openLogin !== 'function') {
    return { ok: false, error: '实时登录窗口只在桌面应用里可用；浏览器/命令行模式请使用公开页抓取或手动导入报价。' };
  }
  const r = await br.openLogin(platform.id);
  return { ok: true, platform: platform.id, ...r };
}

/**
 * 抓取并自动把能匹配到零件目录的结果写入报价（去重）
 * 返回 { ok, query, platforms:[{platformId, platform, ok, items, error, added}] , items }
 */
export async function liveSearch({ query, platforms, autoImport = true, limitPerPlatform = 10 } = {}) {
  const q = String(query ?? '').trim();
  if (!q) return { ok: false, error: '请输入搜索关键词' };
  const ids = (Array.isArray(platforms) && platforms.length ? platforms : LIVE_PLATFORMS.map((p) => p.id))
    .map((x) => livePlatform(x)?.id).filter(Boolean);
  if (!ids.length) return { ok: false, error: '请选择至少一个平台' };
  const { parts } = loadCatalog();
  const existing = new Set(loadQuotes().quotes.map((x) => `${x.platform}|${x.url}`));
  const memory = loadPriceMemory();
  let memoryDirty = false;
  const allItems = [];
  const results = [];
  for (const id of ids) {
    try {
      const r = await fetchPlatformSearch(id, q);
      const rawItems = r.items ?? [];
      const annotated = annotateListings(rawItems, { platformId: id, memory });
      memoryDirty = true;
      // 保存价格记忆（在打分/对比之后）
      const updatedMemory = rememberPrices(annotated.items, memory, { platformId: id });
      memory.items = updatedMemory.items;
      memory.meta = updatedMemory.meta;
      const items = annotated.items.slice(0, limitPerPlatform);
      let added = 0;
      for (const it of items) {
        const resolved = resolvePartId(parts, it.title);
        it.matchedPartId = resolved.partId || '';
        it.matchedPartName = resolved.partId ? parts.find((p) => p.id === resolved.partId)?.name ?? '' : '';
        const risky = (it.flags ?? []).some((f) => /反常|引流|风险/.test(f));
        if (autoImport && resolved.partId && it.price > 0 && !risky) {
          const url = it.url || `${it.platform}|${it.title}`;
          const key = `${it.platform}|${url}`;
          if (!existing.has(key)) {
            addQuote({
              partId: resolved.partId, platform: it.platform, price: it.price, url: it.url,
              condition: id === 'xianyu' ? 'used' : 'new',
              note: `网页实时抓取：${it.title}（可信度 ${it.trustScore ?? it.score ?? '-'}）`.slice(0, 200),
              source: 'live-web',
            });
            existing.add(key);
            added += 1;
          }
        }
        allItems.push({ ...it, query: q });
      }
      const best = pickBestDeal(items);
      results.push({
        platformId: id, platform: livePlatform(id)?.name ?? id, ok: true, items, added,
        engine: r.engine, note: r.note || '',
        distribution: annotated.distribution,
        bestDeal: best,
        trustedMin: best?.price ?? null,
      });
    } catch (err) {
      results.push({ platformId: id, platform: livePlatform(id)?.name ?? id, ok: false, items: [], added: 0, error: err.message || String(err) });
    }
  }
  if (memoryDirty) { try { savePriceMemory(memory); } catch { /* ignore */ } }
  const distribution = analyzePrices(allItems);
  let saved = null;
  try {
    saved = saveLiveSession({
      query: q,
      platforms: results,
      items: allItems,
      total: allItems.length,
      distribution,
      engine: results.every((r) => r.ok) ? 'live' : 'partial',
    });
  } catch (err) {
    saved = { error: err.message || String(err) };
  }
  return { ok: true, query: q, platforms: results, items: allItems, total: allItems.length, distribution, saved };
}
