/* Rem 2.7 外壳：开屏、侧栏、底栏、抽屉、路由、快捷键、偏好→结果对照 */
import { initGlassControls, BrandPicker } from './components.js';
import { initLivePanel } from './live-panel.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const escHtml = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = { welcome: 'pcb-welcome-done-v27', avatar: 'pcb-avatar-v27', prefs: 'pcb-shell-prefs-v27' };

const shell = {
  route: 'cover',
  init() {
    document.body.classList.add('app2');
    // 2.8：旧欢迎层由封面接管，直接移出 DOM，避免盖在封面上
    document.querySelectorAll('#welcomeMask, #welcomeCard').forEach((el) => el.remove());
    this.coverInit();
    this.bootFlow();
    this.actbar();
    this.budgetPresets();
    this.initPrefsUI();
    this.drawers();
    this.brands();
    this.routeUnifier();
    this.shortcuts();
    this.prefs();
    this.planPage();
    this.watchPlanResults();
    this.syncConn();
    this.mergePlatformPicker();
    this.contextMenu();
    this.sideAction();
    this.motion();
    try { initLivePanel(); } catch (e) { console.warn('live panel init failed', e); }
  },

  /* ---------- 2.9 动效：卡片聚光 / 滚动浮现 / 磁吸按钮 ---------- */
  motion() {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reduce) return;
    let raf = 0;
    let target = null;
    document.addEventListener('pointermove', (e) => {
      const card = e.target?.closest?.('.glass');
      if (!card) return;
      target = card;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!target) return;
        const r = target.getBoundingClientRect();
        target.style.setProperty('--mx', `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
        target.style.setProperty('--my', `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
        target.classList.add('has-spot');
      });
    }, { passive: true });
    // 滚动浮现（只对卡片类容器，避免影响已用 animation 的方案卡）
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        for (const en of entries) if (en.isIntersecting) { en.target.classList.add('in-view'); io.unobserve(en.target); }
      }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
      const watch = () => $$('.ref-card, .tier-card, .chart-card, .panel-grid > .glass, .mfg-card, .xy-card').forEach((el) => {
        if (!el.classList.contains('in-view')) io.observe(el);
      });
      watch();
      try { new MutationObserver(watch).observe(document.body, { childList: true, subtree: true }); } catch { /* ignore */ }
    }
    // 磁吸主按钮（只在封面/首页主 CTA 上）
    $$('.cover-cta, .cover-ghost, .primary').forEach((btn) => {      let r = null;
      btn.addEventListener('pointerenter', () => { r = btn.getBoundingClientRect(); btn.classList.add('is-magnet'); });
      btn.addEventListener('pointermove', (e) => {
        if (!r) r = btn.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
        const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
        btn.style.setProperty('--tx', `${(dx * 3).toFixed(1)}px`);
        btn.style.setProperty('--ty', `${(dy * 3).toFixed(1)}px`);
      });
      btn.addEventListener('pointerleave', () => { btn.classList.remove('is-magnet'); btn.style.removeProperty('--tx'); btn.style.removeProperty('--ty'); });
    });
    try {
      window.addEventListener('pointermove', (e) => {
        const art = document.querySelector('#cover:not([hidden]) .cover-art');
        if (!art) return;
        art.style.setProperty('--px', ((e.clientX / window.innerWidth - .5) * 16).toFixed(1) + 'px');
        art.style.setProperty('--py', ((e.clientY / window.innerHeight - .5) * 10).toFixed(1) + 'px');
      }, { passive: true });
    } catch { /* ignore */ }
    this.countPlanTotals();
  },

  countPlanTotals() {
    const run = () => $$('#planResults .plan-total strong').forEach((el) => {
      if (el.dataset.counted) return;
      const to = Number(String(el.textContent).replace(/[^\d.]/g, ''));
      if (!to) return;
      el.dataset.counted = '1';
      const start = performance.now();
      const tick = (t) => {
        const p = Math.min(1, (t - start) / 820);
        el.textContent = `¥${Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString('zh-CN')}`;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    run();
    try { new MutationObserver(run).observe(document.getElementById('planResults') || document.body, { childList: true, subtree: true }); } catch { /* ignore */ }
  },

  /* ---------- 2.8 · 冷启动 2s 仪式动画（可跳过，只播一次） ---------- */
  bootFlow() {
    const boot = $('#boot');
    if (!boot) return;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      try {
        const art = boot.querySelector('.boot-color img');
        const target = document.querySelector('#cover:not([hidden]) .cover-art');
        if (art && target && !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
          const a = art.getBoundingClientRect();
          const b = target.getBoundingClientRect();
          const fly = document.createElement('img');
          fly.src = art.currentSrc || art.src;
          fly.className = 'boot-fly';
          fly.style.cssText = 'left:' + a.left + 'px;top:' + a.top + 'px;width:' + a.width + 'px;height:' + a.height + 'px';
          document.body.appendChild(fly);
          requestAnimationFrame(() => {
            fly.style.transform = 'translate(' + (b.left - a.left) + 'px,' + (b.top - a.top) + 'px) scale(' + (b.width / a.width) + ',' + (b.height / a.height) + ')';
            fly.style.borderRadius = '30px';
          });
          setTimeout(() => { fly.style.opacity = '0'; }, 560);
          setTimeout(() => fly.remove(), 980);
        }
      } catch { /* ignore */ }
      boot.classList.add('is-out');
      setTimeout(() => {
        boot.hidden = true;
        this.settleRoute();
      }, 460);
    };
    $('#bootSkip')?.addEventListener('click', finish);
    const esc = (e) => { if (e.key === 'Escape') { document.removeEventListener('keydown', esc); finish(); } };
    document.addEventListener('keydown', esc);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    let seen = false;
    try { seen = sessionStorage.getItem('pcb-booted') === '1'; } catch { /* ignore */ }
    if (/[?&](noboot|nowelcome)=1/.test(location.search) || reduce || seen) {
      boot.hidden = true;
      boot.classList.add('is-out');
      this.settleRoute();
      return;
    }
    try { sessionStorage.setItem('pcb-booted', '1'); } catch { /* ignore */ }
    boot.hidden = false;
    window.addEventListener('pointermove', (e) => {
      const x = (e.clientX / Math.max(1, innerWidth) - 0.5) * 16;
      const y = (e.clientY / Math.max(1, innerHeight) - 0.5) * 12;
      boot.style.setProperty('--bx', x.toFixed(2) + 'px');
      boot.style.setProperty('--by', y.toFixed(2) + 'px');
    }, { passive: true });
    const dust = boot.querySelector('.boot-dust');
    if (dust && !dust.childElementCount) {
      for (let i = 0; i < 20; i++) {
        const s = document.createElement('i');
        s.style.cssText = `--x:${(Math.random() * 100).toFixed(1)}%;--y:${(35 + Math.random() * 55).toFixed(1)}%;--d:${(Math.random() * 1.4).toFixed(2)}s;--s:${(2 + Math.random() * 5).toFixed(1)}px;--o:${(0.2 + Math.random() * 0.5).toFixed(2)}`;
        dust.appendChild(s);
      }
    }
    setTimeout(finish, 3600);
  },

  settleRoute() {
    const h = String(location.hash || '').replace(/^#\/?/, '').split('/')[0];
    if (!h || h === 'cover') this.showCover();
    else this.showApp({ tab: h });
  },

  /* ---------- 封面 ---------- */
  coverInit() {
    const cover = $('#cover');
    if (!cover) return;
    document.body.dataset.route = 'cover';
    $('#coverStart')?.addEventListener('click', () => this.enterApp('plan'));
    $('#coverBudget')?.addEventListener('click', () => this.enterApp('plan', true));
    const openDecl = () => this.toggleDrawer('declDrawer');
    ['#coverDecl', '#coverDeclFoot'].forEach((s) => $(s)?.addEventListener('click', openDecl));
    ['#coverSettings', '#coverAbout'].forEach((s) => $(s)?.addEventListener('click', () => this.toggleDrawer('settingsDrawer')));
    this.coverExtras();
  },

  /* ---------- 封面数据：在库零件数 + 行情 ticker ---------- */
  async coverExtras() {
    const partsEl = $('#coverStatParts');
    const actions = document.querySelector('.cover-actions');
    let parts = [];
    try {
      const r = await fetch('/data/parts.json', { cache: 'no-cache' });
      const j = await r.json();
      parts = Array.isArray(j?.parts) ? j.parts : Array.isArray(j) ? j : [];
    } catch { /* 离线时静默 */ }
    if (partsEl && parts.length) this.countUp(partsEl, parts.length);
    if (!actions || !parts.length) return;
    const hot = [...parts]
      .filter((p) => ['cpu', 'gpu', 'ram', 'ssd'].includes(p.category))
      .sort((a, b) => (Number(b.popularity) || 0) - (Number(a.popularity) || 0))
      .slice(0, 10);
    if (!hot.length) return;
    const ticker = document.createElement('div');
    ticker.className = 'cover-ticker';
    const one = hot.map((p) => {
      const price = Number(p.priceStats?.effectivePrice ?? p.price) || 0;
      const name = String(p.shortName || p.name || '').replace(/\s*\+\s*$/, '').slice(0, 18);
      return `<span class="cover-ticker-item"><b>${escHtml(name)}</b><i>¥${price.toLocaleString('zh-CN')}</i></span>`;
    }).join('');
    ticker.innerHTML = `<span class="cover-ticker-label">价格中枢</span><div class="cover-ticker-track">${one}${one}</div>`;
    const coverRoot = document.querySelector('#cover'); if (coverRoot) coverRoot.appendChild(ticker); else actions.insertAdjacentElement('afterend', ticker);
  },

  countUp(el, to, ms = 760) {
    if (!el) return;
    const start = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - start) / ms);
      el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  },

  enterApp(tab = 'plan', focus = false) {
    this.showApp({ tab, focus });
    try { history.replaceState(null, '', '#' + tab); } catch { /* ignore */ }
  },

  showCover() {
    const cover = $('#cover');
    if (!cover) return;
    document.body.classList.remove('on-results');
    cover.hidden = false;
    document.body.dataset.route = 'cover';
    this.route = 'cover';
    try { if (location.hash !== '#/cover') history.replaceState(null, '', '#/cover'); } catch { /* ignore */ }
    window.scrollTo({ top: 0 });
  },

  showApp({ tab = 'plan', focus = false } = {}) {
    const cover = $('#cover');
    const mainEl = $('#main');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (cover && !cover.hidden) {
      if (!reduce) {
        cover.classList.add('is-leaving');
        mainEl?.classList.add('app-entering');
        setTimeout(() => { cover.hidden = true; cover.classList.remove('is-leaving'); }, 440);
        setTimeout(() => mainEl?.classList.remove('app-entering'), 700);
      } else {
        cover.hidden = true;
      }
    } else if (cover) {
      cover.hidden = true;
    }
    document.body.dataset.route = 'app';
    this.route = 'app';
    const hasCards = document.querySelectorAll('#planResults .plan-card').length > 0;
    document.body.classList.toggle('on-results', tab === 'plan' && hasCards);
    const btn = document.querySelector(`.nav-btn[data-tab="${tab}"], .tab-btn[data-tab="${tab}"]`);
    if (btn) btn.click();
    if (focus) setTimeout(() => $('#planInput')?.focus(), 80);
  },

  /* ---------- 平台接入：勾选面板与登录卡合并，默认全选 ---------- */
  mergePlatformPicker() {
    const box = $('#flowPlatforms');
    if (!box) return;
    const head = box.previousElementSibling;
    if (head && /^(H2|H3|H4|P|DIV)$/.test(head.tagName) && /平台/.test(head.textContent || '')) head.style.display = 'none';
    box.style.display = 'none';
    box.querySelectorAll('input[type="checkbox"]').forEach((i) => {
      if (!i.checked) { i.checked = true; i.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    document.querySelectorAll('#flowPlatforms label').forEach((l) => l.classList.toggle('on', true));
  },

  /* ---------- 左栏生成按钮：与右侧生成同一套逻辑 ---------- */
  sideAction() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('#sideGenBtn');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const main = document.getElementById('planBtn');
      if (!main) return;
      const input = document.getElementById('planInput');
      if (input && !input.value.trim()) {
        const b = document.getElementById('fBudget')?.value;
        const u = document.getElementById('fUsage');
        const pr = document.getElementById('fPriority');
        const chunks = [
          b ? '预算' + b : '',
          u?.value ? (u.options[u.selectedIndex]?.text || '') : '',
          pr?.value ? (pr.options[pr.selectedIndex]?.text || '') : '',
        ].filter(Boolean);
        input.value = chunks.length ? chunks.join(' ') : '8000 打游戏 性能优先';
      }
      main.click();
      setTimeout(() => document.getElementById('planResults')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
    }, true);
  },

  /* ---------- 右键菜单：配置单条目 ---------- */
  contextMenu() {
    let menu = null;
    const close = () => { menu?.remove(); menu = null; };
    document.addEventListener('contextmenu', (e) => {
      const row = e.target.closest('.item-row');
      if (!row || !row.closest('#planResults')) return;
      e.preventDefault();
      close();
      const name = row.querySelector('.item-name')?.textContent?.split('\n')[0]?.trim() || '';
      menu = document.createElement('div');
      menu.className = 'ctx-menu';
      menu.innerHTML = [
        ['复制型号', () => navigator.clipboard?.writeText(name)],
        ['京东搜索', () => window.open('https://search.jd.com/Search?keyword=' + encodeURIComponent(name), '_blank')],
        ['淘宝搜索', () => window.open('https://s.taobao.com/search?q=' + encodeURIComponent(name), '_blank')],
        ['抖音评测', () => window.open('https://www.douyin.com/search/' + encodeURIComponent(name), '_blank')],
      ].map(([t, fn], i) => `<button type="button" data-i="${i}">${t}</button>`).join('');
      menu.style.left = Math.min(e.clientX, innerWidth - 160) + 'px';
      menu.style.top = Math.min(e.clientY, innerHeight - 190) + 'px';
      document.body.appendChild(menu);
      menu.addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-i]');
        if (!b) return;
        const fns = [() => navigator.clipboard?.writeText(name),
          () => window.open('https://search.jd.com/Search?keyword=' + encodeURIComponent(name), '_blank'),
          () => window.open('https://s.taobao.com/search?q=' + encodeURIComponent(name), '_blank'),
          () => window.open('https://www.douyin.com/search/' + encodeURIComponent(name), '_blank')];
        fns[Number(b.dataset.i)]?.();
        close();
      });
    });
    document.addEventListener('click', (e) => { if (menu && !e.target.closest('.ctx-menu')) close(); });
    document.addEventListener('scroll', close, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  },

  /* ---------- 底部常驻控制条 ---------- */
  actbar() {
    $('#abPlan')?.addEventListener('click', () => { $('#planBtn')?.click(); });
    $('#abDecl')?.addEventListener('click', () => this.toggleDrawer('declDrawer'));
    $('#abSettings')?.addEventListener('click', () => this.toggleDrawer('settingsDrawer'));
    $('#setReduceMotion')?.addEventListener('change', (e) => {
      document.documentElement.classList.toggle('reduce-motion', e.target.checked);
      this.savePrefs();
    });
    $('#setReduceTrans')?.addEventListener('change', (e) => {
      document.documentElement.classList.toggle('reduce-transparency', e.target.checked);
      this.savePrefs();
    });
    $('#setPerf')?.addEventListener('change', (e) => {
      const v = e.target.value;
      if (window.pcbPerf && typeof window.pcbPerf.set === 'function') window.pcbPerf.set(v);
      this.refreshPerfTip();
    });
    window.addEventListener('pcb:perf', () => { if ($('#settingsDrawer')?.getAttribute('aria-hidden') === 'false') this.refreshPerfTip(); });
    $('#setOpenData')?.addEventListener('click', async () => {
      try {
        const r = await fetch('/api/open-dir', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ target: 'live-sessions' }) }).then((x) => x.json());
        if (!r.ok) toast('未能直接打开目录，请从抓价记录里复制路径：' + (r.dir || ''));
      } catch { toast('需桌面端才能直接打开目录'); }
    });
    const input = $('#planInput');
    input?.addEventListener('input', () => {
      const q = input.value.trim();
      $('#abQuery').textContent = q || '说一句需求，开始装机';
    });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); $('#planBtn')?.click(); }
    });
  },

  /* ---------- 预算档位：常用 3000–10000 一键填 ---------- */
  budgetPresets() {
    // 2.8：预算预设收进「预算与偏好」里的滑块条（initPrefsUI 统一绑定）
  },

  /* ---------- 2.8 · 预算滑块 + 偏好 chips 统一交互 ---------- */
  initPrefsUI() {
    const num = $('#fBudget');
    const range = $('#fBudgetRange');
    const presets = $$('#budgetPresets [data-budget]');
    if (!num || !range) return;
    const clamp = (v) => Math.max(800, Math.min(200000, Math.round(Number(v) || 0) || 8000));
    const syncPresets = () => {
      const v = Number(num.value) || 0;
      presets.forEach((b) => b.classList.toggle('active', Number(b.dataset.budget) === v));
    };
    const apply = (v, src) => {
      const n = clamp(v);
      if (src !== 'num') num.value = String(n);
      if (src !== 'range') range.value = String(Math.min(30000, Math.max(3000, n)));
      if (src !== 'num') num.dispatchEvent(new Event('input', { bubbles: true }));
      syncPresets();
    };
    if (!num.value) apply(8000, 'init');
    range.addEventListener('input', () => apply(range.value, 'range'));
    num.addEventListener('input', () => {
      if (num.value === '') return;
      range.value = String(Math.min(30000, Math.max(3000, Number(num.value) || 3000)));
      syncPresets();
    });
    $$('#budgetPresets [data-budget]').forEach((b) => b.addEventListener('click', () => apply(b.dataset.budget, 'preset')));
    syncPresets();

    $$('.pref-chips').forEach((group) => {
      const id = group.dataset.for;
      let target = $('#' + id);
      if (!target) {
        target = document.createElement('select');
        target.id = id;
        target.hidden = true;
        target.className = 'pref-hidden';
        target.innerHTML = '<option value="">自动</option>' +
          [...group.querySelectorAll('button[data-value]')]
            .filter((b) => b.dataset.value)
            .map((b) => `<option value="${b.dataset.value}">${b.textContent.trim()}</option>`)
            .join('');
        group.before(target);
      }
      target.value = group.querySelector('button.active')?.dataset.value || '';
      const sync = () => group.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.value === target.value));
      group.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-value]');
        if (!b) return;
        target.value = b.dataset.value;
        target.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
      });
      target.addEventListener('change', sync);
      sync();
    });
  },

  /* ---------- 抽屉 ---------- */
  drawers() {
    $('#declPill')?.addEventListener('click', () => this.toggleDrawer('declDrawer'));
    $('#openSettings')?.addEventListener('click', () => this.toggleDrawer('settingsDrawer'));
    $('#declDrawerClose')?.addEventListener('click', () => this.toggleDrawer('declDrawer', false));
    $('#settingsDrawerClose')?.addEventListener('click', () => this.toggleDrawer('settingsDrawer', false));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      $$('.drawer.is-open').forEach((d) => this.toggleDrawer(d.id, false));
    });
  },

  toggleDrawer(id, force) {
    const el = $('#' + id);
    if (!el) return;
    const open = force ?? !el.classList.contains('is-open');
    el.classList.toggle('is-open', open);
    el.setAttribute('aria-hidden', String(!open));
    if (id === 'settingsDrawer' && open) this.fillSettings();
  },

  async fillSettings() {
    const box = $('#setPlatforms');
    if (box && !box.dataset.filled) {
      try {
        const r = await fetch('/api/live/platforms').then((x) => x.json());
        box.innerHTML = (r.platforms || []).map((p) =>
          `<span class="bb-pill ${p.loggedIn ? '' : 'is-off'}"><i></i>${p.name || p.id} · ${p.loggedIn ? '已登录' : '未登录'}</span>`).join('');
        box.dataset.filled = '1';
      } catch { box.innerHTML = '<span class="muted">本机服务未连接</span>'; }
    }
    this.refreshPerfTip();
  },

  /* 设置里的流畅度：同步当前档位 + 实测帧率 */
  refreshPerfTip() {
    const sel = $('#setPerf');
    const tip = $('#setPerfTip');
    const api = window.pcbPerf;
    try { if (sel) sel.value = localStorage.getItem('pcb.perf') || 'auto'; } catch { /* ignore */ }
    if (!tip) return;
    if (!api || typeof api.measure !== 'function') { tip.textContent = '当前实测：-- fps（性能模块未加载）'; return; }
    const info = api.get ? api.get() : null;
    const lvl = info && info.level === 'low' ? '省电' : info && info.level === 'mid' ? '均衡' : '高画质';
    tip.textContent = `当前档位：${lvl} · 实测 ${info?.last?.fps ?? '--'} fps`;
    api.measure(600).then((m) => {
      if (m && tip.isConnected) tip.textContent = `当前档位：${lvl} · 实测 ${m.fps} fps`;
    }).catch(() => {});
  },

  /* ---------- 品牌选择器：把原生 select 升级为玻璃选择器 ---------- */
  brands() {
    const ids = ['#fCpuBrand', '#fGpuBrand', '#fGpuMaker', '#fMbBrand', '#fRamBrand', '#fSsdBrand', '#fPsuBrand', '#fCaseBrand', '#fCoolerBrand', '#fFanBrand'];
    const map = { fCpuBrand: 'cpu', fGpuBrand: 'gpuChip', fGpuMaker: 'gpuMaker', fMbBrand: 'mb', fRamBrand: 'ram', fSsdBrand: 'ssd', fPsuBrand: 'psu', fCaseBrand: 'case', fCoolerBrand: 'cooler', fFanBrand: 'fan' };
    for (const sel of ids) {
      const elt = $(sel);
      if (!elt) continue;
      const cat = map[sel.replace('#', '')];
      new BrandPicker(elt, cat, { branded: true });
    }
    initGlassControls(document);
  },

  /* ---------- 2.8 路由：封面 / 应用（结果就地渲染，不再有独立结果页） ---------- */
  routeUnifier() {
    const apply = () => {
      const h = String(location.hash || '').replace(/^#\/?/, '').split('/')[0];
      if (document.body.dataset.route === undefined) return;
      if (!h || h === 'cover') this.showCover();
      else this.showApp({ tab: ['plan', 'market', 'quotes', 'reference', 'detect', 'game', 'saved'].includes(h) ? h : 'plan' });
    };
    window.addEventListener('hashchange', apply);
    // 等 app.js 完成首屏装载后再决定落在哪一页，避免和它的 applyHash 抢路由
    setTimeout(apply, 0);
  },

  /* ---------- 生成完成：结果留在当前页，顶部加一条结果信息条 ---------- */
  watchPlanResults() {
    const box = $('#planResults');
    if (!box) return;
    let lastCount = 0;
    const obs = new MutationObserver(() => {
      const cards = box.querySelectorAll('.plan-card');
      if (!cards.length) return;
      if (cards.length === lastCount && $('#resultsHead')) return;
      lastCount = cards.length;
      this.resultsReady(cards);
    });
    obs.observe(box, { childList: true });
  },

  resultsReady(cards) {
    const panel = document.querySelector('.panel[data-tab="plan"]');
    if (!panel) return;
    panel.classList.add('has-results');
    document.body.classList.add('on-results');
    this.showApp({ tab: 'plan' });
    const q = window.__pcb?.state?.lastQuery || $('#planInput')?.value || '';
    let head = $('#resultsHead');
    if (!head) {
      head = document.createElement('div');
      head.id = 'resultsHead';
      head.className = 'results-head';
      $('#planResults')?.before(head);
    }
    head.innerHTML = `<span class="rh-dot" aria-hidden="true"></span>
      <span class="rh-query">已按「<b>${escHtml(q || '你的需求')}</b>」生成 · ${cards.length} 套方案 · 价格可逐件换、可对比</span>
      <span class="rh-fresh" id="rhFresh" data-state="unknown">价格时间核对中…</span>
      <span class="rh-actions">
        <button class="rh-btn primary-rh" id="rhRegen" type="button">重新生成</button>
        <button class="rh-btn" id="rhPrint" type="button">导出 / 打印</button>
      <button class="rh-btn" id="rhCover" type="button">回到装机</button>
      </span>`;
    head.querySelector('#rhRegen')?.addEventListener('click', () => $('#planBtn')?.click());
    this.freshnessChip();
    head.querySelector('#rhCover')?.addEventListener('click', () => {
      const box = $('#planResults');
      if (box) box.innerHTML = '';
      document.body.classList.remove('on-results');
      document.querySelector('.panel[data-tab="plan"]')?.classList.remove('has-results');
      head.remove();
      const pm = document.querySelector('#prefMapping'); if (pm) pm.remove();
      this.showApp({ tab: 'plan' });
      setTimeout(() => {
        const pref = $('#prefPanel');
        if (pref) pref.scrollIntoView({ behavior: 'smooth', block: 'center' });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 80);
    });
    head.querySelector('#rhPrint')?.addEventListener('click', () => { document.body.classList.add('printing'); window.print(); setTimeout(() => document.body.classList.remove('printing'), 800); });
    this.renderPrefMapping(cards[0]);
    setTimeout(() => {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      head.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }, 90);
  },

  /* 2.8 · 价格新鲜度：数据截至哪天，超过 7 天提示重新抓价 */
  async freshnessChip() {
    const el = $('#rhFresh');
    if (!el) return;
    try {
      const r = await fetch('/api/price/freshness', { cache: 'no-store' }).then((x) => x.json());
      if (!r || !r.ok) return;
      const days = Number(r.days);
      const suffix = Number.isFinite(days) ? (days <= 0 ? ' · 今日' : ' · ' + days + ' 天前') : '';
      el.textContent = r.asOf ? '价格截至 ' + String(r.asOf).slice(5) + suffix : '价格时间未知';
      el.dataset.state = r.state || 'unknown';
      el.title = (r.sources || []).map((s) => s.name + '：' + (s.date || '—')).join('\n');
      if (r.state === 'stale') el.textContent += ' · 建议重新抓价';
    } catch { /* 离线忽略 */ }
  },
  renderPrefMapping(card) {
    let host = $('#prefMapping');
    if (!host) {
      host = document.createElement('section');
      host.id = 'prefMapping';
      host.className = 'glass pref-mapping';
      (card.parentElement || card).after(host);
    }
    const picks = [];
    $$('.item-row', card).forEach((row) => {
      const cat = row.querySelector('.item-cat')?.textContent?.trim() || '';
      const nameEl = row.querySelector('.item-name');
      const name = (nameEl?.firstChild?.textContent || nameEl?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 46);
      const why = row.querySelector('.price-basis-line')?.textContent?.trim() || row.querySelector('.price-src')?.textContent?.trim() || '按预算与权重选型';
      if (name) picks.push({ cat: cat || '配件', name, why });
    });
    const st = window.__pcb?.state || {};
    const parsed = st.parsed || {};
    const rows = picks.slice(0, 12).map((p) => `<tr><td>${escHtml(p.cat)}</td><td>${escHtml(p.name)}</td><td>${escHtml(p.why)}</td></tr>`).join('');
    host.innerHTML = `<div class="card-head"><h3>偏好 → 结果对照</h3><em class="muted">每一项的依据：预算上限、用途、侧重与你的品牌/配色限制</em></div>
      <div class="pm-query">需求解析：预算 ¥${escHtml(parsed.budget ?? '—')} · 用途 ${escHtml(parsed.usage || '—')} · 侧重 ${escHtml(parsed.priority || '—')} · 配色 ${escHtml(parsed.color || '自动')}</div>
      <table class="pm-table"><thead><tr><th>类别</th><th>选中件</th><th>依据</th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="muted">暂无明细</td></tr>'}</tbody></table>`;
  },

  shortcuts() {
    document.addEventListener('keydown', (e) => {
      if (e.altKey && (e.key === '1' || e.key === '2')) {
        e.preventDefault();
        const tab = e.key === '1' ? 'plan' : 'market';
        document.querySelector(`[data-tab="${tab}"]`)?.click();
      }
    });
  },

  prefs() {
    try {
      const p = JSON.parse(localStorage.getItem(KEY.prefs) || '{}');
      if (p.reduceMotion) { $('#setReduceMotion').checked = true; document.documentElement.classList.add('reduce-motion'); }
      if (p.reduceTrans === true) { $('#setReduceTrans').checked = true; document.documentElement.classList.add('reduce-transparency'); }
      else if (p.reduceTrans === undefined && /gpu=off/.test(location.search) && !document.documentElement.dataset.perf) {
        // 软件渲染模式（兼容模式）：自动降级玻璃效果，用户仍可在设置里手动改
        // 帧率自适应（perf.js）在线时由它接管，避免两套开关互相覆盖
        document.documentElement.classList.add('reduce-transparency');
      }
    } catch { /* ignore */ }
  },

  savePrefs() {
    try {
      localStorage.setItem(KEY.prefs, JSON.stringify({
        reduceMotion: !!$('#setReduceMotion')?.checked,
        reduceTrans: !!$('#setReduceTrans')?.checked
      }));
    } catch { /* ignore */ }
  },

  planPage() {
    document.addEventListener('pcb:plan-generated', () => {
      const q = window.__pcb?.state?.lastQuery;
      if (q) $('#abQuery').textContent = q;
    });
  },

  syncConn() {
    const dot = $('#abConn');
    const txt = $('#abState');
    const eng = $('#abEngine');
    const sync = () => {
      const ok = !$('#connPill')?.hidden;
      dot?.classList.toggle('on', ok);
      if (txt) { txt.textContent = ok ? '本机在线 · 可抓当前价' : '本机离线 · 仅参考价'; txt.className = 'ab-state ' + (ok ? 'lg-live' : 'lg-cache'); }
    };
    setInterval(sync, 2000);
    sync();
    const st = window.__pcb?.state;
    const e = st?.live?.engine || st?.meta?.engine;
    if (eng && e) eng.textContent = '引擎 · ' + e;
  }
};

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg) {
  const el = $('#toast'); if (!el) return;
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), 2600);
}

window.__pcbShell = shell;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => shell.init());
else shell.init();
