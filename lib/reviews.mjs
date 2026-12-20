// 抖音评测抓取：按零件搜索抖音视频/图文，保存来源与抓取时间
import { loadCatalog, loadReviews, savePartReview } from './store.mjs';
import { bridge, liveStatuses } from './live.mjs';
import { deriveProsCons } from './notes.mjs';

export function reviewQuery(part) {
  return `${part.name} 评测 优缺点`;
}

export function enrichPartWithReview(part, reviews) {
  const r = reviews?.parts?.[part.id] || null;
  return { ...part, review: r };
}

export async function getPartReview(partId) {
  const { parts } = loadCatalog();
  const part = parts.find((p) => p.id === partId);
  if (!part) return { ok: false, error: '零件不存在' };
  const base = deriveProsCons(part);
  const reviews = loadReviews();
  const review = reviews.parts[partId] || null;
  return { ok: true, partId, partName: part.name, pros: base.pros, cons: base.cons, review };
}

export async function refreshPartReview(partId) {
  const { parts } = loadCatalog();
  const part = parts.find((p) => p.id === partId);
  if (!part) return { ok: false, error: '零件不存在' };
  const base = deriveProsCons(part);
  const br = bridge();
  if (!br || typeof br.search !== 'function') {
    return { ok: false, needElectron: true, error: '抓取抖音评测需要桌面端并先登录抖音。', pros: base.pros, cons: base.cons };
  }
  let logged = false;
  try {
    const statuses = await liveStatuses();
    logged = statuses.some((p) => p.id === 'douyin' && p.loggedIn);
  } catch { /* ignore */ }
  if (!logged) {
    return { ok: false, needLogin: true, error: '请先在「行情比价」的抖音卡片点击「登录抖音」，登录后再抓取评测。', pros: base.pros, cons: base.cons };
  }
  const q = reviewQuery(part);
  try {
    const res = await br.search('douyin', q);
    const items = (res?.items ?? []).filter((x) => x.title && x.url).slice(0, 12).map((x) => ({
      title: String(x.title).slice(0, 260), url: x.url || '', shop: x.shop || '',
    }));
    const review = {
      fetchedAt: new Date().toISOString(),
      query: q,
      source: '抖音',
      searchUrl: res?.url || `https://www.douyin.com/search/${encodeURIComponent(q)}?type=video`,
      items,
      note: items.length ? '' : (res?.note || '没有抓取到抖音评测结果，请确认已登录或稍后重试'),
    };
    savePartReview(partId, review);
    return { ok: items.length > 0, partId, partName: part.name, pros: base.pros, cons: base.cons, review, error: items.length ? undefined : review.note };
  } catch (err) {
    return { ok: false, error: err.message || String(err), pros: base.pros, cons: base.cons };
  }
}
