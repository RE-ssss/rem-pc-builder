// 用公开日均价校准渠道基准价：仅对偏差 >12%（渠道/公开 < 0.88）的型号，
// 把零件价调到「公开日均价 × 1.05」，其余保持渠道 Excel 基准不动。
// 用法：node scripts/apply-market-adjust.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelToken } from './build-price-check.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const dry = process.argv.includes('--dry');
const RATIO_MIN = 0.88;
const PREMIUM = 1.05;

const vramOf = (name) => {
  const m = String(name || '').match(/\b(\d{1,2})\s?G(?:B)?\b/i);
  return m ? Number(m[1]) : 0;
};

const partsFile = path.join(ROOT, 'data', 'parts.json');
const checkFile = path.join(ROOT, 'data', 'price-check.json');
const partsData = JSON.parse(fs.readFileSync(partsFile, 'utf8'));
const checks = JSON.parse(fs.readFileSync(checkFile, 'utf8')).items || [];
const parts = partsData.parts || partsData;

const byToken = new Map();
for (const c of checks) {
  const t = modelToken(c.name);
  if (!t) continue;
  if (!byToken.has(t)) byToken.set(t, []);
  byToken.get(t).push({ ...c, vram: vramOf(c.name) });
}

const changes = [];
for (const p of parts) {
  if (!['gpu', 'cpu'].includes(p.category)) continue;
  const t = modelToken(p.name);
  if (!t) continue;
  const rows = byToken.get(t);
  if (!rows || !rows.length) continue;
  const vram = vramOf(p.name);
  const fit = rows.filter((r) => !vram || !r.vram || r.vram === vram);
  if (!fit.length) continue;
  const best = fit.slice().sort((a, b) => Math.abs(a.ratio - 1) - Math.abs(b.ratio - 1))[0];
  // 样本分歧大（spread>1.35）时不动价，只把公开区间落到价格区间，交给用户在区间内自选
  if ((best.spread ?? 1) > 1.35) {
    const [lo, hi] = best.retailRange ?? [best.retailMedian, best.retailMedian];
    const range = [Math.round(lo * 1.02), Math.round(hi * 0.98)];
    changes.push({ id: p.id, name: p.name, from: p.price, to: p.price, ratio: best.ratio, basis: '公开区间（分歧样本）', range });
    if (!dry) {
      p.priceRange = range;
      p.priceBasis = 'market-range';
      p.priceSource = '公开均价区间（样本分歧，待核价）';
      p.priceSourceLabel = p.priceSource;
      p.priceDate = new Date().toISOString().slice(0, 10);
    }
    continue;
  }
  if (!(best.ratio < RATIO_MIN)) continue;
  const target = Math.round((best.retailMedian * PREMIUM) / 10) * 10 - 1;
  if (target === p.price) continue;
  changes.push({ id: p.id, name: p.name, from: p.price, to: target, ratio: best.ratio, basis: '公开日均价' });
  if (!dry) {
    p.price = target;
    p.seedPrice = target;
    p.priceRange = [Math.round(target * 0.92), Math.round(target * 1.08)];
    p.priceBasis = 'market-verified';
    p.priceSource = '渠道基准 × 公开均价（±5% 校准）';
    p.priceSourceLabel = p.priceSource;
    p.priceDate = new Date().toISOString().slice(0, 10);
  }
}

if (!dry) {
  fs.writeFileSync(partsFile, JSON.stringify(partsData, null, 2) + '\n', 'utf8');
  const pub = path.join(ROOT, 'public', 'data', 'parts.json');
  if (fs.existsSync(path.dirname(pub))) fs.writeFileSync(pub, JSON.stringify(partsData, null, 2) + '\n', 'utf8');
}

console.log(`校准 ${changes.length} 件${dry ? '（dry-run，未写入）' : ''}`);
for (const c of changes) console.log(`  ${c.name}\n    ¥${c.from} → ¥${c.to}  (渠道/公开 ${c.ratio})`);
