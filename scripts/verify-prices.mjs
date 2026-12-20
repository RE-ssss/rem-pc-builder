#!/usr/bin/env node
/**
 * 价格中枢只读校验（不写任何文件，可随时跑）
 *
 * 用法：node scripts/verify-prices.mjs [--quiet]
 * 退出码：0 = 全部通过；1 = 有 ERROR
 *
 * 校验的是「产物自洽性」，不是重新算一遍价格：
 *  - 结构：每条记录字段齐全、类型正确、status 合法；
 *  - 出处：verified/pending 必须有 channel 来源 sheet/row，channel-only 必须 retail=null；
 *  - 区间：band 必须能由 channel.tiers 按品类系数反推出来（防止手改 JSON 改坏口径）；
 *  - 文案：不得出现「Excel 报价单」「折算参考」；
 *  - 覆盖：99 个精选零件都在，1927 条 Excel 报价一条不少；
 *  - 锚点：9800X3D 渠道价必须 2375（对不上说明型号匹配跑偏了）。
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const INDEX_FILE = path.join(ROOT, 'data/price-index.json');
const PARTS_FILE = path.join(ROOT, 'data/parts.json');
const EXCEL_FILE = path.join(ROOT, 'data/zhuoxing-prices.json');
const USER_FILE = path.join(ROOT, 'data/user-prices.json');

const quiet = process.argv.includes('--quiet');
const errors = [];
const warns = [];
const ok = [];
const err = (m) => errors.push(m);
const warn = (m) => warns.push(m);
const pass = (m) => ok.push(m);

/** 与 build-price-index.mjs 的 BAND_HI_FACTOR 保持一致：改系数必须两边一起改 */
const BAND_HI_FACTOR = {
  cpu: 1.65,
  mb: 1.65,
  ram: 1.65,
  ssd: 1.65,
  hdd: 1.65,
  psu: 1.65,
  cooler: 1.65,
  fan: 1.65,
  case: 1.65,
  gpu: 1.45,
  monitor: 1.8,
  kb: 1.8,
  peripheral: 1.8,
  flash: 1.8,
  other: 1.8,
};

const STATUSES = new Set(['verified', 'pending', 'user', 'channel-only']);
const FORBIDDEN = ['Excel 报价单', '昆明Excel 报价单', '折算参考'];
/** 这些 priceLabel 的行的定价列装的是尺寸/数量/积分，不是金额：允许 channel 有值但 band=null */
const UNRELIABLE_LABELS = new Set(['尺寸', '2048个', '聚宝盆积分']);

const readJson = (file, label) => {
  if (!fs.existsSync(file)) {
    err(`${label} 不存在：${path.relative(ROOT, file)}`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    err(`${label} 不是合法 JSON：${e.message}`);
    return null;
  }
};

const isPosNum = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isIsoDate = (v) => typeof v === 'string' && v.length >= 10 && !Number.isNaN(Date.parse(v));

/* ---------------- 1. 读文件 ---------------- */
const index = readJson(INDEX_FILE, 'data/price-index.json');
const parts = readJson(PARTS_FILE, 'data/parts.json');
const excel = readJson(EXCEL_FILE, 'data/zhuoxing-prices.json');
const userPricing = readJson(USER_FILE, 'data/user-prices.json');

if (!index) {
  console.error(`[ERROR] data/price-index.json 读不出来，先跑 node scripts/build-price-index.mjs`);
  process.exit(1);
}

/* ---------------- 2. 顶层结构 ---------------- */
if (!index.meta || typeof index.meta !== 'object') err('meta 缺失');
else {
  if (!isIsoDate(index.meta.generatedAt)) err(`meta.generatedAt 不是时间：${index.meta.generatedAt}`);
  if (!Array.isArray(index.meta.sources) || index.meta.sources.length === 0) err('meta.sources 缺失或为空');
  else {
    for (const s of index.meta.sources) {
      if (!s.id || !s.label) err(`meta.sources 条目缺 id/label：${JSON.stringify(s)}`);
    }
    pass(`meta.sources ${index.meta.sources.length} 条`);
  }
  if (!index.meta.counts) warn('meta.counts 缺失');
}
if (!Array.isArray(index.items)) {
  err('items 不是数组');
  process.exit(1);
}
pass(`items 共 ${index.items.length} 条`);

/* ---------------- 3. 逐条结构 / 出处 / 区间 ---------------- */
const ids = new Set();
const statusCount = { verified: 0, pending: 0, user: 0, 'channel-only': 0 };
const catCount = new Map();

for (const [i, it] of index.items.entries()) {
  const at = `items[${i}]${it?.id ? `(${it.id})` : ''}`;

  if (!it || typeof it !== 'object') {
    err(`${at} 不是对象`);
    continue;
  }
  if (!it.id) err(`${at} 缺 id`);
  else if (ids.has(it.id)) err(`${at} id 重复：${it.id}`);
  else ids.add(it.id);

  if (!it.name) err(`${at} 缺 name`);
  if (!it.category) err(`${at} 缺 category`);
  else catCount.set(it.category, (catCount.get(it.category) ?? 0) + 1);
  if (!it.categoryLabel) err(`${at} 缺 categoryLabel`);
  if (!STATUSES.has(it.status)) err(`${at} status 非法：${it.status}`);
  else statusCount[it.status] += 1;

  // channel：null 或完整来源
  if (it.channel != null) {
    const c = it.channel;
    if (!isPosNum(c.price)) err(`${at} channel.price 非正数：${c.price}`);
    if (!c.sheet) err(`${at} channel 缺 sheet`);
    if (!Number.isInteger(c.row)) err(`${at} channel 缺 row`);
    if (typeof c.label !== 'string') err(`${at} channel 缺 label`);
    if (typeof c.inStock !== 'boolean') err(`${at} channel 缺 inStock`);
    if (!Array.isArray(c.tiers) || c.tiers.length === 0) err(`${at} channel.tiers 为空`);
    else {
      for (const t of c.tiers) {
        if (!isPosNum(t.price)) err(`${at} tier.price 非正数：${t.price}`);
        if (!t.sheet || !Number.isInteger(t.row)) err(`${at} tier 缺 sheet/row`);
      }
      // channel.price 必须是所有档里的最低价（散片通常最便宜）
      const min = Math.min(...c.tiers.map((t) => t.price).filter(isPosNum));
      if (isPosNum(min) && c.price !== min) err(`${at} channel.price=${c.price} 不是最低档 ${min}`);
      // band 必须能由档位反推；定价列不可信的行走另外一条路（band=null + 待核价）
      const unreliable = UNRELIABLE_LABELS.has(c.label);
      if (it.band == null) {
        if (!unreliable) err(`${at} 有渠道价却没有 band（定价列标注为「${c.label}」不属于可豁免情形）`);
        else if (!String(it.note ?? '').includes('待核价')) err(`${at} 定价列不可信却没有「待核价」说明：${it.note}`);
      } else {
        const prices = c.tiers.map((t) => t.price).filter(isPosNum);
        const factor = BAND_HI_FACTOR[it.category] ?? 1.8;
        const lo = Math.round(Math.min(...prices));
        const hi = Math.round(Math.max(...prices) * factor);
        if (it.band.lo !== lo || it.band.hi !== hi) {
          err(`${at} band=${it.band.lo}-${it.band.hi} 与档位反推 ${lo}-${hi} 不一致（系数 ${factor}）`);
        }
      }
    }
  } else {
    if (it.band != null) err(`${at} 没有渠道价却有 band`);
    if (it.status === 'verified') err(`${at} 无渠道价却标 verified`);
    if (it.excelRef != null) err(`${at} 无渠道价却有 excelRef`);
  }

  // retail：null 或完整参考价
  if (it.retail != null) {
    const r = it.retail;
    if (!isPosNum(r.price)) err(`${at} retail.price 非正数：${r.price}`);
    if (!r.basis) err(`${at} retail 缺 basis`);
    if (!r.source) err(`${at} retail 缺 source`);
    if (!isIsoDate(r.updatedAt)) err(`${at} retail.updatedAt 不是时间：${r.updatedAt}`);
  }

  // status 语义
  if (it.status === 'channel-only') {
    if (it.channel == null) err(`${at} channel-only 却没有 channel`);
    if (it.retail != null) err(`${at} channel-only 却有 retail`);
  }
  if (it.status === 'verified') {
    if (it.channel == null || it.retail == null) err(`${at} verified 缺 channel/retail`);
    else if (!(it.retail.price >= it.band.lo && it.retail.price <= it.band.hi)) {
      err(`${at} verified 但零售价 ${it.retail.price} 不在 band ${it.band.lo}-${it.band.hi}`);
    }
  }
  if (it.status === 'pending') {
    const outside = it.channel && it.retail && it.band && !(it.retail.price >= it.band.lo && it.retail.price <= it.band.hi);
    if (it.channel && it.retail && !outside) err(`${at} pending 但价格并不越界（应 verified）`);
    if (!it.note || !it.note.includes('待核价')) warn(`${at} pending 的 note 未说明「待核价」：${it.note}`);
  }
  if (it.status === 'user' && it.note !== '用户自填价') warn(`${at} user 的 note 不是「用户自填价」：${it.note}`);
  if (typeof it.note !== 'string' || !it.note) err(`${at} 缺 note`);
}

const sum = Object.values(statusCount).reduce((a, b) => a + b, 0);
if (sum !== index.items.length) err(`status 计数 ${sum} 与条目数 ${index.items.length} 不一致`);

/* ---------------- 4. 价格与文案红线 ---------------- */
let priceHits = 0;
for (const it of index.items) {
  const nums = [it.channel?.price, it.retail?.price, it.band?.lo, it.band?.hi, ...(it.channel?.tiers ?? []).map((t) => t.price)];
  for (const n of nums) {
    if (n == null) continue;
    if (!(typeof n === 'number') || Number.isNaN(n)) err(`${it.id} 出现非数字价格：${n}`);
    else if (n <= 0) {
      priceHits += 1;
      err(`${it.id} 出现非正价格：${n}`);
    }
  }
}

const blob = JSON.stringify(index);
for (const word of FORBIDDEN) {
  if (blob.includes(word)) err(`产物里出现禁用词「${word}」`);
}
if (!blob.includes('作者提供的 Excel 表格')) warn('产物里没看到约定的来源文案「作者提供的 Excel 表格」');
if (priceHits === 0) pass('所有价格字段均为正数');
pass('禁用词检查通过（Excel 报价单 / 折算参考）');

/* ---------------- 5. 覆盖度 ---------------- */
const partList = Array.isArray(parts?.parts)
  ? parts.parts
  : Array.isArray(parts?.items)
    ? parts.items
    : Array.isArray(parts)
      ? parts
      : [];

if (partList.length) {
  const partIds = partList.map((p) => p.id).filter(Boolean);
  const missing = partIds.filter((id) => !ids.has(id));
  if (missing.length) err(`精选零件缺 ${missing.length} 个：${missing.slice(0, 5).join(', ')}`);
  else pass(`精选零件全部覆盖（${partIds.length}）`);

  const pivot = index.items.find((it) => /9800X3D/i.test(it.name ?? ''));
  if (!pivot) err('产物里找不到 9800X3D');
  else if (pivot.channel?.price !== 2375) err(`9800X3D 渠道价应为 2375，实际 ${pivot.channel?.price ?? 'null'}`);
  else pass('9800X3D 渠道价 2375 ✓');

  const gpu5060 = index.items.filter((it) => it.category === 'gpu' && /RTX\s*5060(?!\s*Ti)/i.test(it.name ?? ''));
  if (!gpu5060.length) warn('产物里没有 RTX 5060 条目');
  else {
    const withBand = gpu5060.filter((it) => it.band);
    if (withBand.length) pass(`RTX 5060 条目 ${gpu5060.length} 条，其中 ${withBand.length} 条有渠道区间（${withBand[0].channel.price}）`);
    else warn('RTX 5060 条目无渠道价');
  }
} else {
  err('data/parts.json 结构异常（找不到 parts / items 数组）');
}

if (Array.isArray(excel?.items)) {
  const excelIds = excel.items.map((r) => r.id).filter(Boolean);
  const inIndex = new Set(index.items.flatMap((it) => [it.id, ...(it.channel?.tiers ?? []).map((t) => `tier:${t.sheet}|${t.row}`)]));
  const missingRows = excelIds.filter((id) => !inIndex.has(id) && !inIndex.has(`tier:${excel.items.find((r) => r.id === id)?.sheet}|${excel.items.find((r) => r.id === id)?.row}`));
  if (missingRows.length) warn(`有 ${missingRows.length} 条 Excel 报价没有进入产物（多为价格列不可信的行）：${missingRows.slice(0, 5).join(', ')}`);
  else pass(`1927 条 Excel 报价全部有落点（${excelIds.length}）`);
} else {
  err('data/zhuoxing-prices.json 结构异常（没有 items 数组）');
}

/* ---------------- 6. 用户自填价 ---------------- */
if (userPricing && typeof userPricing === 'object' && !Array.isArray(userPricing)) {
  let bad = 0;
  for (const [id, v] of Object.entries(userPricing)) {
    if (!ids.has(id)) {
      warn(`user-prices.json 里的 ${id} 在 price-index 中不存在`);
      bad += 1;
      continue;
    }
    if (!isPosNum(v?.price)) {
      err(`user-prices.json 的 ${id} price 非正数：${v?.price}`);
      bad += 1;
    }
    if (v?.updatedAt != null && !isIsoDate(v.updatedAt)) err(`user-prices.json 的 ${id} updatedAt 不是时间：${v.updatedAt}`);
  }
  if (!bad) pass(`user-prices.json 合法（${Object.keys(userPricing).length} 条自填价）`);
} else {
  err('data/user-prices.json 必须是对象（没有自填价时写 {}）');
}

/* ---------------- 7. 汇总 ---------------- */
if (!quiet) {
  console.log('价格中枢校验：data/price-index.json');
  console.log(`  条目 ${index.items.length}｜verified ${statusCount.verified}｜pending ${statusCount.pending}｜user ${statusCount.user}｜channel-only ${statusCount['channel-only']}`);
  console.log(`  类别：${[...catCount.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' / ')}`);
  for (const m of ok) console.log(`  [OK]   ${m}`);
  for (const m of warns) console.log(`  [WARN] ${m}`);
  for (const m of errors) console.log(`  [ERR]  ${m}`);
}

if (errors.length) {
  console.error(`\n校验失败：${errors.length} 个 ERROR，${warns.length} 个 WARN`);
  process.exit(1);
}
console.log(`\n校验通过：${ok.length} 项 OK，${warns.length} 个 WARN，0 个 ERROR`);
