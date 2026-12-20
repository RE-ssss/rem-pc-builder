// 本机硬件检测：通过 PowerShell CIM 读取（仅 Windows；失败时返回明确错误）
import { spawn } from 'node:child_process';

function psScript() {
  return `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$out = [ordered]@{}
function MemType($t) {
  switch ([int]$t) {
    20 { 'DDR' } 21 { 'DDR2' } 24 { 'DDR3' } 26 { 'DDR4' } 34 { 'DDR5' }
    default { '' }
  }
}
$out.CPU = @(Get-CimInstance Win32_Processor | ForEach-Object { [ordered]@{ name = "$($_.Name)".Trim(); cores = $_.NumberOfCores; threads = $_.NumberOfLogicalProcessors; maxClockMhz = $_.MaxClockSpeed } })
$out.Memory = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object { [ordered]@{ manufacturer = "$($_.Manufacturer)".Trim(); partNumber = "$($_.PartNumber)".Trim(); capacityGb = [math]::Round($_.Capacity / 1GB, 1); speed = $_.Speed; configuredSpeed = $_.ConfiguredClockSpeed; slot = $_.DeviceLocator; memoryType = MemType $_.SMBIOSMemoryType } })
$out.MemoryType = ($out.Memory | Where-Object { $_.memoryType } | Select-Object -First 1).memoryType
$out.GPU = @(Get-CimInstance Win32_VideoController | ForEach-Object { [ordered]@{ name = "$($_.Name)".Trim(); vramMb = if ($_.AdapterRAM) { [math]::Round($_.AdapterRAM / 1MB) } else { 0 }; driver = $_.DriverVersion } })
$out.Motherboard = @(Get-CimInstance Win32_BaseBoard | ForEach-Object { [ordered]@{ manufacturer = "$($_.Manufacturer)".Trim(); product = "$($_.Product)".Trim() } })
$out.Disks = @(Get-CimInstance Win32_DiskDrive | ForEach-Object { [ordered]@{ model = "$($_.Model)".Trim(); sizeGb = [math]::Round($_.Size / 1GB, 1); interface = "$($_.InterfaceType)".Trim(); mediaType = "$($_.MediaType)".Trim() } })
$out.OS = @(Get-CimInstance Win32_OperatingSystem | ForEach-Object { [ordered]@{ caption = "$($_.Caption)".Trim(); version = "$($_.Version)".Trim(); arch = "$($_.OSArchitecture)".Trim() } })
$out.Computer = @(Get-CimInstance Win32_ComputerSystem | ForEach-Object { [ordered]@{ manufacturer = "$($_.Manufacturer)".Trim(); model = "$($_.Model)".Trim(); totalMemoryGb = [math]::Round($_.TotalPhysicalMemory / 1GB, 1) } })
$out | ConvertTo-Json -Depth 6 -Compress
`;
}

export function detectHardware() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, error: '本机配置检测目前仅支持 Windows（依赖 PowerShell CIM）。' });
      return;
    }
    const encoded = Buffer.from(psScript(), 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      windowsHide: true,
      timeout: 40000,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (payload) => { if (settled) return; settled = true; resolve(payload); };
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', (err) => finish({ ok: false, error: `无法启动 PowerShell：${err.message}` }));
    child.on('timeout', () => { try { child.kill(); } catch {} finish({ ok: false, error: '硬件检测超时（40 秒）。' }); });
    child.on('close', (code) => {
      const text = stdout.trim();
      if (!text) {
        finish({ ok: false, error: `硬件检测失败，无输出（退出码 ${code}）：${stderr.slice(0, 300)}` });
        return;
      }
      try {
        const start = text.indexOf('{');
        const data = JSON.parse(text.slice(start));
        // 归一化：所有数组字段保证是数组
        for (const k of ['CPU', 'Memory', 'GPU', 'Motherboard', 'Disks', 'OS', 'Computer']) {
          if (!Array.isArray(data[k])) data[k] = data[k] ? [data[k]] : [];
        }
        data.MemoryType = data.MemoryType || (data.Memory[0]?.memoryType ?? '');
        data.warnings = [];
        if (code !== 0) data.warnings.push(`PowerShell 退出码 ${code}，但已解析到 JSON 结果。`);
        if (data.GPU?.some((g) => Number(g.vramMb) === 4095 || Number(g.vramMb) === 4096)) {
          data.warnings.push('Win32_VideoController 的 AdapterRAM 读数上限约 4GB，实际显存请以显卡型号为准。');
        }
        if (data.Disks?.some((d) => d.interface === 'SCSI')) {
          data.warnings.push('NVMe/SSD 可能被驱动上报为 SCSI，接口类型仅供参考。');
        }
        finish({ ok: true, data });
      } catch (err) {
        finish({ ok: false, error: `解析硬件检测结果失败：${err.message}`, raw: text.slice(0, 500) });
      }
    });
  });
}
