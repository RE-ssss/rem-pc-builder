// 2.9 确定性 Agent 选型器：档位 profile → 锚点 → 闭环 → 联想
// 只做确定性搜索，不调用模型；价格全部来自 data/parts.json（用户实价已入库）。
import { checkBuild, estimatePower } from './compat.mjs';
import { predictFps } from './fps.mjs';

const LABEL = { performance: '性能优先', balanced: '均衡推荐', aesthetic: '颜值优先', stability: '稳定省心', value: '性价比' };
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

// 档位矩阵（用户 2026-12-19 拍板）
// cpu/gpu 用名称关键字；band 为总价带；minRam/minSsd 为最低规格（GB）
export const TIERS = [
  { budget: 2000, cpu: ['锐龙 5 5600'], gpu: ['GTX 1060 3G'], band: [1900, 2700], minRam: 16, minSsd: 512, minPsuW: 500, note: '2000 出头' },
  { budget: 2500, cpu: ['锐龙 5 5600'], gpu: ['RX 580'], band: [2350, 2750], minRam: 16, minSsd: 512, minPsuW: 500 },
  { budget: 3000, cpu: ['锐龙 5 5600'], gpu: ['RTX 2060'], band: [2850, 3350], minRam: 16, minSsd: 512, minPsuW: 500 },
  { budget: 4000, cpu: ['锐龙 5 5600X'], gpu: ['RTX 3060 8G', 'RTX 3070 8G'], minRam: 16, minSsd: 1024, minPsuW: 500, band: [3800, 4400] },
  { budget: 4500, cpu: ['锐龙 5 5600X'], gpu: ['RTX 4060'], band: [4350, 4900], minRam: 16, minSsd: 1024, minPsuW: 500 },
  { budget: 5000, cpu: ['锐龙 7 5700X'], gpu: ['RTX 4060'], minRam: 16, minSsd: 1024, minPsuW: 650 },
  { budget: 6000, cpu: ['i5-12600KF'], gpu: ['RTX 4060'], minRam: 16, minSsd: 1024, minPsuW: 650 },
  { budget: 7000, cpu: ['5700X'], gpu: ['RTX 5060 Ti'], minRam: 16, minSsd: 1024, minPsuW: 650 },
  { budget: 8000, cpu: ['i5-14600KF'], gpu: ['RTX 5060 Ti VENTUS 2X 8G'], minRam: 32, minSsd: 1024, minPsuW: 750 },
  { budget: 9000, cpu: ['i5-14600KF'], gpu: ['RX 9070 GRE'], minRam: 32, minSsd: 1024, minPsuW: 750, band: [8370, 9450] },
  { budget: 10000, cpu: ['锐龙 7 9800X3D'], gpu: ['RX 9070 GRE'], minRam: 16, minSsd: 1024, minPsuW: 750 },
  { budget: 12000, cpu: ['i5-14600KF'], gpu: ['RTX 5070'], minRam: 32, minSsd: 1024, minPsuW: 850 },
  { budget: 15000, cpu: ['锐龙 7 9800X3D'], gpu: ['RTX 5070'], minRam: 32, minSsd: 2048, minPsuW: 850 },
  { budget: 18000, cpu: ['锐龙 7 9800X3D'], gpu: ['RTX 5070 Ti'], minRam: 32, minSsd: 2048, minPsuW: 850 },
];

// 双方案档位（用户要求并存）
const VARIANTS = {
  6000: [
    { cpu: ['i5-12600KF'], gpu: ['RTX 4060'], tag: 'D4 均衡' },
    { cpu: ['锐龙 7 5700X'], gpu: ['RTX 5060'], tag: '升显卡' },
  ],
  10000: [
    { cpu: ['锐龙 7 9800X3D'], gpu: ['RX 9070 GRE'], tag: 'CPU 强' },
    { cpu: ['i5-14600KF'], gpu: ['RTX 5070'], tag: '显卡强' },
  ],
};

const catOf = (p) => p.category;
const price = (p) => Number(p?.price) || 0;

// 高显存（≥12G）显卡：价格须近期复核过，且公开价与渠道价不打架，才允许进入配置
function vramVerified(p) {
  const vram = Number(p?.spec?.vramGb ?? p?.spec?.vram) || 0;
  if (vram < 12) return true;
  const d = p.priceDate ? new Date(`${p.priceDate}T00:00:00`) : null;
  if (!d || Date.now() - d.getTime() > 3 * 864e5) return false;
  const ch = Number(p.priceStats?.channelPrice) || 0;
  const pub = Number(p.priceStats?.publicPrice) || 0;
  if (ch && pub && Math.abs(pub - ch) / ch > 0.2) return false;
  return true;
}

function findByName(parts, cat, needles) {
  for (const n of needles) {
    const hit = parts.filter((p) => catOf(p) === cat && norm(p.name).includes(norm(n)));
    if (hit.length) return hit;
  }
  return [];
}

function cheapest(list, pred = () => true) {
  return list.filter(pred).sort((a, b) => price(a) - price(b))[0] ?? null;
}

function mbFor(cpu, parts) {
  const socket = cpu.spec?.socket;
  const mem = cpu.spec?.memoryType;
  const memOk = (m) => !mem || mem === 'DDR4/DDR5' || m === mem;
  return parts
    .filter((p) => catOf(p) === 'mb' && p.spec?.socket === socket && memOk(p.spec?.memoryType))
    .sort((a, b) => price(a) - price(b));
}

function capOf(p) {
  const n = String(p.name || '');
  const tb = n.match(/(\d+)\s*TB/i);
  if (tb) return Number(tb[1]) * 1024;
  const gb = n.match(/(\d+)\s*GB/i);
  if (gb) return Number(gb[1]);
  return Number(p.spec?.capacity) || 0;
}

function ramFor(mbMem, minRam, parts) {
  return parts
    .filter((p) => catOf(p) === 'ram' && p.spec?.memoryType === mbMem && capOf(p) >= minRam)
    .sort((a, b) => price(a) - price(b));
}

function ssdFor(minSsd, parts) {
  return parts
    .filter((p) => catOf(p) === 'ssd' && capOf(p) >= minSsd)
    .sort((a, b) => price(a) - price(b));
}

function psuFor(watt, parts, preferGold = true) {
  const list = parts.filter((p) => catOf(p) === 'psu' && Number(p.spec?.wattage) >= watt);
  list.sort((a, b) => price(a) - price(b));
  const gold = list.find((p) => /金牌/.test(p.name));
  return (preferGold && gold && price(gold) <= price(list[0]) + 80) ? gold : list[0] ?? null;
}

function coolerFor(cpu, parts) {
  const tdp = Number(cpu.spec?.tdp) || 65;
  const list = parts.filter((p) => catOf(p) === 'cooler' && Number(p.spec?.ratingTdp) >= tdp * 1.15 && !p.spec?.stock);
  list.sort((a, b) => price(a) - price(b));
  return list[0] ?? cheapest(parts.filter((p) => catOf(p) === 'cooler' && !p.spec?.stock));
}

function caseFor(parts, aesthetic, budget) {
  const cases = parts.filter((p) => catOf(p) === 'case');
  if (aesthetic && budget >= 7500) {
    const sea = cases.filter((p) => /海景房|白色|木纹/.test(p.name)).sort((a, b) => price(a) - price(b));
    if (sea.length) return sea[0];
  }
  return cheapest(cases);
}

function fanFor(parts, aesthetic) {
  const fans = parts.filter((p) => catOf(p) === 'fan');
  if (!fans.length) return null;
  if (aesthetic) {
    const argb = fans.filter((p) => /ARGB|积木/.test(p.name)).sort((a, b) => price(a) - price(b));
    if (argb.length) return argb[0];
  }
  return cheapest(fans);
}

function gpuLadder(parts) {
  return parts
    .filter((p) => catOf(p) === 'gpu')
    .sort((a, b) => (Number(a.spec?.gamePerf) || 0) - (Number(b.spec?.gamePerf) || 0));
}

function buildWith(cpu, gpu, parts, cfg, aesthetic) {
  const mbs = mbFor(cpu, parts);
  if (!mbs.length) return { error: 'no-mb' };
  const mb = cheapest(mbs);
  const rams = ramFor(mb.spec.memoryType, cfg.minRam, parts);
  if (!rams.length) return { error: 'no-ram' };
  const ram = cheapest(rams);
  const ssds = ssdFor(cfg.minSsd, parts);
  if (!ssds.length) return { error: 'no-ssd' };
  const ssd = cheapest(ssds);
  const needW = 150 + (Number(gpu.spec?.tdp) || 0) + ((Number(cpu.spec?.tdp) || 65) > 100 ? 80 : 40);
  const psu = psuFor(Math.max(needW, cfg.minPsuW), parts, true);
  if (!psu) return { error: 'no-psu' };
  const cooler = coolerFor(cpu, parts);
  if (!cooler) return { error: 'no-cooler' };
  const pcCase = caseFor(parts, aesthetic, cfg.budget, Number(gpu.spec?.lengthMm) || 0);
  if (!pcCase) return { error: 'no-case' };
  const fan = fanFor(parts, aesthetic);
  const items = { cpu, mb, ram, gpu, ssd, psu, cooler, case: pcCase, ...(fan ? { fan } : {}) };
  let total = Object.values(items).reduce((s, p) => s + price(p), 0);
  const chk = checkBuild(items);
  if (!chk.ok && (chk.issues || []).some((i) => i.code === 'psu-wattage')) {
    const psu2 = psuFor(Math.max(needW, cfg.minPsuW) * 1.15, parts, true);
    if (psu2) {
      items.psu = psu2;
      total = Object.values(items).reduce((s, p) => s + price(p), 0);
    }
  }
  return { items, total };
}

function inBand(total, cfg) {
  const [lo, hi] = cfg.band ?? [cfg.budget * 0.95, cfg.budget * 1.05];
  return total >= lo && total <= hi;
}

// 允许“略低于价带”（不超过预算 6% 的余量），但不允许超过上限
function acceptable(total, cfg) {
  const [, hi] = cfg.band ?? [cfg.budget * 0.95, cfg.budget * 1.05];
  return total <= hi && total >= cfg.budget * 0.88;
}

function scoreOf(items) {
  const cpu = Number(items.cpu?.spec?.gamePerf) || 0;
  const gpu = Number(items.gpu?.spec?.gamePerf) || 0;
  return Math.round((cpu * 0.4 + gpu * 0.6) * 10) / 10;
}

function alternatives(items, parts, cfg) {
  const out = [];
  const g = items.gpu;
  if (g) {
    const near = parts
      .filter((p) => catOf(p) === 'gpu' && p.id !== g.id)
      .map((p) => ({ p, dp: price(p) - price(g), delta: (Number(p.spec?.gamePerf) || 0) - (Number(g.spec?.gamePerf) || 0) }))
      .filter((x) => Math.abs(x.dp) <= price(g) * 0.12 + 150);
    near.sort((a, b) => (b.delta - a.delta) || (a.dp - b.dp));
    for (const x of near.slice(0, 2)) {
      if (x.delta <= 0 && x.dp >= 0) continue;
      out.push({ category: 'gpu', from: g.name, to: x.p.name, price: price(x.p), deltaPrice: x.dp, deltaPerf: x.delta, why: x.delta > 0 ? '同价更强' : '同性能更便宜' });
    }
  }
  const c = items.cpu;
  if (c) {
    const near = parts
      .filter((p) => catOf(p) === 'cpu' && p.spec?.socket === c.spec?.socket && p.id !== c.id)
      .map((p) => ({ p, dp: price(p) - price(c), delta: (Number(p.spec?.gamePerf) || 0) - (Number(c.spec?.gamePerf) || 0) }))
      .filter((x) => Math.abs(x.dp) <= price(c) * 0.12 + 120 && x.delta > 0);
    near.sort((a, b) => b.delta / Math.max(1, b.dp) - a.delta / Math.max(1, a.dp));
    if (near[0]) out.push({ category: 'cpu', from: c.name, to: near[0].p.name, price: price(near[0].p), deltaPrice: near[0].dp, deltaPerf: near[0].delta, why: '同价更强' });
  }
  return out.slice(0, 2);
}

function toPlan(items, cfg, priority, trace, alternativesList, bandStatus = 'in') {
  const total = Object.values(items).reduce((s, p) => s + price(p), 0);
  const check = checkBuild(items);
  const power = estimatePower(items);
  return {
    priority,
    label: LABEL[priority] ?? priority,
    budget: cfg.budget,
    tier: cfg.budget,
    total,
    remaining: cfg.budget - total,
    score: scoreOf(items),
    items,
    compatibility: check,
    power: { ...power, psuWattage: Number(items.psu?.spec?.wattage) || 0 },
    fps: predictFps(items),
    bandStatus,
    priceBands: { total: { low: (cfg.band ?? [cfg.budget * 0.95, cfg.budget * 1.05])[0], high: (cfg.band ?? [cfg.budget * 0.95, cfg.budget * 1.05])[1], inBand: inBand(total, cfg) } },
    bigVram: (Number(items.gpu?.spec?.vram) || 0) >= 12,
    agentTrace: trace,
    alternatives: alternativesList,
    engine: 'agent-2.9',
  };
}

// 总价低于价带时，用内存/SSD 补价到带内（不换更贵显卡）
function fillUp(items, cfg, parts) {
  const ramUp = ramFor(items.mb.spec.memoryType, capOf(items.ram) * 2, parts)[0];
  const ssdUp = ssdFor(capOf(items.ssd) * 2, parts)[0];
  const ups = [];
  if (ramUp && ramUp.id !== items.ram.id) ups.push({ key: 'ram', part: ramUp, name: ramUp.name });
  if (ssdUp && ssdUp.id !== items.ssd.id) ups.push({ key: 'ssd', part: ssdUp, name: ssdUp.name });
  let best = null;
  for (const u of ups) {
    const next = { ...items, [u.key]: u.part };
    const total = Object.values(next).reduce((s, p) => s + price(p), 0);
    if (inBand(total, cfg) && checkBuild(next).ok && (!best || Math.abs(total - cfg.budget) < Math.abs(best.total - cfg.budget))) {
      best = { items: next, total, name: u.name };
    }
  }
  return best;
}

// 性能优先：在预算内把显卡性能拉满（可跨档位/二手卡），CPU 固定档位锚点
function perfSearch(parts, cfg) {
  const [lo, hi] = cfg.band ?? [cfg.budget * 0.95, cfg.budget * 1.05];
  const cpus = findByName(parts, 'cpu', cfg.cpu);
  const anchors = findByName(parts, 'gpu', cfg.gpu);
  const anchorPerf = anchors.length ? Math.min(...anchors.map((g) => Number(g.spec?.gamePerf) || 0)) : 0;
  const gpus = [...gpuLadder(parts)]
    .filter((g) => vramVerified(g))
    .filter((g) => (Number(g.spec?.gamePerf) || 0) >= anchorPerf + 8)
    .sort((a, b) => (Number(b.spec?.gamePerf) || 0) - (Number(a.spec?.gamePerf) || 0));
  if (!gpus.length) return null;
  let best = null;
  for (const cpu of cpus) {
    for (const gpu of gpus) {
      if (price(gpu) > hi - 1200) continue;
      const b = buildWith(cpu, gpu, parts, cfg, false);
      if (b.error) continue;
      if (!checkBuild(b.items).ok) continue;
      if (b.total > hi) continue;
      const inB = b.total >= lo;
      if (!inB && b.total < cfg.budget * 0.9) continue;
      const score = (Number(gpu.spec?.gamePerf) || 0) * 0.8 + (Number(cpu.spec?.gamePerf) || 0) * 0.2;
      if (!best || score > best.score) best = { ...b, cpu, gpu, score, inB };
      if (inB) break;
    }
    if (best?.inB) break;
  }
  if (!best) return null;
  const plan = toPlan(best.items, cfg, 'performance', [`性能优先：${best.cpu.name} + ${best.gpu.name}，总价 ${best.total}`], alternatives(best.items, parts, cfg), best.inB ? 'in' : 'under');
  return { ok: true, plan, total: best.total };
}

function searchTier(parts, cfg, priority) {  const aesthetic = priority === 'aesthetic';
  if (priority === 'performance') {
    const perf = perfSearch(parts, cfg);
    if (perf) return perf;
  }
  const trace = [];
  const cpus = findByName(parts, 'cpu', cfg.cpu);
  if (!cpus.length) return { ok: false, error: `档位 ${cfg.budget} 缺 CPU 锚点`, trace };
  const cpu = cpus[0];
  const ladder = gpuLadder(parts).filter((g) => vramVerified(g));
  const anchors = findByName(parts, 'gpu', cfg.gpu).filter((g) => vramVerified(g));
  const anchorPerf = anchors.length ? Math.min(...anchors.map((g) => Number(g.spec?.gamePerf) || 0)) : 0;
  const ranked = [...ladder]
    .sort((a, b) => Math.abs((Number(a.spec?.gamePerf) || 0) - anchorPerf) - Math.abs((Number(b.spec?.gamePerf) || 0) - anchorPerf))
    .slice(0, 12);
  const candidates = anchors.length
    ? [...anchors, ...ranked.filter((g) => !anchors.some((a) => a.id === g.id))]
    : ranked;
  const tried = [];
  for (const gpu of candidates) {
    const b = buildWith(cpu, gpu, parts, cfg, aesthetic);
    if (b.error) { trace.push(`${gpu.name}: ${b.error}`); continue; }
    tried.push({ ...b, gpu });
    const chk = checkBuild(b.items);
    if (!chk.ok && inBand(b.total, cfg)) trace.push(`${gpu.name} 带内但兼容失败:${(chk.issues || []).map((i) => i.code).join(',')}`);
    if (inBand(b.total, cfg) && chk.ok) {
      const t = toPlan(b.items, cfg, priority, trace.concat([`命中 ${cpu.name} + ${gpu.name}，总价 ${b.total}，带内=YES`]), alternatives(b.items, parts, cfg));
      return { ok: true, plan: t, total: b.total };
    }
    // 低于价带：先就地补价（内存/SSD），补到带内就直接采用
    if (chk.ok && b.total < (cfg.band ?? [cfg.budget * 0.95, cfg.budget * 1.05])[0]) {
      const filled = fillUp(b.items, cfg, parts);
      if (filled) {
        const t = toPlan(filled.items, cfg, priority, trace.concat([`命中 ${cpu.name} + ${gpu.name}，${filled.name} 补价到 ${filled.total}`]), alternatives(filled.items, parts, cfg));
        return { ok: true, plan: t, total: filled.total };
      }
    }
  }
  if (!tried.length) return { ok: false, error: `档位 ${cfg.budget} 无可行组合：${trace.slice(0, 3).join(' / ')}`, trace };
  const under = tried
    .filter((t) => acceptable(t.total, cfg) && checkBuild(t.items).ok)
    .sort((a, b) => b.total - a.total)[0];
  if (under) {
    // 先尝试“补价”：内存升 32G / SSD 升 2T，把总价补回价带（避免明显低于目标档位）
    const ramUp = ramFor(under.items.mb.spec.memoryType, capOf(under.items.ram) * 2, parts)[0];
    const ssdUp = ssdFor(capOf(under.items.ssd) * 2, parts)[0];
    const ups = [];
    if (ramUp && ramUp.id !== under.items.ram.id) ups.push({ key: 'ram', part: ramUp, name: ramUp.name });
    if (ssdUp && ssdUp.id !== under.items.ssd.id) ups.push({ key: 'ssd', part: ssdUp, name: ssdUp.name });
    let best = null;
    for (const u of ups) {
      const items = { ...under.items, [u.key]: u.part };
      const total = Object.values(items).reduce((s, p) => s + price(p), 0);
      if (inBand(total, cfg) && checkBuild(items).ok && (!best || Math.abs(total - cfg.budget) < Math.abs(best.total - cfg.budget))) {
        best = { items, total, name: u.name };
      }
    }
    if (best) {
      const t = toPlan(best.items, cfg, priority, trace.concat([`补价：${best.name}，总价 ${best.total}`]), alternatives(best.items, parts, cfg));
      return { ok: true, plan: t, total: best.total };
    }
    const t = toPlan(under.items, cfg, priority, trace.concat([`无带内解，取价带下沿附近 ${under.total}（${under.gpu.name}）`]), alternatives(under.items, parts, cfg), 'under');
    return { ok: true, plan: t, total: under.total };
  }
  tried.sort((a, b) => {
    const da = Math.abs(a.total - cfg.budget), db = Math.abs(b.total - cfg.budget);
    const badA = checkBuild(a.items).ok ? 0 : 1, badB = checkBuild(b.items).ok ? 0 : 1;
    if (badA !== badB) return badA - badB;
    return da - db;
  });
  const best = tried[0];
  trace.push(`无带内解；取最近可行 ${best.total}（${best.gpu.name}）`);
  return { ok: false, error: `档位 ${cfg.budget} 无带内解（最近 ${best.total}）`, nearest: best.total, trace };
}

export function agentPlans(parts, request = {}) {
  const budget = Number(request.budget) || 8000;
  const priority = ['performance', 'balanced', 'aesthetic'].includes(request.priority) ? request.priority : 'balanced';
  const cfg = TIERS.find((t) => t.budget === budget) || { budget, cpu: [], gpu: [], minRam: 16, minSsd: 512, minPsuW: 500 };
  const results = [];
  const variants = VARIANTS[budget];
  const list = variants ? variants.map((v) => ({ ...cfg, ...v })) : [cfg];
  const seen = new Set();
  for (const c of list) {
    for (const pr of [priority, 'performance', 'aesthetic', 'balanced']) {
      const r = searchTier(parts, c, pr);
      if (!r.ok) continue;
      const sig = [r.plan.items.cpu?.id, r.plan.items.gpu?.id, r.plan.items.ram?.id].join('|');
      if (seen.has(sig)) continue;
      seen.add(sig);
      results.push({ ...r.plan, variantTag: c.tag ?? '' });
      if (results.length >= (variants ? 2 : 3)) break;
    }
  }
  if (!results.length) {
    return { ok: false, error: `预算 ${budget} 元在当前零件库下无法闭环（档位 ${cfg.budget}）`, plans: [], request };
  }
  return { ok: true, engine: 'agent-2.9', request: { ...request, budget, priority }, plans: results };
}

export function tierList() {
  return TIERS.map((t) => ({ budget: t.budget, band: t.band ?? [Math.round(t.budget * 0.95), Math.round(t.budget * 1.05)], cpu: t.cpu[0], gpu: t.gpu[0], note: t.note ?? '' }));
}


export { searchTier };




export { alternatives };

