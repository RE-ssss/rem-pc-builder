// 自然语言需求解析：一句中文需求 → 结构化请求
// 例："预算8000，主要打黑神话，想要白色海景房，稳定优先，带显示器"

const USAGE_RULES = [
  { usage: 'content', words: ['剪辑', '剪视频', '视频剪辑', '渲染', '建模', '三维', '生产力', '视频制作', '设计', 'PS', 'PR', 'AE', '达芬奇', '编程', '代码', '编译', '直播', '虚拟机', '炼丹', 'AI', 'stablediffusion', 'ComfyUI', '工作'] },
  { usage: 'gaming', words: ['游戏', '打游戏', '打瓦', '吃鸡', '原神', '黑神话', '永劫', '3A', '帧数', '电竞', '网游', 'LOL', 'CS2', 'CSGO', 'DOTA', '我的世界', 'Minecraft', '绝地求生', '三角洲', '鸣潮', '崩铁', '高刷游戏'] },
  { usage: 'office', words: ['办公', '家用', '影音', '上网课', '追剧', '文档', '表格', '看视频', '公司', '前台', '财务', '轻办公', '核显'] },
  { usage: 'allround', words: ['全能', '均衡', '兼顾', '什么都干', '游戏和办公', '办公和游戏', '综合', '水桶机'] },
];

const PRIORITY_RULES = [
  { priority: 'performance', words: ['性能优先', '性能第一', '高性能', '性能拉满', '极致性能', '帧数优先', '游戏性能'] },
  { priority: 'aesthetic', words: ['颜值优先', '颜值第一', '高颜值', '最好看', '好看', '漂亮', '颜值', '海景房', 'RGB', '灯效', '灯光'] },
  { priority: 'stability', words: ['稳定优先', '稳定第一', '稳定', '省心', '耐用', '不折腾', '不要折腾', '稳定可靠', '安静', '静音'] },
  { priority: 'value', words: ['性价比优先', '性价比', '划算', '便宜', '省钱', '预算有限', '经济', '够用就行'] },
];

function safeInt(n, fallback = null) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  const iv = Math.round(v);
  return iv >= 800 && iv <= 200000 ? iv : fallback;
}

export function parseBudget(text) {
  const raw = String(text ?? '');
  const unitValue = (num, unit) => {
    const n = parseFloat(num);
    if (!Number.isFinite(n) || !unit) return safeInt(n);
    if (unit === 'k' || unit === '千') return safeInt(n * 1000);
    if (unit === 'w' || unit === '万') return safeInt(n * 10000);
    return safeInt(n);
  };
  const unit = (u) => {
    if (!u) return null;
    const l = u.toLowerCase();
    if (l === 'k' || l === '千') return 'k';
    if (l === 'w' || l === '万') return 'w';
    return null;
  };
  // 显式预算词优先：预算8000 / 预算 8k / 总价 1.2 万
  let m = raw.match(/(?:预算|价位|总价|价格|控制在|大概|大约|花费|花|出)\s*[:：]?\s*[￥¥]?\s*(\d+(?:\.\d+)?)\s*(k|K|千|w|W|万|元|块)?/);
  if (m) { const v = unitValue(m[1], unit(m[2])); if (v) return v; }
  // 货币符号：¥8000 / ¥ 8k
  m = raw.match(/[￥¥]\s*(\d+(?:\.\d+)?)\s*(k|K|千|w|W|万|元|块)?/);
  if (m) { const v = unitValue(m[1], unit(m[2])); if (v) return v; }
  // 带 k/千/w/万 单位；2K/4K 后紧跟游戏、屏、显示器等是分辨率，不是预算
  const unitRe = /(\d+(?:\.\d+)?)\s*(k|K|千|w|W|万)/g;
  for (const um of raw.matchAll(unitRe)) {
    const n = parseFloat(um[1]);
    const u = unit(um[2]);
    const rest = raw.slice((um.index ?? 0) + um[0].length);
    // 2K/4K 在装机语境里几乎总是分辨率，不当预算（避免「8000 打游戏 2k」被读成 2000 元）
    if (u === 'k' && (n === 2 || n === 4)) continue;
    const v = unitValue(um[1], u);
    if (v) return v;
  }
  // 带「元/块/以内/左右」的数字
  m = raw.match(/(\d+(?:\.\d+)?)\s*(?:元|块|以内|以下|左右|上下)/);
  if (m) { const v = safeInt(m[1]); if (v) return v; }
  // 裸数字兜底（取 800-200000 区间）
  m = raw.match(/\b(\d{3,6})\b/);
  if (m) { const v = safeInt(m[1]); if (v) return v; }
  return null;
}

export function parseUsage(text) {
  const t = String(text ?? '');
  for (const rule of USAGE_RULES) {
    if (rule.words.some((w) => t.includes(w))) return rule.usage;
  }
  return 'allround';
}

export function parsePriority(text) {
  const t = String(text ?? '');
  for (const rule of PRIORITY_RULES) {
    if (rule.words.some((w) => t.includes(w))) return rule.priority;
  }
  return 'balanced';
}

export function parseRequest(text) {
  const t = String(text ?? '');
  const evidence = [];
  const budget = parseBudget(t);
  if (budget) evidence.push({ field: 'budget', value: budget, note: '从文本中识别到预算' });

  const usage = parseUsage(t);
  evidence.push({ field: 'usage', value: usage, note: '关键词匹配' });

  let priority = parsePriority(t);
  const color = /白色|纯白|白机|白海景房/.test(t) ? 'white' : /黑色|全黑|黑海景房|黑机/.test(t) ? 'black' : 'any';
  if (priority === 'balanced' && color === 'white' && /海景房|RGB|灯效|颜值/.test(t)) priority = 'aesthetic';
  evidence.push({ field: 'priority', value: priority, note: '关键词匹配' });
  if (color !== 'any') evidence.push({ field: 'color', value: color, note: '关键词匹配' });

  let caseType = 'any';
  if (/海景房/.test(t)) caseType = 'sea';
  else if (/ITX|小机箱|迷你机箱|便携/.test(t)) caseType = 'itx';
  else if (/ATX|中塔|大机箱/.test(t)) caseType = 'atx';
  else if (/mATX|matx|M-ATX/.test(t)) caseType = 'matx';

  const includeMonitor = /(?:含|带|加|包含|需要|配上?).{0,4}显示器|显示器/.test(t) && !/(?:不含|不要|不用|不需要).{0,4}显示器/.test(t);
  const includePeripherals = /(?:含|带|加|包含|需要|配上?).{0,4}(?:键鼠|键盘|鼠标|外设)|(?:键鼠|键盘|鼠标|外设)/.test(t) && !/(?:不含|不要|不用|不需要).{0,4}(?:键鼠|键盘|鼠标|外设)/.test(t);
  if (includeMonitor) evidence.push({ field: 'includeMonitor', value: true, note: '关键词匹配' });
  if (includePeripherals) evidence.push({ field: 'includePeripherals', value: true, note: '关键词匹配' });

  const cpuBrand = /AMD|锐龙|Ryzen/i.test(t) ? 'AMD' : /英特尔|Intel|酷睿/i.test(t) ? 'Intel' : 'any';
  const gpuBrand = /N卡|英伟达|NVIDIA|RTX|GeForce/i.test(t) ? 'NVIDIA' : /A卡|AMD|Radeon|RX/i.test(t) ? 'AMD' : /Intel|Arc/i.test(t) ? 'Intel' : 'any';

  return {
    originalText: t,
    budget,
    usage,
    priority,
    color,
    caseType,
    includeMonitor,
    includePeripherals,
    cpuBrand,
    gpuBrand,
    evidence,
    notes: t,
  };
}
