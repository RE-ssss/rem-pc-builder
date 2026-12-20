/* 组件：液态玻璃下拉（连续形变）+ 品牌选择器（滚轮 / 输入即搜 / 键盘）
   两者均保持原生 <select> 作为数据源与无障碍回退，业务代码无需改动。 */
import { brandsFor, addUserBrand, removeUserBrand, matchBrand, BRAND_CATEGORIES } from './brands.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 浮层定位：面板挂到 body，避免被滚动容器/backdrop-filter 裁切 ---------------- */
const panelHooks = new WeakMap();

function placeFloatingPanel(owner) {
  const p = owner.panel;
  const r = owner.trigger.getBoundingClientRect();
  const width = Math.max(owner.minWidth || 220, Math.min(380, r.width + (owner.extraWidth || 0)));
  p.style.position = 'fixed';
  p.style.width = width + 'px';
  p.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + 'px';
  p.style.zIndex = '9999';
  const below = window.innerHeight - r.bottom;
  const need = Math.min(380, Math.max(200, p.scrollHeight || 260));
  if (below < Math.min(need, 200) && r.top > below) {
    p.style.top = 'auto';
    p.style.bottom = Math.max(8, window.innerHeight - r.top + 4) + 'px';
    p.classList.add('is-up');
  } else {
    p.style.bottom = 'auto';
    p.style.top = Math.round(Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 60))) + 'px';
    p.classList.remove('is-up');
  }
}

function floatPanel(owner) {
  const p = owner.panel;
  const r = owner.trigger.getBoundingClientRect();
  if (r.bottom < 8 || r.top > window.innerHeight - 8) {
    try { owner.trigger.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch { /* ignore */ }
  }
  if (p.parentNode !== document.body) document.body.appendChild(p);
  p.classList.add('is-float');
  placeFloatingPanel(owner);
  if (!panelHooks.has(owner)) {
    const hooks = { close: () => owner.close(), place: () => placeFloatingPanel(owner), timer: 0 };
    panelHooks.set(owner, hooks);
    // 延迟挂滚动关闭：open() 里的 scrollIntoView 会触发 scroll 事件，立即挂会被自己关掉
    hooks.timer = setTimeout(() => {
      window.addEventListener('scroll', hooks.close, { capture: true, passive: true });
    }, 160);
    window.addEventListener('resize', hooks.place);
  }
}

function dockPanel(owner) {
  const p = owner.panel;
  if (p.parentNode && p.parentNode !== owner.wrap) owner.wrap.appendChild(p);
  p.classList.remove('is-float', 'is-up');
  const hooks = panelHooks.get(owner);
  if (hooks) {
    clearTimeout(hooks.timer);
    window.removeEventListener('scroll', hooks.close, true);
    window.removeEventListener('resize', hooks.place);
    panelHooks.delete(owner);
  }
}

/* ---------------- 玻璃下拉：把原生 select 变成"向下延长的长方体" ---------------- */
export class GlassSelect {
  constructor(select, opts = {}) {
    this.select = select;
    this.opts = { search: false, wheel: true, ...opts };
    select.classList.add('select-native');
    select.setAttribute('tabindex', '-1');
    this.wrap = document.createElement('div');
    this.wrap.className = 'gs-wrap';
    select.parentNode.insertBefore(this.wrap, select);
    this.wrap.appendChild(select);
    this.trigger = document.createElement('button');
    this.trigger.type = 'button';
    this.trigger.className = 'gs-trigger';
    this.trigger.setAttribute('aria-haspopup', 'listbox');
    this.trigger.innerHTML = `<span class="gs-label"></span><svg class="gs-chev" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
    this.wrap.appendChild(this.trigger);
    this.panel = document.createElement('div');
    this.panel.className = 'gs-panel';
    this.panel.setAttribute('role', 'listbox');
    this.panel.hidden = true;
    this.wrap.appendChild(this.panel);
    this.active = Math.max(0, [...select.options].findIndex((o) => o.selected));
    this.trigger.addEventListener('click', (e) => { e.preventDefault(); this.toggle(); });
    this.trigger.addEventListener('keydown', (e) => this.onKey(e));
    this.wrap.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    select.addEventListener('change', () => this.syncLabel());
    document.addEventListener('pointerdown', (e) => { if (!this.wrap.contains(e.target)) this.close(); }, true);
    this.syncLabel();
  }

  syncLabel() {
    const o = this.select.selectedOptions[0];
    this.trigger.querySelector('.gs-label').textContent = o ? o.textContent : '';
    this.trigger.classList.toggle('is-empty', !this.select.value);
    this.build();
  }

  build() {
    const q = this.opts.search ? '' : null;
    this.panel.innerHTML = '';
    const list = document.createElement('div');
    list.className = 'gs-list';
    [...this.select.options].forEach((o, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gs-opt' + (o.selected ? ' is-on' : '');
      b.dataset.index = String(i);
      b.setAttribute('role', 'option');
      b.ariaSelected = String(o.selected);
      b.innerHTML = `<span>${o.textContent}</span><svg class="gs-tick" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      b.addEventListener('click', () => this.pick(i));
      list.appendChild(b);
    });
    this.panel.appendChild(list);
    this.list = list;
  }

  open() {
    if (!this.panel.hidden) return;
    this.panel.hidden = false;
    this.wrap.classList.add('is-open');
    this.trigger.setAttribute('aria-expanded', 'true');
    floatPanel(this);
    this.active = Math.max(0, [...this.select.options].findIndex((o) => o.selected));
    this.highlight();
    // 连续形变：面板从触发器底边"长出来"
    this.panel.animate(
      [{ clipPath: 'inset(0 0 100% 0 round 0 0 18px 18px)' }, { clipPath: 'inset(0 0 0 0 round 0 0 18px 18px)' }],
      { duration: 240, easing: 'cubic-bezier(.22,.8,.24,1)' }
    );
    this.scrollActive();
  }

  close() {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.wrap.classList.remove('is-open');
    this.trigger.setAttribute('aria-expanded', 'false');
    dockPanel(this);
  }

  toggle() { this.panel.hidden ? this.open() : this.close(); }

  pick(i) {
    this.select.selectedIndex = i;
    this.select.dispatchEvent(new Event('change', { bubbles: true }));
    this.syncLabel();
    this.close();
    this.trigger.focus();
  }

  highlight() {
    if (!this.list) return;
    [...this.list.children].forEach((el, i) => el.classList.toggle('is-active', i === this.active));
  }

  scrollActive() {
    const el = this.list?.children[this.active];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  onKey(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (this.panel.hidden) this.open();
      const n = this.select.options.length;
      this.active = (this.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      this.highlight();
      this.scrollActive();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.panel.hidden ? this.open() : this.pick(this.active);
    } else if (e.key === 'Escape') {
      this.close();
    } else if (e.key === 'Tab') {
      this.close();
    }
  }

  onWheel(e) {
    if (!this.opts.wheel || !this.wrap.matches(':hover')) return;
    e.preventDefault();
    const n = this.select.options.length;
    if (!n) return;
    const idx = Math.max(0, [...this.select.options].findIndex((o) => o.selected));
    this.active = idx;
    this.pick((idx + (e.deltaY > 0 ? 1 : -1) + n) % n);
  }
}

/* ---------------- 品牌选择器 ---------------- */
export class BrandPicker {
  constructor(select, category, opts = {}) {
    this.select = select;
    this.category = category;
    this.opts = opts;
    select.classList.add('select-native');
    select.setAttribute('tabindex', '-1');
    this.wrap = document.createElement('div');
    this.wrap.className = 'bp-wrap';
    select.parentNode.insertBefore(this.wrap, select);
    this.wrap.appendChild(select);
    this.trigger = document.createElement('button');
    this.trigger.type = 'button';
    this.trigger.className = 'gs-trigger bp-trigger';
    this.trigger.innerHTML = `<span class="gs-label"></span><span class="bp-cat">${BRAND_CATEGORIES[category] || category}</span><svg class="gs-chev" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    this.wrap.appendChild(this.trigger);
    this.panel = document.createElement('div');
    this.panel.className = 'gs-panel bp-panel';
    this.panel.hidden = true;
    this.wrap.appendChild(this.panel);
    this.active = 0;
    this.q = '';
    this.filtered = [];
    this.trigger.addEventListener('click', (e) => { e.preventDefault(); this.toggle(); });
    this.trigger.addEventListener('keydown', (e) => this.onKey(e));
    this.wrap.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    select.addEventListener('change', () => this.sync());
    document.addEventListener('pointerdown', (e) => { if (!this.wrap.contains(e.target)) this.close(); }, true);
    this.sync();
  }

  sync() {
    const o = this.select.selectedOptions[0];
    this.trigger.querySelector('.gs-label').textContent = o ? o.textContent : '不限';
    this.trigger.classList.toggle('is-empty', !this.select.value);
  }

  open() {
    if (!this.panel.hidden) return;
    this.panel.hidden = false;
    this.panel.classList.add('is-inline');
    this.wrap.classList.add('is-open');
    // 2.8：改为就地展开（原来挂到 body 再定位，在带滚动容器的侧栏里会被裁到屏幕外，看起来像"点不动"）
    this.render();
    const r = this.trigger.getBoundingClientRect();
    this.panel.style.top = 'calc(100% + 6px)';
    this.panel.style.left = '0';
    this.panel.style.minWidth = Math.min(320, Math.max(268, Math.round(r.width))) + 'px';
    requestAnimationFrame(() => this.input?.focus());
    this.panel.animate(
      [{ clipPath: 'inset(0 0 100% 0 round 0 0 18px 18px)' }, { clipPath: 'inset(0 0 0 0 round 0 0 18px 18px)' }],
      { duration: 240, easing: 'cubic-bezier(.22,.8,.24,1)' }
    );
  }

  place() { placeFloatingPanel(this); }

  close() {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.wrap.classList.remove('is-open');
  }
  toggle() { this.panel.hidden ? this.open() : this.close(); }

  render() {
    const brands = brandsFor(this.category);
    this.filtered = [{ name: '不限', en: '', builtin: true, none: true, initials: 'bx' }, ...brands]
      .filter((b) => matchBrand(b, this.q));
    if (this.active >= this.filtered.length) this.active = 0;
    const cur = this.select.value;
    this.panel.innerHTML = `
      <div class="bp-head">
        <div class="bp-search"><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16.5 16.5L21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <input class="bp-input" placeholder="输入中文 / 英文 / 别名 / 首字母，如 gs" value="${escapeAttr(this.q)}" aria-label="搜索品牌">
        </div>
        <button type="button" class="bp-add" title="新增品牌">＋</button>
      </div>
      <div class="bp-list" role="listbox" aria-label="品牌"></div>
      <div class="bp-empty" hidden>未找到相关品牌 <button type="button" class="bp-clear">清除关键词</button></div>`;
    const list = this.panel.querySelector('.bp-list');
    if (!this.filtered.length) this.panel.querySelector('.bp-empty').hidden = false;
    this.filtered.forEach((b, i) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'bp-opt' + (b.name === cur || (!cur && b.none) ? ' is-on' : '');
      el.dataset.index = String(i);
      el.role = 'option';
      el.innerHTML = `<span class="bp-name">${b.name}${b.none ? '' : `<em>${b.en || ''}</em>`}</span>${b.builtin ? '' : `<span class="bp-del" data-del="${escapeAttr(b.name)}" title="删除自定义品牌">✕</span>`}`;
      el.addEventListener('click', (ev) => {
        const del = ev.target.closest('[data-del]');
        if (del) {
          ev.stopPropagation();
          if (removeUserBrand(this.category, del.dataset.del).ok) this.render();
          return;
        }
        this.pick(b);
      });
      list.appendChild(el);
    });
    this.input = this.panel.querySelector('.bp-input');
    this.input.addEventListener('input', () => {
      this.q = this.input.value;
      const pos = this.input.selectionStart;
      this.active = 0;
      this.render();
      const inp = this.panel.querySelector('.bp-input');
      inp.focus(); inp.setSelectionRange(pos, pos);
    });
    this.panel.querySelector('.bp-clear')?.addEventListener('click', () => { this.q = ''; this.active = 0; this.render(); this.panel.querySelector('.bp-input').focus(); });
    this.panel.querySelector('.bp-add')?.addEventListener('click', () => this.openAdd());
    this.highlight();
  }

  openAdd() {
    const name = prompt(`新增${BRAND_CATEGORIES[this.category] || ''}品牌 · 中文名`);
    if (!name) return;
    const en = prompt('英文名（可留空）') || '';
    const r = addUserBrand(this.category, { name, en });
    if (!r.ok) { alert(r.error); return; }
    // 同步到原生 select，立即生效
    const opt = document.createElement('option');
    opt.value = name; opt.textContent = name;
    this.select.appendChild(opt);
    this.render();
    this.panel.querySelector('.bp-input')?.focus();
  }

  pick(b) {
    if (b.none) { this.select.value = ''; }
    else {
      const has = [...this.select.options].some((o) => o.value === b.name);
      if (!has) {
        const opt = document.createElement('option');
        opt.value = b.name; opt.textContent = b.name;
        this.select.appendChild(opt);
      }
      this.select.value = b.name;
    }
    this.select.dispatchEvent(new Event('change', { bubbles: true }));
    this.sync();
    this.close();
    this.trigger.focus();
  }

  highlight() {
    [...this.panel.querySelectorAll('.bp-opt')].forEach((el, i) => el.classList.toggle('is-active', i === this.active));
  }

  onKey(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (this.panel.hidden) { this.open(); return; }
      const n = this.filtered.length || 1;
      this.active = (this.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      this.highlight();
      this.panel.querySelectorAll('.bp-opt')[this.active]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (this.panel.hidden) this.open();
      else if (this.filtered[this.active]) this.pick(this.filtered[this.active]);
    } else if (e.key === 'Escape') { this.close(); this.trigger.focus(); }
    else if (e.key === 'Tab') this.close();
  }

  onWheel(e) {
    if (!this.wrap.matches(':hover')) return;
    if (this.panel.hidden) {
      e.preventDefault();
      const opts = [...this.select.options];
      const idx = Math.max(0, opts.findIndex((o) => o.selected));
      const next = (idx + (e.deltaY > 0 ? 1 : -1) + opts.length) % opts.length;
      this.select.selectedIndex = next;
      this.select.dispatchEvent(new Event('change', { bubbles: true }));
      this.sync();
      this.trigger.animate([{ transform: 'translateY(3px)' }, { transform: 'translateY(0)' }], { duration: 120 });
      return;
    }
    e.preventDefault();
    this.list = this.panel.querySelector('.bp-list');
    if (!this.list) return;
    const n = this.filtered.length || 1;
    this.active = (this.active + (e.deltaY > 0 ? 1 : -1) + n) % n;
    this.highlight();
  }
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/* 初始化：所有 select 变玻璃下拉；品牌 select 用品牌选择器 */
export function initGlassControls(root = document) {
  const brandMap = {
    fCpuBrand: 'cpu', fGpuBrand: 'gpuChip', fGpuMaker: 'gpuMaker',
    fMbBrand: 'mb', fRamBrand: 'ram', fSsdBrand: 'ssd', fPsuBrand: 'psu',
    fCoolerBrand: 'cooler', fCaseBrand: 'case', fFanBrand: 'fan',
    fMonitorBrand: 'monitor', fPeripheralBrand: 'peripheral'
  };
  root.querySelectorAll('select:not(.select-native)').forEach((sel) => {
    if (sel.dataset.glassDone || sel.hidden) return;
    sel.dataset.glassDone = '1';
    const cat = brandMap[sel.id] || sel.dataset.brandCat;
    if (cat) new BrandPicker(sel, cat);
    else new GlassSelect(sel, { search: sel.options.length > 9 });
  });
}
