/* 首页多平台实时抓价面板
   真实抓取：/api/live/search 逐件发起，本轮只用真实结果；
   来源标识三态：实时抓取 / 本地缓存兜底（用户手填报价）/ 未登录无实时价。
   绝不用本地数据冒充实时。 */

const $ = (s, r = document) => r.querySelector(s);
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CAT_ORDER = [
  ['gpu', '显卡'], ['cpu', 'CPU'], ['mb', '主板'], ['ram', '内存'], ['ssd', '固态'],
  ['psu', '电源'], ['cooler', '散热'], ['case', '机箱'], ['monitor', '显示器']
];

const DEFAULT_WATCH = [
  { cat: 'gpu', query: 'RTX 5060' },
  { cat: 'cpu', query: '7500F' },
  { cat: 'mb', query: 'B650M' },
  { cat: 'ram', query: 'DDR5 6000 16G' },
  { cat: 'ssd', query: 'TiPlus7100 1TB' },
  { cat: 'psu', query: '650W 金牌' }
];

const state = {
  expanded: new Set(CAT_ORDER.map(([k]) => k)),
  onlyMin: true,
  groups: new Map(),      // cat -> { query, platforms: [{id,name,ok,error,note,items,ts,source}] }
  running: false,
  selected: new Set(),
  logged: new Map(),
  error: ''
};

const root = () => $('#livePanel');

export function initLivePanel() {
  const panel = root();
  if (!panel) return;
  panel.innerHTML = `
    <div class="lp-head">
      <div class="lp-title"><span class="dot"></span><h2>实时抓价</h2><span class="lp-sub" id="lpSub">按配件分组 · 先返回先渲染</span></div>
      <div class="lp-tools">
        <div class="lp-legend" aria-hidden="true">
          <span><i class="rg-live"></i>实时抓取</span>
          <span><i class="rg-cache"></i>本地兜底</span>
          <span><i class="rg-mock"></i>模拟数据</span>
        </div>
        <label class="switch-line" title="只看各平台最低价"><input type="checkbox" id="lpOnlyMin" ${state.onlyMin ? 'checked' : ''}>只看最低价</label>
        <button class="ghost tiny" id="lpRefresh" type="button">刷新抓价</button>
      </div>
      <div class="lp-login" id="lpLogin"></div>
    </div>
    <div class="lp-body" id="liveBody" aria-live="polite"></div>`;
  $('#lpOnlyMin')?.addEventListener('change', (e) => { state.onlyMin = e.target.checked; render(); });
  $('#lpRefresh')?.addEventListener('click', () => refresh({ forceLoginPrompt: true }));
  document.addEventListener('pcb:plan-generated', () => refresh());
  loadPlatforms();
  render();
  // 首屏自动抓取一次真实数据（未登录则明确提示，不伪造）
  setTimeout(() => refresh(), 900);
}

async function loadPlatforms() {
  try {
    const r = await fetch('/api/live/platforms').then((x) => x.json());
    const list = r.platforms || [];
    state.logged = new Map(list.map((p) => [p.id, p]));
    const sel = [...document.querySelectorAll('#flowPlatforms input[type=checkbox]')].filter((i) => i.checked).map((i) => i.value);
    state.selected = new Set(sel.length ? sel : list.filter((p) => p.loggedIn).map((p) => p.id));
    renderLogin(list);
  } catch {
    state.logged = new Map();
    renderLogin([]);
  }
}

function renderLogin(list) {
  const box = $('#lpLogin');
  if (!box) return;
  const names = { jd: '京东', taobao: '淘宝', pdd: '拼多多', xianyu: '闲鱼', sn: '苏宁', douyin: '抖音' };
  box.innerHTML = (list.length ? list : Object.keys(names).map((id) => ({ id, name: names[id], loggedIn: false }))).map((p) =>
    `<span class="bb-pill ${p.loggedIn ? '' : 'is-off'}" data-plat="${esc(p.id)}"><i></i>${esc(p.name || names[p.id] || p.id)} · ${p.loggedIn ? '已登录' : '未登录'}</span>
     ${p.loggedIn ? '' : `<button class="login-chip" data-login="${esc(p.id)}" type="button">登录</button>`}`
  ).join(' ');
  box.querySelectorAll('[data-login]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const r = await fetch('/api/live/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ platform: b.dataset.login }) }).then((x) => x.json());
      if (r.opened) toast('已打开登录窗口，登录后回到这里点「刷新抓价」');
      else toast(r.error || '无法打开登录窗口');
    } catch { toast('需要桌面端服务才能打开平台登录窗口'); }
  }));
}

function planEntries() {
  const st = window.__pcb?.state;
  const plan = st?.plans?.[0];
  const items = plan?.items;
  if (items && typeof items === 'object') {
    return CAT_ORDER
      .filter(([cat]) => items[cat]?.name)
      .map(([cat, label]) => ({ cat, label, query: watchQuery(items[cat]) }));
  }
  return DEFAULT_WATCH.map((w) => ({ ...w, label: CAT_ORDER.find(([c]) => c === w.cat)?.[1] || w.cat }));
}

function watchQuery(item) {
  let q = String(item.name || '').replace(/^(AMD|Intel|NVIDIA|华硕|微星|技嘉|七彩虹|影驰|索泰|铭瑄|耕升|蓝宝石|撼讯|讯景|盈通|翔升|丽台|华擎|蓝戟|电竞叛客)\s*/i, '');
  q = q.replace(/\s*(显卡|CPU|主板|内存|固态|电源|散热器|散热|机箱|显示器)$/i, '');
  return q.trim() || String(item.name || '');
}

export async function refresh(opts = {}) {
  if (state.running) return;
  const entries = planEntries();
  if (!entries.length) { render(); return; }
  const domPlatforms = [...document.querySelectorAll('#flowPlatforms input[type="checkbox"]:checked')].map((i) => i.value).filter(Boolean);
  const platforms = domPlatforms.length ? domPlatforms : [...state.selected];
  if (!platforms.length) {
    state.error = '请先在左侧「平台接入」里勾选至少一个平台，再刷新抓价。';
    render(); return;
  }
  const anyLogged = platforms.some((p) => state.logged.get(p)?.loggedIn);
  if (!anyLogged) {
    state.error = '未登录 · 无实时价：勾选一个已登录的平台才能抓实时最低价；也可以继续用本地基准价生成「仅供参考」配置单。';
    render({ skeleton: true });
    if (opts.forceLoginPrompt) toast('需登录后抓取平台最低价');
    return;
  }
  state.error = '';
  state.running = true;
  const btn = $('#lpRefresh'); if (btn) { btn.disabled = true; btn.textContent = '抓取中…'; }
  for (const e of entries) {
    state.groups.set(e.cat, { query: e.query, label: e.label, platforms: [], pending: true });
  }
  render({ skeleton: true });

  const limit = 2;
  let cursor = 0;
  const worker = async () => {
    while (cursor < entries.length) {
      const e = entries[cursor++];
      const res = { query: e.query, label: e.label, platforms: [], ts: new Date().toISOString() };
      try {
        const r = await fetch('/api/live/search', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: e.query, platforms, autoImport: false, limitPerPlatform: 6 })
        }).then((x) => x.json());
        res.platforms = (r.platforms || []).map((p) => ({
          id: p.platform, ok: p.ok, error: p.error, note: p.note,
          items: (p.items || []).slice(0, 6), ts: res.ts,
          source: p.ok && (p.items || []).length && state.logged.get(p.platform)?.loggedIn ? 'live' : (p.ok ? 'cache' : 'fail')
        }));
        res.saved = r.saved || null;
      } catch (err) {
        res.platforms = platforms.map((id) => ({ id, ok: false, error: err.message || '网络错误', items: [], source: 'fail' }));
      }
      state.groups.set(e.cat, res);
      render();
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  state.running = false;
  if (btn) { btn.disabled = false; btn.textContent = '刷新抓价'; }
  document.dispatchEvent(new CustomEvent('pcb:live-updated'));
  render();
}

function render({ skeleton = false } = {}) {
  const body = $('#liveBody');
  if (!body) return;
  const hasPlan = !!(window.__pcb?.state?.plans?.[0]?.items);
  root()?.classList.toggle('lp-slim', !hasPlan || !!state.error);
  const entries = planEntries();
  if (!entries.length) {
    body.innerHTML = `<div class="lp-empty">还没有配置单。生成一份配置后，这里会按配件分组抓取各平台实时价；也可以先看热门型号。</div>`;
    return;
  }
  if (state.error) {
    body.innerHTML = `<div class="lp-notice">${esc(state.error)}</div>`;
    bindToggles();
    return;
  }
  if (!state.groups.size && !state.running && !skeleton) {
    body.innerHTML = `<div class="lp-notice">还没有抓价数据。先勾选左侧平台并登录，再点右上角「刷新抓价」；未登录时只用报价基准，不显示平台实时价。</div>`;
    return;
  }
  body.innerHTML = entries.map((e) => catShell(e, state.groups.get(e.cat), skeleton && !state.groups.has(e.cat))).join('') +
    `<div class="lp-foot">${state.running ? '正在抓取… 先返回的条目已先渲染' : '数据来自平台公开页面实时抓取；未登录平台不显示价格。'} · 更新时间 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}</div>`;
  bindToggles();
}

function catShell(e, group, skeleton) {
  const open = state.expanded.has(e.cat);
  const rows = group ? groupRows(group, e) : '';
  const min = group ? minOf(group) : null;
  const status = group ? statusText(group) : (skeleton ? '抓取中…' : '待抓取');
  return `<section class="lp-cat ${open ? 'open' : ''}" data-cat="${e.cat}">
    <div class="lp-cat-head" role="button" tabindex="0" aria-expanded="${open}">
      <svg class="chev" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
      <strong>${esc(e.label || CAT_ORDER.find(([c]) => c === e.cat)?.[1] || e.cat)}</strong>
      <span class="lp-min">${group?.query ? esc(group.query) : ''}</span>
      <span class="lp-status">${min ? `最低 ¥${fmt(min)} · ${esc(min.platformName)}` : ''}<span class="src-tag ${min ? 'src-live' : 'src-cache'}">${esc(status)}</span></span>
    </div>
    ${open ? `<div class="lp-rows">${skeleton && !group ? '<div class="skeleton"></div><div class="skeleton" style="margin-top:6px"></div>' : rows || '<div class="lp-empty">暂无结果</div>'}</div>` : ''}
  </section>`;
}

function groupRows(group, e) {
  const all = [];
  for (const p of group.platforms || []) {
    if (!p.ok) {
      all.push({ fail: true, platform: p.id, error: p.error || '抓取失败' });
      continue;
    }
    for (const it of p.items || []) all.push({ ...it, platform: p.id, ts: p.ts, source: p.source });
  }
  if (!all.length) return `<div class="lp-empty">未返回价格（平台可能需要登录）</div>`;
  const ok = all.filter((x) => !x.fail && Number(x.price) > 0);
  const min = ok.length ? ok.reduce((a, b) => (Number(a.price) <= Number(b.price) ? a : b)) : null;
  const list = state.onlyMin && min ? [min] : all;
  return list.map((x) => {
    if (x.fail) return `<button class="lp-row lp-fail" type="button" data-retry="${esc(e.cat)}"><span class="plat">${platName(x.platform)}</span><span class="prod">${esc(x.error)}</span><span class="price">重试</span></button>`;
    return `<a class="lp-row ${min && x === min ? 'is-min' : ''}" href="${esc(x.url || '#')}" target="_blank" rel="noopener">
      <span class="plat">${platName(x.platform)}${x.source === 'live' ? '' : ''}</span>
      <span class="prod" title="${esc(x.title || '')}">${esc(x.title || '未命名')} <span class="lp-time">${esc(fmtTime(x.ts))}</span></span>
      <span class="price">${x.price ? '¥' + fmt(x.price) : '—'}</span>
    </a>`;
  }).join('');
}

function minOf(group) {
  let best = null;
  for (const p of group.platforms || []) {
    if (!p.ok) continue;
    for (const it of p.items || []) {
      const price = Number(it.price);
      if (!(price > 0)) continue;
      if (!best || price < Number(best.price)) best = { ...it, price, platformName: platName(p.id) };
    }
  }
  return best;
}

function statusText(group) {
  if (!group) return '待抓取';
  const live = (group.platforms || []).filter((p) => p.source === 'live').length;
  const ok = (group.platforms || []).filter((p) => p.ok).length;
  if (live) return '实时抓取';
  if (ok) return '本地兜底';
  return '抓取失败';
}

function bindToggles() {
  document.querySelectorAll('.lp-cat-head').forEach((h) => {
    const act = () => {
      const cat = h.closest('.lp-cat').dataset.cat;
      state.expanded.has(cat) ? state.expanded.delete(cat) : state.expanded.add(cat);
      render();
    };
    h.onclick = act;
    h.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } };
  });
  document.querySelectorAll('[data-retry]').forEach((b) => b.onclick = (e) => { e.preventDefault(); refresh(); });
}

const platName = (id) => ({ jd: '京东', taobao: '淘宝', pdd: '拼多多', xianyu: '闲鱼', sn: '苏宁', douyin: '抖音' }[id] || id);
const fmt = (n) => Number(n).toLocaleString('zh-CN');
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('zh-CN', { hour12: false }) : '');
function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), 2600);
}

export { refresh as refreshLivePanel, state as livePanelState };
