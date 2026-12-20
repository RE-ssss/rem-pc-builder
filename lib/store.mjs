// JSON 文件存储：零件目录、报价、保存的配置单
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUILTIN_DIR = path.join(ROOT, 'data');
export const DATA_DIR = process.env.PC_BUILDER_DATA_DIR ? path.resolve(process.env.PC_BUILDER_DATA_DIR) : BUILTIN_DIR;

function file(name) { return path.join(DATA_DIR, name); }
function builtinFile(name) { return path.join(BUILTIN_DIR, name); }

function readJson(name, fallback) {
  for (const p of [file(name), builtinFile(name)]) {
    if (!existsSync(p)) continue;
    try { return JSON.parse(readFileSync(p, 'utf8')); } catch { /* try next */ }
  }
  return fallback;
}

// 2.8：读取内置或用户数据目录的 JSON（带内置回退），供 /api/price/* 使用
export function readDataJson(name) {
  for (const p of [file(name), builtinFile(name)]) {
    if (!existsSync(p)) continue;
    try { return JSON.parse(readFileSync(p, 'utf8')); } catch { /* try next */ }
  }
  return null;
}
function writeJson(name, obj) {
  const p = file(name);
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${p}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  renameSync(tmp, p);
}

export function loadCatalog() {
  const data = readJson('parts.json', { meta: { updatedAt: '2026-12-14', currency: 'CNY' }, parts: [] });
  return { meta: data.meta ?? {}, parts: data.parts ?? [] };
}

export function loadReferenceBuilds() {
  const data = readJson('reference-builds.json', { meta: {}, builds: [] });
  return { meta: data.meta ?? {}, builds: data.builds ?? [] };
}

export function loadQuotes() {
  const data = readJson('quotes.json', { meta: { updatedAt: '2026-12-14' }, quotes: [] });
  return { meta: data.meta ?? {}, quotes: data.quotes ?? [] };
}

export function saveQuotes(quotes) {
  writeJson('quotes.json', { meta: { updatedAt: new Date().toISOString(), note: '用户与适配器导入的真实报价；为空时使用零件参考价。' }, quotes });
}

export function addQuote(input) {
  const data = loadQuotes();
  const quote = {
    id: `q-${Date.now()}-${randomBytes(3).toString('hex')}`,
    partId: String(input.partId ?? ''),
    platform: String(input.platform ?? '手动录入'),
    price: Number(input.price),
    url: String(input.url ?? ''),
    condition: input.condition === 'used' ? 'used' : 'new',
    date: input.date ?? new Date().toISOString().slice(0, 10),
    note: String(input.note ?? ''),
    source: input.source ?? 'manual',
  };
  data.quotes.push(quote);
  saveQuotes(data.quotes);
  return quote;
}

export function deleteQuote(id) {
  const data = loadQuotes();
  const before = data.quotes.length;
  data.quotes = data.quotes.filter((q) => q.id !== id);
  saveQuotes(data.quotes);
  return before !== data.quotes.length;
}

export function loadSaved() {
  const data = readJson('saved.json', { builds: [] });
  return data.builds ?? [];
}

export function saveBuild(build) {
  const builds = loadSaved();
  const entry = {
    id: `saved-${Date.now()}-${randomBytes(2).toString('hex')}`,
    savedAt: new Date().toISOString(),
    targetPrice: build.targetPrice ?? null,
    ...build,
  };
  builds.unshift(entry);
  writeJson('saved.json', { builds });
  return entry;
}

export function deleteSaved(id) {
  const builds = loadSaved();
  const next = builds.filter((b) => b.id !== id);
  writeJson('saved.json', { builds: next });
  return next.length !== builds.length;
}

export function loadReviews() {
  const data = readJson('reviews.json', { meta: {}, parts: {} });
  return { meta: data.meta ?? {}, parts: data.parts ?? {} };
}

export function savePartReview(partId, review) {
  const data = loadReviews();
  data.parts[partId] = review;
  data.meta = { updatedAt: new Date().toISOString(), note: '抖音评测抓取记录，按零件保存来源链接与抓取时间' };
  writeJson('reviews.json', data);
  return review;
}

export function loadPriceMemory() {
  return readJson('price-memory.json', { meta: { updatedAt: new Date().toISOString() }, items: {} });
}

export function savePriceMemory(memory) {
  writeJson('price-memory.json', { meta: { updatedAt: new Date().toISOString(), note: '平台报价历史记忆：同一宝贝上次价格，用于对比降价幅度' }, items: memory.items ?? {} });
  return memory;
}

export function updateSaved(id, patch) {
  const builds = loadSaved();
  const b = builds.find((x) => x.id === id);
  if (!b) return null;
  if (patch.targetPrice !== undefined) b.targetPrice = patch.targetPrice === null ? null : Number(patch.targetPrice);
  if (patch.name !== undefined) b.name = String(patch.name ?? '');
  writeJson('saved.json', { builds });
  return b;
}
