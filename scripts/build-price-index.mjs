#!/usr/bin/env node
/**
 * build-price-index.mjs —— 装机软件「唯一价格中枢」数据层构建脚本
 *
 * 产物：data/price-index.json（由本脚本生成，前端只读这一份价格数据）
 * 依赖：data/parts.json            99 个精选零件（retail 零售参考价来源）
 *       data/zhuoxing-prices.json  1927 条 Excel 渠道报价（channel 渠道价来源）
 *       data/user-prices.json      用户自填价（可覆盖任意 item 的 retail.price）
 *
 * 设计原则
 *  1) 每条价格都必须带出处：channel 指向 Excel 的具体 sheet/row/label，retail 指向 parts.json 或用户；
 *  2) 匹配只做「型号完全相等 + 类别一致」的精确匹配，匹配不上就 channel=null，绝不猜价；
 *  3) 同一型号在渠道表里可能有多条报价（散片/原盒、不同颜色/风扇版本），全部保留为 tiers，
 *     band 用 tiers 的最小值做下限、最大值乘系数做上限；
 *  4) 文案不出现「Excel 报价单」「折算参考」，缺失价格统一写「待核价」（脚本末尾会对产物做强校验）。
 *
 * 运行：node scripts/build-price-index.mjs
 * 排查：node scripts/build-price-index.mjs --explain [--only=id1,id2]   # 只打印匹配过程，不写产物差异
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = (p) => path.join(ROOT, 'data', p);

/* ------------------------------------------------------------------ *
 * 0. 常量
 * ------------------------------------------------------------------ */

/** 渠道价来源的对外口径（禁止出现具体经销商名） */
const SOURCE_LABEL = '作者提供的 Excel 表格（某地区批发报价单 2026-12-13）';
const SOURCE_DATE = '2026-12-13';
const RETAIL_SOURCE = '站内精选零件基准价（公开零售参考）';
const USER_SOURCE = '用户自填价';

/**
 * band 系数（可接受零售区间 = 渠道价 × 系数）
 *
 * 假设说明（写死为常量，便于审计）：
 *  - 渠道价是批发/渠道价，不是零售价；零售通常比渠道高，但不同品类的加价率差异很大。
 *  - CPU/主板/内存/硬盘/电源/散热/风扇/机箱：加价率相对温和，1.65 倍覆盖到主流电商零售价；
 *  - 显卡：渠道与零售价差最小（价格透明、走量），1.45 倍；
 *  - 显示器/键鼠：渠道层级多、终端加价高，1.8 倍；
 *  - 下限统一用渠道价本身（1.00 倍）：低于渠道价的零售价视为异常，降级 pending 让人工复核。
 *  - 该系数是「价格合理性区间」，不是成本核算；越界只降级，不隐藏、不改写数据。
 */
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

/** 零件类别 → 中文标签（Excel 侧优先用表内 categoryLabel） */
const CATEGORY_LABELS = {
  cpu: 'CPU 处理器',
  mb: '主板',
  ram: '内存',
  gpu: '显卡',
  ssd: '固态硬盘',
  hdd: '机械硬盘',
  psu: '电源',
  case: '机箱',
  cooler: '散热',
  fan: '风扇',
  monitor: '显示器',
  peripheral: '键鼠',
  kb: '键盘',
  flash: 'U盘/存储卡',
  other: '其他',
};

/**
 * 零件类别 → 可参与匹配的 Excel 类别
 * Excel 表是按供应商 sheet 分页的，同一品类会散落在不同 sheet：
 * 威刚 SSD 被归到 other、骨伽机箱页里混排了电源、风扇被归到散热页、键鼠页是 kb。
 */
const MATCH_CATEGORIES = {
  cpu: ['cpu'],
  mb: ['mb'],
  ram: ['ram', 'other'],
  gpu: ['gpu'],
  ssd: ['ssd', 'other', 'hdd'],
  psu: ['psu', 'case'],
  case: ['case'],
  cooler: ['cooler'],
  fan: ['cooler', 'other'],
  monitor: ['monitor'],
  peripheral: ['kb'],
};

/** 表内「价格」列被拿去装别的数字时，标注出来（不当成可信价格） */
const UNRELIABLE_PRICE_LABELS = new Set(['尺寸', '2048个', '聚宝盆积分']);

/** 通用/规格 token：不参与型号辨识（避免 "8G" "550W" "PCIE4.0" 这种到处都有的词造成误配） */
const GENERIC_TOKENS = new Set([
  'PCIE', 'PCIE3', 'PCIE4', 'PCIE5', 'PCIE4.0', 'PCIE5.0', 'PCIE3.0',
  'NVME', 'SATA', 'SSD', 'HDD', 'M.2', 'M2', 'ATX3.0', 'ATX3.1', 'ATX', 'MATX', 'ITX', 'SFX',
  'RGB', 'ARGB', 'WIFI', 'WIFI6', 'WIFI6E', 'WIFI7', 'BT', 'DDR3', 'DDR4', 'DDR5', 'D4', 'D5',
  'MHZ', 'GHZ', 'HZ', 'RPM', 'MM', 'CM', 'PIN', 'USB', 'TYPE', 'HDMI', 'DP', 'VGA', 'DVI',
  'IPS', 'VA', 'TN', 'HDR', 'SRGB', 'MS', 'GDDR6', 'GDDR7', 'GDDR6X',
  'GEFORCE', 'INTEL', 'AMD', 'NVIDIA', 'CPU', 'GPU',
]);

/** 规格型 token：容量/功耗/刷新率/尺寸，不当型号用（含 1 位数容量：1TB / 8G / 2T） */
const SPEC_TOKEN_RE = /^\d{1,4}(GB|G|TB|T|W|HZ|KHZ|MM|RPM|BIT|PIN|MHZ)$/;

/** 纯数字四位数且落在频率/容量常见区间 → 视作规格 */
const SPEED_RE = /^\d{4}$/;

/** 品牌别名：parts.json 的 brand 与 Excel 的 brand/名称口径统一 */
const BRAND_ALIASES = {
  MSI: 'MSI', 微星: 'MSI',
  ASUS: 'ASUS', 华硕: 'ASUS',
  GIGABYTE: 'GIGABYTE', 技嘉: 'GIGABYTE',
  SAPPHIRE: 'SAPPHIRE', 蓝宝石: 'SAPPHIRE',
  ZOTAC: 'ZOTAC', 索泰: 'ZOTAC',
  COLORFUL: 'COLORFUL', 七彩虹: 'COLORFUL',
  SAMSUNG: 'SAMSUNG', 三星: 'SAMSUNG',
  KINGSTON: 'KINGSTON', 金士顿: 'KINGSTON',
  KINGBANK: 'KINGBANK', 金百达: 'KINGBANK',
  GLOWAY: 'GLOWAY', 光威: 'GLOWAY',
  'G.SKILL': 'GSKILL', GSKILL: 'GSKILL', 芝奇: 'GSKILL',
  THERMALRIGHT: 'THERMALRIGHT', 利民: 'THERMALRIGHT',
  HUNTKEY: 'HUNTKEY', 航嘉: 'HUNTKEY',
  'GREAT WALL': 'GREATWALL', GREATWALL: 'GREATWALL', 长城: 'GREATWALL',
  CORSAIR: 'CORSAIR', 海盗船: 'CORSAIR', 美商海盗船: 'CORSAIR',
  SEASONIC: 'SEASONIC', 海韵: 'SEASONIC',
  'COOLER MASTER': 'COOLERMASTER', COOLERMASTER: 'COOLERMASTER', 酷冷至尊: 'COOLERMASTER',
  'LIAN LI': 'LIANLI', LIANLI: 'LIANLI', 联力: 'LIANLI',
  JONSBO: 'JONSBO', 乔思伯: 'JONSBO',
  NZXT: 'NZXT',
  SAMA: 'SAMA', 先马: 'SAMA',
  VALKYRIE: 'VALKYRIE', 瓦尔基里: 'VALKYRIE',
  PANTHEM: 'PANTHEM', 闪鳞: 'PANTHEM',
  'TITAN ARMY': 'TITANARMY', TITANARMY: 'TITANARMY', 泰坦军团: 'TITANARMY',
  HKC: 'HKC',
  ANTGAMER: 'ANTGAMER', 蚂蚁电竞: 'ANTGAMER',
  AULA: 'AULA', 狼蛛: 'AULA',
  JGINYUE: 'JGINYUE', 精粤: 'JGINYUE',
  MAXSUN: 'MAXSUN', 铭瑄: 'MAXSUN',
  PHILIPS: 'PHILIPS', 飞利浦: 'PHILIPS',
  AOC: 'AOC',
  ZHITAI: 'ZHITAI', 致态: 'ZHITAI',
};

/**
 * 品牌 token（用于从型号词里剔除品牌，避免把 ZOTAC / 三星 当成型号词）
 * 只取 ASCII 别名，中文别名不参与分词（分词阶段已把中文切掉）。
 */
const BRAND_TOKEN_SET = new Set(
  Object.keys(BRAND_ALIASES)
    .map((k) => k.normalize('NFKC').toUpperCase())
    .filter((k) => k.length >= 2 && !/[\u4e00-\u9fff]/.test(k)),
);

/** 显卡按「型号档位」取渠道基准，允许跨品牌（渠道表同档只有一个牌子的报价）；其余品类要求品牌不冲突 */
const BRAND_OPTIONAL_CATEGORIES = new Set(['cpu', 'gpu']);

/** 主板系列词：MAG/PRO/PRIME/ROG/STRIX/TUF 是系列前缀，同系列不同板子必须靠后面的型号词区分 */
const MB_LINE_WORD = new Set(['MAG', 'PRO', 'PRIME', 'ROG', 'STRIX', 'TUF', 'MAXIMUS', 'AORUS']);

/* ------------------------------------------------------------------ *
 * 1. 文本归一化 / 分词 / 品牌
 * ------------------------------------------------------------------ */

/** 去掉经销商字样，统一缺失价措辞（产物层强约束，见 assertOutput） */
function sanitize(text) {
  return String(text ?? '')
    .replace(/昆明Excel 报价单[^\s，。、）)]*/g, '该渠道')
    .replace(/Excel 报价单玩家/g, '玩家')
    .replace(/Excel 报价单/g, '')
    .replace(/折算参考/g, '待核价')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * 归一化：全角→半角、大写、去掉括号内的补充说明。
 * 括号里通常是颜色/风道/赠品说明（（黑色 双风）、(支持集显)），
 * 主型号和容量都在括号外（16GB(8G×2)、32G-6000 (16GX2)），去掉不会丢主型号。
 */
function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[（(][^（）()]*[）)]/g, ' ')
    .replace(/[×✕*]/g, 'X')
    .replace(/英寸|寸/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 分词：只保留字母/数字/点（中文自然被切掉，品牌靠品牌别名表识别） */
function tokenize(text) {
  return normalize(text)
    .split(/[^A-Z0-9.]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t.length > 0);
}

/** 型号 token：去掉规格词、通用词、品牌词、四位数规格值 */
function modelTokens(tokens) {
  return tokens.filter((t) => {
    if (t.length < 2) return false;
    if (GENERIC_TOKENS.has(t)) return false;
    if (BRAND_TOKEN_SET.has(t)) return false;
    if (SPEC_TOKEN_RE.test(t)) return false;
    if (SPEED_RE.test(t) && Number(t) >= 1000) return false;
    return true;
  });
}

/** 中文里的通用名词，不是型号（防止「内存条」「灯条」「套条」成为匹配依据） */
const CN_STOP = new Set([
  '内存', '内存条', '灯条', '套条', '马甲', '马甲条', '普条', '光条', '单条', '双条', '单面', '双面',
  '台式机', '笔记本', '服务器', '黑色', '白色', '银色', '钛灰', '釉白', '红', '白', '黑',
  '支持', '集显', '核显', '线程', '价格', '渠道价', '零售价', '核心价', '批发价',
  '散热', '水冷', '风冷', '风扇', '机箱', '电源', '主板', '显卡', '显示器', '键盘', '鼠标', '键鼠',
  '套装', '整机', '配件', '系列', '内存条子',
]);

/**
 * 中文型号词：内存系列（银爵/天策/焰锋戟/万紫千红/威龙）、机箱名（平头哥/暴风雪）都靠中文标识，
 * 分词后中文被整体切掉，这里单独抽出来参与匹配。
 */
function cnTokens(text) {
  const hits = String(text ?? '').normalize('NFKC').match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  return [...new Set(hits.filter((t) => !CN_STOP.has(t)))];
}

/**
 * 品牌识别：只认别名表里有的品牌，认不出返回 ''。
 * 绝不能把整串名称当品牌（否则会拿「泰坦军团」和某条「金正」显示器做冲突判断，
 * 或者把品牌混进型号词）。
 */
function brandCanon(value) {
  const k = String(value ?? '').normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!k) return '';
  return BRAND_ALIASES[k] ?? '';
}

/** 从名称里反查品牌（Excel 大量行 brand 为空，但名称里有 "ZOTAC / SAMSUNG / 微星" 等） */
function brandFromName(name) {
  const k = String(name ?? '').normalize('NFKC').toUpperCase();
  let best = '';
  let bestLen = 0;
  for (const alias of Object.keys(BRAND_ALIASES)) {
    const a = alias.normalize('NFKC').toUpperCase();
    if (a.length <= bestLen) continue;
    if (k.includes(a)) {
      best = BRAND_ALIASES[alias];
      bestLen = a.length;
    }
  }
  return best;
}

/** 行/零件的品牌：brand 字段优先，其次从名称反查 */
const detectBrand = (brand, name) => brandCanon(brand) || brandFromName(name);

/** 品牌冲突：只有双方都能识别且不一致时才判冲突（Excel 大量行 brand 为空） */
function brandConflict(partBrand, rowBrand) {
  if (!partBrand || !rowBrand) return false;
  return partBrand !== rowBrand;
}

/* ------------------------------------------------------------------ *
 * 2. 型号主键（各品类的「完全匹配」口径）
 * ------------------------------------------------------------------ */

/** 容量 token → GB 数（16G / 32GB / 1TB） */
function capacityGb(token) {
  const m = token.match(/^(\d{1,4})(GB|G|TB|T)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return m[2].startsWith('T') ? n * 1024 : n;
}

/** 容量 token 规范写法：1T / 1TB → 1TB；512G → 512GB；1024G → 1TB */
function canonicalCapacity(token) {
  const gb = capacityGb(token);
  if (gb == null) return null;
  if (gb >= 1024 && gb % 1024 === 0) return `${gb / 1024}TB`;
  return `${gb}GB`;
}

/**
 * CPU：9800X3D / 14600KF / 7500F / 245K / 9950X 这类「数字+后缀」型号。
 * 数字可以是 3~5 位：Intel 新命名（245K/265K）用 3 位，AMD 用 5 位。
 */
const CPU_KEY_RE = /^\d{3,5}(X3D|XT|XTX|KF|K|F|G|GE|T|H|X|QS)$/;

function cpuKey(tokens) {
  const hits = tokens.filter((t) => CPU_KEY_RE.test(t));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) return null; // 一行出现两个带后缀型号，判为无法确定
  // 没有后缀的纯 4-5 位数（5600 / 12100）也接受
  const plain = tokens.filter((t) => /^\d{4,5}$/.test(t) && Number(t) >= 1000);
  if (plain.length === 1) return plain[0];
  return null;
}

/** 显卡型号：RTX5060 / RTX5060TI / RX9060XT / ARC B570（允许 "RTX 5060 TI" 中间带空格） */
const GPU_FAMILY = /^(RTX|GTX|RX|ARC|B)$/;
const GPU_SUFFIX = /^(TI|XTX|XT|GRE|SUPER|S)$/;
/** 数字与后缀连写：5060TI / 9070XT —— 渠道表里 "RTX 5060TI" 这种写法很常见 */
const GPU_NUM_SUFFIX = /^(\d{3,4})(TI|XTX|XT|GRE|SUPER|S)$/;

function gpuKey(tokens) {
  // 1) 家族与型号连写：RTX5080 / RTX5060TI / RX9070XT
  for (let i = 0; i < tokens.length; i += 1) {
    const m = tokens[i].match(/^(RTX|GTX|RX|ARC|B)(\d{3,4})(TI|XTX|XT|GRE|SUPER|S)?$/);
    if (!m) continue;
    // 后缀可能被拆到下一个 token："RX9070 XT" / "RTX 5060Ti" 这类混排
    const suf = m[3] ?? (GPU_SUFFIX.test(tokens[i + 1] ?? '') ? tokens[i + 1] : '');
    return `${m[1]}${m[2]}${suf}`;
  }
  // 2) 家族分开写："RTX 5080" / "RTX 5060 TI" / "RTX 5060TI"
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if (!GPU_FAMILY.test(tokens[i])) continue;
    const next = tokens[i + 1];
    let num = null;
    let suf = '';
    if (/^\d{3,4}$/.test(next)) {
      num = next;
      if (GPU_SUFFIX.test(tokens[i + 2] ?? '')) suf = tokens[i + 2];
    } else {
      const m = next.match(GPU_NUM_SUFFIX);
      if (m) {
        num = m[1];
        suf = m[2];
      }
    }
    if (num) return `${tokens[i]}${num}${suf}`;
  }
  return null;
}

/** 显存：8G / 16GB → 数字（显卡匹配必须显存档位一致，8G 与 16G 不能混） */
function vramGb(tokens) {
  for (const t of tokens) {
    const m = t.match(/^(\d{1,2})(GB|G)$/);
    if (m && Number(m[1]) >= 4 && Number(m[1]) <= 48) return Number(m[1]);
  }
  return null;
}

/** 主板芯片组：B650M / X670E / Z790 / H610M / A620M / B860M */
const CHIPSET_RE = /^[ABHXZ]\d{3}[A-Z]{0,2}$/;

function chipsetKey(tokens) {
  const hits = tokens.filter((t) => CHIPSET_RE.test(t));
  return hits.length ? hits[0] : null;
}

/**
 * 主板型号签名 = 芯片组 + 紧跟其后的 1-2 字母后缀。
 * 后缀是主板的细分型号（B760M-E / B760M-B / B650-A / Z790-P / H610M-K），
 * 丢了后缀就会把 B760M-B 的报价算到 B760M-E 头上，所以必须进签名。
 */
const MB_SUFFIX_RE = /^[A-Z]{1,2}$/;

function mbSignature(tokens) {
  const idx = tokens.findIndex((t) => CHIPSET_RE.test(t));
  if (idx < 0) return null;
  let sig = tokens[idx];
  const next = tokens[idx + 1];
  if (next && MB_SUFFIX_RE.test(next)) sig += next;
  return sig;
}

/** 主板型号里的网络/接口规格词（2.5G 网卡、WIFI6E 天线、II/CSM 版本号…），不参与型号比对 */
const MB_NOISE_RE = /^\d+(\.\d+)?G$/;
/** WIFI 家族与版本后缀：表里被截断成 "WIF|"、"WIFII"，两侧必须同样剔除，否则长度对不齐 */
const MB_FEATURE_RE = /^(WIFI[0-9]*[A-Z]?|WIF[0-9]*[A-Z]?|WF[0-9]*[A-Z]?|II|III|IV|V2|V3|CSM|ICE|ARGB|RGB)$/;

/**
 * 主板型号序列：芯片组(含后缀) + 其余型号词，按出现顺序。
 * 比对时要求「长度相同 + 逐位前缀相等」，这是主板唯一能挡住
 * 「微星 PRO B650M GAMING PLUS WIFI」被算成「华硕 TUF B650M-PLUS WIFI」的口径：
 * 两张板子都只有 B650M 一个型号 token，靠 GAMING/PLUS/WIFI 这些词的数量和顺序才能分开。
 */
function mbSequence(tokens) {
  const seq = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (MB_LINE_WORD.has(t)) continue;
    if (GENERIC_TOKENS.has(t)) continue;
    if (SPEC_TOKEN_RE.test(t)) continue;
    if (SPEED_RE.test(t) && Number(t) >= 1000) continue;
    if (MB_NOISE_RE.test(t)) continue;
    if (MB_FEATURE_RE.test(t)) continue;
    if (CHIPSET_RE.test(t)) {
      const next = tokens[i + 1];
      if (next && MB_SUFFIX_RE.test(next) && !MB_FEATURE_RE.test(next)) {
        seq.push(t + next);
        i += 1;
      } else {
        seq.push(t);
      }
      continue;
    }
    seq.push(t);
  }
  return seq;
}

/** 前缀相等：容忍 Excel 截断（"WIF|" vs WIFI）与大小写差异 */
const prefixEq = (a, b) =>
  a === b || (a.length >= 2 && b.length >= 2 && (a.startsWith(b) || b.startsWith(a)));

/** 型号序列严格相等：长度一致 + 逐位前缀相等 */
function sameSequence(a, b) {
  if (a.length === 0 || a.length !== b.length) return false;
  return a.every((tok, i) => prefixEq(tok, b[i]));
}

/**
 * 型号紧凑签名：把型号相关 token 拼成一串，用来做「连续包含」比对。
 * 渠道表里型号经常连写（9100PRO / RTX5080），零件表里是分写的（9100 PRO / RTX 5080），
 * 拼串后判断「零件的型号串是否完整出现在行里」，比逐 token 比对稳得多。
 */
function compactSignature(tokens) {
  const out = [];
  for (const t of tokens) {
    if (BRAND_TOKEN_SET.has(t)) continue;
    if (GENERIC_TOKENS.has(t)) continue;
    const cap = canonicalCapacity(t);
    out.push(cap ?? t.replace(/[^A-Z0-9]/g, ''));
  }
  return out.join('');
}

/** 内存：DDR 代 + 总容量 + 频率（三者同时相等才算同型号） */
function ramKey(tokens) {
  const genTok = tokens.find((t) => /^DDR[345]$/.test(t));
  const speedTok = tokens.find((t) => /^\d{4}$/.test(t) && Number(t) >= 2000 && Number(t) <= 9600);
  const caps = tokens.map(capacityGb).filter((n) => n && n >= 4 && n <= 256);
  const cap = caps.length ? Math.max(...caps) : null;
  let gen = genTok ?? null;
  // 少数行没写 DDR5 但写了频率，按频率反推代数（DDR5 ≥ 4800）
  if (!gen && speedTok) gen = Number(speedTok) >= 4800 ? 'DDR5' : 'DDR4';
  if (!gen || !cap || !speedTok) return null;
  return `${gen}|${cap}|${speedTok}`;
}

/** 固态/机械：容量（取最大容量 token，括号外的总容量） */
function storageCapacity(tokens) {
  const caps = tokens.map(capacityGb).filter((n) => n && n >= 32);
  if (!caps.length) return null;
  return Math.max(...caps);
}

/** 电源：额定功率（550W / 750W / 1200W） */
function wattage(tokens) {
  for (const t of tokens) {
    const m = t.match(/^(\d{3,4})W$/);
    if (m) return Number(m[1]);
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * 3. 匹配引擎
 * ------------------------------------------------------------------ */

const OVERLAP = (a, b) => {
  const setB = new Set(b);
  return a.filter((t) => setB.has(t)).length;
};

const ROW_CACHE = new Map();

/** 预解析每一条 Excel 行，避免重复分词 */
function prepareRow(row) {
  if (ROW_CACHE.has(row.id)) return ROW_CACHE.get(row.id);
  const tokens = tokenize(row.name);
  const prepared = {
    row,
    tokens,
    model: modelTokens(tokens),
    sig: compactSignature(tokens),
    cpuKey: cpuKey(tokens),
    gpuKey: gpuKey(tokens),
    vram: vramGb(tokens),
    chipset: chipsetKey(tokens),
    mbSig: mbSignature(tokens),
    ramKey: ramKey(tokens),
    capacity: storageCapacity(tokens),
    wattage: wattage(tokens),
    mbSeq: mbSequence(tokens),
    cn: cnTokens(row.name),
    // 品牌三级回退：brand 列 → 名称里的品牌 → sheet 名（"华硕AMD主板"/"微星主板"是可靠的分页标识）
    brand: detectBrand(row.brand, row.name) || detectBrand('', row.sheet),
  };
  ROW_CACHE.set(row.id, prepared);
  return prepared;
}

/**
 * 「价格」列是否真的是人民币价格。
 * 表里有 63 行把尺寸（23.8）、数量（2048个）、聚宝盆积分填进了价格列，这些数值不能当价格用。
 */
function isReliablePriceRow(row) {
  const label = String(row.priceLabel ?? '').trim();
  if (UNRELIABLE_PRICE_LABELS.has(label)) return false;
  return Number.isFinite(row.price) && row.price > 0;
}

/** 一条 Excel 行 → 价格档（主价格 + altPrices 里的散片/原盒等） */
function rowTiers(row) {
  const tiers = [
    {
      label: row.priceLabel || '表内价',
      price: row.price,
      sheet: row.sheet,
      row: row.row,
      inStock: row.inStock !== false,
    },
  ];
  for (const alt of row.altPrices ?? []) {
    if (!Number.isFinite(alt.price) || alt.price <= 0) continue;
    tiers.push({
      label: alt.label || '表内价',
      price: alt.price,
      sheet: row.sheet,
      row: row.row,
      inStock: row.inStock !== false,
    });
  }
  return tiers.filter((t) => Number.isFinite(t.price) && t.price > 0);
}

/**
 * 核心：为零件找渠道报价
 *
 * 每个品类都有「强口径 gate」：CPU/显卡靠型号主键完全相等，主板靠芯片组+后缀签名完全相等
 * 且零件的型号词全部出现在行里，内存靠 DDR代+容量+频率，固态/电源靠容量/功率+型号串包含，
 * 其余靠型号串包含或带字母的型号词重叠。
 * gate 之外再算 score（共享型号词数量），同分才一起取（同型号的多档报价）。
 * 匹配不上就返回 null —— 绝不按价格/名称相似度猜。
 */
function matchChannel(part, rows, trace) {
  const allowed = MATCH_CATEGORIES[part.category] ?? [];
  if (!allowed.length) return null;

  const partTokens = tokenize(part.name);
  const partModel = modelTokens(partTokens);
  const partBrand = detectBrand(part.brand, part.name);
  const cat = part.category;
  const partKeys = {
    cpu: cpuKey(partTokens),
    gpu: gpuKey(partTokens),
    vram: vramGb(partTokens),
    chipset: chipsetKey(partTokens),
    mbSig: mbSignature(partTokens),
    ram: ramKey(partTokens),
    capacity: storageCapacity(partTokens),
    wattage: wattage(partTokens),
    sig: compactSignature(partTokens),
    mbSeq: mbSequence(partTokens),
    cn: cnTokens(part.name),
  };

  if (trace) Object.assign(trace, { tokens: partTokens, model: partModel, keys: partKeys, brand: partBrand });

  // 名字里没有任何字母/数字 token（纯中文名），不做匹配
  if (!partTokens.length) return null;

  const cands = rows
    .filter((r) => allowed.includes(r.category))
    // 「价格」列装尺寸/积分的行不是价格，不能参与零件比价（否则会给零件贴一个假渠道价）
    .filter((r) => isReliablePriceRow(r))
    .map(prepareRow)
    // 品牌：除 CPU/显卡外，双方都识别到品牌且不一致时直接排除（避免拿别家的价格）
    .filter((p) => BRAND_OPTIONAL_CATEGORIES.has(cat) || !brandConflict(partBrand, p.brand))
    .filter((p) => p.tokens.length > 0);

  const scored = [];
  // CPU/显卡的主键本身就是全局唯一型号（RTX5060TI ≠ RTX5060；9800X3D ≠ 9800X），
  // 不需要再靠型号词重叠加权，否则「RTX5060TI」连写与「RTX 5060 Ti」分写会被判成不同型号。
  const KEY_ONLY = cat === 'cpu' || cat === 'gpu';

  for (const p of cands) {
    let gate = false;
    let score = 0;

    if (cat === 'cpu') {
      gate = Boolean(partKeys.cpu) && p.cpuKey === partKeys.cpu;
      score = OVERLAP(partModel, p.model);
    } else if (cat === 'gpu') {
      // 型号相等 + 显存档位相等（8G 的 5060Ti 和 16G 的 5060Ti 是两张卡）
      gate =
        Boolean(partKeys.gpu) &&
        p.gpuKey === partKeys.gpu &&
        (partKeys.vram == null || p.vram == null || p.vram === partKeys.vram);
      score = OVERLAP(partModel, p.model);
    } else if (cat === 'mb') {
      // 1) 品牌必须对得上：同名不同牌的板子（微星 PRO B650M GAMING PLUS WIFI vs
      //    华硕 TUF B650M-PLUS WIFI）型号词高度重合，只靠品牌区分。零件品牌已知时要求行品牌一致
      //    （行品牌可由 sheet 名推出，华硕/微星/技嘉/精粤等分页是可靠的）。
      const brandOk = !partBrand || p.brand === partBrand;
      // 2) 型号序列严格相等：芯片组(含后缀) + 其余型号词，长度一致且逐位前缀相等
      //    （微星 B650M GAMING PLUS WIFI ≠ 微星 B650M GAMING WIFI ≠ 精粤 B650M GAMING PLUS）。
      gate = Boolean(partKeys.mbSig) && p.mbSig === partKeys.mbSig && brandOk && sameSequence(partKeys.mbSeq, p.mbSeq);
      score = 1;
    } else if (cat === 'ram') {
      // DDR 代 + 容量 + 频率三者相等 = 同规格；同规格下还要能对上「系列」，
      // 否则万紫千红(普条)会被当成灯条报价。系列可以是共享的型号词，也可以是共享的中文系列名
      // （银爵/天策/焰锋戟），或者双方品牌一致。
      const brandOk = Boolean(partBrand) && partBrand === p.brand;
      const sharedCn = partKeys.cn.filter((t) => p.cn.includes(t));
      score = OVERLAP(partModel, p.model) + sharedCn.length;
      gate = Boolean(partKeys.ram) && p.ramKey === partKeys.ram && (brandOk || score >= 1);
      score += brandOk ? 1 : 0;
    } else if (cat === 'ssd' || cat === 'hdd') {
      // 容量相等 + 型号串连续包含（990PRO ≠ 990EVOPLUS；TiPlus7100 ≠ TiPlus5000）
      gate =
        partKeys.capacity != null &&
        p.capacity === partKeys.capacity &&
        partKeys.sig.length >= 4 &&
        p.sig.includes(partKeys.sig);
      score = OVERLAP(partModel, p.model);
    } else if (cat === 'psu') {
      // 功率相等 + 型号串连续包含（WD550K ≠ 智芯760 550W）
      gate =
        partKeys.wattage != null &&
        p.wattage === partKeys.wattage &&
        partKeys.sig.length >= 4 &&
        p.sig.includes(partKeys.sig);
      score = OVERLAP(partModel, p.model);
    } else {
      // 机箱/散热/风扇/显示器/键鼠：没有统一型号体系，
      // 只认「型号串连续包含」，或「共享带字母的 >=3 字符型号词」；纯数字/短代号不算。
      // 零件名里根本没有型号词（例如「HKC 27英寸 2K 180Hz」，只有品牌+规格）时不做匹配，
      // 否则会被别家同规格的「27英寸 2K 180Hz」串价。
      const shared = partModel.filter((t) => p.model.includes(t));
      const strong = shared.filter((t) => t.length >= 3 && /[A-Z]/.test(t));
      const modelish = partModel.some((t) => t.length >= 3 && /[A-Z]/.test(t));
      const sigHit = modelish && partKeys.sig.length >= 4 && p.sig.includes(partKeys.sig);
      gate = strong.length >= 1 || sigHit;
      score = (sigHit ? 100 : 0) + shared.length;
    }

    if (trace && (gate || OVERLAP(partModel, p.model) > 0)) {
      trace.candidates.push({
        id: p.row.id,
        name: p.row.name,
        price: p.row.price,
        label: p.row.priceLabel,
        gate,
        score,
        keys: {
          cpu: p.cpuKey,
          gpu: p.gpuKey,
          vram: p.vram,
          mbSig: p.mbSig,
          ram: p.ramKey,
          capacity: p.capacity,
          wattage: p.wattage,
          brand: p.brand,
        },
        model: p.model,
        sig: p.sig,
      });
    }

    if (gate && (KEY_ONLY || score > 0)) scored.push({ p, score });
  }

  if (!scored.length) return null;

  const best = Math.max(...scored.map((s) => s.score));
  const winners = scored.filter((s) => s.score === best).map((s) => s.p);

  const tiers = winners.flatMap((w) => rowTiers(w.row)).filter((t) => t.price > 0);
  if (!tiers.length) return null;

  // 去重（同一行被多个渠道档命中时不重复计档）
  const seen = new Set();
  const uniq = [];
  for (const t of tiers) {
    const key = `${t.sheet}|${t.row}|${t.label}|${t.price}`;
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(t);
  }
  return { rows: winners.map((w) => w.row), tiers: uniq };
}

/* ------------------------------------------------------------------ *
 * 4. 区间 / 记录组装
 * ------------------------------------------------------------------ */

function factorOf(category) {
  return BAND_HI_FACTOR[category] ?? 1.8;
}

/** band：lo = 最低渠道档，hi = 最高渠道档 × 品类系数（四舍五入到元） */
function computeBand(tiers, category) {
  const prices = tiers.map((t) => t.price).filter((n) => Number.isFinite(n) && n > 0);
  if (!prices.length) return null;
  return {
    lo: Math.round(Math.min(...prices)),
    hi: Math.round(Math.max(...prices) * factorOf(category)),
  };
}

function buildChannel(match) {
  const tiers = [...match.tiers].sort((a, b) => a.price - b.price);
  const lowest = tiers[0];
  // 最低那档报价所在 Excel 行的品牌：显卡允许「同 GPU 型号、不同 AIB」互相参考，
  // 但必须把「这条报价其实是别家品牌的行」显式写出来，前端不能把 A 卡的价挂到 B 卡上还装作一致。
  const lowestRow = match.rows.find((r) => r.sheet === lowest.sheet && r.row === lowest.row) ?? match.rows[0];
  return {
    price: lowest.price,
    sheet: sanitize(lowest.sheet),
    row: lowest.row,
    label: sanitize(lowest.label),
    inStock: lowest.inStock,
    rowBrand: sanitize(lowestRow?.brand ?? ''),
    // tiers 是 band 的依据：同型号在表里的每一档报价（散片/原盒、不同颜色版本）
    tiers: tiers.map((t) => ({
      price: t.price,
      label: sanitize(t.label),
      sheet: sanitize(t.sheet),
      row: t.row,
      inStock: t.inStock,
    })),
  };
}

function buildRetailFromParts(part, meta) {
  const price = Number(part.price);
  if (!Number.isFinite(price) || price <= 0) return null; // 原装散热器这类 price=0 的零件没有零售价
  // basis 必须如实反映这条零售价的成色：channel-quote=零件价本身取自渠道表；
  // catalog-estimate=站内按型号基准推算的目录价（parts.json 里 priceBasis=estimate）；
  // catalog=有独立公开零售来源。
  const raw = part.priceBasis ?? '';
  const basis = raw === 'channel-quote' ? 'channel-quote' : raw === 'estimate' ? 'catalog-estimate' : 'catalog';
  return {
    price,
    basis,
    source: basis === 'channel-quote' ? SOURCE_LABEL : RETAIL_SOURCE,
    updatedAt: part.priceDate || meta?.updatedAt || SOURCE_DATE,
  };
}

const bandHit = (price, band) => Boolean(band) && price >= band.lo && price <= band.hi;

function partToItem(part, match, retailMeta, userPrices) {
  const category = part.category;
  const categoryLabel = CATEGORY_LABELS[category] ?? '其他';
  const channel = match ? buildChannel(match) : null;
  const band = channel ? computeBand(channel.tiers, category) : null;

  let retail = buildRetailFromParts(part, retailMeta);
  let status;
  let note;

  const user = userPrices[part.id];
  if (user && Number.isFinite(Number(user.price)) && Number(user.price) > 0) {
    retail = {
      price: Number(user.price),
      basis: 'user',
      source: USER_SOURCE,
      updatedAt: user.updatedAt || new Date().toISOString(),
    };
    status = 'user';
    note = '用户自填价';
  } else if (!channel) {
    status = 'pending';
    note = '渠道表中没有可采信的同型号报价，待核价';
  } else if (!retail) {
    status = 'pending';
    note = '有渠道价，缺少零售参考价，待核价';
  } else if (bandHit(retail.price, band)) {
    status = 'verified';
    note = `渠道价 ${channel.price} 元（${channel.label}，共 ${channel.tiers.length} 档报价），零售参考价在区间内`;
  } else {
    status = 'pending';
    const side = retail.price < band.lo ? '低于' : '高于';
    note = `零售参考价 ${retail.price} 元${side}渠道区间 ${band.lo}-${band.hi} 元，待核价`;
  }

  // 显卡按「同 GPU 型号」比价（同型号不同 AIB 渠道价接近），但品牌不一致时要在文案里说明，
  // 其它品类都是「同品牌同型号」匹配，走不到这里。两侧都要过 brandCanon 才能比：
  // rowBrand 可能是中文品牌名（蓝宝石），part 品牌可能是英文（SAPPHIRE）；
  // 小牌（瀚铠等）brandCanon 认不出来时退回原名，宁可多写一句也不要把两个品牌当成同一个。
  const canon = (v) => brandCanon(v ?? '') || String(v ?? '').trim().toUpperCase();
  const partBrand = canon(part.brand);
  const rowBrandKey = canon(channel?.rowBrand);
  if (channel && category === 'gpu' && rowBrandKey && partBrand && rowBrandKey !== partBrand) {
    note += `；该报价行品牌为 ${channel.rowBrand}，属同型号他牌报价`;
  }

  return {
    id: part.id,
    name: sanitize(part.name),
    category,
    categoryLabel,
    brand: sanitize(part.brand ?? ''),
    channel,
    retail,
    band,
    status,
    excelRef: channel ? { sheet: channel.sheet, row: channel.row, name: sanitize(match.rows[0].name) } : null,
    note,
  };
}

function excelRowToItem(row) {
  const tiers = rowTiers(row);
  const reliable = isReliablePriceRow(row);
  const sorted = [...tiers].sort((a, b) => a.price - b.price);
  const channel = sorted.length
    ? {
        price: sorted[0].price,
        sheet: sanitize(sorted[0].sheet),
        row: sorted[0].row,
        label: sanitize(sorted[0].label),
        inStock: sorted[0].inStock,
        tiers: sorted.map((t) => ({
          price: t.price,
          label: sanitize(t.label),
          sheet: sanitize(t.sheet),
          row: t.row,
          inStock: t.inStock,
        })),
      }
    : null;

  // 「价格」列被拿去装尺寸/积分的行，数值不可信：条目照样列出（报价页要能看到全部），但不给区间
  const band = channel && reliable ? computeBand(channel.tiers, row.category) : null;

  return {
    id: row.id,
    name: sanitize(row.name),
    category: row.category,
    categoryLabel: sanitize(row.categoryLabel ?? CATEGORY_LABELS[row.category] ?? '其他'),
    brand: sanitize(row.brand ?? ''),
    channel,
    retail: null,
    band,
    status: 'channel-only',
    excelRef: { sheet: sanitize(row.sheet), row: row.row, name: sanitize(row.name) },
    note: reliable
      ? '渠道表单条报价（未对应站内精选零件），零售价待补'
      : `表内定价列标注为「${sanitize(row.priceLabel)}」，数值可能不是价格，待核价`,
  };
}

/* ------------------------------------------------------------------ *
 * 5. 输出校验
 * ------------------------------------------------------------------ */

function assertOutput(index) {
  const problems = [];
  const json = JSON.stringify(index);

  for (const word of ['Excel 报价单', '折算参考']) {
    if (json.includes(word)) problems.push(`产物中出现禁用字样「${word}」`);
  }

  const anchor = index.items.find((i) => i.id === 'amd-r7-9800x3d');
  if (!anchor) problems.push('缺少 9800X3D 记录');
  else if (!anchor.channel || anchor.channel.price !== 2375) {
    problems.push(
      `9800X3D 的 channel.price 应为 2375，实际为 ${JSON.stringify(anchor.channel?.price)}（说明匹配到了别的行）`,
    );
  }

  for (const item of index.items) {
    const prices = [item.channel?.price, item.retail?.price, item.band?.lo, item.band?.hi].filter(
      (v) => v != null,
    );
    if (!prices.length && item.status !== 'pending') {
      problems.push(`${item.id}：既无渠道价也无零售价，status 却是 ${item.status}`);
    }
    for (const p of prices) {
      if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0) {
        problems.push(`${item.id}：出现非正价格 ${p}`);
      }
    }
    if (item.band && item.band.lo > item.band.hi) problems.push(`${item.id}：band 反向`);
    if (/Excel 报价单/.test(item.name)) problems.push(`${item.id}：名称含「Excel 报价单」`);
  }

  const ids = new Set();
  for (const item of index.items) {
    if (ids.has(item.id)) problems.push(`重复 id ${item.id}`);
    ids.add(item.id);
  }

  if (problems.length) {
    throw new Error(`价格中枢自检失败（${problems.length} 项）：\n- ${problems.slice(0, 20).join('\n- ')}`);
  }
}

/* ------------------------------------------------------------------ *
 * 6. main
 * ------------------------------------------------------------------ */

/** Windows 下记事本/PowerShell 写出的 JSON 常带 BOM，JSON.parse 会直接报错，读之前先剥掉 */
const stripBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(stripBom(readFileSync(file, 'utf8')));
}

function main() {
  const partsDoc = readJson(DATA('parts.json'), null);
  const excelDoc = readJson(DATA('zhuoxing-prices.json'), null);
  if (!partsDoc || !excelDoc) throw new Error('缺少 data/parts.json 或 data/zhuoxing-prices.json');

  const parts = partsDoc.parts ?? [];
  const excelRows = excelDoc.items ?? [];

  // user-prices.json：不存在就落一个 {}，保证前端/脚本读同一份文件不会 404
  const userPath = DATA('user-prices.json');
  let userPrices = {};
  if (!existsSync(userPath)) {
    writeFileSync(userPath, '{}\n', 'utf8');
  } else {
    try {
      userPrices = JSON.parse(stripBom(readFileSync(userPath, 'utf8'))) ?? {};
    } catch {
      console.warn('data/user-prices.json 解析失败，忽略用户自填价');
      userPrices = {};
    }
  }

  // 排查用：--explain [--only=id1,id2]，只打印匹配过程，产物与正常运行一致
  const EXPLAIN = process.argv.includes('--explain');
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlyIds = onlyArg ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim())) : null;

  const usedRowIds = new Set();
  const items = [];
  const unmatchedParts = [];

  for (const part of parts) {
    const trace = EXPLAIN && (!onlyIds || onlyIds.has(part.id)) ? { part, candidates: [] } : null;
    const match = matchChannel(part, excelRows, trace);
    if (match) {
      for (const row of match.rows) usedRowIds.add(row.id);
    } else {
      unmatchedParts.push(part.id);
    }
    items.push(partToItem(part, match, partsDoc.meta, userPrices));

    if (trace) {
      console.log(`\n### ${part.id} | ${part.name}`);
      console.log(`    brand=${trace.brand} tokens=${JSON.stringify(trace.tokens)} model=${JSON.stringify(trace.model)}`);
      console.log(`    keys=${JSON.stringify(trace.keys)} → ${match ? `命中 ${match.rows.length} 行` : '未命中'}`);
      for (const c of trace.candidates.slice(0, 14)) {
        console.log(
          `    ${c.gate ? '[gate]' : '[skip]'} ${c.id} ${c.price}「${c.label ?? ''}」score=${c.score} ` +
            `keys=${JSON.stringify(c.keys)} model=${JSON.stringify(c.model)} | ${c.name}`,
        );
      }
    }
  }

  const channelOnlyRows = excelRows.filter((row) => !usedRowIds.has(row.id));
  for (const row of channelOnlyRows) items.push(excelRowToItem(row));

  const counts = { total: items.length };
  for (const item of items) counts[item.status] = (counts[item.status] ?? 0) + 1;

  const partsWithChannel = items.filter((i) => i.status !== 'channel-only' && i.channel).length;

  const index = {
    meta: {
      generatedAt: new Date().toISOString(),
      note:
        '唯一价格中枢：channel=渠道表报价（批发/渠道价，不是零售价），retail=零售参考价，band=可接受零售区间（由渠道价推算）。' +
        'status：verified=有渠道价且零售价落在 band 内；pending=缺渠道价或零售价越界（待核价）；user=用户自填价；' +
        'channel-only=仅在渠道表出现的条目。',
      currency: 'CNY',
      sources: [
        {
          id: 'excel',
          kind: 'channel',
          label: SOURCE_LABEL,
          file: 'data/zhuoxing-prices.json',
          date: SOURCE_DATE,
          itemCount: excelRows.length,
          note: '批发/渠道价，非零售价；同型号可能有多档（散片/原盒、不同颜色版本），全部保留在 channel.tiers',
        },
        {
          id: 'parts',
          kind: 'retail',
          label: RETAIL_SOURCE,
          file: 'data/parts.json',
          date: partsDoc.meta?.updatedAt ?? SOURCE_DATE,
          itemCount: parts.length,
        },
        {
          id: 'user',
          kind: 'user',
          label: USER_SOURCE,
          file: 'data/user-prices.json',
          itemCount: Object.keys(userPrices).length,
        },
      ],
      counts: {
        ...counts,
        parts: parts.length,
        excelRows: excelRows.length,
        matchedExcelRows: usedRowIds.size,
        channelOnly: channelOnlyRows.length,
        partsWithChannel,
      },
      bandRule: {
        lo: 'min(渠道各档报价)',
        hi: 'round(max(渠道各档报价) × factor)',
        factor: BAND_HI_FACTOR,
        note: '系数是公开零售加价经验值；越界只降级 pending，不隐藏、不改写',
      },
      statusLegend: {
        verified: '有渠道价，且零售参考价在 band 内',
        pending: '缺渠道价或零售价越界，显示「待核价」',
        user: '用户自填价',
        'channel-only': '仅在渠道表中出现的条目，无零售价',
      },
    },
    items,
  };

  assertOutput(index);

  writeFileSync(DATA('price-index.json'), `${JSON.stringify(index, null, 2)}\n`, 'utf8');

  const pct = (n) => `${((n / counts.total) * 100).toFixed(1)}%`;
  console.log('价格中枢已生成：data/price-index.json');
  console.log(`  条目总数      ${counts.total}（精选零件 ${parts.length} + 渠道表单条 ${channelOnlyRows.length}）`);
  console.log(`  verified     ${counts.verified ?? 0} (${pct(counts.verified ?? 0)})`);
  console.log(`  pending      ${counts.pending ?? 0} (${pct(counts.pending ?? 0)})`);
  console.log(`  user         ${counts.user ?? 0}`);
  console.log(`  channel-only ${counts['channel-only'] ?? 0} (${pct(counts['channel-only'] ?? 0)})`);
  console.log(`  零件中有渠道价 ${partsWithChannel} / ${parts.length}`);
  console.log(`  未匹配到渠道价的零件 ${unmatchedParts.length} 个`);
  console.log('  自检通过：9800X3D 渠道价 2375；无零/负价格；无「Excel 报价单」「折算参考」字样');
}

main();
