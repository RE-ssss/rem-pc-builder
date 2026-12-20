/* Rem装机参谋 · 渲染性能自适应（目标 120fps）
   三级：high 全玻璃 / mid 去掉小件与嵌套模糊 / low 关闭全部模糊与装饰动画。
   依据：启动参数 gpu=off、首屏实测帧率、路由切换后复测；用户选择优先（localStorage pcb.perf）。
   暴露 window.pcbPerf，便于「设置」面板或控制台切换与排查。 */

const KEY = 'pcb.perf';
const root = document.documentElement;
const params = new URLSearchParams(location.search);
const GPU_OFF = params.get('gpu') === 'off';

const state = {
  level: 'high',
  reason: 'init',
  last: null,      // { fps, worst, ms, route }
  samples: 0,
  demoted: 0,      // 自动降级次数，降过级就不再自动升回去
  pending: null,   // 待确认的降级档位（连续两次才生效）
  pendingHits: 0,
};

/* 设置面板里的「减少透明」是用户显式偏好：它优先于自动分级 */
function userWantsReduce() {
  try { return JSON.parse(localStorage.getItem('pcb-shell-prefs-v27') || '{}').reduceTrans === true; } catch { return false; }
}

function storedLevel() {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'high' || v === 'mid' || v === 'low' ? v : 'auto';
  } catch { return 'auto'; }
}

function apply(level, reason) {
  if (level === state.level && reason !== 'init') { state.reason = reason; return; }
  state.level = level;
  state.reason = reason;
  root.dataset.perf = level;
  // reduce-transparency 是已有的兼容开关：low 时彻底关掉 backdrop-filter；用户显式勾选时保持
  root.classList.toggle('reduce-transparency', level === 'low' || userWantsReduce());
  try { window.dispatchEvent(new CustomEvent('pcb:perf', { detail: { level, reason } })); } catch { /* ignore */ }
}

/* 采样 rAF：软件合成或掉帧时 fps 会明显低于显示器刷新率 */
function sample(ms = 800) {
  return new Promise((resolve) => {
    if (document.hidden) { resolve(null); return; }
    let frames = 0;
    let worst = 0;
    let last = 0;
    const t0 = performance.now();
    const step = (t) => {
      frames++;
      if (last) { const d = t - last; if (d > worst) worst = d; }
      last = t;
      if (t - t0 < ms) { requestAnimationFrame(step); return; }
      const elapsed = t - t0;
      resolve({ fps: Math.round((frames * 1000) / elapsed), worst: Math.round(worst), ms: Math.round(elapsed), route: routeKey() });
    };
    requestAnimationFrame(step);
  });
}

function routeKey() {
  const h = String(location.hash || '').replace(/^#\/?/, '') || 'home';
  return h.split('/')[0] || 'home';
}

function decide(m) {
  if (!m) return null;
  const explicit = storedLevel();
  if (explicit !== 'auto') return explicit; // 用户显式选择：只服从
  // 目标 120fps；留出余量，避免临界抖动
  if (m.fps >= 108) return 'high';
  if (m.fps >= 75) return 'mid';
  return 'low';
}

async function autoTune(tag) {
  const m = await sample(tag === 'first' ? 1000 : 700);
  if (!m) return;
  state.last = m;
  state.samples++;
  if (storedLevel() !== 'auto') return;
  gap: {
    // 窗口拖动/缩放、页面切换瞬间的采样不可信（合成器还没稳定），只记录不降级
    if (tag === 'resize') break gap;
    const target = decide(m);
    if (!target) break gap;
    const rank = { low: 0, mid: 1, high: 2 };
    if (rank[target] >= rank[state.level]) break gap;
    // 需要连续两次同档位判定才降级，避免偶发掉帧把界面永久降级
    const want = rank[target];
    if (state.pending === want) state.pendingHits++; else { state.pending = want; state.pendingHits = 1; }
    if (state.pendingHits < 2) break gap;
    state.pending = null; state.pendingHits = 0;
    state.demoted++;
    apply(target, `auto:${tag}:${m.fps}fps`);
  }
}

function initPerf() {
  const explicit = storedLevel();
  if (explicit !== 'auto') apply(explicit, 'user');
  else if (GPU_OFF) apply('mid', 'gpu=off');     // 已知软件合成：先降到 mid 再实测
  else apply('high', 'init');

  // 首屏：等布局稳定后采样
  setTimeout(() => autoTune('first'), 1200);

  // 路由切换：每个页面首次进入后复测（行情/配置单这类重页面最容易掉帧）
  const seen = new Set();
  window.addEventListener('hashchange', () => {
    const k = routeKey();
    if (seen.has(k)) return;
    seen.add(k);
    setTimeout(() => autoTune('route:' + k), 900);
  });

  // 窗口缩放也会重绘大量模糊层
  let rt = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => autoTune('resize'), 700);
  });

  window.pcbPerf = {
    get: () => ({ level: state.level, reason: state.reason, last: state.last, samples: state.samples, gpuOff: GPU_OFF }),
    measure: sample,
    set(level) {
      if (level === 'auto') {
        try { localStorage.removeItem(KEY); } catch { /* ignore */ }
        state.demoted = 0;
        apply(GPU_OFF ? 'mid' : 'high', 'auto');
        setTimeout(() => autoTune('manual'), 250);
        return true;
      }
      if (!['high', 'mid', 'low'].includes(level)) return false;
      try { localStorage.setItem(KEY, level); } catch { /* ignore */ }
      state.demoted = 0;
      apply(level, 'user');
      return true;
    },
  };
}

export { initPerf };
