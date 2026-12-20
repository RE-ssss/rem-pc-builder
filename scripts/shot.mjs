// 用 Electron 无头截图：node_modules/.bin/electron scripts/shot.mjs
// 需要先启动 node server.mjs（默认 http://127.0.0.1:4173）
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
const { app, BrowserWindow } = createRequire(import.meta.url)('electron');
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'work/shots');
mkdirSync(OUT, { recursive: true });
const BASE = process.env.SHOT_BASE || 'http://127.0.0.1:4173/';
const SHOTS = (process.env.SHOT_LIST || 'plan,market:trend,market:tier,market:mfg,quotes,reference').split(',');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.commandLine.appendSwitch('high-dpi-support', '1');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440, height: 980, show: false, backgroundColor: '#eef2f8',
    webPreferences: { offscreen: false, backgroundThrottling: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  await win.loadURL(BASE);
  await sleep(2500);

  for (const spec of SHOTS) {
    const [tab, sub] = spec.split(':');
    await win.webContents.executeJavaScript(`(() => {
      const b = document.querySelector('.nav-btn[data-tab="${tab}"]'); if (b) b.click();
      ${sub ? `setTimeout(() => { const s = document.querySelector('#marketSeg [data-mk="${sub}"]'); if (s) s.click(); }, 300);` : ''}
      return true;
    })()`);
    await sleep(sub === 'mfg' ? 3200 : 1800);
    const img = await win.webContents.capturePage();
    const name = spec.replace(':', '-') + '.png';
    writeFileSync(resolve(OUT, name), img.toPNG());
    console.log('shot', name, Math.round(img.getSize().width) + 'x' + Math.round(img.getSize().height));
  }
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
