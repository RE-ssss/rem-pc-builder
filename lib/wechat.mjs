// 微信公众号消息适配器：签名校验、XML 解析/回复、文本指令处理
import { createHash } from 'node:crypto';
import { loadCatalog, loadQuotes } from './store.mjs';
import { parseRequest } from './parser.mjs';
import { generatePlans } from './recommend.mjs';
import { computePartStats, priceCatalog, resolvePartId } from './quotes.mjs';
import { detectHardware } from './detect.mjs';
import { upgradeAdvice } from './compat.mjs';

export function verifySignature(token, signature, timestamp, nonce) {
  if (!token || !signature) return false;
  const arr = [token, timestamp ?? '', nonce ?? ''].map(String).sort();
  const hash = createHash('sha1').update(arr.join('')).digest('hex');
  return hash === String(signature);
}

function decodeXml(s) {
  return String(s ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

export function parseWechatXml(xml) {
  const get = (tag) => {
    const m = String(xml ?? '').match(new RegExp(`<${tag}>\\s*(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))\\s*</${tag}>`));
    return m ? decodeXml(m[1] ?? m[2] ?? '') : '';
  };
  return {
    toUser: get('ToUserName'),
    fromUser: get('FromUserName'),
    createTime: get('CreateTime'),
    msgType: get('MsgType'),
    content: get('Content').trim(),
    msgId: get('MsgId'),
    event: get('Event'),
  };
}

export function buildTextReply({ toUser, fromUser, content }) {
  const safe = String(content ?? '').slice(0, 1900);
  return `<xml><ToUserName><![CDATA[${toUser}]]></ToUserName><FromUserName><![CDATA[${fromUser}]]></FromUserName><CreateTime>${Math.floor(Date.now() / 1000)}</CreateTime><MsgType><![CDATA[text]]></MsgType><Content><![CDATA[${safe.replace(/\]\]>/g, ']]&gt;')}]]></Content></xml>`;
}

export function buildWelcomeReply() {
  return '欢迎关注「Rem装机参谋」！\n\n发送指令即可：\n• 配置 8000 游戏 颜值 —— 按预算生成配置单\n• 本机 —— 检测并分析当前电脑\n• 报价 7500F —— 查询零件行情\n• 帮助 —— 查看说明\n\n示例：配置 6000 白色海景房 颜值打游戏';
}

function adjustedParts(parts, quotes) {
  return priceCatalog(parts, quotes.quotes).map((p) => ({ ...p, price: p.priceStats.effectivePrice }));
}

function summarizePlan(plan, index) {
  const catName = { cpu: 'CPU', mb: '主板', ram: '内存', gpu: '显卡', ssd: '固态', psu: '电源', case: '机箱', cooler: '散热', fan: '风扇', monitor: '显示器', peripheral: '外设' };
  const lines = [];
  lines.push(`${index}. ${plan.label}｜合计 ¥${plan.total}（预算 ¥${plan.budget}，剩余 ¥${plan.remaining}）`);
  for (const [cat, item] of Object.entries(plan.items)) lines.push(`· ${catName[cat] ?? cat}：${item.name} ¥${item.price}`);
  lines.push(` 功耗峰值约 ${plan.power.peakWatt}W，建议电源 ${plan.power.recommendedWatt}W；兼容性：${plan.compatibility.ok ? '通过' : '有问题'}`);
  return lines.join('\n');
}

export async function answerWechatText(text, { token } = {}) {
  const t = String(text ?? '').trim();
  if (!t || /^(帮助|help|菜单|\?)/i.test(t)) return buildWelcomeReply();
  if (/^(本机|检测|检测本机|我的电脑)/.test(t)) {
    const res = await detectHardware();
    if (!res.ok) return `本机检测失败：${res.error}`;
    const d = res.data;
    const lines = [];
    lines.push('【本机配置检测】');
    for (const c of d.CPU) lines.push(`CPU：${c.name}（${c.cores}核${c.threads}线程）`);
    for (const g of d.GPU) lines.push(`显卡：${g.name}`);
    if (d.Memory?.length) lines.push(`内存：${d.Memory.reduce((s, m) => s + (Number(m.capacityGb) || 0), 0)}GB ${d.MemoryType || ''} ${d.Memory[0]?.configuredSpeed || d.Memory[0]?.speed || ''}MHz（${d.Memory.length} 条）`);
    if (d.Motherboard?.length) lines.push(`主板：${d.Motherboard[0].manufacturer} ${d.Motherboard[0].product}`);
    if (d.Disks?.length) lines.push(`硬盘：${d.Disks.map((x) => `${x.model}（${x.sizeGb}GB）`).join('、')}`);
    if (d.OS?.length) lines.push(`系统：${d.OS[0].caption} ${d.OS[0].arch}`);
    const advice = upgradeAdvice(d);
    if (advice?.length) { lines.push('建议：'); for (const a of advice.slice(0, 4)) lines.push(`· ${a.title}：${a.detail}`); }
    lines.push('（仅供参考）');
    return lines.join('\n');
  }
  if (/^报价\s+/.test(t)) {
    const { parts } = loadCatalog();
    const quotes = loadQuotes();
    const r = resolvePartId(parts, t.replace(/^报价\s+/, ''));
    if (!r.partId) {
      return r.error + (r.ambiguous ? '\n候选：\n' + r.ambiguous.map((a) => `· ${a.name}（${a.id}）`).join('\n') : '');
    }
    const part = parts.find((p) => p.id === r.partId);
    const st = computePartStats(part, quotes.quotes);
    const lines = [`【${part.name}】`, `参考价：¥${part.price}`];
    if (st.count) {
      lines.push(`已导入报价 ${st.count} 条：均价 ¥${st.avg}，中位数 ¥${st.median}，最低 ¥${st.min}，最高 ¥${st.max}${st.stale ? '（有报价已超过 7 天）' : ''}`);
      for (const [pf, v] of Object.entries(st.byPlatform)) lines.push(`· ${pf}：均价 ¥${v.avg}（${v.count} 条，¥${v.min}~¥${v.max}）`);
    } else {
      lines.push('暂无导入报价，以上为参考行情快照（非实时）。');
    }
    return lines.join('\n');
  }
  // 生成配置单
  const cleaned = t.replace(/^(配置|装机|配置单|生成|来一套)\s*/g, '');
  const req = parseRequest(cleaned);
  if (!req.budget) return '请带上预算，例如：配置 8000 游戏 颜值优先\n（支持 8k、1.2万、8000元 等写法）';
  const { parts } = loadCatalog();
  const quotes = loadQuotes();
  const res = generatePlans(adjustedParts(parts, quotes), req);
  if (!res.ok) return res.error;
  const lines = [];
  lines.push(`已为你生成 ${req.budget} 元${req.usage === 'gaming' ? '游戏' : req.usage === 'office' ? '办公' : req.usage === 'content' ? '生产力' : '全能'}配置（${req.priority === 'aesthetic' ? '颜值优先' : req.priority === 'performance' ? '性能优先' : req.priority === 'stability' ? '稳定优先' : req.priority === 'value' ? '性价比优先' : '均衡'}）`);
  lines.push('');
  lines.push(summarizePlan(res.plans[0], 1));
  lines.push('');
  lines.push(`提示：回复「配置 ${req.budget} 性能」「配置 ${req.budget} 稳定」可换侧重点；价格参考 2026-12-14 行情快照与已导入报价。`);
  return lines.join('\n');
}
