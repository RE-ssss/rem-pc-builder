// 每个配件的优缺点备注（本地规则生成；可由抖音评测抓取刷新）
export function deriveProsCons(part) {
  const s = part?.spec || {};
  const pros = [];
  const cons = [];
  const notes = String(part?.notes || '').trim();
  switch (part?.category) {
    case 'cpu':
      if ((s.cores ?? 0) >= 8) pros.push(`${s.cores}核${s.threads}线程，多任务/生产力强`);
      else if ((s.cores ?? 0) >= 6) pros.push(`${s.cores}核${s.threads}线程，主流游戏够用`);
      else pros.push('入门级核心数，网游/办公够用');
      if (s.igpu) pros.push('自带核显，亮机/办公免独显');
      else cons.push('无核显，必须配独立显卡');
      if (s.tdp >= 120) cons.push(`功耗 ${s.tdp}W，需要更强的散热和供电`);
      if (!s.coolerIncluded) cons.push('不附送散热器，需另购');
      if (s.gamePerf >= 95) pros.push('游戏性能强');
      break;
    case 'mb':
      if (s.wifi) pros.push('板载无线网卡'); else cons.push('无无线网卡，需另配');
      if ((s.m2Slots ?? 1) >= 2) pros.push(`${s.m2Slots} 个 M.2 盘位，扩展方便`); else cons.push('M.2 盘位较少');
      if (s.pcieGen >= 4) pros.push('支持 PCIe 4.0'); else cons.push('PCIe 版本较低');
      if (['A620', 'H610', 'H510', 'A520'].includes(String(s.chipset))) cons.push(`${s.chipset} 入门芯片组，扩展/供电一般`);
      break;
    case 'ram':
      if ((s.sticks ?? 1) >= 2) pros.push('双条组成双通道'); else cons.push('单条内存，建议后续加一条组双通道');
      if (s.capacityGb >= 32) pros.push(`${s.capacityGb}GB 容量充足，游戏/剪辑够用`);
      else if (s.capacityGb >= 16) pros.push(`${s.capacityGb}GB 满足主流使用`);
      else cons.push('容量偏小');
      if (s.speedMhz >= 6000) pros.push(`${s.speedMhz}MHz 高频`);
      if (part.rgb) pros.push('RGB 灯效，颜值加分');
      break;
    case 'gpu':
      if (s.vramGb >= 12) pros.push(`${s.vramGb}GB 大显存，适合高画质/创作`);
      else if (s.vramGb >= 8) pros.push(`${s.vramGb}GB 显存，主流游戏够用`);
      else cons.push(`${s.vramGb}GB 显存偏小，高画质可能爆显存`);
      if (s.tdp >= 200) cons.push(`功耗 ${s.tdp}W，需要更大电源和机箱风道`);
      if (s.lengthMm >= 300) cons.push(`长度 ${s.lengthMm}mm，需确认机箱限长`);
      if (s.gamePerf >= 80) pros.push('游戏性能不错');
      break;
    case 'ssd':
      if (s.capacityGb >= 1000) pros.push(`${s.capacityGb}GB 容量，系统和游戏都够放`);
      else pros.push(`${s.capacityGb}GB 入门容量`);
      if (String(s.interface).includes('PCIe 4')) pros.push('PCIe 4.0 高速');
      else cons.push('PCIe 3.0，速度较新一代慢');
      break;
    case 'psu':
      pros.push(`${s.wattage}W 额定功率`);
      if (s.efficiency === '金牌' || s.efficiency === '白金') pros.push(`${s.efficiency}能效`);
      else cons.push(`${s.efficiency || '低'}能效`);
      if (s.modular && s.modular !== '非模组') pros.push(`${s.modular}，理线方便`);
      else cons.push('非模组，线材固定');
      if (!s.atx3) cons.push('非 ATX3，新显卡建议确认供电线');
      break;
    case 'case':
      if (s.seaView) pros.push('海景房侧透，颜值高');
      if (s.includedFans) pros.push(`附带 ${s.includedFans} 把风扇`);
      pros.push(`支持显卡最长 ${s.maxGpuLengthMm}mm`);
      if (s.sizeType === 'ITX') cons.push('ITX 小机箱，装机理线和兼容性受限');
      break;
    case 'cooler':
      if (s.type === 'aio') pros.push('水冷散热，压制高功耗 CPU');
      else pros.push('风冷结构，稳定免维护');
      if (s.stock) cons.push('原装散热器，解热和静音一般');
      if (s.heightMm) cons.push(`高度 ${s.heightMm}mm，需确认机箱限高`);
      break;
    case 'fan':
      pros.push(`${s.sizeMm || 120}mm 风扇，补齐机箱风道`);
      break;
    case 'monitor':
      if (s.refreshHz >= 144) pros.push(`${s.refreshHz}Hz 高刷，游戏更顺滑`);
      if (s.resolution && /2K|2560/.test(s.resolution)) pros.push('2K 分辨率更清晰');
      break;
    case 'peripheral':
      pros.push('日常输入外设');
      break;
    default:
      break;
  }
  if (notes) pros.push(notes);
  if (!pros.length) pros.push('综合表现均衡');
  if (!cons.length) cons.push('暂无明显短板');
  return { pros: pros.slice(0, 5), cons: cons.slice(0, 5) };
}
