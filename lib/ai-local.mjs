// 本地 AI（Ollama）适配：没有模型时所有函数静默降级，主流程不依赖它。
const BASE = process.env.PCB_AI_BASE || 'http://127.0.0.1:11434';
export const AI_MODEL = process.env.PCB_AI_MODEL || 'qwen2.5:7b';

let cached = { at: 0, status: { ok: false } };

export async function aiStatus(force = false) {
  if (!force && Date.now() - cached.at < 15000) return cached.status;
  try {
    const r = await fetch(`${BASE}/api/tags`, { signal: AbortSignal.timeout(1200) });
    if (!r.ok) throw new Error('bad status');
    const j = await r.json();
    const models = (j.models || []).map((m) => m.name);
    const model = models.find((m) => m === AI_MODEL) || models.find((m) => m.startsWith('qwen')) || models[0] || '';
    cached = { at: Date.now(), status: { ok: Boolean(model), models, model, base: BASE } };
    return cached.status;
  } catch {
    cached = { at: Date.now(), status: { ok: false, models: [], model: '', base: BASE } };
    return cached.status;
  }
}

const ENUMS = {
  usage: ['gaming', 'content', 'office', 'allround'],
  priority: ['balanced', 'performance', 'aesthetic', 'stability', 'value'],
  color: ['white', 'black'],
  caseType: ['sea', 'itx', 'matx', 'atx'],
  boost: ['none', 'gpu', 'cpu', 'ram', 'ssd', 'mb', 'psu', 'case', 'cooler', 'fan'],
  shrink: ['none', 'case', 'fan', 'cooler', 'psu', 'ssd', 'mb'],
};

/** 让本地模型把自然语言需求归一成结构化字段；失败返回 null。 */
export async function parseIntent(text) {
  const st = await aiStatus();
  if (!st.ok) return null;
  const system = '你是装机需求解析器。只输出 JSON，不要解释。字段：budget(整数元,可空), usage(gaming|content|office|allround), priority(balanced|performance|aesthetic|stability|value), color(white|black), caseType(sea|itx|matx|atx|""), boost(部件英文名或none), shrink(部件英文名或none), includeMonitor(布尔), includePeripherals(布尔), note(一句中文摘要)。不确定的字段给空字符串或 null。';
  try {
    const r = await fetch(`${BASE}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        model: st.model,
        stream: false,
        format: 'json',
        options: { temperature: 0.1, num_predict: 300 },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: String(text).slice(0, 400) },
        ],
      }),
    });
    if (!r.ok) return null;
    const j = await r.json();
    const raw = j.message?.content ?? '';
    const obj = JSON.parse(raw);
    const out = {};
    const budget = Number(obj.budget);
    if (Number.isFinite(budget) && budget >= 800 && budget <= 200000) out.budget = Math.round(budget);
    for (const k of ['usage', 'priority', 'color', 'caseType', 'boost', 'shrink']) {
      if (ENUMS[k].includes(obj[k])) out[k] = obj[k];
    }
    if (typeof obj.includeMonitor === 'boolean') out.includeMonitor = obj.includeMonitor;
    if (typeof obj.includePeripherals === 'boolean') out.includePeripherals = obj.includePeripherals;
    if (typeof obj.note === 'string') out.aiNote = obj.note.slice(0, 120);
    out.aiModel = st.model;
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}
