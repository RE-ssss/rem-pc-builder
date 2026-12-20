const { app, BrowserWindow } = require('electron');
const { writeFileSync, mkdirSync } = require('node:fs');
const { resolve } = require('node:path');
const ROOT = resolve(__dirname, '..');
const OUT = resolve(ROOT, 'work/shots');
mkdirSync(OUT, { recursive: true });
const BASE = process.env.SHOT_BASE || 'http://127.0.0.1:4173/';
const SHOTS = (process.env.SHOT_LIST || 'plan,market:trend,market:tier,market:mfg,quotes,reference').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 980, show: false, backgroundColor: '#eef2f8' });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  await win.loadURL(BASE);
  await sleep(2500);
  for (const spec of SHOTS) {
    const [tab, sub] = spec.split(':');
    await win.webContents.executeJavaScript(`(() => { const b = document.querySelector('.nav-btn[data-tab="${tab}"]'); if (b) b.click(); return true; })()`);
    await sleep(600);
    if (sub) {
      await win.webContents.executeJavaScript(`(() => { const s = document.querySelector('#marketSeg [data-mk="${sub}"]'); if (s) s.click(); return true; })()`);
    }
    await sleep(sub === 'mfg' ? 3500 : 1800);
    const img = await win.webContents.capturePage();
    const name = spec.replace(':', '-') + '.png';
    writeFileSync(resolve(OUT, name), img.toPNG());
    console.log('shot', name);
  }
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
