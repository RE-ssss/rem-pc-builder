// 装机参谋 - 配置单生成引擎
// 输入：零件目录 + 结构化需求（预算/用途/偏好/配色/机箱类型/是否含显示器）
// 输出：多套配置单（主推 + 性能/颜值/稳定/性价比备选），每套含兼容性检查、功耗折算参考、理由与参考价

import { checkBuild, estimatePower } from './compat.mjs';
import { predictFps } from './fps.mjs';
import { personaFor } from './diy.mjs';
import { avoidReason, tierRankOf } from './tiers.mjs';

const COMPONENT_KEYS = ['cpu', 'gpu', 'mb', 'ram', 'ssd', 'psu', 'case', 'cooler', 'fan'];

const PRIORITY_LABELS = {
  balanced: '均衡主推',
  performance: '性能优先',
  aesthetic: '颜值优先',
  stability: '稳定优先',
  value: '性价比优先',
};

const USAGE_LABELS = {
  gaming: '游戏娱乐',
  content: '创作生产力',
  office: '办公家用',
  allround: '全能均衡',
};

const BASE_WEIGHTS = {
  gaming: { cpu: 0.16, gpu: 0.36, mb: 0.08, ram: 0.10, ssd: 0.08, psu: 0.06, case: 0.06, cooler: 0.05, fan: 0.05 },
  content: { cpu: 0.22, gpu: 0.30, mb: 0.08, ram: 0.12, ssd: 0.10, psu: 0.05, case: 0.04, cooler: 0.05, fan: 0.04 },
  office: { cpu: 0.26, gpu: 0.0, mb: 0.15, ram: 0.15, ssd: 0.15, psu: 0.10, case: 0.08, cooler: 0.06, fan: 0.05 },
  allround: { cpu: 0.20, gpu: 0.26, mb: 0.09, ram: 0.11, ssd: 0.10, psu: 0.06, case: 0.06, cooler: 0.05, fan: 0.07 },
};

function normalizeWeights(weights) {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  const out = {};
  for (const k of Object.keys(weights)) out[k] = weights[k] / sum;
  return out;
}

export function buildWeights(usage, priority, request = {}) {
  const base = BASE_WEIGHTS[usage] ?? BASE_WEIGHTS.allround;
  const w = { ...base };
  const boost = request.boost, shrink = request.shrink;
  if (boost && boost !== 'none' && COMPONENT_KEYS.includes(boost)) w[boost] = (w[boost] ?? 0.05) * 2.4 + 0.04;
  if (shrink && shrink !== 'none' && COMPONENT_KEYS.includes(shrink)) w[shrink] = (w[shrink] ?? 0.05) * 0.25;
  if (request.compact) { w.case *= 0.55; w.fan *= 0.5; w.cooler *= 0.7; w.psu *= 0.9; w.mb = (w.mb ?? 0.08) * 1.2; }
  if (priority === 'performance') {
    // 性能优先：预算优先给 CPU/显卡/内存，机箱与灯效让位
    w.cpu *= 1.75; w.gpu *= 1.55; w.ram *= 1.2; w.ssd *= 1.05;
    w.case *= 0.4; w.fan *= 0.3; w.cooler *= 0.65; w.mb *= 0.75; w.psu *= 0.9;
  } else if (priority === 'aesthetic') {
    w.case *= 2.2; w.fan *= 2.2; w.cooler *= 1.5; w.ram *= 1.2; w.mb *= 1.2; w.psu *= 1.1; w.gpu *= 1.05; w.cpu *= 0.95;
  } else if (priority === 'stability') {
    w.psu *= 1.8; w.mb *= 1.4; w.ssd *= 1.15; w.cooler *= 1.2; w.ram *= 1.1; w.gpu *= 0.9; w.fan *= 0.5;
  } else if (priority === 'value') {
    w.case *= 0.8; w.fan *= 0.5; w.cooler *= 0.9; w.mb *= 1.1;
  }
  return normalizeWeights(w);
}

function num(v, d = 0) { return Number.isFinite(Number(v)) ? Number(v) : d; }

export function itemPerformance(item, category, usage) {
  const s = item.spec ?? {};
  switch (category) {
    case 'cpu': {
      const g = num(s.gamePerf), m = num(s.multiPerf);
      if (usage === 'gaming') return 0.7 * g + 0.3 * m;
      if (usage === 'content') return 0.75 * m + 0.25 * g;
      if (usage === 'office') return 0.8 * m + (s.igpu ? 10 : 0);
      return (g + m) / 2;
    }
    case 'gpu': {
      const g = num(s.gamePerf), r = num(s.rayPerf);
      if (usage === 'gaming') return 0.88 * g + 0.12 * r;
      if (usage === 'content') return 0.65 * g + 0.35 * r + num(s.vramGb) * 1.5;
      if (usage === 'office') return 0;
      return 0.75 * g + 0.25 * r;
    }
    case 'mb': {
      const chip = String(s.chipset ?? '');
      const chipBonus = chip.startsWith('X670') ? 10 : chip.startsWith('Z790') ? 8 : chip.startsWith('B850') ? 6 : chip.startsWith('B650') || chip.startsWith('B760') || chip.startsWith('B860') ? 4 : chip.startsWith('A620') ? -2 : chip.startsWith('H610') ? -4 : 0;
      return 40 + num(item.stability, 80) * 0.25 + (s.wifi ? 6 : 0) + (num(s.m2Slots) >= 2 ? 5 : 0) + (num(s.pcieGen) >= 5 ? 6 : num(s.pcieGen) >= 4 ? 3 : 0) + chipBonus;
    }
    case 'ram': {
      const cap = Math.min(num(s.capacityGb), 64) / 64 * 70;
      const spd = Math.min(Math.max(num(s.speedMhz) - 2133, 0) / 4267 * 30, 30);
      return cap + spd + (num(s.sticks, 1) >= 2 ? 10 : 0);
    }
    case 'ssd': {
      const cap = num(s.capacityGb) >= 2048 ? 44 : num(s.capacityGb) >= 1024 ? 32 : 20;
      const read = Math.min(num(s.readMbps) / 15000 * 40, 40);
      return cap + read + (String(s.interface).includes('NVMe') ? 10 : 0);
    }
    case 'psu': {
      const eff = String(s.efficiency ?? '').includes('金牌') ? 12 : String(s.efficiency ?? '').includes('铜牌') ? 4 : 0;
      return num(item.stability, 80) * 0.7 + eff + (s.modular === '全模组' ? 6 : 0) + (s.atx3 ? 4 : 0) + num(s.wattage) * 0.04;
    }
    case 'case':
      return num(item.stability, 80) * 0.4 + num(item.aesthetic, 50) * 0.5 + num(s.includedFans) * 3 + (s.seaView ? 5 : 0);
    case 'cooler':
      return num(s.ratingTdp) / 300 * 40 + num(item.stability, 80) * 0.35 + num(item.aesthetic, 50) * 0.25 + (s.type === 'aio' ? 5 : 0);
    case 'fan':
      return num(item.aesthetic, 50) * 0.8 + num(item.stability, 78) * 0.2 + num(s.pack) * 2;
    case 'monitor': {
      const res = String(s.resolution ?? '');
      const base = res.startsWith('3840') ? 70 : res.startsWith('2560') ? 55 : 35;
      return base + num(s.refreshHz) * 0.08 + num(s.sizeInch) * 0.3;
    }
    case 'peripheral':
      return 50 + num(item.aesthetic, 50) * 0.3;
    default:
      return 50;
  }
}

export function itemScore(item, category, usage, priority, desiredColor) {
  let perf = itemPerformance(item, category, usage);
  const stab = num(item.stability, 80);
  let aesth = num(item.aesthetic, 50);
  if (desiredColor && desiredColor !== 'any') {
    const isColor = item.color === desiredColor;
    const isNeutral = !item.color || item.color === 'mixed' || item.color === 'none';
    if (isColor) aesth += priority === 'aesthetic' ? 14 : 8;
    else if (!isNeutral) aesth -= priority === 'aesthetic' ? 12 : 6;
  }
  const blend =
    priority === 'performance' ? [0.94, 0.04, 0.02] :
    priority === 'aesthetic' ? [0.40, 0.20, 0.40] :
    priority === 'stability' ? [0.50, 0.42, 0.08] :
    priority === 'value' ? [0.72, 0.20, 0.08] :
    [0.65, 0.25, 0.10];
  let base = perf * blend[0] + stab * blend[1] + aesth * blend[2];
  // 天梯档位：S/A 档在同预算下更该被选中；性能优先时权重更高，避免「型号更高却打不过低档」的倒挂
  const tr = tierRankOf(category, item.name);
  if (tr > 0) base += (tr - 2.5) * (priority === 'performance' ? 8 : priority === 'value' ? 6 : 4.5);
  // 价格可信度：渠道报价 > 目录价 > 用户手填；没有来源支撑的折算参考价降权，避免“编出来”的价格赢下配置
  const basis = String(item.priceBasis ?? '');
  const trust =
    basis === 'channel-quote' ? 3 :
    basis === 'catalog' || basis === 'user' ? 1 :
    basis === 'estimate' || basis === 'derived' ? -15 : 0;
  return base + trust;
}

function desiredColorFor(req, priority) {
  if (req.color && req.color !== 'any') return req.color;
  if (priority === 'aesthetic') return 'white';
  return 'any';
}

function sumWeights(w, cats) {
  return cats.reduce((s, c) => s + (w[c] ?? 0), 0) || 1;
}

function pickFrom(pool, category, weight, restWeight, budget, reserve, req, priority, color) {
  const maxPrice = budget - reserve;
  const avail = pool.filter((p) => p.price <= maxPrice);
  if (!avail.length) return null;
  const target = Math.max(1, (budget - reserve) * (weight / restWeight));
  let best = null;
  let bestScore = -Infinity;
  for (const p of avail) {
    const fitPenalty = Math.abs(p.price - target) / target * 8;
    const score = itemScore(p, category, req.usage, priority, color) - fitPenalty;
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return best;
}

export function gpuChipVendor(item) {
  const n = String(item?.name ?? '');
  if (/RTX|GTX|GeForce/i.test(n)) return 'NVIDIA';
  if (/RX\b|Radeon/i.test(n)) return 'AMD';
  if (/Arc\b/i.test(n)) return 'Intel';
  return '';
}

function allowedBrand(req, category, item) {
  const b = req.brandPref ?? {};
  if (category === 'cpu' && req.cpuBrand && req.cpuBrand !== 'any') return item.brand === req.cpuBrand;
  if (category === 'gpu' && req.gpuBrand && req.gpuBrand !== 'any') return gpuChipVendor(item) === req.gpuBrand;
  const want = b[category];
  if (want && want !== 'any') return item.brand === want;
  return true;
}

function requiredWatt(build) {
  return estimatePower(build).recommendedWatt;
}

function fillBuild(cpu, mb, byCat, req, priority, gpuStrategy = 'value') {
  const candidatesFor = (cat) => (byCat.get(cat) ?? []);
  const weights = buildWeights(req.usage, priority, req);
  const color = desiredColorFor(req, priority);
  const includeGpu = req.usage !== 'office';
  const cats = includeGpu
    ? ['gpu', 'ram', 'ssd', 'case', 'cooler', 'psu', 'fan']
    : ['ram', 'ssd', 'case', 'cooler', 'psu', 'fan'];
  let remaining = req._pcBudget - cpu.price - mb.price;
  if (remaining <= 0) return null;
  const build = { cpu, mb };

  const minRamPrice = () => {
    const pool = candidatesFor('ram').filter((p) => p.spec.memoryType === mb.spec.memoryType && p.spec.sticks <= mb.spec.dimmSlots);
    return pool.length ? Math.min(...pool.map((p) => p.price)) : Infinity;
  };
  const minSsdPrice = () => {
    const pool = candidatesFor('ssd');
    return pool.length ? Math.min(...pool.map((p) => p.price)) : Infinity;
  };
  const minCasePrice = (gpu) => {
    const pool = candidatesFor('case').filter((c) =>
      c.spec.supportedMb.includes(mb.spec.formFactor) &&
      (!gpu || num(gpu.spec.lengthMm, 0) <= num(c.spec.maxGpuLengthMm, 999)) &&
      (req.caseType !== 'sea' || c.spec.seaView) &&
      (req.caseType !== 'itx' || c.spec.sizeType === 'ITX') &&
      (req.caseType !== 'atx' || c.spec.sizeType === 'ATX') &&
      (req.caseType !== 'matx' || c.spec.sizeType !== 'ITX')
    );
    return pool.length ? Math.min(...pool.map((p) => p.price)) : Infinity;
  };
  const minCoolerPrice = (casePart) => {
    const pool = candidatesFor('cooler').filter((c) =>
      c.spec.sockets.includes(cpu.spec.socket) &&
      num(c.spec.ratingTdp) >= cpu.spec.tdp &&
      (!c.spec.stock || cpu.spec.coolerIncluded) &&
      (!casePart || (c.spec.type === 'air' ? c.spec.heightMm <= casePart.spec.maxCoolerHeightMm : (casePart.spec.radiatorSupportMm ?? []).includes(c.spec.radiatorMm)))
    );
    return pool.length ? Math.min(...pool.map((p) => p.price)) : Infinity;
  };
  const minPsuPrice = (casePart, required) => {
    const pool = candidatesFor('psu').filter((p) =>
      p.spec.standard === casePart.spec.psuType && p.spec.wattage >= required
    );
    return pool.length ? Math.min(...pool.map((p) => p.price)) : Infinity;
  };

  // 1) GPU
  if (includeGpu) {
    const fixedReserve = minRamPrice() + minSsdPrice() + Math.min(169, minCasePrice(null)) + Math.min(69, minCoolerPrice(null) || 69) + 459;
    const restW = sumWeights(weights, cats);
    const pool = candidatesFor('gpu');
    const maxPrice = remaining - (isFinite(fixedReserve) ? fixedReserve : 0) + 40;
    const avail = pool.filter((p) => p.price <= maxPrice && allowedBrand(req, 'gpu', p));
    if (!avail.length) return null;
    // 若显卡长度超出所有机箱，则过滤
    const validGpu = avail.filter((g) => isFinite(minCasePrice(g)));
    if (!validGpu.length) return null;
    // 显卡预算目标：按「整机预算扣掉最低必需项」的比例分配，而不是按全预算权重（旧算法会把 6000 元的显卡目标压到 700 多，导致选到 6500 XT 这种老卡）
    const spendable = Math.max(600, remaining - (isFinite(fixedReserve) ? fixedReserve : 0));
    const gpuShare = req.usage === 'gaming' ? (priority === 'performance' ? 0.60 : 0.62) : req.usage === 'office' ? 0.18 : req.usage === 'content' ? 0.42 : 0.52;
    const target = Math.max(1, Math.min(spendable * gpuShare, maxPrice));
    // 性能兜底：游戏/全能机型的显卡性能分不得明显低于这个档位应有的水平
    const gpuFloor = req.usage === 'gaming' ? 24 + req.budget * 0.0045
      : req.usage === 'allround' ? 18 + req.budget * 0.0035
      : 0;
    let best = null, bestScore = -Infinity;
    for (const p of validGpu) {
      const fitPenalty = Math.abs(p.price - target) / target * 4;
      const perf = itemPerformance(p, 'gpu', req.usage);
      const floorPenalty = gpuFloor > 0 && perf < gpuFloor ? (gpuFloor - perf) * 1.6 : 0;
      const score = itemScore(p, 'gpu', req.usage, priority, color) - fitPenalty - floorPenalty;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    // 第二策略：预算内「性能最大」而不是「价格最贴近目标」，交给上层用整机分数择优
    if (gpuStrategy === 'maxperf') {
      let cand = null, candPerf = -Infinity;
      for (const p of validGpu) {
        const perf = itemPerformance(p, 'gpu', req.usage);
        if (gpuFloor > 0 && perf < gpuFloor * 0.72) continue; // 再差就完全不考虑
        if (perf > candPerf || (perf === candPerf && p.price < (cand?.price ?? Infinity))) { candPerf = perf; cand = p; }
      }
      if (cand) best = cand;
    }
    if (!best) return null;
    build.gpu = best;
    remaining -= best.price;
  }

  // 2) RAM
  {
    const restCats = cats.filter((c) => !['gpu'].includes(c) && !build[c]);
    const restW = sumWeights(weights, restCats);
    const reserve = minSsdPrice() + minCasePrice(build.gpu) + minCoolerPrice(null) + 459;
    const ramCap = req.usage === 'gaming' ? (req._pcBudget >= 12000 ? 1999 : 1299) : req.usage === 'content' ? 2199 : 1499;
    const pool = candidatesFor('ram').filter((p) => p.spec.memoryType === mb.spec.memoryType && p.spec.sticks <= mb.spec.dimmSlots && p.price <= ramCap);
    const best = pickFrom(pool, 'ram', weights.ram, restW, remaining, reserve, req, priority, color);
    if (!best) return null;
    build.ram = best; remaining -= best.price;
  }

  // 3) SSD
  {
    const restCats = cats.filter((c) => !build[c]);
    const restW = sumWeights(weights, restCats);
    const reserve = minCasePrice(build.gpu) + minCoolerPrice(null) + 459;
    const best = pickFrom(candidatesFor('ssd'), 'ssd', weights.ssd, restW, remaining, reserve, req, priority, color);
    if (!best) return null;
    build.ssd = best; remaining -= best.price;
  }

  // 4) 机箱
  {
    const restCats = cats.filter((c) => !build[c]);
    const restW = sumWeights(weights, restCats);
    const pool = candidatesFor('case').filter((c) =>
      c.spec.supportedMb.includes(mb.spec.formFactor) &&
      (!build.gpu || build.gpu.spec.lengthMm <= c.spec.maxGpuLengthMm) &&
      (req.caseType !== 'sea' || c.spec.seaView) &&
      (req.caseType !== 'itx' || c.spec.sizeType === 'ITX') &&
      (req.caseType !== 'atx' || c.spec.sizeType === 'ATX') &&
      (req.caseType !== 'matx' || c.spec.sizeType !== 'ITX')
    );
    const reserve = 0 + minCoolerPrice(null) + 0;
    const best = pickFrom(pool, 'case', weights.case, restW, remaining, reserve, req, priority, color);
    if (!best) return null;
    build.case = best; remaining -= best.price;
  }

  // 5) 散热
  {
    const restCats = cats.filter((c) => !build[c]);
    const restW = sumWeights(weights, restCats);
    const coolerCap = cpu.spec.tdp >= 150 ? 899 : cpu.spec.tdp >= 100 ? 399 : 249;
    const pool = candidatesFor('cooler').filter((c) =>
      c.spec.sockets.includes(cpu.spec.socket) &&
      num(c.spec.ratingTdp) >= cpu.spec.tdp &&
      c.price <= coolerCap &&
      (!c.spec.stock || cpu.spec.coolerIncluded) &&
      (c.spec.type === 'air' ? c.spec.heightMm <= build.case.spec.maxCoolerHeightMm : (build.case.spec.radiatorSupportMm ?? []).includes(c.spec.radiatorMm))
    );
    const best = pickFrom(pool, 'cooler', weights.cooler, restW, remaining, 0, req, priority, color);
    if (!best) return null;
    build.cooler = best; remaining -= best.price;
  }

  // 6) 电源
  {
    const restCats = cats.filter((c) => !build[c]);
    const restW = sumWeights(weights, restCats);
    const reqW = requiredWatt(build);
    const pool = candidatesFor('psu').filter((p) =>
      p.spec.standard === build.case.spec.psuType && p.spec.wattage >= reqW
    );
    if (!pool.length) return null;
    const maxPrice = remaining;
    let avail = pool.filter((p) => p.price <= maxPrice);
    if (!avail.length) avail = pool.filter((p) => p.price <= remaining + req._pcBudget * 0.02);
    if (!avail.length) return null;
    const target = Math.max(1, remaining * (weights.psu / restW));
    let best = null, bestScore = -Infinity;
    for (const p of avail) {
      const fitPenalty = Math.abs(p.price - Math.min(target, maxPrice)) / Math.max(1, Math.min(target, maxPrice)) * 8;
      const score = itemScore(p, 'psu', req.usage, priority, color) - fitPenalty;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (!best) return null;
    build.psu = best; remaining -= best.price;
  }

  // 7) 风扇（可选，预算不够可跳过）
  if (!build.fan) {
    const restCats = cats.filter((c) => !build[c]);
    const restW = sumWeights(weights, restCats);
    if (remaining > 0) {
      const pool = candidatesFor('fan').filter((p) => p.price <= remaining);
      if (pool.length) {
        const target = Math.max(1, remaining * (weights.fan / restW));
        let best = null, bestScore = -Infinity;
        for (const p of pool) {
          // 机箱自带风扇 >= 3 且不是颜值优先时，风扇评分降权
          const alreadyGood = num(build.case.spec.includedFans) >= 3 && priority !== 'aesthetic';
          const fitPenalty = Math.abs(p.price - target) / target * 8;
          const score = itemScore(p, 'fan', req.usage, priority, color) - fitPenalty - (alreadyGood ? 20 : 0);
          if (score > bestScore) { bestScore = score; best = p; }
        }
        if (best && (!(num(build.case.spec.includedFans) >= 3 && priority !== 'aesthetic'))) {
          build.fan = best; remaining -= best.price;
        }
      }
    }
  }

  return build;
}

function swapBuild(build, category, item) {
  return { ...build, [category]: item };
}

function tryUpgradeOnce(build, byCat, req, priority, pcBudget) {
  const color = desiredColorFor(req, priority);
  const weights = buildWeights(req.usage, priority);
  const total = Object.values(build).reduce((s, p) => s + (p?.price ?? 0), 0);
  const leftover = pcBudget - total;
  const includeGpu = req.usage !== 'office';
  const cats = ['cpu', 'mb', 'gpu', 'ram', 'ssd', 'case', 'cooler', 'psu', 'fan'].filter((c) => c !== 'gpu' || includeGpu);

  let bestMove = null;

  const consider = (nextBuild, deltaCost, category, oldItem, newItem) => {
    if (deltaCost <= 0 || deltaCost > leftover) return;
    for (const k of Object.keys(nextBuild)) {
      if (nextBuild[k] && nextBuild[k].price !== (build[k]?.price ?? 0) && !(k === category || k === 'psu' || k === 'cooler')) {
        // 只允许 category 及联动换电源/散热
      }
    }
    const chk = checkBuild(nextBuild);
    if (!chk.ok) return;
    if (nextBuild.cpu && req.brandPref?.cpu && req.brandPref.cpu !== 'any' && nextBuild.cpu.brand !== req.brandPref.cpu) return;
    if (nextBuild.gpu && req.brandPref?.gpu && req.brandPref.gpu !== 'any' && nextBuild.gpu.brand !== req.brandPref.gpu) return;
    const oldScore = Object.keys(build).reduce((s, k) => s + (weights[k] ?? 0) * itemScore(build[k], k, req.usage, priority, color), 0);
    const newScore = Object.keys(nextBuild).reduce((s, k) => s + (weights[k] ?? 0) * itemScore(nextBuild[k], k, req.usage, priority, color), 0);
    const gain = newScore - oldScore;
    if (gain <= 0) return;
    const metric = gain / Math.max(1, deltaCost / pcBudget);
    if (!bestMove || metric > bestMove.metric) {
      bestMove = { build: nextBuild, deltaCost, metric, gain, category, from: oldItem?.name, to: newItem?.name };
    }
  };

  for (const cat of cats) {
    const current = build[cat];
    const pool = (byCat.get(cat) ?? []).filter((p) => {
      if (current && p.id === current.id) return false;
      if (cat === 'gpu' && !allowedBrand(req, 'gpu', p)) return false;
      if (cat === 'cpu' && !allowedBrand(req, 'cpu', p)) return false;
      return true;
    });
    for (const candidate of pool) {
      if (current && candidate.price <= current.price) continue; // 只升级更贵的
      if (!current && candidate.price > leftover) continue;
      const oldPrice = current?.price ?? 0;
      const delta = candidate.price - oldPrice;
      if (delta <= 0 || delta > leftover) continue;
      let next = swapBuild(build, cat, candidate);
      let chk = checkBuild(next);
      if (chk.ok) {
        consider(next, delta, cat, current, candidate);
        continue;
      }
      // 联动换电源：GPU 升级后电源不够
      if (cat === 'gpu' && chk.issues.some((i) => i.code === 'psu-wattage')) {
        const reqW = requiredWatt(next);
        const psuPool = (byCat.get('psu') ?? []).filter((p) => p.spec.standard === build.case.spec.psuType && p.spec.wattage >= reqW && p.price !== (build.psu?.price ?? 0));
        for (const psu of psuPool) {
          const delta2 = candidate.price - oldPrice + psu.price - (build.psu?.price ?? 0);
          if (delta2 <= 0 || delta2 > leftover) continue;
          const next2 = { ...next, psu };
          if (checkBuild(next2).ok) consider(next2, delta2, cat, current, candidate);
        }
      }
      // 联动换散热：CPU 升级后原散热不够或原装不兼容
      if (cat === 'cpu' && chk.issues.some((i) => i.code.startsWith('cooler') || i.code === 'stock-cooler')) {
        const coolerPool = (byCat.get('cooler') ?? []).filter((c) =>
          c.spec.sockets.includes(candidate.spec.socket) &&
          num(c.spec.ratingTdp) >= candidate.spec.tdp &&
          (!c.spec.stock || candidate.spec.coolerIncluded) &&
          (c.spec.type === 'air' ? c.spec.heightMm <= build.case.spec.maxCoolerHeightMm : (build.case.spec.radiatorSupportMm ?? []).includes(c.spec.radiatorMm))
        );
        for (const cooler of coolerPool) {
          const delta2 = candidate.price - oldPrice + cooler.price - (build.cooler?.price ?? 0);
          if (delta2 <= 0 || delta2 > leftover) continue;
          const next2 = { ...next, cooler };
          if (checkBuild(next2).ok) consider(next2, delta2, cat, current, candidate);
        }
      }
      // 联动换机箱：若是因为机箱装不下
      if ((cat === 'gpu' || cat === 'cooler' || cat === 'mb') && chk.issues.some((i) => ['gpu-length', 'cooler-height', 'aio-radiator', 'mb-form-factor', 'psu-form-factor'].includes(i.code))) {
        const casePool = (byCat.get('case') ?? []).filter((c) =>
          c.spec.supportedMb.includes(candidate.spec?.formFactor ?? build.mb.spec.formFactor)
        );
        for (const pcCase of casePool) {
          let next2 = { ...next, case: pcCase };
          let delta2 = candidate.price - oldPrice + pcCase.price - (build.case?.price ?? 0);
          if (delta2 <= 0 || delta2 > leftover) continue;
          let chk2 = checkBuild(next2);
          if (chk2.ok) { consider(next2, delta2, cat, current, candidate); continue; }
          if (chk2.issues.some((i) => i.code === 'psu-form-factor')) {
            const psuPool = (byCat.get('psu') ?? []).filter((p) => p.spec.standard === pcCase.spec.psuType && p.spec.wattage >= requiredWatt(next2));
            for (const psu of psuPool) {
              const d3 = delta2 + psu.price - (build.psu?.price ?? 0);
              if (d3 <= 0 || d3 > leftover) continue;
              const next3 = { ...next2, psu };
              if (checkBuild(next3).ok) consider(next3, d3, cat, current, candidate);
            }
          }
        }
      }
    }
  }
  return bestMove;
}

function upgradeLoop(build, byCat, req, priority, pcBudget) {
  let b = build;
  for (let i = 0; i < 16; i++) {
    const move = tryUpgradeOnce(b, byCat, req, priority, pcBudget);
    if (!move) break;
    b = move.build;
  }
  return b;
}

function chooseMonitor(parts, req, priority, budget) {
  const monitors = parts.filter((p) => p.category === 'monitor');
  if (!monitors.length) return null;
  const color = desiredColorFor(req, priority);
  const target = Math.min(2199, Math.max(699, budget * 0.12));
  let best = null, bestScore = -Infinity;
  for (const m of monitors) {
    if (m.price > budget * 0.28) continue;
    const score = itemPerformance(m, 'monitor', req.usage) + itemScore(m, 'monitor', req.usage, priority, color) * 0.25 - Math.abs(m.price - target) / target * 6;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

function choosePeripheral(parts, req, priority) {
  const list = parts.filter((p) => p.category === 'peripheral');
  if (!list.length) return null;
  const color = desiredColorFor(req, priority);
  let best = null, bestScore = -Infinity;
  for (const p of list) {
    const score = itemScore(p, 'peripheral', req.usage, priority, color) - p.price / 20;
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return best;
}

export function normalizeRequest(input = {}) {
  const budget = Math.max(800, Math.round(Number(input.budget) || 5000));
  const usage = ['gaming', 'content', 'office', 'allround'].includes(input.usage) ? input.usage : 'allround';
  const priority = ['balanced', 'performance', 'aesthetic', 'stability', 'value'].includes(input.priority) ? input.priority : 'balanced';
  const color = ['any', 'white', 'black'].includes(input.color) ? input.color : 'any';
  const caseType = ['any', 'sea', 'itx', 'atx', 'matx'].includes(input.caseType) ? input.caseType : 'any';
  const cpuBrand = ['any', 'AMD', 'Intel'].includes(input.cpuBrand) ? input.cpuBrand : 'any';
  const gpuBrand = ['any', 'NVIDIA', 'AMD', 'Intel'].includes(input.gpuBrand) ? input.gpuBrand : 'any';
  const boost = COMPONENT_KEYS.includes(input.boost) ? input.boost : 'none';
  const shrink = COMPONENT_KEYS.includes(input.shrink) ? input.shrink : 'none';
  const compact = Boolean(input.compact);
  const rawPref = input.brandPref && typeof input.brandPref === 'object' ? input.brandPref : {};
  const brandPref = {};
  for (const cat of ['gpu', 'mb', 'ram', 'ssd', 'psu', 'case', 'cooler']) {
    const v = rawPref[cat];
    if (typeof v === 'string' && v && v !== 'any') brandPref[cat] = v;
  }
  return {
    budget,
    usage,
    priority,
    color,
    caseType,
    includeMonitor: Boolean(input.includeMonitor),
    includePeripherals: Boolean(input.includePeripherals),
    cpuBrand,
    gpuBrand,
    brandPref,
    boost,
    shrink,
    compact,
    priceMode: input.priceMode === 'lowest' ? 'lowest' : 'avg',
    notes: String(input.notes ?? ''),
    originalText: String(input.originalText ?? input.notes ?? ''),
    evidence: input.evidence ?? [],
  };
}

function planFor(parts, req, priority, meta) {
  const normalize = normalizeRequest(req);
  const byCat = new Map();
  const avoided = [];
  for (const p of parts) {
    if (p.category === 'cpu' || p.category === 'gpu') {
      const why = avoidReason(p.category, p.name, { budget: normalize.budget, usage: normalize.usage, priority });
      if (why) { avoided.push({ name: p.name, reason: why }); continue; }
    }
    if (!byCat.has(p.category)) byCat.set(p.category, []);
    byCat.get(p.category).push(p);
  }
  // 显示器 / 外设
  let monitor = null, peripheral = null;
  let pcBudget = normalize.budget;
  if (normalize.includeMonitor) {
    monitor = chooseMonitor(parts, normalize, priority, normalize.budget);
    if (monitor) pcBudget -= monitor.price;
  }
  if (normalize.includePeripherals) {
    peripheral = choosePeripheral(parts, normalize, priority);
    if (peripheral) pcBudget -= peripheral.price;
  }
  if (pcBudget < 1500) {
    return null;
  }
  const r2 = { ...normalize, _pcBudget: pcBudget };
  const cpus = (byCat.get('cpu') ?? []).filter((p) => allowedBrand(r2, 'cpu', p) && (normalize.usage !== 'office' || p.spec.igpu));
  const mbs = (byCat.get('mb') ?? []).filter((p) => allowedBrand(r2, 'mb', p));
  const pairs = [];
  for (const cpu of cpus) {
    for (const mb of mbs) {
      if (cpu.spec.socket !== mb.spec.socket) continue;
      const cpuMem = cpu.spec.memoryType;
      if (cpuMem && cpuMem !== 'DDR4/DDR5' && cpuMem !== mb.spec.memoryType) continue;
      if (cpu.spec.socket === 'LGA1851' && mb.spec.socket !== 'LGA1851') continue;
      // 配对常识：CPU 不该吃掉整机预算的一大块，弱主板也压不住强 CPU
      const cpuShare = normalize.usage === 'gaming' ? 0.24 : normalize.usage === 'content' ? 0.26 : 0.38;
      if (cpu.price > pcBudget * cpuShare) continue;
      if (cpu.price > 900 && mb.price < 550) continue;
      const mbShare = normalize.usage === 'gaming' ? 0.15 : normalize.usage === 'content' ? 0.17 : 0.22;
      if (mb.price > pcBudget * mbShare) continue;
      if (cpu.price + mb.price > pcBudget * 0.55) continue;
      pairs.push({ cpu, mb });
    }
  }
  const filled = [];
  for (const { cpu, mb } of pairs) {
    for (const strategy of ['value', 'maxperf']) {
      const b = fillBuild(cpu, mb, byCat, r2, priority, strategy);
      if (!b) continue;
      const chk = checkBuild(b);
      if (!chk.ok) continue;
      filled.push(b);
    }
  }
  if (filled.length === 0) return null;
  // 显卡档位兜底：主流预算（≥4500）的游戏/全能机不允许退到入门老卡
  const gpuMinPerf = r2.usage === 'gaming' ? (pcBudget >= 8000 ? 78 : pcBudget >= 4500 ? 55 : 0)
    : r2.usage === 'allround' ? (pcBudget >= 6000 ? 55 : 0) : 0;
  if (gpuMinPerf > 0) {
    const strict = filled.filter((b) => b.gpu && itemPerformance(b.gpu, 'gpu', r2.usage) >= gpuMinPerf);
    if (strict.length) filled.length = 0, filled.push(...strict);
  }
  // CPU 档位兜底（性能优先 / 颜值优先）：先保显卡体验，再保 CPU 不拉胯
  if (priority === 'performance' && r2.usage !== 'office') {
    // 天梯档位门槛：7000 以上不允许退到 C 档 CPU（12400F/5600 级），先保 CPU 档位
    const minRank = pcBudget >= 7000 ? 3 : 2;
    const tierStrict = filled.filter((b) => tierRankOf('cpu', b.cpu.name) >= minRank);
    if (tierStrict.length) filled.length = 0, filled.push(...tierStrict);
    const cpuFloor = pcBudget >= 9000 ? 82 : pcBudget >= 7000 ? 75 : pcBudget >= 5000 ? 62 : 55;
    const strictCpu = filled.filter((b) => itemPerformance(b.cpu, 'cpu', r2.usage) >= cpuFloor);
    if (strictCpu.length) filled.length = 0, filled.push(...strictCpu);
  } else if (priority === 'aesthetic' && pcBudget >= 7000) {
    const floor = pcBudget >= 10000 ? 76 : 62;
    const strictCpu = filled.filter((b) => itemPerformance(b.cpu, 'cpu', r2.usage) >= floor);
    if (strictCpu.length) filled.length = 0, filled.push(...strictCpu);
  }
  // 先按当前分数挑前若干做升级
  const color = desiredColorFor(r2, priority);
  const weights = buildWeights(r2.usage, priority, r2);
  // 游戏机在预算内 GPU 决定体验：显卡权重放大，避免把预算花在贵内存/贵主板上
  const scoreWeights = { ...weights };
  if (r2.usage === 'gaming' && pcBudget <= 9000) scoreWeights.gpu = (scoreWeights.gpu ?? 0) * 2.4;
  if (r2.usage === 'content') scoreWeights.gpu = (scoreWeights.gpu ?? 0) * 2.6;
  const scoreOf = (b) => {
    let raw = Object.keys(b).reduce((s, k) => s + (scoreWeights[k] ?? 0) * itemScore(b[k], k, r2.usage, priority, color), 0);
    // 木桶效应：显卡再强，CPU 跟不上也是白搭（避免 i3 + 高端卡的头重脚轻配置）
    const cpuPerf = itemPerformance(b.cpu, 'cpu', r2.usage);
    const gpuPerf = b.gpu ? itemPerformance(b.gpu, 'gpu', r2.usage) : 0;
    const ratioOk = !gpuPerf || cpuPerf >= Math.max(60, gpuPerf * 0.72);
    if (priority === 'performance' && r2.usage !== 'office') raw += (tierRankOf('cpu', b.cpu.name) - 2.5) * 8;
    return raw - (ratioOk ? 0 : 28);
  };
  filled.sort((a, b) => scoreOf(b) - scoreOf(a));
  const top = filled.slice(0, 12);
  const totalOf = (b) => Object.values(b).reduce((s, p) => s + (p?.price ?? 0), 0);
  const budgetBand = (t) => t >= normalize.budget * 0.88 && t <= normalize.budget * 1.06;
  const upgraded = [];
  for (const b of top) {
    const up = upgradeLoop(b, byCat, r2, priority, pcBudget);
    const chk = checkBuild(up);
    if (!chk.ok) continue;
    upgraded.push(up);
  }
  const inBand = upgraded.filter((b) => budgetBand(totalOf(b)));
  const pool = inBand.length ? inBand : upgraded;
  let best = null, bestScore = -Infinity;
  for (const b of pool) {
    const sc = scoreOf(b);
    if (sc > bestScore) { bestScore = sc; best = b; }
  }
  if (!best) best = top[0];

function trimToBudget(build, byCat, budget) {
  const b = { ...build };
  const total = () => Object.values(b).reduce((s, p) => s + (p?.price ?? 0), 0);
  if (total() <= budget) return b;
  const trySet = (cat, p) => {
    const t = { ...b, [cat]: p };
    if (!checkBuild(t).ok) return false;
    b[cat] = p;
    return true;
  };
  if (b.fan) { const t = { ...b }; delete t.fan; if (checkBuild(t).ok) delete b.fan; }
  for (const cat of ['case', 'ssd', 'cooler', 'ram']) {
    if (total() <= budget) break;
    const cur = b[cat];
    if (!cur) continue;
    const opts = (byCat[cat] ?? []).filter((p) => p.price < cur.price).sort((x, y) => y.price - x.price);
    for (const p of opts) {
      if (!trySet(cat, p)) continue;
      if (total() <= budget) break;
    }
  }
  return b;
}

  let trimmed = trimToBudget(best, byCat, normalize.budget);
  // 收口后再补：若总价明显低于预算，用余量再升一档（预算带 88%–106%）
  const lowTotal = Object.values(trimmed).reduce((s, p) => s + (p?.price ?? 0), 0);
  if (lowTotal < normalize.budget * 0.88) {
    const up2 = upgradeLoop(trimmed, byCat, r2, priority, pcBudget);
    if (checkBuild(up2).ok) trimmed = trimToBudget(up2, byCat, normalize.budget);
  }
  const build = {
    ...trimmed,
    monitor: monitor ?? undefined,
    peripheral: peripheral ?? undefined,
  };
  const total = Object.values(build).reduce((s, p) => s + (p?.price ?? 0), 0);
  const check = checkBuild(build);
  const power = estimatePower(build);
  const items = {};
  for (const [cat, p] of Object.entries(build)) {
    if (p) items[cat] = p;
  }
  return {
    priority,
    label: PRIORITY_LABELS[priority] ?? priority,
    request: normalize,
    usage: normalize.usage,
    usageLabel: USAGE_LABELS[normalize.usage] ?? normalize.usage,
    budget: normalize.budget,
    total,
    remaining: normalize.budget - total,
    score: Math.round(bestScore * 10) / 10,
    items,
    compatibility: check,
    power: { ...power, psuWattage: build.psu?.spec?.wattage ?? 0 },
    targetPrice: meta?.targetPrice ?? null,
    avoided,
    persona: personaFor(priority, normalize),
    fps: predictFps(items),
  };
}

function planFromReference(parts, req, refData) {
  const builds = refData?.builds ?? [];
  if (!builds.length) return null;
  const partMap = new Map(parts.map((p) => [p.id, p]));
  const candidates = [];
  for (const rb of builds) {
    const items = {};
    let total = 0, missing = false;
    for (const [cat, pid] of Object.entries(rb.parts ?? {})) {
      const p = partMap.get(pid);
      if (!p) { missing = true; break; }
      items[cat] = p;
      total += p.price;
    }
    if (missing) continue;
    const chk = checkBuild(items);
    if (!chk.ok) continue;
    candidates.push({ rb, items, total, usageMatch: rb.usage === req.usage, gap: Math.abs(total - req.budget), check: chk });
  }
  if (!candidates.length) return null;
  const fitRank = (c) => (c.total <= req.budget ? 0 : 1);
  candidates.sort((a, b) => {
    if (a.usageMatch !== b.usageMatch) return a.usageMatch ? -1 : 1;
    const fa = fitRank(a), fb = fitRank(b);
    if (fa !== fb) return fa - fb;
    return a.gap - b.gap;
  });
  const best = candidates[0];
  const power = estimatePower(best.items);
  return {
    priority: req.priority,
    label: `参考配置库 · ${best.rb.title || '参考配置'}`,
    request: req,
    usage: req.usage,
    usageLabel: USAGE_LABELS[req.usage] ?? req.usage,
    budget: req.budget,
    total: best.total,
    remaining: req.budget - best.total,
    score: 0,
    items: best.items,
    compatibility: best.check,
    power: { ...power, psuWattage: best.items.psu?.spec?.wattage ?? 0 },
    persona: personaFor(req.priority, req),
    fps: predictFps(best.items),
    fromReference: true,
    referenceNote: `当前预算在零件库里拼不出完整新配，直接采用参考配置库「${best.rb.title}」并逐件核对价格${best.rb.note ? '：' + best.rb.note : ''}` + (best.total > req.budget * 1.2 ? `（该方案按现价合计 ¥${best.total}，高于预算 ¥${req.budget}，仅作参考）` : ''),
    avoided: [],
  };
}

const FLEX_CATS = new Set(['case', 'fan', 'cooler', 'monitor', 'peripheral']);

// 2.8 目标价带：按品类占比给「应该花多少」的区间；弹性件（机箱/风扇/散热/屏/外设）±25%，其余 ±15%。
// 只用来标注落点，不强制改价；总价带 ±6%。
export function attachPriceBands(plan) {
  if (!plan || !plan.items) return plan;
  const shares = normalizeWeights(BASE_WEIGHTS[plan.usage] ?? BASE_WEIGHTS.allround);
  const sub = (plan.items.monitor?.price ?? 0) + (plan.items.peripheral?.price ?? 0);
  const pc = Math.max(1, (Number(plan.budget) || Number(plan.total) || 1) - sub);
  const bands = {};
  for (const [cat, p] of Object.entries(plan.items)) {
    if (!p) continue;
    const tol = FLEX_CATS.has(cat) ? 0.25 : 0.15;
    const target = cat === 'monitor' || cat === 'peripheral'
      ? (Number(p.price) || 0)
      : Math.round(pc * (shares[cat] ?? 0.05));
    const low = Math.round(target * (1 - tol));
    const high = Math.round(target * (1 + tol));
    const actual = Number(p.price) || 0;
    bands[cat] = {
      target, low, high, tol, actual,
      ratio: target ? Math.round((actual / target) * 100) / 100 : null,
      state: actual > high ? 'over' : actual < low ? 'under' : 'in',
    };
  }
  const budget = Number(plan.budget) || Number(plan.total) || 0;
  const low = Math.round(budget * 0.94);
  const high = Math.round(budget * 1.06);
  const actual = Number(plan.total) || 0;
  plan.priceBands = {
    items: bands,
    total: { low, high, actual, tol: 0.06, inBand: actual >= low && actual <= high },
  };
  return plan;
}

export function generatePlans(parts, request, options = {}) {
  const req = normalizeRequest(request);
  const priorities = [req.priority, 'performance', 'aesthetic', 'stability', 'value'];
  const plans = [];
  const seen = new Set();
  for (const pr of priorities) {
    if (seen.has(pr)) continue;
    const plan = planFor(parts, req, pr, null);
    if (!plan) continue;
    // 去重：与已生成配置单零件相同则跳过
    const sig = Object.entries(plan.items).map(([k, v]) => `${k}:${v.id}`).sort().join('|');
    if (seen.has(`sig:${sig}`)) continue;
    seen.add(pr); seen.add(`sig:${sig}`);
    plans.push(plan);
  }
  if (!plans.length && options.referenceData) {
    const refPlan = planFromReference(parts, req, options.referenceData);
    if (refPlan) plans.push(refPlan);
  }
  if (!plans.length) {
    return {
      ok: false,
      error: `预算 ${req.budget} 元在当前零件库下无法组成完整配置${req.includeMonitor ? '（含显示器）' : ''}，请提高预算或减少外设。`,
      request: req,
      plans: [],
    };
  }
  return { ok: true, request: req, plans };
}

export function enrichReferenceBuilds(parts, refData, request) {
  const req = normalizeRequest(request);
  const partMap = new Map(parts.map((p) => [p.id, p]));
  const list = [];
  for (const rb of refData.builds ?? []) {
    const items = {};
    let total = 0;
    let missing = [];
    for (const [cat, pid] of Object.entries(rb.parts ?? {})) {
      const p = partMap.get(pid);
      if (!p) { missing.push(pid); continue; }
      items[cat] = p;
      total += p.price;
    }
    if (missing.length) continue;
    const check = checkBuild(items);
    const power = estimatePower(items);
    const diff = Math.abs(total - req.budget);
    const usageMatch = rb.usage === req.usage;
    const relevance = diff - (usageMatch ? req.budget * 0.15 : req.budget * 0.35);
    list.push({
      ...rb,
      items,
      total,
      budgetGap: total - req.budget,
      compatibility: check,
      power,
      relevance,
    });
  }
  list.sort((a, b) => a.relevance - b.relevance);
  const top = list.filter((r) => Math.abs(r.budgetGap) <= Math.max(1500, req.budget * 0.35)).slice(0, 3);
  return top.length ? top : list.slice(0, 2);
}

export function buildToMarkdown(plan) {
  const lines = [];
  lines.push(`# Rem装机参谋 · 配置单（${plan.label}）`);
  lines.push('');
  lines.push(`- 预算：¥${plan.budget}`);
  lines.push(`- 用途：${plan.usageLabel}`);
  lines.push(`- 合计参考价：¥${plan.total}${plan.remaining >= 0 ? `（剩余 ¥${plan.remaining}）` : `（超预算 ¥${-plan.remaining}）`}`);
  lines.push(`- 配色/主题：${plan.request?.color ?? '不限'}`);
  lines.push(`- 折算参考功耗：${plan.power.peakWatt}W 峰值，建议电源 ${plan.power.recommendedWatt}W（已选 ${plan.power.psuWattage}W）`);
  lines.push('');
  lines.push('## 配置清单');
  lines.push('');
  lines.push('| 类别 | 型号 | 参考价 | 说明 |');
  lines.push('| --- | --- | ---: | --- |');
  const catName = { cpu: 'CPU', mb: '主板', ram: '内存', gpu: '显卡', ssd: '固态', psu: '电源', case: '机箱', cooler: '散热', fan: '风扇', monitor: '显示器', peripheral: '外设' };
  for (const [cat, item] of Object.entries(plan.items)) {
    lines.push(`| ${catName[cat] ?? cat} | ${item.name} | ¥${item.price} | ${item.notes ?? ''} |`);
  }
  lines.push('');
  lines.push(`**合计参考价：¥${plan.total}**（价格为 2026-12-14 综合参考价，非实时；实际以平台报价为准）`);
  lines.push('');
  if (plan.compatibility?.warnings?.length) {
    lines.push('## 提醒');
    for (const w of plan.compatibility.warnings) lines.push(`- ${w.message}`);
    lines.push('');
  }
  lines.push('## 兼容性');
  lines.push(plan.compatibility.ok ? '- 全部通过 ✅' : '- 存在问题 ❌');
  for (const i of plan.compatibility.issues) lines.push(`- ${i.message}`);
  lines.push('');
  if (plan.fps?.ok && plan.fps.games?.length) {
    lines.push('## 主流帧数预测（未公示）');
    lines.push('| 游戏 | 1080P | 2K | 4K |');
    lines.push('| --- | --- | --- | --- |');
    for (const g of plan.fps.games) lines.push(`| ${g.name} | ${g.fps1080p.low}-${g.fps1080p.high} | ${g.fps2k.low}-${g.fps2k.high} | ${g.fps4k.low}-${g.fps4k.high} |`);
    lines.push('');
    lines.push(`> ${plan.fps.note}`);
    lines.push('');
  }
  if (plan.persona) lines.push(`> 圈子风格：${plan.persona.name} · ${plan.persona.note}`);
  lines.push('');
  lines.push('> 由「Rem装机参谋」生成 · 仅供参考');
  return lines.join('\n');
}
