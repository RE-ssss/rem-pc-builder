// 主流游戏帧数预测（本地模型）
// 关键修正：如果零件缺 spec.gamePerf（例如从 作者报价单 报价导入的型号），以前会算出 20–30 帧的假数据，
// 看起来像「上个版本 120 帧、这个版本 30 帧」。这里用「型号表 → 价格档」两级兜底，保证同一块显卡在
// 任何页面、任何数据来源下算出的帧数量级一致。

export const FPS_GAMES = [
  { id: 'cs2', name: 'CS2', cpuBound: 0.35, base: 180, gpuFactor: 0.95, cpuFactor: 0.55, res: { '1080p': 1, '2k': 0.72, '4k': 0.46 } },
  { id: 'lol', name: '英雄联盟', cpuBound: 0.55, base: 190, gpuFactor: 0.7, cpuFactor: 0.75, res: { '1080p': 1, '2k': 0.88, '4k': 0.72 } },
  { id: 'valorant', name: '无畏契约', cpuBound: 0.5, base: 200, gpuFactor: 0.8, cpuFactor: 0.65, res: { '1080p': 1, '2k': 0.82, '4k': 0.62 } },
  { id: 'wukong', name: '黑神话：悟空', cpuBound: 0.15, base: 60, gpuFactor: 1.35, cpuFactor: 0.25, res: { '1080p': 1, '2k': 0.68, '4k': 0.42 } },
  { id: 'cyberpunk', name: '赛博朋克 2077', cpuBound: 0.15, base: 55, gpuFactor: 1.35, cpuFactor: 0.25, res: { '1080p': 1, '2k': 0.65, '4k': 0.38 } },
  { id: 'genshin', name: '原神', cpuBound: 0.3, base: 60, gpuFactor: 1.0, cpuFactor: 0.4, res: { '1080p': 1, '2k': 0.8, '4k': 0.55 } },
  { id: 'naraka', name: '永劫无间', cpuBound: 0.35, base: 85, gpuFactor: 1.05, cpuFactor: 0.5, res: { '1080p': 1, '2k': 0.75, '4k': 0.5 } },
  { id: 'forza', name: '极限竞速：地平线 5', cpuBound: 0.15, base: 75, gpuFactor: 1.25, cpuFactor: 0.25, res: { '1080p': 1, '2k': 0.7, '4k': 0.45 } },
];

// 显卡性能分（以 RTX 5060 ≈ 78 为 1080p 基准 1.0）
const GPU_TABLE = [
  [/5090/i, 210], [/5080/i, 160], [/5070\s*TI/i, 132], [/5070/i, 108], [/5060\s*TI/i, 92], [/5060/i, 78],
  [/5050/i, 60], [/4090/i, 200], [/4080/i, 150], [/4070\s*TI\s*SUPER/i, 138], [/4070\s*TI/i, 130], [/4070\s*SUPER/i, 120], [/4070/i, 112],
  [/4060\s*TI/i, 82], [/4060/i, 70], [/3090/i, 150], [/3080/i, 125], [/3070/i, 108], [/3060\s*TI/i, 88], [/3060/i, 72],
  [/RX\s*9070\s*XT/i, 150], [/RX\s*9070\s*GRE/i, 122], [/RX\s*9070/i, 135], [/RX\s*9060\s*XT\s*16/i, 96], [/RX\s*9060\s*XT/i, 86], [/RX\s*9060/i, 80],
  [/RX\s*7900\s*XTX/i, 175], [/RX\s*7900\s*XT/i, 150], [/RX\s*7800\s*XT/i, 128], [/RX\s*7700\s*XT/i, 112], [/RX\s*7600/i, 78],
  [/RX\s*6750\s*GRE/i, 82], [/RX\s*6600/i, 62], [/RX\s*6500/i, 40],
  [/ARC\s*B580/i, 80], [/ARC\s*B570/i, 70], [/ARC\s*A770/i, 78], [/ARC\s*A750/i, 66],
];
// CPU 游戏性能分（以 7500F ≈ 95 为基准）
const CPU_TABLE = [
  [/9950X3D/i, 150], [/9900X3D/i, 148], [/9800X3D/i, 142], [/9700X/i, 112], [/9600X/i, 102], [/9900X/i, 125], [/9950X/i, 132],
  [/7800X3D/i, 126], [/7700/i, 105], [/7600/i, 96], [/7500F/i, 95], [/5800X3D/i, 104], [/5700X3D/i, 100], [/5600/i, 82], [/5500/i, 70],
  [/14900K/i, 138], [/14700K/i, 130], [/14600K/i, 118], [/14400/i, 100], [/13400/i, 95], [/12600K/i, 100], [/12400/i, 88], [/12100/i, 74],
  [/ULTRA\s*9\s*285/i, 134], [/ULTRA\s*7\s*265/i, 120], [/ULTRA\s*5\s*245/i, 106], [/265K/i, 120], [/245K/i, 106],
];

function num(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }

function matchTable(table, text) {
  for (const [re, score] of table) if (re.test(text)) return score;
  return 0;
}

export function gpuPerf(item) {
  const direct = num(item?.spec?.gamePerf, 0);
  if (direct > 0) return direct;
  const fromName = matchTable(GPU_TABLE, String(item?.name || ''));
  if (fromName > 0) return fromName;
  // 最后兜底：按价格档位推一个保守性能分（RTX5060 3499 ≈ 78 分）
  const price = num(item?.price, 0);
  if (price > 0) return Math.max(25, Math.min(200, Math.round((price / 3499) * 78)));
  return 0;
}

export function cpuPerf(item) {
  const direct = num(item?.spec?.gamePerf, 0);
  if (direct > 0) return direct;
  const fromName = matchTable(CPU_TABLE, String(item?.name || ''));
  if (fromName > 0) return fromName;
  const price = num(item?.price, 0);
  if (price > 0) return Math.max(50, Math.min(150, Math.round(60 + (price / 2375) * 55)));
  return 80;
}

export function predictFps(items) {
  const gpu = items?.gpu; const cpu = items?.cpu;
  const gpuScore = gpuPerf(gpu);
  const gpuRay = num(gpu?.spec?.rayPerf, gpuScore);
  if (!gpu || !gpuScore || /核显|集显|无独显/i.test(String(gpu.name || ''))) {
    return { ok: false, note: '没有独立显卡，帧数预测不适用', games: [] };
  }
  const cpuScore = cpuPerf(cpu);
  const gpuNorm = gpuScore / 78;
  const cpuNorm = Math.max(0.55, cpuScore / 80);
  const games = FPS_GAMES.map((g) => {
    const calc = (resKey) => {
      const resFactor = g.res[resKey];
      const gpuBound = g.base * gpuNorm * resFactor * (0.9 + 0.1 * (gpuRay / Math.max(1, gpuScore)));
      const cpuCap = g.base * 3.4 * cpuNorm * g.cpuFactor * 2.1;
      const estimate = Math.max(24, Math.min(gpuBound, cpuCap * (0.9 + g.cpuBound * 0.2)));
      const low = Math.round(estimate * 0.86);
      const high = Math.round(estimate * 1.14);
      return { low, high };
    };
    return { id: g.id, name: g.name, fps1080p: calc('1080p'), fps2k: calc('2k'), fps4k: calc('4k') };
  });
  return {
    ok: true,
    note: '基于显卡/CPU 型号性能分与主流评测量级推断（高/中画质，开启 DLSS/FSR 更高），非实测，仅供参考',
    source: '本地推断模型',
    perf: { gpu: gpuScore, cpu: cpuScore },
    games,
  };
}
