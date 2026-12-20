// CPU / 显卡天梯档位与避雷名单（2026-12 口径）
//
// 数据口径：
// - 档位参考 chipranks.com/zh、ygdh.com/tool/cpu-gpu-tier-list 与本地性能分（spec.gamePerf），
//   用 S/A/B/C/D 五档表示「同价位该不该拿它」的相对位置，S 最高。
// - 避雷项来自公开评测/行情（见每条 note）：爆雷、缩缸、智商税、显存/平台明显落后。
// - 本文件只影响推荐与标注，不改写部件价格；价格仍以 price-index 为准。

export const TIER_RANK = { S: 5, "A+": 4.5, A: 4, "B+": 3.5, B: 3, C: 2, D: 1 };

// key: 名称里的小写关键串（按顺序匹配，越具体越靠前）
const CPU_TIERS = [
  ["9800x3d", { tier: "S", note: "游戏天花板" }],
  ["9950x", { tier: "A", note: "生产力旗舰" }],
  ["9700x", { tier: "A", note: "AM5 全能" }],
  ["7800x3d", { tier: "A+", note: "大缓存游戏神 U" }],
  ["9600x", { tier: "B", note: "AM5 甜点" }],
  ["14700kf", { tier: "A", note: "14 代 i7，有 Vmin Shift 缩缸风险，需最新微码", risky: true }],
  ["14600kf", { tier: "B", note: "14 代 i5，有缩缸风险，需更新 BIOS/微码", risky: true }],
  ["12600kf", { tier: "B", note: "12 代神 U，DDR4/DDR5 通吃" }],
  ["12400f", { tier: "C", note: "入门守门员，平台便宜" }],
  ["12100f", { tier: "D", note: "极限低价过渡" }],
  ["12100", { tier: "D", note: "核显过渡" }],
  ["5600g", { tier: "D", note: "核显办公" }],
  ["7500f", { tier: "D", note: "已爆雷/价格崩盘（450-769 无人接），且强制 DDR5 平台，不建议" }],
  ["5600", { tier: "C", note: "AM4 末代甜点" }],
  ["245k", { tier: "B", note: "Ultra 5，平台新" }],
  ["265k", { tier: "B", note: "Ultra 7，生产力偏科" }],
];

const GPU_TIERS = [
  ["5090", { tier: "S", note: "4K 旗舰" }],
  ["5080", { tier: "A+", note: "4K 主力" }],
  ["5070 ti", { tier: "A", note: "2K 高刷" }],
  ["5070", { tier: "A", note: "2K 甜点" }],
  ["9070 gre", { tier: "B+", note: "A 卡 2K 性价比" }],
  ["9070", { tier: "A", note: "A 卡 2K 高帧" }],
  ["9060", { tier: "B", note: "2026 最值 A 卡，8G 3199 / 16G 4999" }],
  ["5060 ti", { tier: "B", note: "8G 公开价虚高，16G 才是真身" }],
  ["5060", { tier: "B", note: "1080P 主流" }],
  ["b570", { tier: "C", note: "驱动生态一般" }],
  ["7650", { tier: "C", note: "1080P 网游够用，2399 入门首选" }],
  ["5050", { tier: "D", note: "3189 智商税，同价 A 卡更香" }],
  ["6500", { tier: "D", note: "4G 显存老卡，4500+ 预算别碰" }],
];

// 避雷规则：category + 名称匹配 + 可选条件
const AVOID_RULES = [
  { category: "cpu", key: "7500f", reason: "7500F 已爆雷、价格崩盘且锁 DDR5 平台" },
  { category: "gpu", key: "5050", reason: "RTX 5050 8G 3189 智商税，同价位 A 卡更强" },
  { category: "gpu", key: "6500", when: ({ budget }) => budget >= 5200, reason: "RX 6500 XT 4G 显存吃紧，5200 以上预算不推荐" },
];

function match(list, name) {
  const n = String(name || "").toLowerCase();
  for (const [key, meta] of list) {
    if (n.includes(key)) return { key, ...meta };
  }
  return null;
}

export function cpuTier(name) {
  return match(CPU_TIERS, name);
}

export function gpuTier(name) {
  return match(GPU_TIERS, name);
}

export function tierOf(category, name) {
  if (category === "cpu") return cpuTier(name);
  if (category === "gpu") return gpuTier(name);
  return null;
}

export function tierRankOf(category, name) {
  const t = tierOf(category, name);
  return t ? TIER_RANK[t.tier] || 0 : 0;
}

export function avoidReason(category, name, ctx = {}) {
  const n = String(name || "").toLowerCase();
  for (const rule of AVOID_RULES) {
    if (rule.category !== category) continue;
    if (!n.includes(rule.key)) continue;
    if (rule.when && !rule.when({ budget: Number(ctx.budget) || 0, usage: ctx.usage || "gaming", priority: ctx.priority || "balanced" })) continue;
    return rule.reason;
  }
  return "";
}
