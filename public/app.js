// Rem装机参谋 · 前端（本地优先：在线走本机服务；断网/离线时用缓存的目录与本地配置引擎生成）
import { brandsFor, registerBrands } from './ui/brands.js';
import { initPerf } from './perf.js';
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const CACHE_KEY = 'pcb-cache-v3';
const STATIC_WEB = typeof window !== 'undefined' && window.__PCB_STATIC__ === true;
const WEB_QUOTES_KEY = 'pcb-web-quotes-v1';
const WEB_SAVED_KEY = 'pcb-web-saved-v1';
const WEB_PREF_KEY = 'pcb-web-prefs-v1';

function webQuotesLoad() {
  try { return JSON.parse(localStorage.getItem(WEB_QUOTES_KEY) || '[]') || []; } catch { return []; }
}
function webSavedLoad() {
  try { return JSON.parse(localStorage.getItem(WEB_SAVED_KEY) || '[]') || []; } catch { return []; }
}
function webPrefsLoad() {
  try { return JSON.parse(localStorage.getItem(WEB_PREF_KEY) || '{}') || {}; } catch { return {}; }
}
function webSaveLocal() {
  if (!STATIC_WEB) return;
  try {
    localStorage.setItem(WEB_QUOTES_KEY, JSON.stringify(state.quotes || []));
    localStorage.setItem(WEB_SAVED_KEY, JSON.stringify(state.saved || []));
  } catch { /* quota */ }
}

let budgetSource = 'text'; // 'text' = 以文本框为准，'form' = 以预算表单为准

const state = {
  meta: null, parts: [], quotes: [], adapters: [], references: { builds: [], meta: {} }, saved: [],
  plans: [], parsed: null, lastQuery: '', engine: null, offline: false,
  live: { platforms: [], engine: '' }, net: null,
  selectedPlatforms: new Set(), flowStep: 0, lastFlow: null, slotBusy: false, savedPick: new Set(),
};

// 2.7 外壳只读共享：仅供实时面板/对照表读取状态，不改变原有渲染路径
window.__pcb = { state, renderPlans: (...a) => renderPlans(...a) };

const CAT_LABEL = { cpu: 'CPU', mb: '主板', ram: '内存', gpu: '显卡', ssd: '固态', hdd: '机械硬盘', psu: '电源', case: '机箱', cooler: '散热', fan: '风扇', monitor: '显示器', peripheral: '外设' };
const PRIORITY_LABEL = { balanced: '均衡主推', performance: '性能优先', aesthetic: '颜值优先', stability: '稳定优先', value: '性价比优先' };
const USAGE_LABEL = { gaming: '游戏', content: '创作', office: '办公', allround: '全能' };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function money(n) { return '¥' + Math.round(Number(n) || 0).toLocaleString('zh-CN'); }
function fmtTime(iso) { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleDateString('zh-CN'); }

let toastTimer = null;
function toast(msg, ms = 2600) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
function setLoading(btn, on) {
  if (!btn) return;
  btn.classList.toggle('loading', on); btn.disabled = on;
  const label = btn.querySelector('.btn-label');
  if (label) { if (on) { btn.dataset.prev = label.textContent; label.textContent = '处理中'; } else if (btn.dataset.prev) label.textContent = btn.dataset.prev; }
}

async function api(path, { method = 'GET', body, timeout = 60000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    let resp;
    try {
      resp = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
    } catch (e) {
      const err = new Error('无法连接本机服务'); err.network = true; err.cause = e; throw err;
    }
    let data = null;
    try { data = await resp.json(); } catch { data = null; }
    if (data?.offline) { const err = new Error(data.error || '离线'); err.network = true; throw err; }
    if (!resp.ok || data?.ok === false) {
      const err = new Error(data?.error || `请求失败 (${resp.status})`); err.data = data; err.status = resp.status; throw err;
    }
    return data;
  } finally { clearTimeout(timer); }
}

/* ---------------- 离线缓存 ---------------- */
function saveCache() {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      meta: state.meta, parts: state.parts, quotes: state.quotes, adapters: state.adapters,
      references: state.references, saved: state.saved,
    }));
  } catch { /* quota */ }
  webSaveLocal();
}
function loadCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; }
}
function setConn(online) {
  const pill = $('#connPill');
  if (STATIC_WEB) {
    state.offline = true;
    if (!pill) return;
    pill.classList.add('online'); pill.classList.remove('offline');
    pill.querySelector('span').textContent = '网页版 · 本地生成';
    return;
  }
  state.offline = !online;
  if (!pill) return;
  pill.classList.toggle('online', online); pill.classList.toggle('offline', !online);
  pill.querySelector('span').textContent = online ? '本机在线' : '离线本地模式';
}

/* ---------------- 离线本地引擎 ---------------- */
async function getEngine() {
  if (state.engine) return state.engine;
  const [parser, compat, recommend, prices] = await Promise.all([
    import('./engine/parser.mjs'), import('./engine/compat.mjs'), import('./engine/recommend.mjs'), import('./engine/webprices.mjs'),
  ]);
  state.engine = { parser, compat, recommend, prices };
  return state.engine;
}
function localEffectiveParts(priceMode = 'avg') {
  const quotes = state.quotes || [];
  return (state.parts || []).map((p) => {
    const basePrice = p._basePrice ?? p.price;
    const list = quotes.filter((q) => q.partId === p.id && Number.isFinite(Number(q.price)) && Number(q.price) > 0);
    if (!list.length) {
      return { ...p, _basePrice: basePrice, price: basePrice, priceStats: { partId: p.id, count: 0, source: 'reference', referencePrice: basePrice, effectivePrice: basePrice, avg: null, median: null, min: null, max: null, byPlatform: {}, stale: false, latestDate: null } };
    }
    const prices = list.map((q) => Number(q.price)).sort((a, b) => a - b);
    const median = prices.length % 2 ? prices[(prices.length - 1) / 2] : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2;
    let used = prices;
    if (prices.length >= 3) {
      const filtered = prices.filter((pr) => pr >= median / 2 && pr <= median * 2);
      if (filtered.length) used = filtered;
    }
    const avg = used.reduce((s, pr) => s + pr, 0) / used.length;
    const byPlatform = {};
    for (const q of list) {
      const key = q.platform || '手动录入';
      if (!byPlatform[key]) byPlatform[key] = { count: 0, sum: 0, min: Infinity, max: -Infinity };
      const b = byPlatform[key];
      b.count += 1; b.sum += Number(q.price); b.min = Math.min(b.min, Number(q.price)); b.max = Math.max(b.max, Number(q.price));
    }
    for (const k of Object.keys(byPlatform)) { byPlatform[k].avg = Math.round(byPlatform[k].sum / byPlatform[k].count); delete byPlatform[k].sum; }
    const latestDate = list.map((q) => q.date).filter(Boolean).sort().pop() ?? null;
    const stale = latestDate ? (Date.now() - new Date(latestDate).getTime()) > 7 * 24 * 3600 * 1000 : false;
    const avgPrice = Math.round(avg);
    const effective = priceMode === 'lowest' ? prices[0] : avgPrice;
    return {
      ...p, _basePrice: basePrice, price: effective,
      priceStats: { partId: p.id, count: list.length, source: 'quotes', referencePrice: basePrice, effectivePrice: priceMode === 'lowest' ? prices[0] : avgPrice, avg: avgPrice, median: Math.round(median), min: prices[0], max: prices[prices.length - 1], byPlatform, stale, latestDate },
    };
  });
}

/* ---------------- 标签页 ---------------- */
function scrollBehavior() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth';
}
function switchTab(tab, sub, fromHash) {
  $$('.panel').forEach((p) => p.classList.toggle('active', p.dataset.tab === tab));
  $$('.nav-btn, .tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  window.scrollTo({ top: 0, behavior: scrollBehavior() });
  if (tab === 'reference') { renderReference(); renderWechatConfigs(); }
  if (tab === 'saved') renderSaved();
  if (tab === 'game') initSlot();
  if (tab === 'market') loadMarket();
  if (tab === 'quotes') loadQuotesLibrary();
  if (sub && tab === 'market') { marketTab = sub; renderMarketView(); }
  if (!fromHash) syncHash(tab, sub);
}
// 深链接：#market/mfg 这样可以直接打开某个板块（也方便截图与分享）
function syncHash(tab, sub) {
  try { history.replaceState(null, '', '#' + tab + (sub ? '/' + sub : '')); } catch { /* ignore */ }
}
function applyHash() {
  const raw = String(location.hash || '').replace(/^#\/?/, '');
  if (!raw) return false;
  const [tab, sub] = raw.split('/');
  const known = ['plan', 'market', 'quotes', 'game', 'detect', 'reference', 'saved'];
  if (!known.includes(tab)) return false;
  switchTab(tab, sub, true);
  return true;
}

function connectedPlatforms() {
  return (state.live.platforms || []).filter((p) => p.loggedIn && !p.reviewOnly);
}

const PLATFORM_KEY = 'pcb-platforms-v1';

function selectedPricePlatforms() {
  const box = document.querySelector('#flowPlatforms');
  if (box) return Array.from(box.querySelectorAll('input:checked')).map((x) => x.value).filter(Boolean);
  return Array.from(state.selectedPlatforms || []);
}

function loadPlatformSelection(list) {
  try {
    const raw = localStorage.getItem(PLATFORM_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (Array.isArray(saved) && saved.length) {
        const valid = new Set((list || []).filter((p) => !p.reviewOnly).map((p) => p.id));
        state.selectedPlatforms = new Set(saved.filter((id) => valid.has(id)));
        return;
      }
    }
  } catch { /* ignore */ }
  if (!state.selectedPlatforms || !state.selectedPlatforms.size) state.selectedPlatforms = new Set(['jd', 'taobao', 'pdd', 'xianyu']);
}

function savePlatformSelection() {
  try { localStorage.setItem(PLATFORM_KEY, JSON.stringify(Array.from(state.selectedPlatforms || []))); } catch { /* ignore */ }
}

function initPlatformSelectionBinding() {
  if (window.__pcbPlatformBound) return;
  window.__pcbPlatformBound = true;
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || el.type !== 'checkbox') return;
    const host = el.closest('#flowPlatforms, #livePlatforms');
    if (!host) return;
    if (el.checked) state.selectedPlatforms.add(el.value); else state.selectedPlatforms.delete(el.value);
    state.flowSelTouched = true;
    savePlatformSelection();
    document.querySelectorAll('#flowPlatforms input, #livePlatforms input').forEach((x) => {
      if (x.value !== el.value) return;
      x.checked = el.checked;
      x.closest('label')?.classList.toggle('on', el.checked);
    });
  });
}

function updateFlowView() {
  const connected = connectedPlatforms().length > 0;
  const step = state.flowStep || (connected ? 2 : 1);
  $$('.flow-step').forEach((el) => {
    const n = Number(el.dataset.step);
    el.classList.toggle('done', n < step);
    el.classList.toggle('active', n === step);
  });
}

function updatePlanGate() {
  if (STATIC_WEB) {
    const btn = $('#planBtn');
    if (btn) btn.disabled = false;
    const hint = $('#planGateHint');
    if (hint) hint.textContent = `网页版：用内置参考行情 + 你手动录入/导入的报价在本地生成配置；平台登录抓价、抖音评测抓取请下载电脑版。`;
    document.body.classList.remove('need-platform');
    const meta = $('#liveMetaInline');
    if (meta) meta.textContent = `网页版 · 本地生成（当前 ${state.quotes?.length || 0} 条手动报价）`;
    updateFlowView();
    return;
  }
  const wantLive = Boolean($('#fFetchLive')?.checked);
  const ok = connectedPlatforms().length > 0;
  const btn = $('#planBtn');
  const hint = $('#planGateHint');
  if (btn) btn.disabled = wantLive && !ok;
  if (hint) {
    if (!wantLive) {
      hint.textContent = '价格来自价格中枢：作者提供的批发报价单（渠道基准线）+ 网络参考价，生成后会逐条标注「可信 / 待核价」。勾选上面的开关才会去平台抓当前价（抓不到时用基准价 / 区间）。';
    } else if (ok) {
      hint.textContent = `已连接平台：${connectedPlatforms().map((p) => p.name).join('、')} · 会先抓取所选平台的当前报价，抓不到时回退基准价 / 区间`;
    } else {
      hint.textContent = '已开启平台抓价：请先在「平台接入」登录至少一个平台，或取消勾选改用价格中枢直接生成。';
    }
  }
  document.body.classList.toggle('need-platform', wantLive && !ok);
  const meta = $('#liveMetaInline');
  if (meta) meta.textContent = ok ? `可用：${connectedPlatforms().map((p) => p.name).join('、')}` : '点下方平台卡片的「登录平台」开始，抖音只用于抓评测不参与报价。';
  updateFlowView();
}

function setFlowStep(step) {
  state.flowStep = step;
  updateFlowView();
  const bar = $('#flowProgress'); const text = $('#flowText');
  if (bar) bar.hidden = !(step >= 2 && step <= 4);
  if (text) {
    const live = $('#fFetchLive')?.checked;
    const label = (live
      ? { 2: '正在抓取平台报价（抓不到回退区间）…', 3: '正在用 批发基准线核对价格…', 4: '正在生成配置单与帧数预测…' }
      : { 2: '正在读取价格中枢…', 3: '正在按预算与用途挑选配件…', 4: '正在核价并生成配置单…' })[step] || '';
    text.textContent = label;
  }
}

/* ---------------- 配置生成 ---------------- */
function collectOverrides() {
  const o = {};
  const v = (id) => $(id)?.value?.trim();
  if (v('#fBudget') && budgetSource === 'form') o.budget = Number(v('#fBudget'));
  if (v('#fUsage')) o.usage = v('#fUsage');
  if (v('#fPriority')) o.priority = v('#fPriority');
  if (v('#fColor')) o.color = v('#fColor');
  if (v('#fCase')) o.caseType = v('#fCase');
  if (v('#fCpuBrand')) o.cpuBrand = v('#fCpuBrand');
  if (v('#fGpuBrand')) o.gpuBrand = v('#fGpuBrand');
  if ($('#fMonitor')?.checked) o.includeMonitor = true;
  if ($('#fPeripherals')?.checked) o.includePeripherals = true;
  if (v('#fBoost') && v('#fBoost') !== 'none') o.boost = v('#fBoost');
  if (v('#fShrink') && v('#fShrink') !== 'none') o.shrink = v('#fShrink');
  if ($('#fCompact')?.checked) o.compact = true;
  if ($('#fSecondhand')?.checked) o.allowSecondhand = true;
  const brandPref = {};
  if (v('#fGpuMaker')) brandPref.gpu = v('#fGpuMaker');
  if (v('#fMbBrand')) brandPref.mb = v('#fMbBrand');
  if (v('#fRamBrand')) brandPref.ram = v('#fRamBrand');
  if (v('#fSsdBrand')) brandPref.ssd = v('#fSsdBrand');
  if (v('#fPsuBrand')) brandPref.psu = v('#fPsuBrand');
  if (v('#fCaseBrand')) brandPref.case = v('#fCaseBrand');
  if (v('#fCoolerBrand')) brandPref.cooler = v('#fCoolerBrand');
  if (v('#fFanBrand')) brandPref.fan = v('#fFanBrand');
  if (Object.keys(brandPref).length) o.brandPref = brandPref;
  return o;
}

async function handleGenerate(textInput, extra = {}) {
  const inputEl = $('#planInput');
  const q = String(textInput ?? inputEl.value ?? '').trim();
  const btn = $('#planBtn');
  if (!q) {
    const hint = $('#planGateHint');
    if (hint) hint.textContent = '先说说预算和用途，例如「8000 白色海景房 颜值优先 打游戏」，也可以直接点下面的快捷场景。';
    inputEl?.focus();
    toast('先说说预算和用途');
    return;
  }
  if (STATIC_WEB) {
    if (textInput !== undefined) inputEl.value = textInput;
    state.lastQuery = q;
    state.lastFlow = null;
    const overrides = { ...collectOverrides(), ...extra };
    setLoading(btn, true);
    const t0 = performance.now();
    try {
      setFlowStep(2);
      const engine = await getEngine();
      const parsed = engine.parser.parseRequest(q);
      for (const k of ['budget', 'usage', 'priority', 'color', 'caseType', 'includeMonitor', 'includePeripherals', 'cpuBrand', 'gpuBrand', 'boost', 'shrink', 'compact', 'priceMode', 'brandPref']) {
        if (overrides[k] !== undefined) parsed[k] = k === 'includeMonitor' || k === 'includePeripherals' || k === 'compact' ? Boolean(overrides[k]) : (k === 'budget' ? Number(overrides[k]) : overrides[k]);
      }
      const normalized = engine.recommend.normalizeRequest(parsed);
      setFlowStep(3);
      const mode = normalized.priceMode === 'lowest' ? 'lowest' : 'avg';
      const effective = localEffectiveParts(mode);
      const res = engine.recommend.generatePlans(effective, normalized);
      const references = res.request ? engine.recommend.enrichReferenceBuilds(effective, state.references, res.request) : [];
      setFlowStep(4);
      state.parsed = res.request || normalized;
        window.__pcbSyncBudget?.(state.parsed?.budget);
      state.plans = res.plans || [];
      state.parts = effective;
      state.lastFlow = { local: true, elapsedMs: Math.round(performance.now() - t0), priceBasis: state.quotes?.length ? mode : 'reference', quotesAdded: 0 };
      renderParse(state.parsed); renderPlans(state.plans); renderRefMatches(references); renderMarketData();
      setFlowStep(5);
      if (state.plans.length) toast(`网页版已在本地生成 ${state.plans.length} 套方案`);
      else toast(res.error || '没有匹配到方案，请调整预算或条件');
    } catch (err) {
      toast('生成失败：' + (err.message || err));
      setFlowStep(1);
    } finally { setLoading(btn, false); updateFlowView(); updatePlanGate(); }
    return;
  }
  const wantLive = Boolean($('#fFetchLive')?.checked);
  if (wantLive && !connectedPlatforms().length) { toast('已开启「抓取网络价格」：请先登录一个交易平台，或取消勾选', 3200); updatePlanGate(); return; }
  const platforms = wantLive ? selectedPricePlatforms() : [];
  if (!wantLive && !connectedPlatforms().length) {
    // 价格中枢模式不需要登录平台，直接生成
  }
  if (!q) { toast('先输入预算和需求'); return; }
  if (textInput !== undefined) inputEl.value = textInput;
  state.lastQuery = q;
  state.lastFlow = null;
  const overrides = { ...collectOverrides(), ...extra };
  setLoading(btn, true);
  try {
    if (state.offline) { toast('需要连接本机服务/桌面端才能抓取当前价并生成配置'); return; }
    setFlowStep(2);
    let res;
    try {
      res = await api('/api/plan/smart', {
        method: 'POST',
        body: { text: q, ...overrides, platforms, fetchLive: wantLive },
        timeout: 240000,
      });
      setConn(true);
    } catch (err) {
      if (err.network) { setConn(false); toast('无法连接本机服务，抓价需要桌面端运行'); return; }
      throw err;
    }
    setFlowStep(3);
    const parsed = res.parsed;
    const plans = res.result?.plans ?? [];
    const references = res.references ?? [];
    state.parsed = parsed; state.plans = plans; state.lastFlow = res.flow || null;
    window.__pcbSyncBudget?.(parsed?.budget);
    if (res.platforms) { state.live.platforms = res.platforms; renderPlatformCards(); }
    await refreshCatalog();
    renderParse(parsed); renderPlans(plans); renderRefMatches(references);
    setFlowStep(5);
    if (plans.length) {
      const sum = plans.reduce((n, p) => n + (Number(p.total) || 0), 0);
      const lowBasis = res.flow?.priceBasis === 'lowest';
      const indexMode = res.flow?.mode === 'index';
      toast(indexMode
        ? `已用价格中枢生成 ${plans.length} 套方案（批发基准线已逐条核价）`
        : `已按${lowBasis ? '抓到的可信价' : '均价'}抓价并生成 ${plans.length} 套方案`);
    } else {
      toast('没有匹配到方案，请调整预算或条件');
    }
  } catch (err) {
    if (err.data?.needLogin) {
      toast(err.data.error || '请先接入并登录至少一个交易平台');
      if (err.data.platforms) { state.live.platforms = err.data.platforms; renderPlatformCards(); }
      setFlowStep(1);
    } else {
      toast('生成失败：' + (err.message || err));
      setFlowStep(connectedPlatforms().length ? 2 : 1);
    }
  } finally { setLoading(btn, false); updateFlowView(); updatePlanGate(); }
}

function renderParse(r) {
  const box = $('#parseResult'); if (!box) return;
  if (!r) { box.innerHTML = ''; return; }
  const pills = [];
  if (r.budget) pills.push(`<span class="pill">预算 <b>${money(r.budget)}</b></span>`);
  if (r.usage) pills.push(`<span class="pill">用途 <b>${esc(USAGE_LABEL[r.usage] ?? r.usage)}</b></span>`);
  if (r.priority) pills.push(`<span class="pill">侧重 <b>${esc(PRIORITY_LABEL[r.priority] ?? r.priority)}</b></span>`);
  if (r.color && r.color !== 'any') pills.push(`<span class="pill">配色 <b>${r.color === 'white' ? '白色' : '黑色'}</b></span>`);
  if (r.caseType && r.caseType !== 'any') pills.push(`<span class="pill">机箱 <b>${esc(String(r.caseType).toUpperCase())}</b></span>`);
  if (r.includeMonitor) pills.push(`<span class="pill">含显示器</span>`);
  if (r.includePeripherals) pills.push(`<span class="pill">含外设</span>`);
  if (r.cpuBrand && r.cpuBrand !== 'any') pills.push(`<span class="pill">CPU <b>${esc(r.cpuBrand)}</b></span>`);
  if (r.gpuBrand && r.gpuBrand !== 'any') pills.push(`<span class="pill">显卡 <b>${esc(r.gpuBrand)}</b></span>`);
  if (r.boost && r.boost !== 'none') pills.push(`<span class="pill">加码 <b>${esc(CAT_LABEL[r.boost] || r.boost)}</b></span>`);
  if (r.shrink && r.shrink !== 'none') pills.push(`<span class="pill">压缩 <b>${esc(CAT_LABEL[r.shrink] || r.shrink)}</b></span>`);
  if (r.compact) pills.push(`<span class="pill">紧凑小巧</span>`);
  if (r.priceMode === 'lowest') pills.push(`<span class="pill">价格口径 <b>最低可信价</b></span>`);
  if (state.lastFlow) {
    const f = state.lastFlow;
    if (f.local) pills.push(`<span class="pill">网页版 <b>本地生成</b></span>`);
    if (f.pricePlatforms?.length) pills.push(`<span class="pill">采集平台 <b>${esc(f.pricePlatforms.map((x) => x.name || x.id || x).join('、'))}</b></span>`);
    if (f.quotesAdded) pills.push(`<span class="pill">写入报价 <b>${f.quotesAdded}</b></span>`);
    if (f.elapsedMs != null) pills.push(`<span class="pill">${f.local ? '耗时' : '抓价耗时'} <b>${(f.elapsedMs / 1000).toFixed(1)}s</b></span>`);
  }
  box.innerHTML = pills.join('');
}

function planRow(cat, item, idx) {
  if (!item) return '';
  const spec = item.notes || (item.tags ? item.tags.slice(0, 3).join(' · ') : '') || (item.spec ? Object.values(item.spec).filter((x) => typeof x === 'string' || typeof x === 'number').slice(0, 3).join(' · ') : '');
  const pros = (item.pros || []).slice(0, 2).join('；');
  const cons = (item.cons || []).slice(0, 2).join('；');
  const rev = item.review;
  const revLine = rev?.items?.length
    ? `<div class="item-review"><span class="pc-tag">抖音评测 ${rev.items.length} 条</span><small>${esc(fmtTime(rev.fetchedAt))}</small>${rev.items.slice(0, 2).map((r) => r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(String(r.title || '').slice(0, 22))}</a>` : '').join(' ')}</div>`
    : '';
  const priceSrc = priceSourceLabel(item);
  return `<div class="item-row" data-item-cat="${esc(cat)}">
    <span class="item-cat">${esc(CAT_LABEL[cat] ?? cat)}</span>
    <div class="item-name">${esc(item.name)}${spec ? `<small>${esc(spec)}</small>` : ''}
      ${pros || cons ? `<div class="pc-line"><span class="pc-pro">优 ${esc(pros || '-')}</span><span class="pc-con">缺 ${esc(cons || '-')}</span></div>` : ''}${revLine}
    </div>
    <span class="item-price">${money(item.price)}${credBadge(item)}${priceSrc ? `<small class="price-src">${esc(priceSrc)}</small>` : ''}<small class="price-basis-line">${priceChip(item)}</small></span>
    <div class="item-actions">
      <button class="ghost tiny" data-item-action="edit" data-idx="${idx}" data-cat="${esc(cat)}">改价/换件</button>
      <button class="ghost tiny" data-item-action="compare" data-idx="${idx}" data-cat="${esc(cat)}">比价</button>
      <button class="ghost tiny" data-item-action="review" data-idx="${idx}" data-cat="${esc(cat)}">抖音评测</button>
    </div>
  </div>`;
}

function shortItem(item, n = 16) {
  const name = String(item?.name || item?.title || '—');
  return name.length > n ? name.slice(0, n) + '…' : name;
}

function compareStrip(plans) {
  if (!Array.isArray(plans) || plans.length < 2) return '';
  const cats = ['cpu', 'gpu', 'ram', 'ssd'];
  const cols = plans.map((p, i) => `<button type="button" class="cmp-col" data-cmp-idx="${i}"><b>${esc(p.label || '方案 ' + (i + 1))}</b><em>${money(p.total)}</em><span>${esc(PRIORITY_LABEL[p.priority] || '')}</span></button>`).join('');
  const rows = cats.map((c) => `<div class="cmp-row"><span class="cmp-k">${esc(CAT_LABEL[c] || c)}</span>${plans.map((p) => `<span class="cmp-v" title="${esc((p.items || {})[c]?.name || '')}">${esc(shortItem((p.items || {})[c], 18))}</span>`).join('')}</div>`).join('');
  return `<div class="compare glass" style="--cols:${plans.length}" aria-label="多套方案对比"><div class="cmp-head"><span class="cmp-k">横向对比</span>${cols}</div>${rows}<p class="cmp-note">点上方方案名跳到对应配置单；价格、余量、兼容性都在各自卡片里。</p></div>`;
}

function renderPlans(plans) {
  const box = $('#planResults'); if (!box) return;
  if (!Array.isArray(plans) || !plans.length) {
    box.innerHTML = `<div class="empty glass"><div class="empty-ico">⚡</div><h3>没有找到方案</h3><p>试试调整预算或减少限制条件。</p></div>`;
    return;
  }
  box.innerHTML = compareStrip(plans) + plans.map((plan, idx) => {
    const total = Number(plan.total) || 0, budget = Number(plan.budget) || 0;
    const pct = budget > 0 ? Math.min(100, Math.round(total / budget * 100)) : 100;
    const items = plan.items || {};
    const rows = Object.keys(CAT_LABEL).filter((c) => items[c]).map((c) => planRow(c, items[c], idx)).join('');
    const compat = plan.compatibility || { ok: true, issues: [], warnings: [] };
    const power = plan.power || {};
    const psu = power.psuWattage || power.recommendedWatt || 1;
    const ppct = Math.min(100, Math.round((Number(power.peakWatt) || 0) / psu * 100));
    const issues = (compat.issues || []).map((x) => `<div>✕ ${esc(x.message || x)}</div>`).join('');
    const warns = (compat.warnings || []).map((x) => `<div>▲ ${esc(x.message || x)}</div>`).join('');
    const meta = [];
    meta.push(`<span class="meta-pill ok">兼容性 ${compat.ok ? '通过' : '有问题'}</span>`);
    meta.push(`<span class="meta-pill">用途 ${esc(plan.usageLabel || USAGE_LABEL[plan.usage] || plan.usage || '')}</span>`);
    if (plan.usage) meta.push(`<span class="meta-pill">侧重 ${esc(PRIORITY_LABEL[plan.priority] || plan.label || '')}</span>`);
    if (compat.warnings?.length) meta.push(`<span class="meta-pill warn">提醒 ${compat.warnings.length} 条</span>`);
    if (plan.bigVram) meta.push(`<span class="meta-pill warn" title="12G/16G 大显存受 AI 需求影响溢价，价格波动较大">大显存 · AI 溢价</span>`);
    if (plan.engine === 'agent-2.9') meta.push(`<span class="meta-pill ok">Agent 闭环</span>`);
    const alts = Array.isArray(plan.alternatives) ? plan.alternatives : [];
    const altHtml = alts.length
      ? `<details class="plan-alt"><summary>联想 ${alts.length} 条 · 同类不同件</summary>${alts.map((a) => `<div class="alt-row"><span class="alt-cat">${esc(CAT_LABEL[a.category] || a.category)}</span><span class="alt-from">${esc(a.from)}</span><span class="alt-arrow">→</span><span class="alt-to">${esc(a.to)}</span><span class="alt-price">${money(a.price)}${a.deltaPrice ? (a.deltaPrice > 0 ? ` (+${money(a.deltaPrice)})` : ` (${money(a.deltaPrice)})`) : ''}</span><em>${esc(a.why || '')}</em></div>`).join('')}</details>`
      : '';
    const persona = plan.persona ? `<p class="plan-persona">${esc(plan.persona.name || '')}${plan.persona.tag ? ' · ' + esc(plan.persona.tag) : ''}${plan.persona.note ? ' — ' + esc(plan.persona.note) : ''}</p>` : '';
    const fps = plan.fps;
    let fpsHtml = '';
    if (fps) {
      if (fps.ok && Array.isArray(fps.games)) {
        const gameRows = fps.games.slice(0, 6).map((g) => `<div class="fps-row"><span>${esc(g.name)}</span><span>1080p ${g.fps1080p?.low ?? '-'}–${g.fps1080p?.high ?? '-'} · 2K ${g.fps2k?.low ?? '-'}–${g.fps2k?.high ?? '-'} · 4K ${g.fps4k?.low ?? '-'}–${g.fps4k?.high ?? '-'}</span></div>`).join('');
        fpsHtml = `<div class="plan-fps"><h4>主流游戏帧数参考（按公开评测数据推算）<em>${esc(fps.note || '')}</em></h4><div class="fps-grid">${gameRows}</div></div>`;
      } else if (fps.note) {
        fpsHtml = `<div class="plan-fps"><h4>主流帧数预测</h4><p class="muted">${esc(fps.note)}</p></div>`;
      }
    }
    const band = plan.priceBands?.total;
    const asOf = plan.priceAsOf ? new Date(plan.priceAsOf) : null;
    const asOfText = asOf && !Number.isNaN(asOf.getTime())
      ? `${String(asOf.getMonth() + 1).padStart(2, '0')}-${String(asOf.getDate()).padStart(2, '0')} ${String(asOf.getHours()).padStart(2, '0')}:${String(asOf.getMinutes()).padStart(2, '0')}`
      : '';
    const bandHtml = band
      ? `<div class="plan-band ${band.inBand ? 'in' : 'out'}"><span>目标价带 ${money(band.low)} – ${money(band.high)}</span><b>${band.inBand ? '落在带内' : (Number(plan.total) > band.high ? '高于价带' : '低于价带')}</b>${asOfText ? `<em>价格截至 ${asOfText}</em>` : ''}</div>`
      : '';
    return `<article class="glass plan-card" style="animation-delay:${idx * 70}ms">
      <div class="plan-head">
        <div>
          <div class="plan-label">方案 ${idx + 1}</div>
          <div class="plan-title">${esc(plan.label || PRIORITY_LABEL[plan.priority] || '推荐方案')}</div>
          ${persona}
        </div>
        <div class="plan-total"><strong>${money(plan.total)}</strong><span>预算 ${money(plan.budget)} · 剩余 ${money(plan.remaining)}</span></div>
      </div>
      ${bandHtml}
      <div class="budget-bar"><i style="width:${pct}%"></i></div>
      <div class="plan-body">
        <div class="items-list">${rows}</div>
        <div class="plan-meta">${meta.join('')}</div>
        <div class="power-row"><span>功耗峰值 ${Number(power.peakWatt) || 0}W</span><div class="power-bar"><i style="width:${ppct}%"></i></div><span>实配电源 ${psu}W</span></div>
        ${issues || warns ? `<div class="issue-list ${issues ? 'bad' : ''}">${issues}${warns}</div>` : ''}
        ${altHtml}
        ${fpsHtml}
        <div class="plan-actions">
          <button class="ghost" data-plan-action="copy" data-idx="${idx}">复制配置单</button>
          <button class="ghost" data-plan-action="download" data-idx="${idx}">下载 Markdown</button>
          <button class="ghost" data-plan-action="save" data-idx="${idx}">保存方案</button>
          <button class="ghost" data-plan-action="share" data-idx="${idx}">分享配置单</button>
          <button class="ghost" data-plan-action="preview" data-idx="${idx}">3D 效果预览</button>
        </div>
      </div>
    </article>`;
  }).join('');
  try { document.dispatchEvent(new CustomEvent('pcb:plan-generated', { detail: { count: plans.length } })); } catch { /* older webview */ }
}

function recalcPlan(plan) {
  let total = 0;
  for (const item of Object.values(plan.items || {})) total += Number(item?.price) || 0;
  plan.total = total;
  plan.remaining = Math.max(0, (Number(plan.budget) || 0) - total);
  return plan;
}

function closeItemEditor() {
  document.querySelectorAll('.item-editor').forEach((el) => el.remove());
}

function openItemEditor(idx, cat) {
  const plan = state.plans?.[idx];
  const item = plan?.items?.[cat];
  if (!plan || !item) return;
  closeItemEditor();
  const row = document.querySelector(`#planResults .item-row[data-item-cat="${cat}"]`);
  if (!row) return;
  const parts = (state.parts || []).filter((p) => p.category === cat);
  const options = parts.map((p) => `<option value="${esc(p.id)}" ${p.id === item.id ? 'selected' : ''}>${esc(p.name)}（${money(p.priceStats?.effectivePrice ?? p.price)}）</option>`).join('');
  const platforms = ['jd', 'taobao', 'pdd', 'xianyu', 'suning'];
  const checked = new Set(item.platforms || ['jd', 'taobao']);
  const box = document.createElement('div');
  box.className = 'item-editor glass';
  box.dataset.idx = String(idx);
  box.dataset.cat = cat;
  box.innerHTML = `<div class="ie-grid">
      <label>替换配件<select class="ie-part">${options}</select></label>
      <label>手动价格（元）<input type="number" class="ie-price" min="1" value="${Number(item.price) || 0}"></label>
    </div>
    <div class="ie-cred" data-part-id="${esc(item.id)}">${priceChip(item) || '<span class="muted">正在按 批发基准线核价…</span>'}</div>
    <label class="check"><input type="checkbox" class="ie-global" checked> 同时写入全局价格（配置生成 / 配件报价 / 行情共用）</label>
    <div class="ie-platforms">查价平台：${platforms.map((p) => `<label class="check"><input type="checkbox" class="ie-platform" value="${p}" ${checked.has(p) ? 'checked' : ''}> ${esc((state.live.platforms.find((x) => x.id === p) || {}).name || p)}</label>`).join('')}</div>
    <div class="ie-actions">
      <button class="primary small-btn" data-item-action="apply" data-idx="${idx}" data-cat="${cat}">应用修改</button>
      <button class="ghost small-btn" data-item-action="fetch" data-idx="${idx}" data-cat="${cat}">按所选平台查价</button>
      <button class="ghost small-btn" data-item-action="close" data-idx="${idx}" data-cat="${cat}">收起</button>
      <span class="muted ie-msg"></span>
    </div>`;
  row.after(box);
}

function openItemCompare(idx, cat) {
  const plan = state.plans?.[idx];
  const item = plan?.items?.[cat];
  if (!plan || !item) return;
  closeItemEditor();
  const row = document.querySelector(`#planResults .item-row[data-item-cat="${cat}"]`);
  if (!row) return;
  const qs = (state.quotes || []).filter((q) => q.partId === item.id);
  const byPlatform = new Map();
  for (const q of qs) {
    const arr = byPlatform.get(q.platform) || [];
    arr.push(q);
    byPlatform.set(q.platform, arr);
  }
  const html = byPlatform.size
    ? Array.from(byPlatform.entries()).map(([pf, list]) => {
        const prices = list.map((q) => Number(q.price)).filter((n) => n > 0);
        const avg = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
        return `<div class="cmp-row"><b>${esc(pf)}</b><span>${list.length} 条 · 均价 ${money(avg)}</span>${list.slice(0, 3).map((q) => q.url ? `<a href="${esc(q.url)}" target="_blank" rel="noopener">${money(q.price)}</a>` : `<span>${money(q.price)}</span>`).join(' ')}</div>`;
      }).join('')
    : `<div class="muted">暂无该配件报价；点「改价/换件」→「按所选平台查价」抓取，或手动录入价格。</div>`;
  const box = document.createElement('div');
  box.className = 'item-editor glass item-compare';
  box.innerHTML = `<div class="cmp-title">${esc(CAT_LABEL[cat] || cat)} · ${esc(item.name)} 多平台比价</div>${html}
    <div class="ie-actions"><button class="ghost small-btn" data-item-action="close" data-idx="${idx}" data-cat="${cat}">收起</button></div>`;
  row.after(box);
}

function applyItemEdit(idx, cat) {
  const plan = state.plans?.[idx];
  const box = document.querySelector(`#planResults .item-editor[data-idx="${idx}"][data-cat="${cat}"]`);
  if (!plan || !box) return;
  const select = box.querySelector('.ie-part');
  const priceInput = box.querySelector('.ie-price');
  const selected = (state.parts || []).find((p) => p.id === select?.value) || plan.items[cat];
  const price = Number(priceInput?.value);
  if (!Number.isFinite(price) || price <= 0) { toast('请输入有效价格'); return; }
  const platforms = Array.from(box.querySelectorAll('.ie-platform:checked')).map((x) => x.value);
  const global = Boolean(box.querySelector('.ie-global')?.checked);
  plan.items[cat] = { ...selected, price, manualPrice: true, platforms };
  recalcPlan(plan);
  renderPlans(state.plans);
  if (global) {
    persistPrice(selected.id, price, '用户在配置单里改价').then((ok) => toast(ok ? `已更新配件价格并同步到全软件：${money(price)}` : `已更新当前方案价格：${money(price)}`));
  } else {
    toast('已更新当前方案价格（未写入全局）');
  }
  // 若换的是配件，把新配件的核价结果也刷新出来
  const credBox = box.querySelector('.ie-cred');
  if (credBox) checkPriceLive(selected.id, price).then((r) => { if (r) credBox.innerHTML = `<span class="cred ${CRED_CLASS[r.verdict] || 'muted'}">${esc(r.label)}</span> <span class="muted">${esc(r.detail || '')}</span>`; });
}

async function fetchItemPrice(idx, cat) {
  const plan = state.plans?.[idx];
  const box = document.querySelector(`#planResults .item-editor[data-idx="${idx}"][data-cat="${cat}"]`);
  if (!plan || !box) return;
  const partId = box.querySelector('.ie-part')?.value;
  const selected = (state.parts || []).find((p) => p.id === partId) || plan.items[cat];
  const platforms = Array.from(box.querySelectorAll('.ie-platform:checked')).map((x) => x.value);
  const msg = box.querySelector('.ie-msg');
  if (STATIC_WEB) { if (msg) msg.textContent = '网页版不支持自动查价，请直接修改手动价格或下载电脑版'; return; }
  if (!platforms.length) { if (msg) msg.textContent = '至少勾选一个平台'; return; }
  if (msg) msg.textContent = '正在抓取所选平台价格…';
  try {
    if (state.offline) throw Object.assign(new Error('离线'), { network: true });
    const r = await api('/api/live/search', { method: 'POST', body: { query: selected.name, platforms, autoImport: true }, timeout: 120000 });
    await refreshCatalog();
    const fresh = state.parts.find((p) => p.id === selected.id) || selected;
    const eff = Number(fresh.priceStats?.effectivePrice ?? fresh.price);
    plan.items[cat] = { ...fresh, price: eff, platforms };
    recalcPlan(plan);
    renderPlans(state.plans);
    toast(`已按所选平台更新价格：${money(eff)}`);
  } catch (err) {
    if (msg) msg.textContent = '查价失败：' + (err.message || err);
  }
}

async function fetchPartReview(partId) {
  if (STATIC_WEB) { toast('网页版无法登录抖音抓取评测，请使用电脑版'); return; }
  try {
    if (state.offline) throw Object.assign(new Error('离线'), { network: true });
    const r = await api('/api/parts/' + encodeURIComponent(partId) + '/review', { method: 'POST', body: {}, timeout: 120000 });
    if (!r.ok) { toast(r.error || '抓取评测失败'); return; }
    const part = state.parts.find((p) => p.id === partId);
    if (part) part.review = r.review;
    for (const plan of state.plans || []) {
      const item = Object.values(plan.items || {}).find((it) => it.id === partId);
      if (item) item.review = r.review;
    }
    filterParts();
    renderPlans(state.plans);
    toast('已抓取抖音评测');
  } catch (err) {
    toast('抓取评测失败：' + (err.message || err));
  }
}

function renderRefMatches(refs) {
  const box = $('#refMatches'); if (!box) return;
  if (!Array.isArray(refs) || !refs.length) { box.innerHTML = ''; return; }
  box.innerHTML = refs.map((r) => `<div class="glass ref-hit">
    <span>参考配置：<b>${esc(r.title || '')}</b>${r.note ? ` · ${esc(r.note)}` : ''}</span>
    <span class="muted">${r.budget ? money(r.budget) : ''}${r.date ? ' · ' + esc(r.date) : ''}</span>
  </div>`).join('');
}

function planToMarkdown(plan) {
  const lines = [`# ${plan.label || '配置单'}（${plan.usageLabel || USAGE_LABEL[plan.usage] || ''}）`, ''];
  lines.push(`- 预算：${money(plan.budget)}`);
  lines.push(`- 合计：${money(plan.total)}（剩余 ${money(plan.remaining)}）`);
  lines.push('');
  lines.push('| 类别 | 型号 | 价格 |');
  lines.push('| --- | --- | --- |');
  for (const [cat, item] of Object.entries(plan.items || {})) {
    lines.push(`| ${CAT_LABEL[cat] || cat} | ${item.name} | ${money(item.price)} |`);
  }
  lines.push('');
  if (plan.power) lines.push(`- 功耗峰值约 ${plan.power.peakWatt}W，建议电源 ${plan.power.recommendedWatt}W，实配 ${plan.power.psuWattage || '-'}W`);
  const c = plan.compatibility;
  if (c) {
    lines.push(`- 兼容性：${c.ok ? '通过' : '存在问题'}`);
    for (const i of c.issues || []) lines.push(`  - ✕ ${i.message || i}`);
    for (const w of c.warnings || []) lines.push(`  - ▲ ${w.message || w}`);
  }
  lines.push('');
  lines.push('> 价格为本机导入报价与参考行情折算参考，非实时成交价。');
  return lines.join('\n');
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('已复制到剪贴板'); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已复制到剪贴板'); } catch { toast('复制失败'); }
    ta.remove();
  }
}

function downloadMarkdown(plan) {
  const md = planToMarkdown(plan);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `配置单-${(plan.label || '方案').replace(/[\\/:*?"<>|]/g, '')}.md`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('已导出 Markdown 文件');
}

async function savePlan(plan) {
  const name = prompt('给方案起个名字：', `${plan.label || '配置单'} ${money(plan.total)}`);
  if (name === null) return;
  const body = { name: name || '未命名方案', request: state.parsed ?? plan.request ?? null, plan, markdown: planToMarkdown(plan) };
  try {
    if (state.offline) throw Object.assign(new Error('offline'), { network: true });
    const r = await api('/api/saved', { method: 'POST', body });
    state.saved = [r.build, ...state.saved];
    saveCache(); renderSaved(); toast('方案已保存');
  } catch (err) {
    if (!err.network && err.status !== 503) { toast('保存失败：' + (err.message || err)); return; }
    const entry = { id: 'saved-local-' + Date.now(), savedAt: new Date().toISOString(), name: body.name, request: body.request, plan: body.plan, markdown: body.markdown };
    state.saved = [entry, ...state.saved];
    saveCache(); renderSaved(); toast(STATIC_WEB ? '已保存到当前浏览器（网页版）' : '已保存到本机浏览器缓存（离线模式）');
  }
}

/* ---------------- 本机检测 ---------------- */
async function handleDetect() {
  const btn = $('#detectBtn'); const status = $('#detectStatus'); const radar = $('#radar');
  if (STATIC_WEB) { if (status) status.textContent = '网页版无法读取本机硬件，请使用电脑版的「本机检测」'; toast('网页版无法读取本机硬件，请使用电脑版'); return; }
  setLoading(btn, true); radar?.classList.add('scanning');
  if (status) status.textContent = '正在读取系统硬件信息…';
  try {
    if (state.offline) throw Object.assign(new Error('离线'), { network: true, message: '本机检测需要连接到本机服务（请通过桌面应用或本机地址打开）' });
    const res = await api('/api/detect', { method: 'POST', body: {} });
    renderDetect(res);
    if (status) status.textContent = '检测完成';
    toast('本机检测完成');
  } catch (err) {
    if (status) status.textContent = err.network ? '离线模式：本机检测需要本机服务' : '检测失败：' + (err.message || err);
    toast(err.message || '检测失败');
  } finally { setLoading(btn, false); radar?.classList.remove('scanning'); }
}

function renderDetect(res) {
  const box = $('#detectResult'); if (!box) return;
  const d = res?.data || {};
  const cards = [];
  const cpus = d.CPU || [];
  if (cpus.length) cards.push(`<div class="spec-card"><h4>处理器</h4>${cpus.map((c) => `<p>${esc(c.name)}</p><small>${c.cores ?? '?'} 核 ${c.threads ?? '?'} 线程${c.maxClockMHz ? ' · ' + c.maxClockMHz + ' MHz' : ''}</small>`).join('')}</div>`);
  const gpus = d.GPU || [];
  if (gpus.length) cards.push(`<div class="spec-card"><h4>显卡</h4>${gpus.map((g) => `<p>${esc(g.name)}</p><small>${g.vramMb ? '显存约 ' + g.vramMb + ' MB' : ''}${g.driverVersion ? ' · 驱动 ' + esc(g.driverVersion) : ''}</small>`).join('')}</div>`);
  const mem = d.Memory || [];
  if (mem.length) {
    const total = mem.reduce((s, m) => s + (Number(m.capacityGb) || 0), 0);
    cards.push(`<div class="spec-card"><h4>内存</h4><p>${Math.round(total) || total} GB ${esc(d.MemoryType || '')} · ${mem[0].configuredSpeed || mem[0].speed || '?'} MHz</p><small>${mem.map((m) => `${esc(m.slot || '')} ${m.capacityGb || '?'}GB ${esc(m.manufacturer || '')}`).join(' · ')}</small></div>`);
  }
  const mb = d.Motherboard || [];
  if (mb.length) cards.push(`<div class="spec-card"><h4>主板</h4><p>${esc(mb[0].manufacturer)} ${esc(mb[0].product)}</p></div>`);
  const disks = d.Disks || [];
  if (disks.length) cards.push(`<div class="spec-card"><h4>存储</h4>${disks.map((x) => `<p>${esc(x.model)}</p><small>${x.sizeGb ? x.sizeGb + ' GB' : ''}${x.interface ? ' · ' + esc(x.interface) : ''}</small>`).join('')}</div>`);
  const os = d.OS || [];
  if (os.length) cards.push(`<div class="spec-card"><h4>系统</h4><p>${esc(os[0].caption)}</p><small>${esc(os[0].arch || '')}${os[0].version ? ' · ' + esc(os[0].version) : ''}</small></div>`);
  const warns = (d.warnings || []).map((w) => `<div class="advice-item"><b>提示</b><span>${esc(w)}</span></div>`).join('');
  const advice = (res?.advice || []).map((a) => `<div class="advice-item"><b>${esc(a.title || a)}</b><span>${esc(a.detail || '')}</span></div>`).join('');
  box.innerHTML = `<div class="detect-result">
    <div class="spec-grid">${cards.join('')}</div>
    ${advice ? `<div class="advice-card"><h3>升级建议</h3>${advice}</div>` : ''}
    ${warns ? `<div class="advice-card"><h3>说明</h3>${warns}</div>` : ''}
  </div>`;
}

/* ---------------- 行情与比价 ---------------- */
function renderPlatformCards() {
  const box = $('#platformCards');
  const setup = $('#platformSetup');
  if (STATIC_WEB) {
    if (setup) setup.hidden = true;
    const badge = $('#liveEngineBadge');
    if (badge) badge.textContent = '网页版 · 本地生成';
    updatePlanGate();
    return;
  }
  if (!box) return;
  const list = state.live.platforms?.length ? state.live.platforms : [
    { id: 'jd', name: '京东', loggedIn: false, engine: 'node-fetch' },
    { id: 'taobao', name: '淘宝', loggedIn: false, engine: 'node-fetch' },
    { id: 'pdd', name: '拼多多', loggedIn: false, engine: 'node-fetch' },
    { id: 'xianyu', name: '闲鱼', loggedIn: false, engine: 'node-fetch' },
    { id: 'suning', name: '苏宁易购', loggedIn: false, engine: 'node-fetch' },
    { id: 'douyin', name: '抖音', loggedIn: false, engine: 'node-fetch', reviewOnly: true },
  ];
  const badge = $('#liveEngineBadge');
  if (badge) badge.textContent = state.live.engine === 'electron' ? '桌面端 · 可登录抓取' : (state.offline ? '离线' : '本机服务');
  box.innerHTML = list.map((p) => `<div class="platform-card">
    <div>
      <div class="pf-name"><span class="dot ${p.loggedIn ? 'ok' : ''}"></span>${esc(p.name)}</div>
      <span class="pf-status">${p.loggedIn ? (p.reviewOnly ? '已登录，可抓取硬件评测（不参与报价）' : '已登录，可抓当前价') : (p.note || (p.engine === 'electron' ? '未登录' : '公开页抓取 / 需登录'))}</span>
    </div>
    <button class="ghost" data-login-platform="${esc(p.id)}">${p.loggedIn ? '重新登录' : '登录平台'}</button>
  </div>`).join('');
  // 价格平台多选：全部列出来，勾选即生效，状态落 localStorage
  const avail = list.filter((p) => !p.reviewOnly);
  loadPlatformSelection(avail);
  initPlatformSelectionBinding();
  const loggedSet = new Set(list.filter((p) => p.loggedIn).map((p) => p.id));
  const flowBox = $('#flowPlatforms');
  if (flowBox) {
    flowBox.innerHTML = '<span class="fp-title">价格平台（可多选，勾选后参与抓价）</span>' + avail.map((p) => `
      <label class="check ${state.selectedPlatforms.has(p.id) ? 'on' : ''}">
        <input type="checkbox" value="${esc(p.id)}" ${state.selectedPlatforms.has(p.id) ? 'checked' : ''}>
        <span class="ck-name">${esc(p.name)}</span>
        <em class="ck-tag ${loggedSet.has(p.id) ? 'ok' : ''}">${loggedSet.has(p.id) ? '已登录' : '未登录'}</em>
      </label>`).join('');
  }
  const checkBox = $('#livePlatforms');
  if (checkBox) {
    checkBox.innerHTML = avail.map((p) => `
      <label class="check ${state.selectedPlatforms.has(p.id) ? 'on' : ''}">
        <input type="checkbox" value="${esc(p.id)}" ${state.selectedPlatforms.has(p.id) ? 'checked' : ''}>
        <span class="ck-name">${esc(p.name)}</span>
        <em class="ck-tag ${loggedSet.has(p.id) ? 'ok' : ''}">${loggedSet.has(p.id) ? '已登录' : '未登录'}</em>
      </label>`).join('');
  }
  updatePlanGate();
}

async function handleLiveLogin(platformId) {
  if (STATIC_WEB) { toast('网页版无法登录平台抓价，请下载电脑版'); return; }
  try {
    const r = await api('/api/live/login', { method: 'POST', body: { platform: platformId } });
    if (r.opened) toast(`已打开 ${platformId} 登录窗口，登录完成后回来自动识别`);
    else toast(r.error || '无法打开登录窗口');
  } catch (err) {
    if (err.network) toast('需要本机/桌面端服务才能打开平台登录窗口');
    else toast('打开登录窗口失败：' + (err.message || err));
  }
}

async function handleLiveSearch() {
  if (STATIC_WEB) { toast('网页版不支持自动抓价，请使用电脑版'); return; }
  const q = $('#liveQuery')?.value?.trim();
  if (!q) { toast('先输入要搜索的型号'); return; }
  const platforms = selectedPricePlatforms();
  if (!platforms.length) { toast('至少勾选一个抓价平台'); return; }
  const btn = $('#liveSearchBtn'); setLoading(btn, true);
  const metaEl = $('#liveMeta'); const box = $('#liveResults');
  if (metaEl) metaEl.textContent = '正在抓取网页价格（常回退为区间）…';
  if (box) box.innerHTML = '';
  try {
    if (state.offline) throw Object.assign(new Error('离线模式无法抓取当前价，请连接本机服务'), { network: true });
    const r = await api('/api/live/search', { method: 'POST', body: { query: q, platforms, autoImport: $('#liveAutoImport')?.checked !== false }, timeout: 120000 });
    const total = r.total ?? r.items?.length ?? 0;
    const added = (r.platforms || []).reduce((s, p) => s + (p.added || 0), 0);
    if (metaEl) metaEl.textContent = `共抓取 ${total} 条结果，自动写入 ${added} 条报价${added ? '（已去重）' : ''}。` + (r.saved ? ` 已落盘：${r.saved.file}（${(r.saved.bytes / 1024).toFixed(1)}KB）` : '') + ' 点击商品标题可打开原链接。';
    if (r.saved && box) box.insertAdjacentHTML('afterbegin', `<div class="live-saved">本次数据已保存到本地：<code>${esc(r.saved.file)}</code> · <a href="/api/live/sessions/file?name=${encodeURIComponent(r.saved.name)}" download>下载本次数据</a></div>`);
    refreshLiveSessions();
    if (box) {
      const html = (r.platforms || []).map((p) => {
        if (!p.ok) return `<div class="live-error">${esc(p.platform)} 抓取失败：${esc(p.error || '未知错误')}</div>`;
        const items = p.items || [];
        return `<div class="muted" style="margin-top:6px">${esc(p.platform)}${p.note ? ' · ' + esc(p.note) : ''}${p.added ? ' · 写入 ' + p.added + ' 条报价' : ''}</div>` +
          items.map((it) => `<div class="live-item">
            <div class="li-title">${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : esc(it.title)}<small>${esc(it.platform)}${it.shop ? ' · ' + esc(it.shop) : ''}${it.sales ? ' · ' + esc(it.sales) : ''}</small></div>
            <span class="li-price">${money(it.price)}</span>
            <span class="li-match">${it.matchedPartId ? '已匹配：' + esc(it.matchedPartName || it.matchedPartId) : '未匹配零件'}</span>
          </div>`).join('');
      }).join('');
      box.innerHTML = html || '<div class="muted">没有结果</div>';
    }
    if (added) { await refreshCatalog(); }
  } catch (err) {
    if (metaEl) metaEl.textContent = '';
    if (box) box.innerHTML = `<div class="live-error">${esc(err.message || err)}</div>`;
  } finally { setLoading(btn, false); }
}

function populatePartSelect() {
  const sel = $('#qPart'); if (!sel) return;
  const cur = sel.value;
  const opts = state.parts.map((p) => `<option value="${esc(p.id)}">${esc(CAT_LABEL[p.category] || p.category)} · ${esc(p.name)}</option>`).join('');
  sel.innerHTML = opts || '<option value="">暂无零件</option>';
  if (cur && state.parts.some((p) => p.id === cur)) sel.value = cur;
}

async function addQuoteManual() {
  const partId = $('#qPart')?.value; const platform = $('#qPlatform')?.value || '手动录入';
  const price = Number($('#qPrice')?.value); const url = $('#qUrl')?.value?.trim() || '';
  const msg = $('#qMsg');
  if (!partId) { if (msg) msg.textContent = '请选择零件'; return; }
  if (!Number.isFinite(price) || price <= 0) { if (msg) msg.textContent = '请输入有效价格'; return; }
  if (STATIC_WEB) {
    const q = { id: 'q-local-' + Date.now(), partId, platform, price, url, condition: 'new', date: new Date().toISOString().slice(0, 10), note: '手动录入（网页版）', source: 'manual' };
    state.quotes = [...state.quotes, q];
    state.parts = localEffectiveParts();
    saveCache();
    if (msg) msg.textContent = '已添加到网页版本地报价（保存在当前浏览器）';
    $('#qPrice').value = ''; $('#qUrl').value = '';
    renderMarketData(); updatePlanGate(); toast('本地报价已记录');
    return;
  }
  try {
    if (state.offline) throw Object.assign(new Error('offline'), { network: true });
    const r = await api('/api/quotes', { method: 'POST', body: { partId, platform, price, url, condition: 'new', note: '手动录入' } });
    if (msg) msg.textContent = '已添加报价';
    $('#qPrice').value = ''; $('#qUrl').value = '';
    await refreshCatalog();
    toast('报价已添加');
  } catch (err) {
    if (!err.network && err.status !== 503) { if (msg) msg.textContent = '添加失败：' + (err.message || err); return; }
    const q = { id: 'q-local-' + Date.now(), partId, platform, price, url, condition: 'new', date: new Date().toISOString().slice(0, 10), note: '手动录入（离线）', source: 'manual' };
    state.quotes = [...state.quotes, q]; state.parts = localEffectiveParts(); saveCache();
    if (msg) msg.textContent = '已添加到本地缓存（离线模式）';
    $('#qPrice').value = ''; $('#qUrl').value = '';
    renderMarketData(); toast('离线报价已记录');
  }
}

async function importQuotesBatch() {
  const text = $('#importText')?.value?.trim();
  const msg = $('#importMsg');
  if (!text) { if (msg) msg.textContent = '请先粘贴报价文本'; return; }
  if (STATIC_WEB) {
    try {
      const engine = await getEngine();
      const res = engine.prices.importQuotesText(state.parts, text);
      const added = res.added || [];
      if (added.length) {
        state.quotes = [...state.quotes, ...added];
        state.parts = localEffectiveParts();
        saveCache();
      }
      const errs = res.errors || [];
      if (msg) msg.textContent = `导入成功 ${added.length} 条${errs.length ? '，失败 ' + errs.length + ' 条：' + errs.slice(0, 3).map((e) => (e.text || '') + ' → ' + (e.error || e)).join('；') : ''}`;
      renderMarketData(); updatePlanGate(); toast(`已导入 ${added.length} 条报价（保存在当前浏览器）`);
    } catch (err) { if (msg) msg.textContent = '导入失败：' + (err.message || err); }
    return;
  }
  try {
    if (state.offline) throw Object.assign(new Error('离线模式'), { network: true });
    const r = await api('/api/quotes/import', { method: 'POST', body: { text } });
    if (msg) msg.textContent = `导入成功 ${r.added ?? 0} 条${r.errors?.length ? '，失败 ' + r.errors.length + ' 条：' + r.errors.slice(0, 3).map((e) => e.text + ' → ' + e.error).join('；') : ''}`;
    await refreshCatalog(); toast(`已导入 ${r.added ?? 0} 条报价`);
  } catch (err) {
    if (msg) msg.textContent = err.network ? '批量导入需要本机服务' : '导入失败：' + (err.message || err);
  }
}

function filterParts() {
  const kw = ($('#mSearch')?.value || '').toLowerCase();
  const cat = $('#mCategory')?.value || '';
  const list = state.parts.filter((p) => {
    if (cat && p.category !== cat) return false;
    if (kw && !`${p.name} ${p.brand} ${p.id} ${(p.tags || []).join(' ')}`.toLowerCase().includes(kw)) return false;
    return true;
  });
  renderPartsTable(list);
}

function renderPartsTable(list) {
  const t = $('#partsTable'); if (!t) return;
  const head = `<thead><tr><th>类别</th><th>配件</th><th>优缺点</th><th>参考价</th><th>当前均价</th><th>报价</th><th>抖音评测</th><th></th></tr></thead>`;
  const rows = list.map((p) => {
    const st = p.priceStats || {};
    const eff = st.effectivePrice ?? p.price;
    const src = st.source === 'quotes' ? `已导入 ${st.count ?? 0} 条${st.stale ? '（过期）' : ''}` : '参考行情';
    const pros = (p.pros || []).slice(0, 3).map((x) => `<span class="pc-pro">${esc(x)}</span>`).join('');
    const cons = (p.cons || []).slice(0, 3).map((x) => `<span class="pc-con">${esc(x)}</span>`).join('');
    const rv = p.review;
    const rvCell = rv?.items?.length
      ? `<a href="${esc(rv.searchUrl || 'https://www.douyin.com/search/' + encodeURIComponent(rv.query || ''))}" target="_blank" rel="noopener">抖音 ${rv.items.length} 条</a><br><small class="muted">${esc(fmtTime(rv.fetchedAt))}</small>`
      : '<span class="muted">未抓取</span>';
    return `<tr>
      <td>${esc(CAT_LABEL[p.category] || p.category)}</td>
      <td><b>${esc(p.name)}</b><br><small class="muted">${esc(p.brand || '')} · ${esc(p.id)}</small></td>
      <td class="pc-cell"><div class="pc-pro">优：${pros || '—'}</div><div class="pc-con">缺：${cons || '—'}</div></td>
      <td class="price-cell">${money(p.price)}</td>
      <td class="price-cell">${money(eff)}<br><small class="muted">${esc(src)} · 中位 ${st.median ? money(st.median) : '-'}</small></td>
      <td>${st.count ? st.count + ' 条' : '—'}</td>
      <td class="rv-cell">${rvCell}<br><button class="ghost tiny" data-review-part="${esc(p.id)}">抓抖音评测</button></td>
      <td><button class="ghost" data-quote-part="${esc(p.id)}">报价</button></td>
    </tr>`;
  }).join('');
  t.innerHTML = `${head}<tbody>${rows || '<tr><td colspan="8">没有匹配的零件</td></tr>'}</tbody>`;
}

function renderQuotesTable() {
  const t = $('#quotesTable'); if (!t) return;
  const countEl = $('#quotesCount'); if (countEl) countEl.textContent = `${state.quotes.length} 条`;
  const partName = (id) => state.parts.find((p) => p.id === id)?.name || id;
  const partsMap = new Map((state.parts || []).map((p) => [p.id, p]));
  const sorted = [...state.quotes].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const head = `<thead><tr><th>零件</th><th>平台</th><th>价格</th><th>日期</th><th>备注</th><th></th></tr></thead>`;
  const rows = sorted.map((q) => `<tr>
    <td>${esc(partsMap.get(q.partId)?.name || partName(q.partId))}</td>
    <td>${esc(q.platform)}</td>
    <td class="price-cell">${money(q.price)}</td>
    <td>${esc(q.date || '')}</td>
    <td>${q.url ? `<a href="${esc(q.url)}" target="_blank" rel="noopener">查看</a>` : ''}${q.note ? `<br><small class="muted">${esc(q.note)}</small>` : ''}</td>
    <td><button class="ghost" data-del-quote="${esc(q.id)}">删除</button></td>
  </tr>`).join('');
  t.innerHTML = `${head}<tbody>${rows || '<tr><td colspan="6">暂无报价，添加一条试试</td></tr>'}</tbody>`;
}

function renderAdapters() {
  const box = $('#adapters'); if (!box) return;
  const list = state.adapters || [];
  box.innerHTML = list.map((a) => `<div class="adapter-row"><span><b>${esc(a.name || a.id)}</b> · ${esc(a.platform || '')}</span><span>${a.configured ? '已配置' : '未配置'}</span></div>`).join('');
}

function renderMarketData() {
  const sum = $('#mSummary');
  if (sum) sum.textContent = `共 ${state.parts.length} 个零件，已导入报价 ${state.quotes.length} 条${state.meta?.referenceDate ? ' · 参考行情 ' + state.meta.referenceDate : ''}`;
  const catSel = $('#mCategory');
  if (catSel) {
    const cur = catSel.value;
    const cats = {};
    for (const p of state.parts) cats[p.category] = (cats[p.category] || 0) + 1;
    catSel.innerHTML = `<option value="">全部类别</option>` + Object.entries(cats).map(([c, n]) => `<option value="${esc(c)}">${esc(CAT_LABEL[c] || c)} (${n})</option>`).join('');
    if (cur) catSel.value = cur;
  }
  renderQuotesTable(); populatePartSelect(); filterParts(); renderAdapters();
}

async function refreshCatalog() {
  if (STATIC_WEB) { state.parts = localEffectiveParts(); saveCache(); renderMarketData(); updatePlanGate(); return; }
  try {
    const [pRes, qRes] = await Promise.all([api('/api/parts'), api('/api/quotes')]);
    state.parts = pRes.parts || []; state.quotes = qRes.quotes || []; state.adapters = qRes.adapters || state.adapters;
    saveCache(); renderMarketData();
  } catch (err) {
    if (err.network) {
      state.parts = localEffectiveParts(); state.quotes = state.quotes || []; saveCache(); renderMarketData();
    }
  }
}

async function refreshApiQuotes() {
  const msg = $('#refreshApiMsg');
  if (STATIC_WEB) { if (msg) msg.textContent = '网页版不支持刷新自定义价格 API，请使用电脑版'; return; }
  try {
    if (state.offline) throw Object.assign(new Error('离线'), { network: true });
    const r = await api('/api/quotes/refresh', { method: 'POST', body: {} });
    if (msg) msg.textContent = r.ok ? `刷新完成，写入 ${r.added ?? 0} 条` : ('刷新失败：' + (r.error || ''));
    await refreshCatalog(); toast('已刷新自定义价格 API');
  } catch (err) { if (msg) msg.textContent = '刷新失败：' + (err.message || err); }
}

/* ---------------- 参考 / 保存 / 接入 ---------------- */
function renderReference() {
  const box = $('#referenceList'); if (!box) return;
  const builds = state.references?.builds || [];
  const byId = new Map(state.parts.map((p) => [p.id, p]));
  if (!builds.length) { box.innerHTML = `<div class="empty glass"><h3>暂无参考配置</h3></div>`; return; }
  box.innerHTML = builds.map((b, i) => {
    const srcLine = (src) => src
      ? `<small class="ref-source">${esc(src.platform || '抖音')} · ${esc(src.merchant || src.account || '')}${src.title ? ' · ' + esc(src.title) : ''}${src.fetchedAt ? ' · 获取于 ' + esc(fmtTime(src.fetchedAt)) : ''}${src.url ? ` · <a href="${esc(src.url)}" target="_blank" rel="noopener">原配置位置</a>` : ''}${src.articleUrl ? ` · <a href="${esc(src.articleUrl)}" target="_blank" rel="noopener">出处报道</a>` : ''}</small>`
      : '';
    let partsHtml = '';
    if (Array.isArray(b.partDetails) && b.partDetails.length) {
      partsHtml = b.partDetails.map((d) => {
        const p = d.partId ? byId.get(d.partId) : null;
        const price = d.price != null ? d.price : (p?.price ?? null);
        return `<div class="ref-part"><span>${esc(CAT_LABEL[d.cat] || d.cat)} · ${esc(d.name || p?.name || d.partId)}${d.spec ? ` <small class="muted">${esc(d.spec)}</small>` : ''}</span><span>${price != null ? money(price) : ''}</span>${srcLine(d.source || b.partSources?.[d.cat])}</div>`;
      }).join('');
    } else {
      partsHtml = Object.entries(b.parts || {}).map(([cat, id]) => {
        const p = byId.get(id);
        const src = b.partSources?.[cat];
        return `<div class="ref-part"><span>${esc(CAT_LABEL[cat] || cat)} · ${esc(p?.name || id)}</span><span>${p ? money(p.price) : ''}</span>${srcLine(src)}</div>`;
      }).join('');
    }
    const meta = b.fetchedAt || b.collectedAt ? `采集于 ${esc(fmtTime(b.fetchedAt || b.collectedAt))}` : '';
    return `<div class="glass ref-card" style="animation-delay:${i * 60}ms">
      <div class="plan-label">参考配置</div>
      <h3>${esc(b.title || '配置')}</h3>
      <div class="ref-meta">预算 ${money(b.budget)} · ${esc(USAGE_LABEL[b.usage] || b.usage || '')}${b.date ? ' · ' + esc(b.date) : ''}${meta ? ' · ' + meta : ''}</div>
      <p>${esc(b.note || '')}</p>
      <div class="ref-parts">${partsHtml}</div>
      ${b.source ? `<p class="muted">来源：${esc(b.source)}${b.sourceUrl ? ` · <a href="${esc(b.sourceUrl)}" target="_blank" rel="noopener">原帖</a>` : ''}${b.sourceAccount ? ' · ' + esc(b.sourceAccount) : ''}</p>` : ''}
    </div>`;
  }).join('');
}


/* ---------------- 抄作业：把参考配置并进配置生成页 ---------------- */
function refBuildTotal(b) {
  if (Number(b.total) > 0) return Number(b.total);
  if (Number(b.budget) > 0) return Number(b.budget);
  const byId = new Map((state.parts || []).map((p) => [p.id, p]));
  let t = 0;
  for (const id of Object.values(b.parts || {})) t += Number(byId.get(id)?.price) || 0;
  for (const d of b.partDetails || []) t += Number(d.price) || 0;
  return t;
}

function renderRefBlock() {
  const grid = $('#refGrid'); const block = $('#refBlock');
  if (!grid || !block) return;
  const builds = (state.references?.builds || []).slice(0, 8);
  if (!builds.length) { block.hidden = true; return; }
  block.hidden = false;
  grid.innerHTML = builds.map((b, i) => {
    const total = refBuildTotal(b);
    const usage = USAGE_LABEL[b.usage] || b.usage || '';
    const detail = (b.partDetails || []).slice(0, 4).map((d) => `${CAT_LABEL[d.cat] || d.cat} ${d.name || ''}`).join(' · ')
      || Object.entries(b.parts || {}).map(([cat, id]) => {
        const p = (state.parts || []).find((x) => x.id === id);
        return `${CAT_LABEL[cat] || cat} ${p?.name?.replace(/\s+\S*品牌\S*$/, '') || ''}`;
      }).slice(0, 4).join(' · ');
    return `<div class="glass ref-card compact" style="animation-delay:${i * 40}ms">
      <h4>${esc(b.title || '整机方案')}</h4>
      <div class="ref-meta">${total ? '总价 ' + money(total) : ''}${usage ? ' · ' + esc(usage) : ''}${b.parts ? ` · ${Object.keys(b.parts).length} 个配件` : ''}</div>
      <p class="muted small">${esc(detail)}</p>
      <button class="ghost tiny" data-ref-apply="${i}">按这套生成</button>
    </div>`;
  }).join('');
}

function applyRefBuild(i) {
  const b = (state.references?.builds || [])[i];
  if (!b) return;
  const total = refBuildTotal(b);
  const usage = USAGE_LABEL[b.usage] || '';
  const text = `${total || b.budget || 6000} ${usage || '全能'} 参考配置`;
  const input = $('#planInput'); if (input) input.value = text;
  handleGenerate(text);
}

function renderSaved() {
  const box = $('#savedList'); if (!box) return;
  const list = state.saved || [];
  if (!list.length) { box.innerHTML = `<div class="empty glass"><h3>还没有保存的方案</h3><p>在生成结果里点「保存方案」即可收藏。</p></div>`; return; }
  box.innerHTML = list.map((b) => {
    const plan = b.plan || {};
    const items = Object.entries(plan.items || {}).slice(0, 4).map(([c, it]) => `${CAT_LABEL[c] || c} ${it.name}`).join(' · ');
    return `<div class="glass saved-card">
      <div class="plan-label">已保存</div>
      <h3 style="margin:4px 0">${esc(b.name || '未命名方案')}</h3>
      <div class="ref-meta">${plan.total ? money(plan.total) : ''}${b.savedAt ? ' · ' + fmtTime(b.savedAt) : ''}</div>
      <p class="muted">${esc(items)}</p>
      <div class="saved-actions">
        <button class="ghost" data-pick-saved="${esc(b.id)}">${state.savedPick.has(b.id) ? '✓ 已选' : '加入对比'}</button>
<button class="ghost" data-view-saved="${esc(b.id)}">查看</button>
        <button class="ghost" data-copy-saved="${esc(b.id)}">复制</button>
        <button class="ghost" data-del-saved="${esc(b.id)}">删除</button>
      </div>
    </div>`;
  }).join('');
  updateSavedBar();
}


function updateSavedBar() {
  const bar = $('#savedCmpBar');
  if (!bar) return;
  const n = (state.savedPick || new Set()).size;
  bar.hidden = n < 1;
  const cnt = $('#savedCmpCount');
  if (cnt) cnt.textContent = n ? '已选 ' + n + ' 套方案' : '';
  const btn = bar.querySelector('[data-saved-compare]');
  if (btn) btn.disabled = n < 2;
}

function renderSavedCompare() {
  const box = $('#savedCompareBox');
  if (!box) return;
  const picks = (state.saved || []).filter((b) => state.savedPick.has(b.id));
  if (picks.length < 2) { box.innerHTML = '<p class="muted">至少选 2 套方案才能对比。</p>'; return; }
  const rows = ['cpu', 'gpu', 'ram', 'ssd', 'psu', 'case'];
  const head = picks.map((b) => '<th>' + esc(b.name || '未命名') + '<span class="th-sub">' + (b.plan?.total ? money(b.plan.total) : '') + '</span></th>').join('');
  const body = rows.map((c) => '<tr><th>' + (CAT_LABEL[c] || c) + '</th>' + picks.map((b) => { const it = b.plan?.items?.[c]; return '<td>' + (it ? esc(it.name) + '<br><span class="muted">' + money(it.price) + '</span>' : '—') + '</td>'; }).join('') + '</tr>').join('');
  box.innerHTML = '<div class="glass compare saved-cmp" style="--cols:' + picks.length + '"><table><thead><tr><th></th>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>';
}

function renderNet() {
  const box = $('#netInfo'); const badge = $('#netBadge');
  if (!box) return;
  const n = state.net;
  if (!n) { box.innerHTML = `<div class="muted">连接本机服务后显示可访问地址</div>`; return; }
  if (badge) badge.textContent = n.electron ? '桌面端' : '本机服务';
  const urls = Array.isArray(n.lan) && n.lan.length ? n.lan : [];
  box.innerHTML = `<div class="net-url"><span>本机</span><code>${esc(n.local)}</code><button class="ghost" data-copy-net="${esc(n.local)}">复制</button></div>` +
    urls.map((u) => `<div class="net-url"><span>局域网（手机用）</span><code>${esc(u)}</code><button class="ghost" data-copy-net="${esc(u)}">复制</button></div>`).join('') +
    (urls.length ? '' : `<div class="muted">未检测到局域网地址；确认电脑已连 Wi-Fi 后重启应用。</div>`);
}

function renderWechatInfo() {
  const box = $('#wechatInfo'); if (!box) return;
  box.innerHTML = `<p>公众号后台「设置与开发 → 基本配置」的服务器 URL 填：<code>https://你的域名/api/wechat</code>，并设置环境变量 <code>WECHAT_TOKEN</code>。</p>
    <p>支持文本指令：<code>配置 8000 游戏 颜值</code>、<code>本机</code>、<code>报价 7500F</code>、<code>帮助</code>。</p>`;
}

/* ---------------- 加载 ---------------- */

/* 品牌字段 → 品牌库分类（与 ui/shell.js、ui/components.js 保持一致） */
const BRAND_FIELD_MAP = {
  fCpuBrand: 'cpu', fGpuBrand: 'gpuChip', fGpuMaker: 'gpuMaker',
  fMbBrand: 'mb', fRamBrand: 'ram', fSsdBrand: 'ssd', fPsuBrand: 'psu',
  fCaseBrand: 'case', fCoolerBrand: 'cooler', fFanBrand: 'fan'
};
const PART_CAT_TO_BRAND_CAT = {
  cpu: 'cpu', gpu: 'gpuMaker', mb: 'mb', ram: 'ram', ssd: 'ssd', psu: 'psu',
  case: 'case', cooler: 'cooler', fan: 'fan', monitor: 'monitor', peripheral: 'peripheral'
};

function collectBrandNames() {
  const byCat = new Map();
  const put = (cat, name) => {
    if (!cat || !name) return;
    const v = String(name).trim();
    if (!v || v.length > 24 || /^(不限|其他|未知|通用|散片)$/.test(v)) return;
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(v);
  };
  for (const p of state.parts || []) put(PART_CAT_TO_BRAND_CAT[p.category], p.brand);
  for (const x of PRICE_STORE.items.values()) {
    if (x.category === 'gpu') { put('gpuMaker', x.brand); put('gpuChip', gpuVendorOf(x.name)); }
    else put(PART_CAT_TO_BRAND_CAT[x.category], x.brand);
  }
  return byCat;
}

function fillBrandSelects() {
  // 价格库 / 零件库里出现的新厂牌先注册进品牌库，避免下拉缺项
  for (const [cat, names] of collectBrandNames()) { try { registerBrands(cat, names); } catch { /* ignore */ } }
  for (const [id, cat] of Object.entries(BRAND_FIELD_MAP)) {
    const sel = document.getElementById(id);
    if (!sel || sel.closest('.bp-wrap')) continue; // BrandPicker 自己按品牌库渲染，别覆盖它的 option
    const cur = sel.value;
    const names = brandsFor(cat).map((b) => b.name);
    if (!names.length) continue;
    sel.innerHTML = '<option value="">不限</option>' + names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    if (cur && names.includes(cur)) sel.value = cur;
  }
}

async function loadPresetChips() {
  const box = $('#quickChips'); if (!box || STATIC_WEB || document.querySelector('.preset-chips')) return;
  try {
    const r = await api('/api/presets', { timeout: 30000 });
    const list = (r.presets || []).filter((p) => p.budget >= 3000 && p.budget <= 10000).slice(0, 10);
    if (!list.length) return;
    const row = document.createElement('div');
    row.className = 'chips preset-chips';
    row.innerHTML = `<span class="preset-label">常用整机 · 后台已备好</span>` + list.map((p) => `<button class="chip preset" data-preset="${esc(p.key)}" data-text="${p.budget} ${p.usageLabel}">${p.budget} ${p.usageLabel} <em>${money(p.total)}</em></button>`).join('');
    box.insertAdjacentElement('afterend', row);
  } catch { /* 预置不可用不影响主流程 */ }
}

function afterCoreLoad() {
  fillBrandSelects();
  loadPriceIndex().then(() => { fillBrandSelects(); renderRefBlock(); });
  loadPresetChips();
}

async function loadAll() {
  let coreOk = false;
  if (STATIC_WEB) {
    try {
      const [partsRes, refRes] = await Promise.all([
        fetch('./data/parts.json', { cache: 'no-cache' }).then((r) => r.json()),
        fetch('./data/reference-builds.json', { cache: 'no-cache' }).then((r) => r.json()),
      ]);
      state.meta = partsRes.meta || {}; state.parts = partsRes.parts || [];
      state.quotes = webQuotesLoad(); state.saved = webSavedLoad(); state.adapters = [];
      state.references = { meta: refRes.meta || {}, builds: refRes.builds || [] };
      state.live = { platforms: [], engine: 'web-static' };
      state.net = null;
      state.parts = localEffectiveParts();
      setConn(false); saveCache();
      renderPlatformCards(); renderMarketData(); renderReference(); renderSaved(); afterCoreLoad();
      return;
    } catch (err) {
      const c = loadCache();
      if (c) {
        state.meta = c.meta; state.parts = c.parts || []; state.quotes = c.quotes || [];
        state.adapters = c.adapters || []; state.saved = c.saved || [];
        state.references = c.references || { builds: [], meta: {} };
      }
      setConn(false);
      renderPlatformCards(); renderMarketData(); renderReference(); renderSaved(); afterCoreLoad();
      return;
    }
  }
  try {
    const [metaRes, partsRes, quotesRes, savedRes, refRes] = await Promise.all([
      api('/api/meta'), api('/api/parts'), api('/api/quotes'), api('/api/saved'), api('/api/reference?text='),
    ]);
    state.meta = metaRes.meta; state.parts = partsRes.parts || []; state.quotes = quotesRes.quotes || [];
    state.adapters = quotesRes.adapters || []; state.saved = savedRes.builds || [];
    state.references = { meta: {}, builds: refRes.references || [] };
    setConn(true); coreOk = true;
  } catch (err) {
    if (!err.network) console.warn('加载失败', err);
    const c = loadCache();
    if (c) {
      state.meta = c.meta; state.parts = c.parts || []; state.quotes = c.quotes || [];
      state.adapters = c.adapters || []; state.saved = c.saved || [];
      state.references = c.references || { builds: [], meta: {} };
    }
    setConn(false);
  }
  if (coreOk) saveCache();

  // 可选接口
  try {
    const live = await api('/api/live/platforms', { timeout: 15000 });
    state.live.platforms = live.platforms || []; state.live.engine = live.engine || '';
  } catch { state.live.platforms = []; state.live.engine = ''; }
  try { state.net = await api('/api/net', { timeout: 8000 }); } catch { state.net = null; }

  renderPlatformCards(); renderMarketData(); renderReference(); renderSaved();
}

/* ==================================================================
   2.6 · 行情天梯 / 配件报价库 / 微信配置 / 3D 预览
   ================================================================== */
let marketData = null, zhuoxingData = null, wechatConfigsData = null, previewAssetsData = null;
let tierSeries = '';
let marketTab = 'trend', chartRange = '90';
const quotesFilter = { q: '', cat: '' };
let trendGroup = '';

async function fetchData(name) {
  const r = await fetch('./data/' + name, { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

/* ---------- SVG 折线图（无依赖） ---------- */
const TREND_COLORS = { gpu: '#0a7cff', cpu: '#6d5dfc', ram: '#ff9f0a', ssd: '#12b5a8', mb: '#e0559a', hdd: '#8b5cf6' };
function chartSvg(points, { color = '#0a7cff', width = 560, height = 150, valueFormat } = {}) {
  if (!points || points.length < 2) return '<div class="chart-empty muted">数据不足</div>';
  const W = width, H = height, padL = 6, padR = 6, padT = 12, padB = 24;
  const vals = points.map((p) => Number(p[1]));
  let min = Math.min(...vals), max = Math.max(...vals);
  if (min === max) { min -= 1; max += 1; }
  const span = max - min, lo = min - span * 0.12, hi = max + span * 0.12;
  const x = (i) => padL + (W - padL - padR) * (i / (points.length - 1));
  const y = (v) => padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo));
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(Number(p[1])).toFixed(1)}`).join(' ');
  const base = (H - padB).toFixed(1);
  const area = `${path} L${x(points.length - 1).toFixed(1)},${base} L${x(0).toFixed(1)},${base} Z`;
  const fmt = valueFormat || ((v) => (Math.abs(v) >= 100 ? Math.round(v) : Number(v.toFixed(2))).toLocaleString('zh-CN'));
  const grid = [0, 0.5, 1].map((t) => {
    const v = hi - (hi - lo) * t, yy = y(v);
    return `<line class="grid-line" x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}"/><text class="axis-label" x="${padL + 3}" y="${Math.max(10, yy - 3).toFixed(1)}">${esc(fmt(v))}</text>`;
  }).join('');
  const xLabels = [0, Math.floor((points.length - 1) / 2), points.length - 1].map((i, k) => {
    const d = String(points[i][0]).slice(5, 10);
    return `<text class="axis-label" x="${x(i).toFixed(1)}" y="${H - 7}" text-anchor="${k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}">${esc(d)}</text>`;
  }).join('');
  const last = points[points.length - 1];
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img">
    ${grid}
    <path d="${area}" fill="${color}" class="series-fill"/>
    <path d="${path}" stroke="${color}" class="series-line"/>
    <circle cx="${x(points.length - 1).toFixed(1)}" cy="${y(Number(last[1])).toFixed(1)}" r="4" fill="${color}" class="series-dot"/>
    ${xLabels}
  </svg>`;
}

/* ---------- 行情页（数据：data/market.json，结构 series/ladder/xianyu/modelPrices；厂家用料：data/mfg.json） ---------- */
let mfgData = null, mfgLoading = false;
let trendFilter = 'all';
const TREND_CAT = { gpu: '显卡', cpu: 'CPU', ram: '内存', ssd: '固态硬盘', hdd: '机械硬盘', mb: '主板', psu: '电源', cooler: '散热', case: '机箱' };

async function loadMarket(force = false) {
  if (marketData && !force) { renderMarketView(); return; }
  try {
    marketData = await fetchData('market.json');
    await loadPriceIndex();
    renderMarketView();
  }
  catch (err) {
    const root = $('#marketRoot');
    if (root) root.innerHTML = `<div class="glass empty"><div class="empty-ico">!</div><h3>行情数据加载失败</h3><p>${esc(err.message || err)}</p></div>`;
  }
}
async function loadMfg() {
  if (mfgData || mfgLoading) return;
  mfgLoading = true;
  try { mfgData = await fetchData('mfg.json'); } catch { mfgData = { entries: [] }; }
  mfgLoading = false;
  if (marketTab === 'mfg') renderMarketView();
}
function sliceByRange(points, range) {
  if (range === 'all' || !points?.length) return points || [];
  const days = Number(range) || 90;
  const last = new Date(points[points.length - 1][0]).getTime();
  const cut = last - days * 86400000;
  return points.filter((p) => new Date(p[0]).getTime() >= cut);
}
function fmtSeriesValue(unit, v) {
  if (unit === 'CNY') return '¥' + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  if (unit === 'USD') return '$' + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  return Number(v).toFixed(2);
}
function trendValueFormat(unit) {
  if (unit === 'CNY') return (v) => '¥' + Math.round(v).toLocaleString('zh-CN');
  if (unit === 'USD') return (v) => '$' + Math.round(v).toLocaleString('zh-CN');
  return (v) => Number(v).toFixed(1);
}
function shortText(s, n = 80) { const t = String(s || ''); return t.length > n ? t.slice(0, n) + '…' : t; }
const MP_SERIES = [
  ['50', /RTX\s*50[5-9]0|RTX\s*5090/],
  ['40', /RTX\s*40[5-9]0/],
  ['30', /RTX\s*30[5-9]0/],
  ['16', /GTX\s*16[5-6]0/],
  ['arc', /Arc\s*[AB]\d{3}/],
  ['rx9', /RX\s*9\d{3}/],
  ['rx7', /RX\s*7\d{3}/],
];
function mpSeriesOf(name) {
  for (const [k, re] of MP_SERIES) if (re.test(name)) return k;
  return 'other';
}
let mpSeries = 'all';
function renderModelPrices() {
  const idx = [...PRICE_STORE.items.values()];
  if (!idx.length) return '';
  const gpus = idx.filter((x) => x.category === 'gpu' && Number.isFinite(x.effectivePrice));
  const ranks = {};
  for (const g of gpus) ranks[mpSeriesOf(g.name)] = (ranks[mpSeriesOf(g.name)] || 0) + 1;
  if (!ranks[mpSeries]) mpSeries = 'all';
  const list = gpus.filter((g) => mpSeries === 'all' || mpSeriesOf(g.name) === mpSeries)
    .sort((a, b) => b.effectivePrice - a.effectivePrice);
  const label = { '50': 'RTX 50 系', '40': 'RTX 40 系', '30': 'RTX 30 系', '16': 'GTX 16 系', arc: 'Arc', rx9: 'RX 9000', rx7: 'RX 7000', other: '其他' };
  return `<div class="mk-head" style="margin-top:26px"><h2>显卡型号价</h2><p>点系列只看这一档：同一套价格中枢，与配置生成、配件报价共用</p></div>
    <div class="q-chip-row">${['all', ...Object.keys(ranks)].map((k) => `<button class="q-chip sm ${mpSeries === k ? 'active' : ''}" data-mpseries="${k}">${k === 'all' ? '全部型号' : esc(label[k] || k)} · ${k === 'all' ? gpus.length : ranks[k]}</button>`).join('')}</div>
    <div class="glass" style="padding:6px 10px"><div class="table-wrap" style="max-height:420px"><table class="price-table">
      <thead><tr><th>型号</th><th class="num">基准价<span class="th-sub">生成 / 报价共用</span></th><th class="num">公开区间<span class="th-sub">零售口径参考</span></th><th class="num">判断</th></tr></thead><tbody>
      ${list.slice(0, 60).map((x) => {
        const c = PRICE_STORE.checks.get(x.id);
        const publicCell = c ? `${money(c.retailMedian)}<div class="muted small">${c.retailRange ? `${money(c.retailRange[0])}–${money(c.retailRange[1])} · ` : ''}${c.samples} 条样本 · ${c.ratio}x</div>` : '<span class="muted">—</span>';
        const verdict = c?.verdict || '暂无公开样本';
        const vcls = c?.verdict === '一致' ? 'ok' : c?.verdict === '渠道偏高' ? 'warn' : c?.verdict === '渠道偏低' ? 'user' : 'muted';
        return `<tr><td>${esc(x.name)}</td>
        <td class="q-price">${Number.isFinite(x.effectivePrice) ? money(x.effectivePrice) : x.channel?.price != null ? money(x.channel.price) : '<span class="muted">—</span>'}</td>
        <td class="q-price">${publicCell}</td>
        <td><span class="cred ${vcls}">${esc(verdict)}</span></td></tr>`;
      }).join('') || '<tr><td colspan="4" class="muted">该系列暂无型号</td></tr>'}
      </tbody></table></div></div>`;
}
function renderTrendBlock() {
  const m = marketData;
  const all = (m?.series || []).filter((s) => Array.isArray(s.points) && s.points.length > 1);
  if (!all.length) return `<div class="glass empty"><h3>暂无走势数据</h3><p>data/market.json 的 series 为空。</p></div>`;
  const cats = [...new Set(all.map((s) => s.category))];
  if (trendFilter !== 'all' && !cats.includes(trendFilter)) trendFilter = 'all';
  const inCat = all.filter((s) => trendFilter === 'all' || s.category === trendFilter);
  const groups = [...new Set(inCat.map((s) => s.group).filter(Boolean))];
  if (trendGroup && !groups.includes(trendGroup)) trendGroup = '';
  const list = trendGroup ? inCat.filter((s) => s.group === trendGroup) : inCat;
  const chips = `<div class="q-chip-row">${['all', ...cats].map((c) => `<button class="q-chip ${trendFilter === c ? 'active' : ''}" data-tcat="${esc(c)}">${c === 'all' ? '全部' : esc(TREND_CAT[c] || c)}</button>`).join('')}</div>
  ${groups.length > 1 ? `<div class="q-chip-row trend-sub">${['', ...groups].map((g) => `<button class="q-chip sm ${trendGroup === g ? 'active' : ''}" data-tgroup="${esc(g)}">${g ? esc(shortText(g, 14)) : '全部分类'}</button>`).join('')}</div>` : ''}`;
  const cards = list.map((t) => {
    const pts = sliceByRange(t.points, chartRange);
    if (pts.length < 2) return `<div class="glass chart-card"><div class="chart-title">${esc(t.label)}</div><div class="chart-empty muted">该时间范围内数据不足</div></div>`;
    const last = pts[pts.length - 1], first = pts[0];
    const lv = Number(last[1]), fv = Number(first[1]);
    const chg = lv - fv, pct = fv ? (chg / fv * 100) : 0;
    const dir = Math.abs(pct) < 0.05 ? 'flat' : (pct > 0 ? 'up' : 'down');
    const color = TREND_COLORS[t.category] || '#0a7cff';
    const unitText = t.unit === 'index' ? '指数' : t.unit === 'CNY' ? '人民币' : t.unit === 'USD' ? '美元' : (t.unit || '');
    return `<div class="glass chart-card">
      <div class="chart-head">
        <div><div class="chart-title">${esc(t.label)}</div><div class="chart-sub">${esc((t.group || '') + (unitText ? ' · ' + unitText : ''))}${t.note ? ' · ' + esc(shortText(t.note, 60)) : ''}</div></div>
        <div class="chart-val"><strong>${esc(fmtSeriesValue(t.unit, lv))}</strong><span class="chart-chg ${dir}">${chg >= 0 ? '+' : ''}${pct.toFixed(1)}%</span></div>
      </div>
      ${chartSvg(pts, { color, valueFormat: trendValueFormat(t.unit) })}
      <div class="chart-foot">
        <span>${esc(String(first[0]).slice(0, 10))} → ${esc(String(last[0]).slice(0, 10))}${t.base ? ` · 基期 ${esc(t.base.date)}=${esc(String(t.base.value))}` : ''}</span>
        ${t.sourceUrl ? `<a href="${esc(t.sourceUrl)}" target="_blank" rel="noopener">来源：${esc(t.group || '原始页面')} ↗</a>` : `<span>${esc(t.group || '')}</span>`}
      </div>
    </div>`;
  }).join('');
  const src = m?.meta?.sources || [];
  return `<div class="mk-head"><h2>价格走势</h2>
      <div class="seg" id="chartRangeSeg">${[['30', '近 30 天'], ['90', '近 90 天'], ['all', '全部']].map(([v, l]) => `<button class="${chartRange === v ? 'active' : ''}" data-range="${v}">${l}</button>`).join('')}</div>
    </div>
    <p class="mk-note" style="text-align:left">${esc(m?.meta?.note || '')}</p>
    ${chips}
    <div class="chart-grid">${cards}</div>
    ${renderModelPrices()}
    ${src.length ? `<p class="mk-note" style="text-align:left;margin-top:14px">数据源：${src.map((s) => s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>` : esc(s.name)).join(' · ')}</p>` : ''}`;
}
function renderTierBlock() {
  const boards = marketData?.ladder?.boards || [];
  const allModels = boards.flatMap((b) => (b.tiers || []).flatMap((t) => t.models || []));
  const smap = new Map();
  allModels.forEach((m) => { const k = seriesOf(m); smap.set(k, (smap.get(k) || 0) + 1); });
  const stop = [...smap.entries()].filter((kv) => kv[1] >= 2).sort((x, y) => y[1] - x[1]).slice(0, 12);
  const chips = '<div class="tier-series">' + [['', '全部']].concat(stop).map((kv) => '<button class="q-chip sm ' + (tierSeries === kv[0] ? 'active' : '') + '" data-tierseries="' + esc(kv[0]) + '">' + esc(kv[0] || '全部') + (kv[0] ? ' ' + kv[1] : '') + '</button>').join('') + '</div>';
  if (!boards.length) return `<div class="glass empty"><h3>暂无天梯数据</h3><p>data/market.json 的 ladder 为空。</p></div>`;
  const cols = boards.map((b) => {
    const tiers = b.tiers || [];
    return `<div class="glass tier-card">
      <div class="mfg-top"><h3>${esc(b.title || '')}</h3><span class="mfg-kind">${esc(b.updated || '')}</span></div>
      <p>${esc(b.note || '')}</p>
      <div class="tier-rows">${tiers.map((t) => `<div class="tier-row"><span class="tier-rank">${esc(String(t.tier))}</span><span class="tier-models">${(t.models || []).filter((n) => !tierSeries || seriesOf(n) === tierSeries).map((n) => `<span class="tier-chip">${esc(n)}</span>`).join('')}</span></div>`).join('')}</div>
      <p class="mk-note" style="text-align:left;margin-top:10px">来源：${b.sourceUrl ? `<a href="${esc(b.sourceUrl)}" target="_blank" rel="noopener">${esc(b.sourceId || '原始榜单')}</a>` : esc(b.sourceId || '')}</p>
    </div>`;
  }).join('');
  return `${chips}<div class="mk-head"><h2>天梯排名</h2><p>档位 1 = 最强；同一档位内多个型号并列，原页未给数值分数</p></div>
    <div class="tier-cols">${cols}</div>
    ${marketData?.ladder?.note ? `<p class="mk-note" style="text-align:left">${esc(marketData.ladder.note)}</p>` : ''}
    <p class="mk-note" style="text-align:left">注：天梯只表示相对性能档位，原页未给数值分数；同档位内型号顺序不代表性能差距。</p>`;
}
function renderXianyuBlock() {
  const xy = marketData?.xianyu;
  if (!xy) return `<div class="glass empty"><h3>暂无闲鱼大盘数据</h3><p>data/market.json 中 xianyu 为空。</p></div>`;
  const act = xy.activity || {};
  const ap = (act.points || []).filter((p) => Array.isArray(p) && p.length >= 2);
  const actChart = ap.length >= 2 ? `<div class="glass xy-card">
    <h3>${esc(act.label || '闲鱼挂牌量（每日抽样）')}</h3>
    <p class="muted">${esc(act.note || '每日闲鱼网页实采的挂牌条数，仅反映市场热度，不等同于成交价。')}</p>
    ${chartSvg(ap, { color: '#ff9f0a', valueFormat: (v) => Math.round(v).toLocaleString('zh-CN') })}
    <div class="chart-foot"><span>${esc(ap[0][0])} → ${esc(ap[ap.length - 1][0])} · 共 ${ap.length} 天</span>${act.sourceUrl ? `<a href="${esc(act.sourceUrl)}" target="_blank" rel="noopener">来源：B站日报合集 ↗</a>` : ''}</div>
  </div>` : '';
  const tables = (xy.tables || []).map((tb) => {
    const rows = (tb.rows || []).map((r) => `<tr>${(r.cells || []).map((c) => `<td>${esc(String(c ?? ''))}</td>`).join('')}</tr>`).join('');
    return `<div class="glass xy-card">
      <h3>${esc(tb.title || '')}</h3>
      <div class="table-wrap" style="max-height:420px"><table><thead><tr>${(tb.columns || []).map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows || '<tr><td class="muted">暂无数据</td></tr>'}</tbody></table></div>
      <div class="xy-src">来源：${xy.sourceUrl ? `<a href="${esc(xy.sourceUrl)}" target="_blank" rel="noopener">${esc(xy.sourceId || '原始页面')}</a>` : ''} · 截止 ${esc(xy.asOf || '')} · 页面标注共 ${esc(String(xy.snapshotCount ?? ''))} 条快照</div>
    </div>`;
  }).join('');
  return `<div class="mk-head"><h2>闲鱼大盘</h2><p>${esc('快照截止 ' + (xy.asOf || '—'))} · 二手挂牌样本，非成交价</p></div>
    ${xy.note ? `<p class="mk-note" style="text-align:left;margin:0 0 12px">${esc(xy.note)}</p>` : ''}
    ${actChart}${tables}`;
}
function renderMfgBlock() {
  if (!mfgData) { loadMfg(); return `<div class="glass empty"><div class="empty-ico">◌</div><h3>正在加载厂家用料数据…</h3></div>`; }
  const list = mfgData?.entries || [];
  if (!list.length) return `<div class="glass empty"><h3>暂无厂家用料分析</h3><p>data/mfg.json 的 entries 为空。</p></div>`;
  const CATS = { ram: '内存', ssd: 'SSD', psu: '电源', mb: '主板', gpu: '显卡', cooler: '散热' };
  return `<div class="mk-head"><h2>厂家用料分析</h2><p>颗粒 / 电容 / 供电 / 主控，注明依据与可信度</p></div>
    <p class="mk-note" style="text-align:left;margin:0 0 12px">${esc(mfgData?.meta?.note || '以下为公开规格与拆解资料整理，非逐件实物测试；具体批次用料可能变化，请以实物与官方规格为准。')}</p>
    <div class="mfg-grid">${list.map((m) => `<div class="glass mfg-card">
      <div class="mfg-top"><h3>${esc((m.vendor ? m.vendor + ' · ' : '') + (m.product || ''))}</h3><span class="mfg-kind">${esc(CATS[m.category] || m.category || '')}</span></div>
      ${(m.specs || []).map((s) => `<div class="mfg-row"><b>${esc(s.k)}</b><span>${esc(s.v)}</span></div>`).join('')}
      ${m.verdict ? `<div class="mfg-row"><b>结论</b><span>${esc(m.verdict)}</span></div>` : ''}
      ${m.note ? `<div class="mfg-row"><b>备注</b><span>${esc(m.note)}</span></div>` : ''}
      <div class="mfg-confidence">可信度：${esc(m.confidence || '—')}${(m.sources || []).length ? ' · 来源：' + m.sources.map((s) => s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name || '原始页面')}</a>` : esc(s.name || '')).join(' · ') : ''}</div>
    </div>`).join('')}</div>
    ${(mfgData?.meta?.sources || []).length ? `<p class="mk-note" style="text-align:left;margin-top:12px">总数据源：${mfgData.meta.sources.map((s) => s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name || s.url)}</a>` : esc(s.name || '')).join(' · ')}</p>` : ''}`;
}
function renderMarketView() {
  const root = $('#marketRoot'); if (!root) return;
  if (!marketData) { root.innerHTML = `<div class="glass empty"><div class="empty-ico">◌</div><h3>正在加载行情数据…</h3></div>`; loadMarket(); return; }
  $$('#marketSeg [data-mk]').forEach((b) => b.classList.toggle('active', b.dataset.mk === marketTab));
  root.innerHTML = marketTab === 'tier' ? renderTierBlock() : marketTab === 'xianyu' ? renderXianyuBlock() : marketTab === 'mfg' ? renderMfgBlock() : renderTrendBlock();
}

/* ---------- 配件报价库（价格中枢：批发基准线 + 核价状态） ---------- */
const PRICE_CAT_ORDER = ['cpu', 'gpu', 'mb', 'ram', 'ssd', 'hdd', 'psu', 'case', 'cooler', 'fan', 'monitor', 'peripheral'];
const priceLib = { data: null, check: null, cat: 'cpu', q: '', limit: 120, scope: 'matched', series: '' };

$('#planResults')?.addEventListener('click', (e) => {
  const col = e.target.closest?.('[data-cmp-idx]');
  if (!col) return;
  const card = document.querySelectorAll('#planResults .plan-card')[Number(col.dataset.cmpIdx)];
  card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  card?.animate?.([{ boxShadow: '0 0 0 0 rgba(37,99,235,.55)' }, { boxShadow: '0 0 0 6px rgba(37,99,235,0)' }], { duration: 900 });
});

/* 价格存疑清单：只读，点一条跳到报价库对应行 */
async function renderDisputes() {
  const box = $('#disputeBox');
  if (!box) return;
  try {
    const r = await api('/api/price/disputes');
    const items = (r && r.items) || [];
    if (!items.length) { box.innerHTML = '<div class="dispute-empty">暂无疑价争议：渠道价与公开价的偏差都在 ±15% 阈值内。</div>'; return; }
    box.innerHTML = '<div class="dispute-head"><b>价格存疑清单</b><span class="muted">渠道价 vs 公开价，偏差超过阈值 · 共 ' + items.length + ' 条</span></div>' +
      '<div class="dispute-list">' + items.slice(0, 30).map((x) => '<button type="button" class="dispute-row" data-disp="' + esc(x.id) + '"><span class="d-name">' + esc(x.name) + '</span><span class="d-ch">' + money(x.channel) + '</span><span class="d-pub">' + money(x.public) + '</span><span class="d-delta ' + (Number(x.ratio) > 1 ? 'up' : 'down') + '">' + (Number(x.ratio) > 1 ? '+' : '') + Math.round((Number(x.ratio) - 1) * 100) + '%</span></button>').join('') + '</div>';
  } catch { box.innerHTML = '<div class="dispute-empty">存疑清单读取失败（可离线使用）。</div>'; }
}

/* Excel / CSV 报价单导入：本地读文本，走现有导入接口 */
function bindImportBar() {
  const input = $('#importFile');
  const hint = $('#importHint');
  input?.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    try {
      const text = await f.text();
      const r = await api('/api/quotes/import', { method: 'POST', body: { text } });
      if (hint) hint.textContent = '已导入 ' + (r?.imported ?? r?.count ?? 0) + ' 条，正在刷新…';
      await loadQuotesLibrary(true);
      renderDisputes();
    } catch (err) {
      if (hint) hint.textContent = '导入失败：' + (err?.message || '格式不支持');
    }
  });
}

async function loadQuotesLibrary(force = false) {
  if (priceLib.data && !force) { renderQuotesView(); return; }
  const root = $('#quotesRoot');
  if (root && !priceLib.data) root.innerHTML = `<div class="glass empty"><div class="empty-ico">◌</div><h3>正在加载报价库…</h3></div>`;
  try {
    const [idx, chk] = await Promise.all([
      fetchData('price-index.json'),
      fetchData('price-check.json').catch(() => null),
    ]);
    priceLib.data = idx;
    priceLib.check = chk;
    if (!priceLib.data || !Array.isArray(priceLib.data.items)) throw new Error('price-index 结构异常');
  } catch (err) {
    try {
      priceLib.data = await fetchData('zhuoxing-prices.json');
      priceLib.legacy = true;
    } catch (e2) {
      if (root) root.innerHTML = `<div class="glass empty"><div class="empty-ico">!</div><h3>报价库加载失败</h3><p>${esc(err.message || err)}</p></div>`;
      return;
    }
  }
  renderQuotesView();
}

function priceLibItems() {
  const d = priceLib.data || {};
  const checks = new Map(((priceLib.check?.items) || []).map((c) => [c.id, c]));
  if (Array.isArray(d.items)) {
    return d.items.map((x) => ({
      id: x.id, category: x.category,
      categoryLabel: CAT_LABEL[x.category] || x.categoryLabel || x.category || '其他',
      name: x.name || '',
      spec: [x.brand, x.spec].filter(Boolean).join(' · '),
      channel: x.channel?.price ?? null,
      retail: x.retail?.price ?? null,
      retailBasis: x.retail?.basis || '',
      hasRetailSample: !!(x.retail?.price != null && x.retail?.basis && x.retail?.basis !== 'channel-quote'),
      check: checks.get(x.id) || null,
      effective: x.effectivePrice ?? x.price ?? null,
      status: x.statusLabel || ({ verified: '已核价', pending: '待核价', 'channel-only': '仅基准价', user: '用户价', override: '用户价' }[x.status] || '仅基准价'),
      rawStatus: x.status || 'channel-only',
    }));
  }
  const arr = Array.isArray(d.rows) ? d.rows : (Array.isArray(d.quotes) ? d.quotes : []);
  return arr.map((x, i) => ({
    id: x.id || ('zx-' + i), category: x.category || x.cat || 'other',
    categoryLabel: x.categoryLabel || x.catLabel || CAT_LABEL[x.category || x.cat] || '其他',
    name: x.name || x.title || '', spec: x.spec || x.note || '',
    channel: x.price ?? null, retail: null, effective: x.price ?? null, status: '仅基准价', band: null,
  }));
}

function renderZxRows() {
  const body = $('#zxBody'); if (!body) return;
  const all = priceLibItems();
  const q = priceLib.q.trim().toLowerCase();
  const scoped = priceLib.scope === 'all' ? all : all.filter((x) => x.rawStatus !== 'channel-only');
  const list = scoped.filter((x) => (!priceLib.cat || x.category === priceLib.cat) && (!priceLib.series || seriesOf(x.name + ' ' + (x.spec || '')) === priceLib.series) && (!q || (x.name + ' ' + x.spec).toLowerCase().includes(q)));
  const count = $('#qCount'); if (count) count.textContent = `${list.length} 个型号 · 共 ${scoped.length} 条`;
  const shown = list.slice(0, priceLib.limit);
  body.innerHTML = shown.map((x) => {
    const c = x.check;
    const sample = x.hasRetailSample;
    const status = c?.verdict || (sample ? '已核价' : (x.rawStatus === 'user' || x.rawStatus === 'override' ? '用户价' : '仅基准价'));
    const cls = c?.verdict === '一致' ? 'ok' : c?.verdict === '渠道偏高' ? 'warn' : c?.verdict === '渠道偏低' ? 'user' : sample ? 'ok' : 'muted';
    const marketCell = c ? `${money(c.retailMedian)}<div class="muted small">${c.samples} 条样本 · ${c.ratio}x</div>` : '<span class="muted">—</span>';
    return `<tr>
      <td>${esc(x.name)}${x.spec ? `<div class="muted small">${esc(x.spec)}</div>` : ''}</td>
      <td class="q-price">${x.channel != null ? money(x.channel) : '<span class="muted">—</span>'}</td>
      <td class="q-price">${marketCell}</td>
      <td><span class="cred ${cls}">${esc(status)}</span></td></tr>`;
  }).join('') || '<tr><td colspan="4" class="muted">没有匹配的商品</td></tr>';
  const more = $('#qMore');
  if (more) { more.hidden = list.length <= priceLib.limit; more.textContent = `仅显示前 ${priceLib.limit} 条，还可显示 ${Math.max(0, list.length - priceLib.limit)} 条`; }
}

function seriesOf(name) {
  const s = String(name || '');
  const m = s.match(/(RTX\s?\d{4}\s?(?:Ti|SUPER)?|RX\s?\d{4}\s?(?:XT|GRE|XTX)?|i[3579][- ]?\d{3,5}[A-Z]{0,3}|Ryzen\s?\d\s?\d{4}[A-Z]*3?D?|\d{4}X3D|DDR[45]|B\d{3}M?)/i);
  return (m ? m[0] : (s.split(/\s+/)[0] || '其他')).replace(/\s+/g, ' ').toUpperCase() || '其他';
}

function renderQuotesView() {
  const root = $('#quotesRoot'); if (!root || !priceLib.data) return;
  const all = priceLibItems();
  const matched = all.filter((x) => x.rawStatus !== 'channel-only');
  const scoped = priceLib.scope === 'all' ? all : matched;
  const counts = {};
  for (const x of scoped) counts[x.category] = (counts[x.category] || 0) + 1;
  const cats = PRICE_CAT_ORDER.filter((c) => counts[c]);
  if (!cats.includes(priceLib.cat)) priceLib.cat = cats[0] || '';
  const meta = priceLib.data.meta || {};
  const stats = priceLib.data.stats || {};
  root.innerHTML = `
    <div class="price-shell">
      <aside class="price-cats" id="priceCats">
        ${cats.map((c) => `<button class="price-cat ${priceLib.cat === c ? 'active' : ''}" data-pricecat="${c}">
          <span class="pc-name">${esc(CAT_LABEL[c] || c)}</span><span class="pc-count">${counts[c]}</span></button>`).join('')}
      </aside>
      <div class="price-main">
        <div class="q-toolbar">
          <input type="search" id="qSearch" placeholder="搜索型号，例如 5060 / 9800X3D / DDR5…" value="${esc(priceLib.q)}">
          <div class="price-scope" id="priceScope">
            <button class="q-chip ${priceLib.scope === 'matched' ? 'active' : ''}" data-scope="matched">主流零件 ${matched.length}</button>
            <button class="q-chip ${priceLib.scope === 'all' ? 'active' : ''}" data-scope="all">全量报价 ${all.length}</button>
          </div>
          <span class="q-count" id="qCount"></span>
        </div>
        <div class="price-series" id="priceSeries"></div>
        <div class="glass q-layout">
          <div class="price-note">基准线来自作者提供的 批发报价单（某地区批发报价单${meta.priceDate ? ' · ' + esc(meta.priceDate) : ''}）${stats.total ? ` · 共 ${stats.total} 条，已核价 ${stats.verified ?? 0} · 待核价 ${stats.pending ?? 0}` : ''}。渠道价是批发基准线；同型号公开日均价来自航业算力型号榜（零售口径，含散卡/工包样本，仅作参照，不等同成交价）。</div>
          <div class="table-wrap"><table class="price-table">
            <thead><tr><th>型号</th><th class="num">基准价<span class="th-sub">生成 / 报价共用</span></th><th class="num">公开区间<span class="th-sub">零售口径参考</span></th><th class="num">判断</th></tr></thead>
            <tbody id="zxBody"></tbody>
          </table></div>
          <button class="ghost tiny" id="qMore" hidden>显示更多</button>
        </div>
      </div>
    </div>`;
  renderZxRows();
  renderSeriesChips();
}

function renderSeriesChips() {
  const box = $('#priceSeries');
  if (!box) return;
  const allItems = priceLibItems();
  const base = priceLib.scope === 'all' ? allItems : allItems.filter((x) => x.rawStatus !== 'channel-only');
  const inCat = base.filter((x) => !priceLib.cat || x.category === priceLib.cat);
  const map = new Map();
  for (const x of inCat) { const k = seriesOf(x.name + ' ' + (x.spec || '')); map.set(k, (map.get(k) || 0) + 1); }
  const tops = [...map.entries()].filter((kv) => kv[0]).sort((p, q) => q[1] - p[1]).slice(0, 14);
  const rows = [['', '全部系列']].concat(tops);
  box.innerHTML = rows.map(function (kv) { var k = kv[0], n = kv[1]; return '<button class="q-chip sm ' + (priceLib.series === k ? 'active' : '') + '" data-series="' + esc(k) + '">' + esc(k || '全部系列') + (k ? ' ' + n : '') + '</button>'; }).join('');
}

/* ---------- 微信小程序装机配置 ---------- */
async function loadWechatConfigs() {
  try { wechatConfigsData = await fetchData('wechat-configs.json'); renderWechatConfigs(); }
  catch { renderWechatConfigs(true); }
}
function renderWechatConfigs(failed) {
  const box = $('#wechatConfigs'); if (!box) return;
  const list = Array.isArray(wechatConfigsData) ? wechatConfigsData : (wechatConfigsData?.configs || []);
  if (!list.length) { box.innerHTML = `<div class="empty glass"><h3>${failed ? '微信配置数据未就绪' : '暂无微信小程序配置'}</h3><p>来源计划：装机猫 / 装机DIY助手 小程序公开分享配置。</p></div>`; return; }
  box.innerHTML = list.map((b, i) => {
    const parts = (b.parts || []).map((p) => `<div class="ref-part"><span>${esc(CAT_LABEL[p.category || p.cat] || p.category || p.cat || '')} · ${esc(p.name || p.model || '')}</span><span>${p.price != null ? money(p.price) : ''}</span></div>`).join('');
    return `<div class="glass ref-card" style="animation-delay:${i * 40}ms">
      <div class="plan-label">${esc(b.source || b.app || '微信小程序')}</div>
      <h3>${esc(b.title || b.name || '装机配置')}</h3>
      <div class="ref-meta">${b.total != null || b.budget != null ? '总价 ' + money(b.total ?? b.budget) : ''}${b.collectedAt ? ' · 采集于 ' + esc(fmtTime(b.collectedAt)) : ''}</div>
      ${b.note ? `<p>${esc(b.note)}</p>` : ''}
      <div class="ref-parts">${parts || `<p class="muted">${esc(b.summary || '')}</p>`}</div>
      ${b.sourceUrl ? `<p class="muted"><a href="${esc(b.sourceUrl)}" target="_blank" rel="noopener">原始分享页</a></p>` : ''}
    </div>`;
  }).join('');
}

/* ---------- 3D 效果预览（BuildCores 素材 / 结构示意） ---------- */
async function loadPreviewAssets() {
  if (previewAssetsData) return previewAssetsData;
  try { previewAssetsData = await fetchData('buildcores-assets.json'); }
  catch { previewAssetsData = { source: 'BuildCores', sourceUrl: 'https://buildcores.com/', images: [] }; }
  return previewAssetsData;
}
function pickCaseImage(assets, caseItem) {
  const imgs = assets?.images || [];
  if (!imgs.length) return null;
  const name = String(caseItem?.name || '') + ' ' + String(caseItem?.brand || '');
  return imgs.find((im) => (im.match || []).some((kw) => name.includes(kw))) || imgs[0];
}
function buildSchematicSvg(plan) {
  const items = plan?.items || {};
  const c = items.case || {}, g = items.gpu || {}, b = items.mb || {}, cool = items.cooler || {};
  const maxLen = Number(c.spec?.maxGpuLengthMm) || 360;
  const gpuLen = Math.max(140, Math.min(maxLen, Number(g.spec?.lengthMm) || 300));
  const coolH = Number(cool.spec?.heightMm) || 60;
  const maxCoolH = Number(c.spec?.maxCoolerHeightMm) || 165;
  const radMm = Number(cool.spec?.radiatorMm) || 0;
  const white = String(c.color || '').toLowerCase() === 'white';
  const rgb = !!(c.rgb || g.rgb || cool.rgb || b.rgb);
  const accent = rgb ? '#4f83ff' : '#8b97ab';
  const isAio = radMm > 0;

  // ── 真实尺寸（mm）：宽 W、深 D、高 H；等距投影，近端为 x=W 与 y=0
  const W = 200, D = 340, H = 400;
  const S = 0.66;
  const k = Math.cos(Math.PI / 6);
  const ox = 356, oy = 306;
  const P = (x, y, z) => {
    const yy = D - y; // 视角：机箱前脸朝左下
    return [ox + (x - yy) * k * S, oy + (x + yy) * 0.5 * S - z * S];
  };
  const f = (n) => n.toFixed(1);
  const poly = (pts, close = true) => pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join(' ') + (close ? ' Z' : '');
  const rect = (axis, fixed, [u0, v0], [u1, v1]) => {
    const pt = axis === 'x' ? (u, v) => P(fixed, u, v)
      : axis === 'y' ? (u, v) => P(u, fixed, v)
        : (u, v) => P(u, v, fixed);
    return poly([pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)]);
  };

  const pal = white
    ? { shell: '#ffffff', shell2: '#e8effa', edge: '#93a8c7', deep: '#cdd9ec', text: '#3f4a5f', sub: '#8592a8', mb: '#b9cbe2', mb2: '#9fb5d2' }
    : { shell: '#2f3a4e', shell2: '#232c3b', edge: '#5a6987', deep: '#141a25', text: '#e6ecf7', sub: '#9aa7bd', mb: '#3b4a63', mb2: '#31405a' };

  const wall = 10;
  const gpuX = W - 20;          // 显卡靠玻璃侧，插入主板
  const gpuThick = 52;          // 三槽厚度
  const gpuH = 122;             // 显卡高度
  const gpuZ0 = 206;
  const gpuY0 = 26, gpuY1 = Math.min(D - 24, gpuY0 + gpuLen);
  const mbY0 = 34, mbY1 = mbY0 + 244, mbZ0 = 104, mbZ1 = mbZ0 + 244;
  const psuZ1 = 92;

  // 板卡
  const mb = rect('x', gpuX + 6, [mbY0, mbZ0], [mbY1, mbZ1]);
  const mbEdge = poly([P(gpuX + 6, mbY0, mbZ1), P(gpuX + 6, mbY1, mbZ1), P(gpuX + 12, mbY1, mbZ1), P(gpuX + 12, mbY0, mbZ1)]);
  const psu = poly([P(wall, 0, 0), P(W - wall, 0, 0), P(W - wall, D * 0.7, 0), P(wall, D * 0.7, 0)]);
  const psuTop = rect('z', psuZ1, [wall, 0], [W - wall, D * 0.7]);
  const psuFace = rect('x', W - wall, [0, 0], [D * 0.7, psuZ1]);

  // 显卡：顶面/侧面/前端 RGB 灯条
  const gTop = poly([P(gpuX - gpuThick, gpuY0, gpuZ0 + gpuH), P(gpuX - gpuThick, gpuY1, gpuZ0 + gpuH), P(gpuX, gpuY1, gpuZ0 + gpuH), P(gpuX, gpuY0, gpuZ0 + gpuH)]);
  const gSide = poly([P(gpuX - gpuThick, gpuY0, gpuZ0), P(gpuX - gpuThick, gpuY1, gpuZ0), P(gpuX - gpuThick, gpuY1, gpuZ0 + gpuH), P(gpuX - gpuThick, gpuY0, gpuZ0 + gpuH)]);
  const gFace = poly([P(gpuX - gpuThick, gpuY0, gpuZ0), P(gpuX, gpuY0, gpuZ0), P(gpuX, gpuY0, gpuZ0 + gpuH), P(gpuX - gpuThick, gpuY0, gpuZ0 + gpuH)]);
  const gStrip = poly([P(gpuX - gpuThick + 4, gpuY0, gpuZ0 + gpuH - 12), P(gpuX - 4, gpuY0, gpuZ0 + gpuH - 12), P(gpuX - 4, gpuY0, gpuZ0 + gpuH - 4), P(gpuX - gpuThick + 4, gpuY0, gpuZ0 + gpuH - 4)]);
  const gBack = poly([P(gpuX - gpuThick, gpuY1, gpuZ0), P(gpuX, gpuY1, gpuZ0), P(gpuX, gpuY1, gpuZ0 + gpuH), P(gpuX - gpuThick, gpuY1, gpuZ0 + gpuH)]);
  // 主板上的插座、内存条、芯片组（让主板看得出是主板）
  const mbSocket = rect('x', gpuX + 5, [mbY0 + 96, mbZ1 - 96], [mbY0 + 168, mbZ1 - 24]);
  const mbRam = [0, 1, 2, 3].map((i) => rect('x', gpuX + 5, [mbY0 + 20 + i * 16, mbZ1 - 92], [mbY0 + 30 + i * 16, mbZ1 - 30]));
  const mbChip = rect('x', gpuX + 5, [mbY0 + 60, mbZ0 + 34], [mbY0 + 108, mbZ0 + 82]);
  const mbRamLines = mbRam.map((r) => `<path d="${r}" fill="${white ? '#6c86ab' : '#2f3b4f'}" stroke="${pal.edge}" stroke-width=".6"/>`).join('');

  // 散热
  const radW = Math.min(W - 2 * wall - 8, radMm >= 280 ? W - 2 * wall - 8 : 132);
  const radTop = isAio ? rect('z', H - 36, [wall + 4, 30], [wall + 4 + radW, D - 30]) : '';
  const radFront = isAio ? poly([P(wall + 4, D - 30, H - 36), P(wall + 4 + radW, D - 30, H - 36), P(wall + 4 + radW, D - 30, H - 8), P(wall + 4, D - 30, H - 8)]) : '';
  const fanCount = isAio ? (radMm >= 340 ? 3 : radMm >= 240 ? 2 : 1) : 0;
  const radFans = isAio ? Array.from({ length: fanCount }, (_, i) => {
    const span = (D - 60) / fanCount;
    const cy = 30 + span * (i + 0.5);
    const p = P(wall + 4 + radW * 0.5, cy, H - 40);
    return `<ellipse cx="${f(p[0])}" cy="${f(p[1])}" rx="${f(radW * 0.3 * k * S)}" ry="${f(radW * 0.3 * 0.5 * S)}" fill="none" stroke="${white ? '#6f88a8' : '#5c6d88'}" stroke-width="1.3" opacity="1"/>`;
  }).join('') : '';

  const coolPct = Math.max(0.4, Math.min(1, coolH / Math.max(1, maxCoolH)));
  const towerZ1 = mbZ0 + 120 + 60 * coolPct;
  const tower = !isAio ? (() => {
    const x0 = gpuX - 150, x1 = gpuX - 46, y0 = mbY0 + 26, y1 = y0 + 132;
    const top = poly([P(x0, y0, towerZ1), P(x0, y1, towerZ1), P(x1, y1, towerZ1), P(x1, y0, towerZ1)]);
    const face = poly([P(x0, y0, towerZ1), P(x1, y0, towerZ1), P(x1, y0, towerZ1 - 120), P(x0, y0, towerZ1 - 120)]);
    const side = poly([P(x0, y0, towerZ1), P(x0, y1, towerZ1), P(x0, y1, towerZ1 - 120), P(x0, y0, towerZ1 - 120)]);
    const fins = Array.from({ length: 8 }, (_, i) => {
      const y = y0 + 8 + (y1 - y0 - 16) * (i / 7);
      const a = P(x0 + 4, y, towerZ1), b2 = P(x1 - 4, y, towerZ1);
      return `<path d="M${f(a[0])} ${f(a[1])}L${f(b2[0])} ${f(b2[1])}" stroke="${pal.edge}" stroke-width="1" opacity=".55"/>`;
    }).join('');
    return `<path d="${side}" fill="${white ? '#d7e2f2' : '#2b3547'}" stroke="${pal.edge}" stroke-width="1"/>
      <path d="${face}" fill="${white ? '#c9d6ea' : '#232c3c'}" stroke="${pal.edge}" stroke-width="1"/>
      <path d="${top}" fill="${white ? '#e6eefb' : '#333e53'}" stroke="${pal.edge}" stroke-width="1"/>${fins}`;
  })() : '';

  // 机箱外壳
  const back = rect('y', D, [0, 0], [W, H]);
  const bottom = rect('z', 0, [0, 0], [W, D]);
  const top = rect('z', H, [0, 0], [W, D]);
  const left = rect('x', 0, [0, 0], [D, H]);
  const glass = rect('x', W, [0, 0], [D, H]);
  const front = rect('y', 0, [0, 0], [W, H]);
  const io1 = rect('y', D - 1, [24, 268], [96, 384]);
  const io2 = rect('y', D - 1, [24, 130], [70, 250]);
  const grille = Array.from({ length: 8 }, (_, i) => {
    const x = wall + 8 + (W - 2 * wall - 16) * (i / 7);
    const a = P(x, 10, H), b2 = P(x, D - 10, H);
    return `<path d="M${f(a[0])} ${f(a[1])}L${f(b2[0])} ${f(b2[1])}" stroke="${pal.edge}" stroke-width="1" opacity=".5"/>`;
  }).join('');
  const frontFan = (cz, r) => {
    const p = P(W * 0.52, 0, cz);
    return `<ellipse cx="${f(p[0])}" cy="${f(p[1])}" rx="${f(r * 0.62 * k * S)}" ry="${f(r * 0.62 * 0.5 * S)}" fill="none" stroke="${pal.edge}" stroke-width="1.2" opacity=".75"/>`;
  };

  const edge = (p0, p1, w = 1, op = 1) => `<path d="M${f(p0[0])} ${f(p0[1])}L${f(p1[0])} ${f(p1[1])}" stroke="${pal.edge}" stroke-width="${w}" opacity="${op}" fill="none"/>`;
  const edges = [
    edge(P(0, 0, 0), P(W, 0, 0)), edge(P(W, 0, 0), P(W, D, 0)), edge(P(W, D, 0), P(0, D, 0)), edge(P(0, D, 0), P(0, 0, 0)),
    edge(P(0, 0, H), P(W, 0, H)), edge(P(W, 0, H), P(W, D, H)), edge(P(W, D, H), P(0, D, H)), edge(P(0, D, H), P(0, 0, H)),
    edge(P(W, 0, 0), P(W, 0, H), 1.8), edge(P(0, 0, 0), P(0, 0, H)), edge(P(W, D, 0), P(W, D, H), 1.4), edge(P(0, D, 0), P(0, D, H)),
  ].join('');

  const mm = (v) => `${Math.round(v)}mm`;
  const tag = (x, y, z, text, dx = 0, dy = 0) => {
    const p = P(x, y, z);
    return `<g><circle cx="${f(p[0])}" cy="${f(p[1])}" r="2.2" fill="${accent}"/>
      <text x="${f(p[0] + dx)}" y="${f(p[1] + dy)}" font-size="9.5" font-weight="600" fill="${pal.text}"
        paint-order="stroke" stroke="${white ? '#ffffff' : '#101623'}" stroke-width="3" stroke-linejoin="round">${esc(text)}</text></g>`;
  };
  const dim = (p0, p1, label) => {
    const m = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
    return `<path d="M${f(p0[0])} ${f(p0[1])}L${f(p1[0])} ${f(p1[1])}" stroke="${accent}" stroke-width="1" stroke-dasharray="3 3" opacity=".9"/>
      <text x="${f(m[0])}" y="${f(m[1] - 6)}" text-anchor="middle" font-size="10" fill="${accent}">${esc(label)}</text>`;
  };

  return `<svg viewBox="0 0 520 470" role="img" aria-label="等距装机示意图：按机箱/显卡/散热真实尺寸比例生成，非厂商渲染图" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="iz-shell" x1="0" y1="0" x2="0.8" y2="1">
      <stop offset="0" stop-color="${pal.shell}"/><stop offset="1" stop-color="${pal.shell2}"/>
    </linearGradient>
    <linearGradient id="iz-glass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${white ? 'rgba(180,205,235,.14)' : 'rgba(120,150,200,.16)'}"/>
      <stop offset=".45" stop-color="rgba(255,255,255,.22)"/>
      <stop offset="1" stop-color="${white ? 'rgba(160,190,225,.14)' : 'rgba(95,125,175,.20)'}"/>
    </linearGradient>
    <linearGradient id="iz-gpu" x1="0" y1="0" x2="1" y2="0.4">
      <stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="${rgb ? '#8fb6ff' : '#b6c3d8'}"/>
    </linearGradient>
    <radialGradient id="iz-glow" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="${accent}" stop-opacity=".45"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <g>
    ${rgb ? `<ellipse cx="${f(ox - 30)}" cy="${f(oy + 150)}" rx="140" ry="110" fill="url(#iz-glow)"/>` : ''}
    <ellipse cx="${f(ox + 6)}" cy="${f(oy + 178)}" rx="132" ry="14" fill="rgba(55,85,135,.12)"/>
    <path d="${bottom}" fill="${white ? '#e6eefb' : '#1b222e'}" stroke="${pal.edge}" stroke-width="1"/>
    <path d="${back}" fill="${white ? '#eaf1fb' : '#242d3c'}" stroke="${pal.edge}" stroke-width="1"/>
    <path d="${io1}" fill="${white ? '#c9d5e8' : '#0f141d'}" stroke="${pal.edge}" stroke-width=".8"/>
    <path d="${io2}" fill="${white ? '#c9d5e8' : '#0f141d'}" stroke="${pal.edge}" stroke-width=".8"/>
    <path d="${left}" fill="url(#iz-shell)" opacity=".95" stroke="${pal.edge}" stroke-width="1.2"/>
    <path d="${psu}" fill="${white ? '#dfe9f8' : '#1a202d'}" stroke="${pal.edge}" stroke-width=".9"/>
    <path d="${psuTop}" fill="${white ? '#eff4fd' : '#2a3242'}" stroke="${pal.edge}" stroke-width=".9"/>
    <path d="${psuFace}" fill="${white ? '#d3dff1' : '#1a2130'}" stroke="${pal.edge}" stroke-width=".9"/>
    <path d="${mb}" fill="${pal.mb}" stroke="${pal.edge}" stroke-width="1"/>
    <path d="${mbEdge}" fill="${pal.mb2}" stroke="${pal.edge}" stroke-width=".8"/>
    <path d="${mbSocket}" fill="${white ? '#7c94b6' : '#39465c'}" stroke="${pal.edge}" stroke-width=".7"/>
    ${mbRamLines}
    <path d="${mbChip}" fill="${white ? '#8ba3c2' : '#333f55'}" stroke="${pal.edge}" stroke-width=".7"/>
    <path d="${rect('x', gpuX + 2, [mbY0 + 40, mbZ1 - 60], [mbY0 + 130, mbZ1 - 8])}" fill="${white ? '#c8d7ee' : '#333f55'}" stroke="${pal.edge}" stroke-width=".8"/>
    <path d="${gSide}" fill="${white ? '#8aa3c4' : '#33405a'}" stroke="${pal.edge}" stroke-width="1"/>
    <path d="${gFace}" fill="${white ? '#7e98bb' : '#2a3547'}" stroke="${pal.edge}" stroke-width="1"/>
    <path d="${gBack}" fill="${white ? '#9fb4d1' : '#2b3648'}" stroke="${pal.edge}" stroke-width=".9"/>
    <path d="${gTop}" fill="url(#iz-gpu)" stroke="${white ? '#4a6f9f' : '#5b6d8c'}" stroke-width="1.3"/>
    <path d="${gStrip}" fill="${rgb ? accent : '#9aa8bf'}" opacity=".95"/>
    ${tower}
    ${isAio ? `<path d="${radFront}" fill="${white ? '#dbe6f6' : '#222b3b'}" stroke="${pal.edge}" stroke-width="1"/>
      <path d="${radTop}" fill="${white ? '#a9bed8' : '#2b3446'}" stroke="${pal.edge}" stroke-width="1"/>${radFans}` : ''}
    <path d="${front}" fill="${white ? '#f7fafd' : '#232b3a'}" opacity=".22" stroke="${pal.edge}" stroke-width="1.2"/>
    ${frontFan(300, 120)}${frontFan(150, 120)}
    <path d="${top}" fill="${white ? '#f0f6ff' : '#202836'}" opacity=".5" stroke="${pal.edge}" stroke-width="1.2"/>
    ${grille}
    <path d="${glass}" fill="url(#iz-glass)" stroke="${white ? 'rgba(140,165,200,.7)' : 'rgba(150,175,215,.45)'}" stroke-width="1.4"/>
    <path d="${poly([P(W, 0, 0), P(W, 0, H)], false)}" stroke="rgba(255,255,255,.85)" stroke-width="2"/>
    ${edges}
    ${dim(P(gpuX, gpuY0, gpuZ0 + gpuH), P(gpuX, gpuY1, gpuZ0 + gpuH), mm(gpuLen))}
    ${tag(gpuX - gpuThick - 4, (gpuY0 + gpuY1) / 2, gpuZ0 + gpuH + 6, '显卡', -30, 14)}
    ${tag(gpuX + 8, mbY0 + 30, mbZ1 - 24, '主板', 10, 4)}
    ${tag(W * 0.5, D * 0.32, psuZ1 + 2, '电源仓', 10, 16)}
    ${isAio ? tag(wall + 12 + radW * 0.72, (D - 60) / fanCount * 0.55 + 40, H - 30, `冷排 ${mm(radMm)}`, 8, -6) : tag(gpuX - 98, mbY0 + 90, towerZ1 - 30, '风冷', -10, 10)}
  </g>
  <g font-family="inherit">
    <text x="20" y="30" font-size="13" font-weight="700" fill="${pal.text}">等距装机预览</text>
    <text x="20" y="48" font-size="10" fill="${pal.sub}">按真实尺寸比例生成 · ${white ? '白色' : '黑色'}主题</text>
    <g font-size="10">
      <text x="20" y="82" font-weight="700" fill="${pal.text}">机箱</text>
      <text x="20" y="97" fill="${pal.sub}">${esc((c.name || '未选').replace(/\s+/g, ' ').slice(0, 20))}</text>
      <text x="20" y="120" font-weight="700" fill="${pal.text}">显卡</text>
      <text x="20" y="135" fill="${pal.sub}">${mm(gpuLen)}${g.spec?.lengthMm ? '' : '（未公示）'}</text>
      <text x="20" y="158" font-weight="700" fill="${pal.text}">散热</text>
      <text x="20" y="173" fill="${pal.sub}">${isAio ? `${mm(radMm)} 水冷` : `${mm(coolH)} 风冷`}</text>
      <text x="20" y="196" font-weight="700" fill="${pal.text}">主板</text>
      <text x="20" y="211" fill="${pal.sub}">${esc((b.name || '未选').slice(0, 18))}</text>
    </g>
    <text x="20" y="446" font-size="10" fill="${pal.sub}">等距示意图，非厂商渲染图；RGB ${rgb ? '开启' : '关闭'}${isAio ? ` · 顶置 ${mm(radMm)} 冷排` : ''}</text>
  </g>
</svg>`;
}

/* 分享配置单：把方案压成 base64url，用静态 share.html 打开，无后端也能长期可读 */
function encodeSharePlan(plan) {
  const items = Object.keys(CAT_LABEL).filter((c) => (plan.items || {})[c]).map((c) => {
    const it = plan.items[c] || {};
    return {
      c: CAT_LABEL[c] || c,
      n: String(it.name || '—'),
      s: String(it.notes || (it.tags || []).slice(0, 3).join(' · ') || '').slice(0, 60),
      p: Number(it.price) || 0,
      q: Number(it.qty) || 1,
      u: String(it.url || it.link || '')
    };
  });
  const payload = {
    v: 1,
    t: String(plan.label || '配置单'),
    b: Number(plan.budget) || 0,
    tot: Number(plan.total) || 0,
    d: new Date().toISOString().slice(0, 10),
    items
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  bytes.forEach((x) => { bin += String.fromCharCode(x); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sharePlan(plan) {
  if (!STATIC_WEB) {
    toast('分享链接在网页版可用；桌面端请用「复制配置单」或「下载 Markdown」');
    return;
  }
  const code = encodeSharePlan(plan);
  const base = location.origin + location.pathname.replace(/[^/]*$/, '');
  const url = base + 'share.html?p=' + code;
  try {
    await navigator.clipboard.writeText(url);
    toast('分享链接已复制，发给朋友即可打开');
  } catch {
    prompt('复制下面的分享链接：', url);
  }
}

async function open3dPreview(idx) {
  const plan = state.plans?.[idx]; if (!plan) return;
  const box = $('#preview3d'); if (!box) return;
  const caseItem = plan.items?.case || {};
  const assets = await loadPreviewAssets();
  const pick = pickCaseImage(assets, caseItem);
  const media = pick
    ? (pick.kind === 'embed'
      ? `<iframe class="preview-frame" loading="lazy" src="${esc(pick.url)}" allowfullscreen></iframe>`
      : `<img class="preview-frame" src="${esc(pick.url)}" alt="${esc(pick.name || caseItem.name || '机箱预览')}" loading="lazy">`)
    : `<div class="preview-frame" style="padding:0;overflow:hidden">${buildSchematicSvg(plan)}</div>`;
  box.innerHTML = `<div class="glass mk-block" style="padding:20px;margin-top:16px">
    <div class="mk-head" style="margin:0 0 10px">
      <h2>3D 效果预览</h2>
      <button class="ghost tiny" data-preview-close="1">收起预览</button>
    </div>
    ${media}
    <p class="preview-note">${esc(pick?.note || (pick ? '素材来源见下方' : '以下为按机箱/显卡/散热真实尺寸生成的等距示意图，非厂商渲染图'))}${assets?.source || assets?.sourceUrl ? ` · 来源：${assets.sourceUrl ? `<a href="${esc(assets.sourceUrl)}" target="_blank" rel="noopener">${esc(assets.source || 'BuildCores')}</a>` : esc(assets.source || '')}` : ''}</p>
  </div>`;
  box.scrollIntoView({ behavior: scrollBehavior(), block: 'nearest' });
}
function priceSourceLabel(item) {
  if (item?.sourceLabel) return item.sourceLabel;
  if (item?.priceSource) return item.priceSource;
  if (item?.source) return String(item.source);
  const n = (state.quotes || []).filter((q) => q.partId === item?.id).length;
  if (n) return `已导入报价 ${n} 条`;
  return item?.category ? '参考行情·批发基准' : '';
}

/* ---------------- 价格中枢（全软件唯一价格来源） ---------------- */
const PRICE_STORE = { items: new Map(), meta: null, stats: null, checks: new Map(), loaded: false };

async function loadPriceIndex(force = false) {
  if (PRICE_STORE.loaded && !force) return PRICE_STORE;
  try {
    const r = await api('/api/price-index');
    if (r && Array.isArray(r.items)) {
      PRICE_STORE.items = new Map(r.items.map((x) => [x.id, x]));
      PRICE_STORE.meta = r.meta || null;
      PRICE_STORE.stats = r.stats || null;
      PRICE_STORE.loaded = true;
    }
  } catch { /* 离线时退回本地零件价 */ }
  try {
    const chk = await fetchData('price-check.json');
    if (chk && Array.isArray(chk.items)) PRICE_STORE.checks = new Map(chk.items.map((x) => [x.id, x]));
  } catch { /* 核价样本缺失时不影响基准价 */ }
  try { populateBrandSelectors(); } catch { /* 品牌填充失败不影响价格 */ }
  return PRICE_STORE;
}

// 把零件库里的真实品牌灌进「预算与偏好」的品牌下拉，避免用户只能看到「不限」
function populateBrandSelectors() {
  // 统一走 fillBrandSelects：注册新厂牌 + 只填没被 BrandPicker 接管的原生 select
  try { fillBrandSelects(); } catch { /* ignore */ }
}
function gpuVendorOf(name) {
  const n = String(name || '');
  if (/RTX|GTX|GeForce/i.test(n)) return 'NVIDIA';
  if (/RX\b|Radeon/i.test(n)) return 'AMD';
  if (/Arc\b/i.test(n)) return 'Intel';
  return '';
}

function priceMetaOf(id) { return PRICE_STORE.items.get(id) || null; }

const CRED_CLASS = { ok: 'ok', low: 'warn', high: 'warn', 'too-low': 'bad', 'too-high': 'bad', unknown: 'muted', invalid: 'muted' };

// 一条价格 = 现在的有效价 + 为什么是这个价 + 可信度。所有页面都用它，不再各算各的。
function priceChip(item) {
  if (!item) return '';
  const meta = item.priceMeta || priceMetaOf(item.id);
  const cred = item.credibility || null;
  const bits = [];
  if (meta?.channel) bits.push(`批发基准 ${money(meta.channel)}${meta.channelLabel ? '（' + esc(meta.channelLabel) + '）' : ''}`);
  else if (meta && meta.status === 'pending') bits.push('基准表无对应行 · 待核价');
  if (cred && cred.verdict && cred.verdict !== 'unknown') bits.push(`${esc(cred.label || '')}${cred.channel ? ' · 基准 ' + money(cred.channel) : ''}`);
  if (item.manualPrice) bits.push('手动价');
  if (meta?.status === 'user' || item.priceBasis === 'user') bits.push('用户价');
  return bits.filter(Boolean).map((t) => `<span class="price-basis">${t}</span>`).join('');
}

function credBadge(item) {
  const cred = item?.credibility;
  if (!cred || !cred.verdict || cred.verdict === 'unknown') {
    return item?.priceMeta && !item.priceMeta.channel ? '<span class="cred muted" title="基准表里没有对应行，价格待核">待核价</span>' : '';
  }
  const cls = CRED_CLASS[cred.verdict] || 'muted';
  return `<span class="cred ${cls}" title="${esc(cred.detail || '')}">${esc(cred.label || '')}</span>`;
}

async function checkPriceLive(id, price) {
  try { return await api('/api/price/check', { method: 'POST', body: { id, price }, timeout: 15000 }); }
  catch { return null; }
}

async function persistPrice(id, price, note = '') {
  try {
    const r = await api('/api/price/' + encodeURIComponent(id), { method: 'POST', body: { price, note }, timeout: 15000 });
    if (r?.ok) { await loadPriceIndex(true); return true; }
  } catch { /* 离线时只改当前方案 */ }
  return false;
}

/* ---------------- 抽配置小游戏 ---------------- */
let slotRevealed = false;
function pickRandom(arr) { return arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : null; }
function setReelText(cat, text) {
  const b = document.querySelector(`#slotReels .reel[data-slot="${cat}"] b`);
  if (b) b.textContent = text;
}
function renderSlotResult(build, compat, label) {
  const box = $('#slotResult'); if (!box) return;
  const rows = ['cpu', 'gpu', 'mb', 'ram', 'ssd', 'psu', 'case', 'cooler'].filter((c) => build[c]).map((c) => {
    const it = build[c];
    return `<div class="slot-check-line"><b>${esc(CAT_LABEL[c] || c)}</b><span>${esc(it.name || '')}</span></div>`;
  }).join('');
  const issues = (compat.issues || []).map((i) => `<div class="slot-check-line slot-block">✕ ${esc(i.message || i)}</div>`).join('');
  const warns = (compat.warnings || []).map((i) => `<div class="slot-check-line"><span>▲ ${esc(i.message || i)}</span></div>`).join('');
  box.innerHTML = `<div class="glass">
    <div class="card-head"><h3>${compat.ok ? '能点亮' : '点不亮'} · ${esc(label || '随机配置')}</h3><span class="meta-pill ${compat.ok ? 'ok' : 'warn'}">${compat.ok ? '兼容通过' : '存在不兼容'}</span></div>
    ${rows}${issues}${warns}
    <p class="muted">${compat.ok ? '小浣熊表示这电脑能开机，原地开跳。' : '灭霸表示这电脑装不起来，他不跟你们玩了。'}</p>
  </div>`;
}
function stopDance() {
  const rc = $('#raccoon'); if (rc) rc.classList.remove('dancing');
  const th = $('#thanos'); if (th) th.classList.remove('leaving', 'talking');
}
function playSpinTone(ok) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = playSpinTone.ctx || (playSpinTone.ctx = new AC());
    const now = ctx.currentTime;
    if (ok) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, now + i * 0.12);
        g.gain.exponentialRampToValueAtTime(0.13, now + i * 0.12 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.22);
        o.connect(g); g.connect(ctx.destination); o.start(now + i * 0.12); o.stop(now + i * 0.12 + 0.25);
      });
    } else {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(220, now); o.frequency.exponentialRampToValueAtTime(70, now + 0.6);
      g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.1, now + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
      o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.7);
    }
  } catch { /* ignore */ }
}
function speakGame(text) {
  try {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN'; u.rate = 0.95; u.pitch = 1.05;
    window.speechSynthesis.speak(u);
  } catch { /* ignore */ }
}
async function buildSlotCompatible() {
  try {
    const { parser, recommend } = await getEngine();
    const budgets = [4500, 6500, 8000, 10000, 13000, 16000];
    const b = pickRandom(budgets);
    const text = `${b} 游戏 性能优先`;
    const req = parser.parseRequest(text);
    const res = recommend.generatePlans(state.parts, req);
    const plan = res?.plans?.[0];
    if (plan?.items) return plan.items;
  } catch { /* ignore */ }
  return null;
}
async function spinSlot() {
  if (state.slotBusy) return;
  const btn = $('#slotSpinBtn'); const status = $('#slotStatus');
  state.slotBusy = true; slotRevealed = true;
  setLoading(btn, true);
  stopDance();
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  const rcSpeech = $('#raccoonSpeech'); const thSpeech = $('#thanosSpeech');
  if (rcSpeech) rcSpeech.textContent = '转起来了……';
  if (thSpeech) thSpeech.textContent = '';
  const box = $('#slotResult'); if (box) box.innerHTML = '';
  const reels = $('#slotReels'); reels?.classList.add('spinning');
  if (status) status.textContent = '老虎机转起来了……';
  const byCat = {};
  for (const p of state.parts || []) { (byCat[p.category] ||= []).push(p); }
  const spinCells = ['cpu', 'gpu', 'mb', 'ram', 'psu'];
  const spinTimer = setInterval(() => {
    for (const c of spinCells) {
      const p = pickRandom(byCat[c]);
      if (p) setReelText(c, p.name);
    }
  }, 70);
  await new Promise((r) => setTimeout(r, 1900));
  clearInterval(spinTimer); reels?.classList.remove('spinning');
  // 一半概率用推荐引擎组合出可点亮配置，一半完全随机（可能能点亮、也可能翻车）
  let build = null;
  const wantGood = Math.random() < 0.5;
  if (wantGood) build = await buildSlotCompatible();
  if (!build) {
    build = {
      cpu: pickRandom(byCat.cpu), mb: pickRandom(byCat.mb), ram: pickRandom(byCat.ram),
      gpu: pickRandom(byCat.gpu), ssd: pickRandom(byCat.ssd), psu: pickRandom(byCat.psu),
      case: pickRandom(byCat.case), cooler: pickRandom(byCat.cooler),
    };
    if (Math.random() < 0.35) build.gpu = null; // 有时没显卡，若 CPU 没核显就会翻车
  }
  for (const c of spinCells) setReelText(c, build?.[c]?.name || '—');
  let compat = { ok: false, issues: [{ message: '没有抽到可用零件' }], warnings: [] };
  try {
    const { compat: compatMod } = await getEngine();
    compat = compatMod.checkBuild(build || {});
  } catch { /* ignore */ }
  const rc = $('#raccoon'); const th = $('#thanos');
  if (compat.ok) {
    if (rc) rc.classList.add('dancing');
    if (rcSpeech) rcSpeech.textContent = '咋口咋口～能点亮！跳！';
    playSpinTone(true);
    speakGame('咋口咋口，咋口咋口，能点亮');
    if (status) status.textContent = '兼容通过：小浣熊开跳！';
  } else {
    if (th) th.classList.add('leaving', 'talking');
    if (thSpeech) thSpeech.textContent = '我不跟你们玩了，你们都欺负我。';
    if (rcSpeech) rcSpeech.textContent = '这把翻车了……';
    playSpinTone(false);
    speakGame('我不跟你们玩了，你们都欺负我');
    if (status) status.textContent = '装不起来：灭霸走了。';
  }
  renderSlotResult(build || {}, compat, '老虎机结果');
  state.slotBusy = false;
  setLoading(btn, false);
}
function initSlot() {
  if (slotRevealed) return;
  slotRevealed = true;
  const byCat = {};
  for (const p of state.parts || []) { (byCat[p.category] ||= []).push(p); }
  for (const c of ['cpu', 'gpu', 'mb', 'ram', 'psu']) {
    const p = pickRandom(byCat[c]);
    if (p) setReelText(c, p.name);
  }
}

/* ---------------- 事件绑定 ---------------- */
function bind() {
  $$('.nav-btn, .tab-btn, [data-tab].mt-item').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  $('#planBtn')?.addEventListener('click', () => handleGenerate());
  $('#flowPlatforms')?.addEventListener('change', () => {
    state.flowSelTouched = true;
    state.selectedPlatforms = new Set(Array.from($$('#flowPlatforms input:checked')).map((x) => x.value));
    updatePlanGate();
  });
  $('#slotSpinBtn')?.addEventListener('click', () => { spinSlot(); });
  $('#planInput')?.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') handleGenerate(); });
  $('#quickChips')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip'); if (!chip) return;
    handleGenerate(chip.dataset.text);
  });
  $('#planResults')?.addEventListener('click', async (e) => {
    const itemBtn = e.target.closest('[data-item-action]');
    if (itemBtn) {
      const idx = Number(itemBtn.dataset.idx); const cat = itemBtn.dataset.cat; const act = itemBtn.dataset.itemAction;
      if (act === 'edit') openItemEditor(idx, cat);
      else if (act === 'compare') openItemCompare(idx, cat);
      else if (act === 'apply') applyItemEdit(idx, cat);
      else if (act === 'fetch') fetchItemPrice(idx, cat);
      else if (act === 'close') closeItemEditor();
      else if (act === 'review') {
        const item = state.plans?.[idx]?.items?.[cat];
        if (item) fetchPartReview(item.id);
      }
      return;
    }
    const btn = e.target.closest('[data-plan-action]'); if (!btn) return;
    const plan = state.plans[Number(btn.dataset.idx)]; if (!plan) return;
    if (btn.dataset.planAction === 'copy') copyText(planToMarkdown(plan));
    else if (btn.dataset.planAction === 'download') downloadMarkdown(plan);
    else if (btn.dataset.planAction === 'save') savePlan(plan);
    else if (btn.dataset.planAction === 'preview') open3dPreview(Number(btn.dataset.idx));
    else if (btn.dataset.planAction === 'share') sharePlan(plan);
  });

  // 改价时实时核价：这个价格「是 / 否 / 中性」——只判断可信度，不替用户决定价格
  let credTimer = null;
  $('#planResults')?.addEventListener('input', (e) => {
    if (!e.target.classList.contains('ie-price')) return;
    const box = e.target.closest('.item-editor'); if (!box) return;
    const credBox = box.querySelector('.ie-cred'); if (!credBox) return;
    const partId = box.querySelector('.ie-part')?.value || credBox.dataset.partId;
    const price = Number(e.target.value);
    clearTimeout(credTimer);
    credBox.innerHTML = '<span class="muted">核价中…</span>';
    credTimer = setTimeout(async () => {
      const r = await checkPriceLive(partId, price);
      if (!r) { credBox.innerHTML = '<span class="muted">离线，无法核价</span>'; return; }
      credBox.innerHTML = `<span class="cred ${CRED_CLASS[r.verdict] || 'muted'}">${esc(r.label || '')}</span> <span class="muted">${esc(r.detail || '')}</span>`;
    }, 350);
  });
  $('#planResults')?.addEventListener('change', (e) => {
    if (!e.target.classList.contains('ie-part')) return;
    const box = e.target.closest('.item-editor'); if (!box) return;
    const part = (state.parts || []).find((p) => p.id === e.target.value);
    const priceInput = box.querySelector('.ie-price');
    if (part && priceInput) {
      priceInput.value = Number(part.price) || 0;
      priceInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  // 行情天梯 / 配件报价库 / 3D 预览
  $('#marketSeg')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mk]'); if (!b) return;
    marketTab = b.dataset.mk; renderMarketView();
  });
  $('#marketRoot')?.addEventListener('click', (e) => {
    const tc = e.target.closest('[data-tcat]');
    if (tc) { trendFilter = tc.dataset.tcat || 'all'; trendGroup = ''; renderTrendBlock(); return; }
    const tg = e.target.closest('[data-tgroup]');
    if (tg) { trendGroup = tg.dataset.tgroup || ''; renderTrendBlock(); return; }
    const ts = e.target.closest('[data-tierseries]');
  if (ts) { tierSeries = ts.dataset.tierseries || ''; renderMarketView(); return; }
  const ms = e.target.closest('[data-mpseries]');
    if (ms) { mpSeries = ms.dataset.mpseries || 'all'; renderTrendBlock(); return; }
    const b = e.target.closest('[data-range]'); if (!b) return;
    chartRange = b.dataset.range; renderMarketView();
  });
  $('#quotesRoot')?.addEventListener('input', (e) => {
    if (e.target.id === 'qSearch') {
      priceLib.q = e.target.value; priceLib.limit = 120;
      const q = priceLib.q.trim().toLowerCase();
      if (q) {
        const pool = priceLibItems().filter((x) => priceLib.scope === 'all' || x.rawStatus !== 'channel-only');
        const hit = (x) => (x.name + ' ' + x.spec).toLowerCase().includes(q);
        const inCat = priceLib.cat ? pool.filter((x) => x.category === priceLib.cat && hit(x)).length : 1;
        if (!inCat && pool.some(hit)) {
          priceLib.cat = '';
          $$('.price-cat').forEach((b) => b.classList.toggle('active', !b.dataset.pricecat));
        }
      }
      renderZxRows();
    }
  });
  $('#quotesRoot')?.addEventListener('click', (e) => {
  const ser = e.target.closest?.('[data-series]');
  if (ser) { priceLib.series = ser.dataset.series || ''; renderQuotesView(); return; }
    const sc = e.target.closest('[data-scope]');
    if (sc) { priceLib.scope = sc.dataset.scope || 'matched'; priceLib.limit = 120; renderQuotesView(); return; }
    const cat = e.target.closest('[data-pricecat]');
    if (cat) { priceLib.cat = cat.dataset.pricecat || ''; priceLib.limit = 120; if (priceLib.q) priceLib.q = ''; renderQuotesView(); return; }
    if (e.target.closest('#qMore')) { priceLib.limit += 120; renderZxRows(); }
  });
  $('#preview3d')?.addEventListener('click', (e) => {
    if (e.target.closest('[data-preview-close]')) { const box = $('#preview3d'); if (box) box.innerHTML = ''; }
  });

  $('#fFetchLive')?.addEventListener('change', updatePlanGate);
  $('#refGrid')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ref-apply]'); if (!b) return;
    applyRefBuild(Number(b.dataset.refApply));
  });
  $('#luckyChip')?.addEventListener('click', () => {
    const n = (state.references?.builds || []).length;
    if (!n) { toast('参考配置还没加载好，稍等一下'); return; }
    applyRefBuild(Math.floor(Math.random() * n));
  });
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-preset]');
    if (!chip) return;
    const text = chip.dataset.text || '';
    const input = $('#planInput'); if (input) input.value = text;
    handleGenerate(text);
  });

  $('#detectBtn')?.addEventListener('click', handleDetect);

  $('#platformCards')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-login-platform]'); if (!btn) return;
    handleLiveLogin(btn.dataset.loginPlatform).then(async () => {
      try { const live = await api('/api/live/platforms'); state.live.platforms = live.platforms || []; renderPlatformCards(); } catch { /* ignore */ }
    });
  });
  $('#liveSearchBtn')?.addEventListener('click', handleLiveSearch);
  $('#liveQuery')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') handleLiveSearch(); });

  $('#qAddBtn')?.addEventListener('click', addQuoteManual);
  $('#importBtn')?.addEventListener('click', importQuotesBatch);
  $('#refreshApiBtn')?.addEventListener('click', refreshApiQuotes);
  $('#mRefresh')?.addEventListener('click', refreshCatalog);
  $('#mSearch')?.addEventListener('input', filterParts);
  $('#mCategory')?.addEventListener('change', filterParts);

  $('#partsTable')?.addEventListener('click', (e) => {
    const rv = e.target.closest('[data-review-part]');
    if (rv) { fetchPartReview(rv.dataset.reviewPart); return; }
    const btn = e.target.closest('[data-quote-part]'); if (!btn) return;
    const sel = $('#qPart'); if (sel) sel.value = btn.dataset.quotePart;
    $('#qPrice')?.focus();
    toast('已选中零件，填写价格即可添加报价');
  });

  $('#quotesTable')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-quote]'); if (!btn) return;
    const id = btn.dataset.delQuote;
    if (state.offline) {
      state.quotes = state.quotes.filter((q) => q.id !== id); state.parts = localEffectiveParts(); saveCache(); renderMarketData(); toast('已删除本地报价'); return;
    }
    try {
      await api('/api/quotes/' + encodeURIComponent(id), { method: 'DELETE' });
      await refreshCatalog(); toast('报价已删除');
    } catch (err) { toast('删除失败：' + (err.message || err)); }
  });

  $('#savedList')?.addEventListener('click', async (e) => {
    const view = e.target.closest('[data-view-saved]');
    const copy = e.target.closest('[data-copy-saved]');
    const del = e.target.closest('[data-del-saved]');
    if (view) {
      const b = state.saved.find((x) => x.id === view.dataset.viewSaved); if (!b?.plan) return;
      state.plans = [b.plan]; renderPlans(state.plans); renderParse(state.parsed = b.request || b.plan.request || null);
      if (b.request || b.plan.request) { state.lastQuery = b.request?.originalText || ''; }
      $('#parseResult').scrollIntoView({ behavior: scrollBehavior() }); switchTab('plan');
      return;
    }
    if (copy) {
      const b = state.saved.find((x) => x.id === copy.dataset.copySaved); if (b) copyText(b.markdown || planToMarkdown(b.plan || {}));
      return;
    }
    if (del) {
      const b = state.saved.find((x) => x.id === del.dataset.delSaved); if (!b) return;
      if (!confirm(`删除「${b.name || b.id}」？`)) return;
      if (state.offline || String(b.id).startsWith('saved-local-')) {
        state.saved = state.saved.filter((x) => x.id !== b.id);
        if (!state.offline) { try { await api('/api/saved/' + encodeURIComponent(b.id), { method: 'DELETE' }); } catch { /* local only */ } }
        saveCache(); renderSaved(); toast('已删除'); return;
      }
      try { await api('/api/saved/' + encodeURIComponent(b.id), { method: 'DELETE' }); state.saved = state.saved.filter((x) => x.id !== b.id); saveCache(); renderSaved(); toast('已删除'); }
      catch (err) { toast('删除失败：' + (err.message || err)); }
    }
  });

  $('#netInfo')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-copy-net]'); if (btn) copyText(btn.dataset.copyNet);
  });

  $('#wxTestBtn')?.addEventListener('click', async () => {
    const text = $('#wxText')?.value?.trim() || '帮助';
    const out = $('#wxReply'); if (out) out.textContent = '发送中…';
    try {
      if (state.offline) throw new Error('离线模式无法测试公众号回复');
      const r = await api('/api/wechat/query', { method: 'POST', body: { text } });
      if (out) out.textContent = r.reply || '（空回复）';
    } catch (err) { if (out) out.textContent = '失败：' + (err.message || err); }
  });

  // PWA 安装
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); deferredPrompt = e;
    const btn = $('#installBtn'); if (btn) btn.hidden = false;
  });
  $('#installBtn')?.addEventListener('click', async () => {
    if (!deferredPrompt) { toast('请用浏览器菜单“添加到主屏幕 / 安装应用”'); return; }
    deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => {});
    deferredPrompt = null; $('#installBtn').hidden = true;
  });
  window.addEventListener('appinstalled', () => { toast('已安装到设备'); $('#installBtn').hidden = true; });
}

async function init() {
  if (STATIC_WEB) {
    const steps = $$('.flow-step');
    const labels = ['填写需求', '加载参考行情', '分析价格与兼容', '生成配置'];
    steps.forEach((el, i) => {
      el.innerHTML = `<i>${i + 1}</i><span>${labels[i] || el.textContent}</span>`;
    });
    const sub = $('.hero.compact .sub');
    if (sub) sub.textContent = '网页版：内置参考行情 + 手动录入/导入报价，在浏览器本地生成兼容配置单、帧数预测与方案建议。平台登录抓价与抖音评测请使用电脑版。';
    const btnLabel = $('#planBtn .btn-label');
    if (btnLabel) btnLabel.textContent = '生成本地配置';
    document.body.classList.add('static-web');
  }
  bind();
  try {
    if (/[?&]nomask=1/.test(location.search)) document.documentElement.classList.add('qa-noanim');
  } catch { /* ignore */ }
  await loadAll();
  loadWechatConfigs();
  applyHash();
  window.addEventListener('hashchange', applyHash);
  initSlot();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  // 周期刷新平台登录状态（仅在线且页面可见时，避免后台空转掉帧）
  let livePolling = false;
  const refreshLiveStatus = async () => {
    if (state.offline || document.hidden || livePolling) return;
    livePolling = true;
    try {
      const live = await api('/api/live/platforms', { timeout: 8000 });
      const sig = JSON.stringify(live.platforms);
      if (sig !== JSON.stringify(state.live.platforms)) { state.live.platforms = live.platforms || []; state.live.engine = live.engine || ''; renderPlatformCards(); }
    } catch { /* ignore */ } finally { livePolling = false; }
  };
  setInterval(refreshLiveStatus, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshLiveStatus(); });
}

initWelcome();
initLiveTools();
init();

/* ---------- 欢迎页 / 免责声明（作者标签 + 声明，去抖音看看） ---------- */
function initWelcome() {
  // 截图/自动化预览用：?nowelcome 跳过欢迎层，正常启动不受影响
  if (String(location.search).includes('nowelcome')) return;
  // 2.8 起由「封面 + 冷启动动画」接管，旧欢迎层只在没有封面时兜底
  if (document.getElementById('cover') || document.getElementById('boot')) return;
  const mask = $('#welcomeMask');
  if (!mask) return;
  const KEY = 'pcb-welcome-seen-v2';
  const open = () => { mask.hidden = false; document.body.classList.add('welcome-open'); };
  const enter = (e) => {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    mask.hidden = true;
    document.body.classList.remove('welcome-open');
    try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ }
    location.hash = '#plan';
    document.querySelector('#planInput')?.focus();
  };
  $('#welcomeClose')?.addEventListener('click', enter);
  $('#welcomeStart')?.addEventListener('click', enter);
  $('#welcomeLater')?.addEventListener('click', enter);
  mask.addEventListener('click', (e) => { if (e.target === mask) enter(); });
  const openDecl = (e) => { e.preventDefault(); open(); $('#welcomeDisclaimer')?.removeAttribute('hidden'); };
  $('#footerDisclaimer')?.addEventListener('click', openDecl);
  $('#footerDisclaimerPage')?.addEventListener('click', openDecl);
  $('#welcomeDeclClose')?.addEventListener('click', (e) => { e.preventDefault(); $('#welcomeDisclaimer')?.setAttribute('hidden', ''); });
  $('#welcomeDisclaimer')?.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  let seen = false;
  try { seen = localStorage.getItem(KEY) === '1'; } catch { /* ignore */ }
  if (!seen) setTimeout(open, 400);
}

async function refreshLiveSessions() {
  const box = $('#liveSessions');
  if (!box || STATIC_WEB) return;
  try {
    const r = await api('/api/live/sessions', { timeout: 8000 });
    const dirEl = $('#liveSessionsDir');
    if (dirEl) dirEl.textContent = `保存目录：${r.dir || '—'}（共 ${r.total || 0} 份）`;
    if (!r.files || !r.files.length) { box.innerHTML = '<div class="muted">还没有抓价记录，抓一次就会自动保存到这里。</div>'; return; }
    box.innerHTML = r.files.map((f) => `<div class="ls-row">
      <div class="ls-name"><strong>${esc(f.name)}</strong><small>${esc(f.query || '未记录查询')} · ${f.total || 0} 条 · ${(f.bytes / 1024).toFixed(1)}KB · ${esc(f.savedAt || '')}</small></div>
      <a class="ls-dl" href="/api/live/sessions/file?name=${encodeURIComponent(f.name)}" download>下载</a>
    </div>`).join('');
  } catch { /* ignore */ }
}

function initLiveTools() {
  $('#liveOpenDir')?.addEventListener('click', async () => {
    try {
      const r = await api('/api/open-dir', { method: 'POST', body: { target: 'live-sessions' } });
      toast(r.manual ? `保存目录：${r.dir}` : '已打开保存目录');
    } catch (err) { toast('打不开目录：' + (err.message || err)); }
  });
  refreshLiveSessions();
}


/* ---------- 2.6.4 交互与可达性：快捷键 / 首屏主操作 / 参数折叠 ---------- */
function initUI() {
  // 回到顶部：长页面（报价库 1900+ 行、参考配置 26 张卡）一键回顶
  if (!$('#toTop')) {
    const btn = document.createElement('button');
    btn.id = 'toTop'; btn.type = 'button'; btn.className = 'to-top'; btn.innerHTML = '回到顶部';
    btn.setAttribute('aria-label', '回到页面顶部');
    document.body.appendChild(btn);
    btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    const onScroll = () => btn.classList.toggle('show', window.scrollY > 640);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }
  const ta = $('#planInput');
  const autosize = () => { if (!ta) return; ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 220) + 'px'; };
  if (ta) ta.addEventListener('input', autosize);
  const prefToggle = $('#prefToggle');
  const prefPanel = $('#prefPanel');
  if (prefToggle && prefPanel) prefToggle.addEventListener('click', () => {
    const collapsed = prefPanel.classList.toggle('pref-collapsed');
    prefToggle.textContent = collapsed ? '展开参数' : '收起参数';
    prefToggle.setAttribute('aria-expanded', String(!collapsed));
  });
  const TABS = ['plan', 'market', 'quotes', 'reference', 'detect', 'game', 'saved'];
  const openTab = (tab) => { const btn = document.querySelector(`.nav-btn[data-tab="${tab}"]`); if (!btn) return; btn.click(); btn.scrollIntoView({ inline: 'center', block: 'nearest' }); };
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || !!e.target?.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); $('#planBtn')?.click(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ta?.focus(); return; }
    if (e.altKey && /^[1-7]$/.test(e.key)) { e.preventDefault(); openTab(TABS[Number(e.key) - 1]); return; }
    if (!typing && e.key === '/') { e.preventDefault(); ta?.focus(); return; }
    if (e.key === 'Escape') { const mask = $('#welcomeMask'); if (mask && !mask.hidden) $('#welcomeClose')?.click(); }
  });
  try {
    const m = String(location.hash || '').match(/^#(plan|market|quotes|reference|detect|game|saved)/);
    if (m) openTab(m[1]);
  } catch { /* ignore */ }
  const planBtn = $('#planBtn');
  if (planBtn) planBtn.addEventListener('click', () => {
    const box = $('#planResults');
    if (!box) return;
    const obs = new MutationObserver(() => {
      if (box.querySelector('.plan-card')) { obs.disconnect(); setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }
    });
    obs.observe(box, { childList: true, subtree: true });
    setTimeout(() => obs.disconnect(), 25000);
  }, { capture: true });
}
initUI();
initPerf();
renderDisputes();
bindImportBar();


document.addEventListener('click', (e) => {
  const pick = e.target.closest?.('[data-pick-saved]');
  if (pick) { const id = pick.dataset.pickSaved; if (state.savedPick.has(id)) state.savedPick.delete(id); else state.savedPick.add(id); renderSaved(); return; }
  if (e.target.closest?.('[data-saved-compare]')) { renderSavedCompare(); return; }
  if (e.target.closest?.('[data-saved-clear]')) { state.savedPick.clear(); renderSaved(); const box = $('#savedCompareBox'); if (box) box.innerHTML = ''; return; }
});


/* 预算来源跟随最后一次操作：文本改了就以文本为准，表单改了就以表单为准 */
document.addEventListener('input', (e) => {
  const t = e.target;
  if (!t) return;
  if (t.id === 'planInput') { budgetSource = 'text'; return; }
  if (t.id === 'fBudget' || t.id === 'fBudgetRange') { budgetSource = 'form'; }
}, true);
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-budget]')) budgetSource = 'form';
}, true);

/* 生成成功后把实际生效预算回填到表单，界面上看到的就是本次用的预算 */
window.__pcbSyncBudget = function (budget) {
  const b = Number(budget);
  if (!b) return;
  const num = $('#fBudget'); const range = $('#fBudgetRange');
  if (num) num.value = String(b);
  if (range) {
    if (b < Number(range.min)) range.min = String(Math.max(1000, Math.floor(b / 100) * 100));
    if (b > Number(range.max)) range.max = String(Math.ceil(b / 1000) * 1000);
    range.value = String(b);
  }
};
