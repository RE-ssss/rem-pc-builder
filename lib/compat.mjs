// 兼容性校验 + 功耗折算参考 + 本机体检建议

export function estimatePower(build) {
  const { cpu, gpu, mb, ram, ssd, psu, case: pcCase, cooler, fan } = build;
  if (!cpu || !mb) return { baseWatt: 0, peakWatt: 0, recommendedWatt: 0 };
  const fanCount = (pcCase?.spec?.includedFans ?? 0) + (fan?.spec?.pack ?? 0);
  const baseWatt =
    (cpu.spec?.tdp ?? 65) +
    (gpu?.spec?.tdp ?? 0) +
    45 + // 主板 + 固态 + 杂项
    (ram?.spec?.sticks ?? 2) * 4 +
    ((cooler?.spec?.type === 'aio') ? 15 : 0) +
    fanCount * 3;
  const peakWatt =
    (cpu.spec?.tdp ?? 65) * 1.3 +
    (gpu?.spec?.tdp ?? 0) * 1.2 +
    55 +
    (ram?.spec?.sticks ?? 2) * 4 +
    ((cooler?.spec?.type === 'aio') ? 15 : 0) +
    fanCount * 3;
  const recommendedWatt = Math.max(450, Math.ceil((peakWatt * 1.25) / 50) * 50);
  return {
    baseWatt: Math.round(baseWatt),
    peakWatt: Math.round(peakWatt),
    recommendedWatt,
  };
}

export function checkBuild(build) {
  const issues = [];
  const warnings = [];
  const { cpu, mb, ram, gpu, ssd, psu, case: pcCase, cooler, fan, monitor, peripheral } = build;
  const addIssue = (msg, code) => issues.push({ level: 'error', code, message: msg });
  const addWarn = (msg, code) => warnings.push({ level: 'warning', code, message: msg });

  if (!cpu) addIssue('未选择 CPU。', 'cpu-missing');
  if (!mb) addIssue('未选择主板。', 'mb-missing');
  if (!ram) addIssue('未选择内存。', 'ram-missing');
  if (!ssd) addIssue('未选择固态硬盘。', 'ssd-missing');
  if (!psu) addIssue('未选择电源。', 'psu-missing');
  if (!pcCase) addIssue('未选择机箱。', 'case-missing');
  if (!cooler) addIssue('未选择散热器。', 'cooler-missing');

  if (cpu && mb) {
    if (cpu.spec.socket !== mb.spec.socket) {
      addIssue(`CPU 插槽 ${cpu.spec.socket} 与主板插槽 ${mb.spec.socket} 不匹配。`, 'socket-mismatch');
    }
    const cpuMem = cpu.spec.memoryType ?? '';
    if (cpuMem && cpuMem !== 'DDR4/DDR5' && cpuMem !== mb.spec.memoryType) {
      addIssue(`CPU 仅支持 ${cpuMem}，而所选主板为 ${mb.spec.memoryType}。`, 'cpu-memory-mismatch');
    }
  }

  if (mb && ram) {
    if (ram.spec.memoryType !== mb.spec.memoryType) {
      addIssue(`内存类型 ${ram.spec.memoryType} 与主板支持的 ${mb.spec.memoryType} 不一致。`, 'memory-type-mismatch');
    }
    if ((ram.spec.sticks ?? 1) > (mb.spec.dimmSlots ?? 2)) {
      addIssue(`内存条数（${ram.spec.sticks} 条）超过主板内存插槽数（${mb.spec.dimmSlots} 条）。`, 'dimm-count');
    }
  }

  if (cpu && !gpu && !cpu.spec.igpu) {
    addIssue(`${cpu.name} 没有核显，必须选择独立显卡。`, 'gpu-required');
  }

  if (mb && pcCase) {
    const form = mb.spec.formFactor;
    if (!(pcCase.spec.supportedMb ?? []).includes(form)) {
      addIssue(`机箱不支持 ${form} 主板（支持：${(pcCase.spec.supportedMb ?? []).join(' / ')}）。`, 'mb-form-factor');
    }
  }

  if (gpu && pcCase && gpu.spec.lengthMm > pcCase.spec.maxGpuLengthMm) {
    addIssue(`显卡长度 ${gpu.spec.lengthMm}mm 超过机箱限长 ${pcCase.spec.maxGpuLengthMm}mm。`, 'gpu-length');
  }

  if (cooler && cpu) {
    const sockets = cooler.spec.sockets ?? [];
    if (!sockets.includes(cpu.spec.socket)) {
      addIssue(`散热器不支持 ${cpu.spec.socket} 插槽。`, 'cooler-socket');
    }
    if (cooler.spec.stock && !cpu.spec.coolerIncluded) {
      addIssue(`所选 CPU 不附带原装散热器，请选择独立散热器。`, 'stock-cooler');
    }
    const rating = cooler.spec.ratingTdp ?? 0;
    if (rating < (cpu.spec.tdp ?? 65)) {
      addIssue(`散热器解热能力 ${rating}W 低于 CPU TDP ${cpu.spec.tdp}W。`, 'cooler-tdp');
    } else if (rating < (cpu.spec.tdp ?? 65) * 1.15) {
      addWarn(`散热器解热能力 ${rating}W 对 ${cpu.spec.tdp}W CPU 余量较小，高负载可能温度偏高。`, 'cooler-tdp-tight');
    }
  }

  if (cooler && pcCase) {
    if (cooler.spec.type === 'air' && cooler.spec.heightMm > pcCase.spec.maxCoolerHeightMm) {
      addIssue(`风冷散热器高度 ${cooler.spec.heightMm}mm 超过机箱限高 ${pcCase.spec.maxCoolerHeightMm}mm。`, 'cooler-height');
    }
    if (cooler.spec.type === 'aio') {
      const rad = cooler.spec.radiatorMm;
      if (!(pcCase.spec.radiatorSupportMm ?? []).includes(rad)) {
        addIssue(`机箱不支持 ${rad}mm 水冷排（支持：${(pcCase.spec.radiatorSupportMm ?? []).join(' / ')}mm）。`, 'aio-radiator');
      }
    }
  }

  if (pcCase && psu) {
    if (pcCase.spec.psuType !== psu.spec.standard) {
      addIssue(`机箱需要 ${pcCase.spec.psuType} 电源，而所选电源是 ${psu.spec.standard}。`, 'psu-form-factor');
    }
  }

  if (psu && cpu) {
    const power = estimatePower(build);
    if (psu.spec.wattage < power.recommendedWatt) {
      addIssue(`电源额定 ${psu.spec.wattage}W 低于建议的 ${power.recommendedWatt}W（折算参考峰值功耗 ${power.peakWatt}W）。`, 'psu-wattage');
    }
    if (gpu && gpu.spec.tdp >= 250 && !psu.spec.atx3) {
      addWarn(`高端显卡建议使用带原生 ATX3.0 / 12VHPWR 的电源，当前电源未标注。`, 'psu-atx3');
    }
  }

  if (ssd && mb && String(ssd.spec.interface).includes('PCIe 5.0') && (mb.spec.pcieGen ?? 4) < 5) {
    addWarn(`主板仅支持 PCIe ${mb.spec.pcieGen ?? 4}.0，PCIe 5.0 固态会降速运行。`, 'ssd-pcie');
  }

  // 内存单条警告
  if (ram && (ram.spec.sticks ?? 1) === 1) {
    addWarn('单条内存无法组成双通道，游戏性能会受影响。', 'ram-single-channel');
  }

  // 主板供电/扩展提醒
  if (cpu && mb && (cpu.spec.tdp ?? 65) >= 120 && String(mb.spec.chipset).startsWith('A')) {
    addWarn(`入门 A 系列芯片组搭配 ${cpu.name} 可能存在供电瓶颈。`, 'mb-power');
  }

  return { ok: issues.length === 0, issues, warnings };
}

// 由本机检测结果生成升级建议
export function upgradeAdvice(detect) {
  const advice = [];
  const push = (level, title, detail) => advice.push({ level, title, detail });

  const cpus = detect?.CPU ?? [];
  const mems = detect?.Memory ?? [];
  const gpus = detect?.GPU ?? [];
  const disks = detect?.Disks ?? [];
  const os = detect?.OS?.[0];
  const cs = detect?.Computer?.[0];

  const totalMem = mems.reduce((s, m) => s + (Number(m.capacityGb) || 0), 0) || Number(cs?.totalMemoryGb) || 0;
  const memSpeed = Math.max(0, ...mems.map((m) => Number(m.configuredSpeed || m.speed) || 0));
  const memType = detect?.MemoryType ?? '';

  // CPU
  if (cpus.length) {
    const cpu = cpus[0];
    const name = cpu.name ?? '';
    if (/i5-12600KF/i.test(name)) {
      push('info', 'CPU 仍够用', `${name}（${cpu.cores}核${cpu.threads}线程）游戏性能不弱，当前瓶颈通常在显卡；生产力需求可考虑 14600KF/9700X 平台。`);
    } else if (cpu.cores >= 8) {
      push('info', 'CPU 核心数充足', `${name}（${cpu.cores}核${cpu.threads}线程）可继续使用。`);
    } else {
      push('warn', 'CPU 核心数偏少', `${name}（${cpu.cores}核${cpu.threads}线程）在多任务/新游戏下可能吃力，可考虑升级 6 核以上处理器。`);
    }
  }

  // 内存
  if (totalMem > 0) {
    if (totalMem < 16) {
      push('error', '内存容量不足', `当前约 ${totalMem.toFixed(1)}GB，建议升级到 16GB（2×8GB）或 32GB（2×16GB），双通道优先。`);
    } else if (totalMem <= 16) {
      if (mems.length === 1) {
        push('warn', '内存单通道', '当前只有一条内存，再加一条同规格内存组成双通道可提升游戏帧数。');
      } else {
        push('info', '内存 16GB 够用但可升级', '日常游戏够用；玩大型 3A、剪辑或多开建议升级到 32GB（16G×2）。');
      }
    } else {
      push('info', '内存容量充足', `当前约 ${totalMem.toFixed(1)}GB，无需升级。`);
    }
    if (memType === 'DDR4' || memSpeed > 0) {
      if (memSpeed > 0 && memSpeed < 2933 && memType !== 'DDR5') {
        push('warn', '内存频率偏低', `当前运行在 ${memSpeed}MHz，建议进 BIOS 开启 XMP/EXPO；若内存体质允许可换 3200MHz 或更高套条。`);
      } else if (memSpeed > 0 && memSpeed < 4800 && memType === 'DDR5') {
        push('warn', 'DDR5 频率偏低', `当前运行在 ${memSpeed}MHz，建议在 BIOS 开启 EXPO/XMP 到 6000MHz 甜点频率。`);
      }
    }
  }

  // 显卡
  if (gpus.length) {
    const gpu = gpus[0];
    const name = gpu.name ?? '';
    if (/RTX\s*30\d0/i.test(name)) {
      push('info', '显卡仍有[战斗力]', `${name} 在 1080P/2K 中画质仍可用；若想 2K 高刷/光追，可考虑 RTX 5070 / RX 9070 级别。`);
    } else if (/RTX\s*(40|50)\d0/i.test(name)) {
      push('info', '显卡较新', `${name} 无需升级。`);
    } else if (/GTX\s*(9|10|16)\d0|RX\s*(4|5)\d{2}|UHD|Intel.*Graphics/i.test(name)) {
      push('warn', '显卡较老', `${name} 应对新游戏较吃力，建议升级到 RTX 5060 / RX 9060 XT 级别。`);
    } else {
      push('info', '显卡可继续使用', `${name} 可满足当前需求。`);
    }
    push('info', '显存读数说明', '系统 Win32_VideoController 读到的显存上限约为 4GB（AdapterRAM 限制），以实际显卡型号为准。');
  } else {
    push('warn', '未检测到显卡', '未检测到显卡信息，请检查驱动。');
  }

  // 存储
  if (disks.length) {
    const totalDiskGb = disks.reduce((s, d) => s + (Number(d.sizeGb) || 0), 0);
    const hasSsd = disks.some((d) => /ssd|nvme/i.test(d.model ?? ''));
    if (!hasSsd) {
      push('warn', '缺少固态硬盘', '检测到均为机械硬盘，建议加装 1TB NVMe 固态作为系统盘。');
    } else if (totalDiskGb < 600) {
      push('warn', '存储容量偏小', `当前总容量约 ${totalDiskGb.toFixed(0)}GB，建议加装 1TB 以上 NVMe 固态。`);
    } else {
      push('info', '存储容量充足', `检测到 ${disks.length} 块硬盘，总计约 ${totalDiskGb.toFixed(0)}GB（接口类型由系统驱动上报，可能显示为 SCSI）。`);
    }
  }

  if (os && /Windows 10/i.test(os.caption ?? '')) {
    push('warn', '系统可升级', 'Windows 10 支持周期接近结束，建议升级到 Windows 11 以继续获得安全更新。');
  }
  if (detect?.Motherboard?.[0]?.manufacturer && /JGINYUE|精粤/i.test(detect.Motherboard[0].manufacturer + detect.Motherboard[0].product)) {
    push('info', '主板说明', '精粤/二三线主板 BIOS 选项相对简单，建议保守超频或保持默认设置，优先稳定性。');
  }

  return advice;
}
