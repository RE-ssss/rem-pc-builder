// 闲鱼 / 多平台报价精华：可信度评分、避坑标记、同款价格分布、价格记忆
// 思路参考 DSH 插件 zuiaixiaobuding/dsh-xianyu-scroll 的「值不值打分」「避坑词」「价格记忆」

export const RISK_WORDS = [
  '拆屏', '拆机', '维修', '置换', '换屏', '进水', '主板维修', '批发', '代采', '批量',
  '租赁', '仅屏幕', '屏幕总成', '模型', '道具', '样机', '非实机', '山寨', '高仿', '展示机',
  '解锁机', '丢失模式', 'id锁', 'ID锁', '砖头', '坏板', '坏件', '尸体',
];

export const GOOD_WORDS = ['全新', '未拆封', '国行', '在保', '保修', '箱说全', '自用', '个人', '支持验机', '可验机', '验货宝', '同城面交', '当面交易', '包邮'];

export const DEFAULT_AVOID_WORDS = [
  '拆机', '拆屏', '维修', '置换', '换屏', '进水', '主板维修', '批发', '代采', '批量',
  '模型', '道具', '样机', '山寨', '高仿', '坏板', '坏件', '尸体', '解锁机', '丢失模式',
];

function round(n, d = 0) { const f = 10 ** d; return Math.round(n * f) / f; }

export function median(values) {
  const a = values.filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0).sort((x, y) => x - y);
  if (!a.length) return 0;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function quantile(values, q) {
  const a = values.filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0).sort((x, y) => x - y);
  if (!a.length) return 0;
  const pos = (a.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}

export function detectRiskWords(text, extraAvoid = []) {
  const t = String(text ?? '');
  const words = [...new Set([...RISK_WORDS, ...extraAvoid])];
  return words.filter((w) => w && t.includes(w));
}

export function detectGoodWords(text) {
  const t = String(text ?? '');
  return GOOD_WORDS.filter((w) => t.includes(w));
}

// 单条报价打分：0-100 可信度 + 标记
export function assessListing(item, { median = 0, platformId = 'xianyu', avoidWords = [] } = {}) {
  const title = String(item?.title ?? '');
  const price = Number(item?.price);
  const flags = [];
  const reasons = [];
  let score = 62;
  if (!(price > 0)) { score = 0; flags.push('缺少有效价格'); }
  const risks = detectRiskWords(title, avoidWords);
  if (risks.length) {
    score -= Math.min(45, risks.length * 18);
    flags.push(`风险词：${risks.join('、')}`);
  }
  if (platformId === 'xianyu') {
    if (/批发|代采|批量|店铺|商家货|带货/.test(title)) { score -= 15; flags.push('疑似商家/批发货'); }
  }
  const goods = detectGoodWords(title);
  if (goods.length) { score += Math.min(18, goods.length * 6); reasons.push(`加分：${goods.join('、')}`); }
  if (item?.shop) {
    const shop = String(item.shop);
    if (/旗舰|官方|自营|专营/.test(shop)) score += 6;
    if (platformId === 'xianyu' && /店|商|铺|工作室/.test(shop)) { score -= 8; flags.push('卖家疑似店铺'); }
  }
  let ratio = null;
  if (price > 0 && median > 0) {
    ratio = price / median;
    if (ratio < 0.30) { score -= 38; flags.push('价格低得反常（低于同款中位价 30%）'); reasons.push('疑似引流价/定金'); }
    else if (ratio < 0.55) { score -= 20; flags.push('明显低于同款中位价'); reasons.push('可能是成色差/缺配件/引流'); }
    else if (ratio < 0.80) { score += 14; reasons.push('低于同款中位价，性价比较好'); }
    else if (ratio <= 1.20) { score += 18; reasons.push('价格处于同款中位价附近'); }
    else if (ratio <= 1.6) { score += 2; reasons.push('价格略高'); }
    else { score -= 10; flags.push('价格明显高于同款中位价'); }
  }
  score = Math.max(0, Math.min(100, Math.round(score)));
  const trustLabel = score >= 68 ? '可信度较高' : score >= 45 ? '中等，需核对详情' : '风险较高，谨慎看待';
  return { score, trustLabel, flags: [...new Set(flags)], reasons: [...new Set(reasons)], riskWords: risks, priceRatio: ratio == null ? null : round(ratio, 2) };
}

// 同关键词价格分布
export function analyzePrices(items) {
  const prices = (items ?? []).map((x) => Number(x?.price)).filter((v) => Number.isFinite(v) && v > 0);
  return {
    count: prices.length,
    median: round(median(prices)),
    q1: round(quantile(prices, 0.25)),
    q3: round(quantile(prices, 0.75)),
    lowFence: round(quantile(prices, 0.25) - 1.5 * (quantile(prices, 0.75) - quantile(prices, 0.25))),
    min: prices.length ? Math.min(...prices) : 0,
    max: prices.length ? Math.max(...prices) : 0,
  };
}

// 给列表逐条加上可信度/价格相对中位/风险标记；返回统计
export function annotateListings(items, { platformId = 'xianyu', avoidWords = [], memory = null } = {}) {
  const list = Array.isArray(items) ? items : [];
  const dist = analyzePrices(list);
  const memItems = memory?.items ?? {};
  const annotated = list.map((it) => {
    const a = assessListing(it, { median: dist.median, platformId, avoidWords });
    const key = `${platformId}|${it.url || it.title || ''}`;
    let priceChange = null;
    if (it.price > 0 && memItems[key]?.price) {
      const prev = Number(memItems[key].price);
      priceChange = { prevPrice: prev, cheaperBy: round(prev - it.price), dropPct: prev > 0 ? round((prev - it.price) / prev * 100, 1) : 0, at: memItems[key].at };
    }
    return { ...it, ...a, priceChange };
  });
  return { items: annotated, distribution: dist };
}

// 价格记忆：记录本次抓取到的报价
export function rememberPrices(items, memory, { platformId = 'xianyu' } = {}) {
  const itemsMap = { ...(memory?.items ?? {}) };
  const at = new Date().toISOString();
  for (const it of items ?? []) {
    if (!(it.price > 0)) continue;
    const key = `${platformId}|${it.url || it.title || ''}`;
    const prev = itemsMap[key];
    const prevPrices = Array.isArray(prev?.history) ? prev.history.slice(-9) : [];
    itemsMap[key] = {
      price: Number(it.price),
      title: it.title,
      url: it.url,
      platformId,
      at,
      prevPrice: prev?.price ?? null,
      history: [...prevPrices, { price: Number(it.price), at }].slice(-10),
      // 价格变动历史记录（最近 10 次）
      changes: prev?.price != null && prev.price !== Number(it.price)
        ? [...(prev.changes ?? []), { from: prev.price, to: Number(it.price), at }].slice(-10)
        : (prev?.changes ?? []),
    };
  }
  return { meta: { updatedAt: at }, items: itemsMap };
}

// 从一条结果里挑可信最低价
export function pickBestDeal(items, { maxTrustScore = 45 } = {}) {
  const priced = (items ?? []).filter((x) => Number(x.price) > 0).map((x) => ({ ...x, trustScore: x.trustScore ?? x.score ?? 0 }));
  const trusted = priced.filter((x) => (x.trustScore ?? 0) >= maxTrustScore && !(x.flags ?? []).some((f) => /反常|引流|引流价/.test(f)));
  const pool = trusted.length ? trusted : priced;
  if (!pool.length) return null;
  return pool.sort((a, b) => a.price - b.price)[0];
}

// 从报错里判断是否需要用户人工验证
export function classifyPlatformError(err) {
  const msg = String(err?.message ?? err ?? '');
  if (/RGV587|风控|验证|滑块|login|登录|captcha|graphic/i.test(msg)) return { needLogin: true, message: '平台触发风控或无登录态，请在桌面端重新登录后再试。' };
  if (/timeout|超时|abort/i.test(msg)) return { needLogin: false, message: '请求超时，请稍后重试。' };
  return { needLogin: false, message: msg || '抓取失败' };
}
