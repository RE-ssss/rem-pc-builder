// 主流配置预置：3k–10k 的常见预算 × 用途，后台预热，前端一点就出结果，不用每次现算。
import { generatePlans } from './recommend.mjs';

const BUDGETS = [3000, 3500, 4000, 4500, 5000, 5500, 6000, 6500, 7000, 7500, 8000, 9000, 10000];
const USAGES = [
  { usage: 'gaming', label: '游戏' },
  { usage: 'office', label: '办公' },
  { usage: 'allround', label: '全能' },
];

let cache = null;
let building = null;

function buildOnce(getParts) {
  if (cache) return cache;
  const parts = getParts();
  const out = [];
  for (const b of BUDGETS) {
    for (const u of USAGES) {
      const t0 = Date.now();
      const r = generatePlans(parts, { budget: b, usage: u.usage, priority: 'value' });
      const plan = r.plans?.[0];
      if (!plan) continue;
      out.push({
        key: `${b}-${u.usage}`,
        budget: b,
        usage: u.usage,
        usageLabel: u.label,
        total: plan.total,
        score: plan.score,
        items: Object.fromEntries(Object.entries(plan.items).map(([k, v]) => [k, { id: v.id, name: v.name, price: v.price, category: v.category }])),
        fps: plan.fps?.items ?? plan.fps ?? null,
        elapsedMs: Date.now() - t0,
      });
    }
  }
  cache = { builtAt: new Date().toISOString(), totals: out.length, items: out };
  return cache;
}

export function getPresets(getParts) {
  return buildOnce(getParts);
}

export function warmPresets(getParts) {
  if (cache || building) return building;
  building = new Promise((resolve) => {
    setImmediate(() => {
      try { buildOnce(getParts); } catch { /* 预热失败不影响主流程 */ }
      building = null;
      resolve(cache);
    });
  });
  return building;
}

export function findPreset(budget, usage) {
  if (!cache) return null;
  const b = Number(budget) || 0;
  let best = null;
  for (const p of cache.items) {
    if (usage && p.usage !== usage) continue;
    const d = Math.abs(p.budget - b);
    if (!best || d < best.d) best = { d, p };
  }
  return best ? { ...best.p, gap: best.d } : null;
}
