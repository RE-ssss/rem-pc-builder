// 生成可部署到任意静态托管的 Rem装机参谋网页版目录 web/
// 用法：node scripts/build-web.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const ENGINE = ['parser', 'compat', 'recommend', 'fps', 'diy', 'xianyu', 'webprices', 'tiers'];
const noDownload = process.argv.includes('--no-download');
const APK_CANDIDATES = ['Rem装机参谋-Android-2.6.0.apk', 'Rem装机参谋-Android-2.5.0.apk', 'Rem装机参谋-Android-0.1.0.apk'];

function rimraf(dir) {
  if (!dir.startsWith(ROOT + path.sep) || path.basename(dir) !== 'web') throw new Error('拒绝清理非 web 目录: ' + dir);
  fs.rmSync(dir, { recursive: true, force: true });
}

if (!fs.existsSync(path.join(ROOT, 'public', 'index.html'))) throw new Error('找不到 public/index.html，请在项目根目录运行');
rimraf(WEB);
fs.mkdirSync(path.join(WEB, 'engine'), { recursive: true });
fs.mkdirSync(path.join(WEB, 'data'), { recursive: true });
if (!noDownload) fs.mkdirSync(path.join(WEB, 'download'), { recursive: true });

// 1) 静态前端资源
fs.cpSync(path.join(ROOT, 'public'), WEB, { recursive: true });

// 2) 纯浏览器引擎模块
for (const name of ENGINE) {
  fs.copyFileSync(path.join(ROOT, 'lib', name + '.mjs'), path.join(WEB, 'engine', name + '.mjs'));
}

// 3) 内置数据（配件库 + 行情走势 + 渠道报价 + 厂家用料 + 微信参考配置）
for (const name of ['parts.json', 'reference-builds.json', 'market.json', 'zhuoxing-prices.json', 'mfg.json', 'wechat-configs.json', 'price-index.json', 'price-check.json']) {
  const src = path.join(ROOT, 'data', name);
  if (!fs.existsSync(src)) { console.warn('警告：缺少数据文件 data/' + name); continue; }
  fs.copyFileSync(src, path.join(WEB, 'data', name));
}

// 4) 下载包（电脑版安装包 + 安卓版）；--no-download 时跳过
let exeName = '';
if (!noDownload) {
  const setups = fs.readdirSync(path.join(ROOT, 'dist')).filter((f) => /^Rem装机参谋-Setup-[\d.]+\.exe$/.test(f));
  setups.sort((a, c) => {
    const pa = a.match(/(\d+)\.(\d+)\.(\d+)/); const pc = c.match(/(\d+)\.(\d+)\.(\d+)/);
    if (!pa || !pc) return 0;
    for (let i = 1; i <= 3; i++) { const d = Number(pa[i]) - Number(pc[i]); if (d) return d; }
    return 0;
  });
  exeName = setups.pop() || '';
  if (exeName) fs.copyFileSync(path.join(ROOT, 'dist', exeName), path.join(WEB, 'download', exeName));
  else console.warn('警告：dist 下未找到 Windows 安装包');
}
let apkName = '';
for (const f of APK_CANDIDATES) {
  if (fs.existsSync(path.join(ROOT, 'dist', f))) { apkName = f; break; }
}
if (apkName && !noDownload) fs.copyFileSync(path.join(ROOT, 'dist', apkName), path.join(WEB, 'download', apkName));

// 5) 注入静态模式标记、相对路径、网页版说明/下载链接
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '2.7.2';
let html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
html = html.replace(/(href|src)="\/(?!\/)/g, '$1="./');
if (!html.includes('name="description"')) html = html.replace('<title>', '<meta name="description" content="Rem装机参谋网页版 —— 内置参考行情与手动报价，浏览器本地生成 PC 配置单、帧数预测与配置老虎机">\n  <title>');
html = html.replace(/<title>Rem装机参谋[\s\S]*?<\/title>/, `<title>Rem装机参谋 ${VERSION} 网页版 · PC 配置与比价</title>`);
html = html.replace('</head>', '  <script>window.__PCB_STATIC__ = true;</script>\n</head>');
// 顶栏注入下载入口（新 UI：tb-right 胶囊区）
if (!noDownload) html = html.replace('<div class="tb-right">',
  `<div class="tb-right">\n      <a class="tb-pill" href="./download.html" style="text-decoration:none" title="下载 Rem装机参谋 ${VERSION} 电脑版安装包">下载电脑版</a>`);
const banner = `<div class="glass web-banner" style="max-width:1100px;margin:10px auto 14px;padding:10px 16px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;font-size:13px;border-radius:16px">
        <span>网页版可直接在线使用：内置作者提供的批发报价单参考价、CPU/显卡天梯、显卡/内存/固态/主板真实价格走势与闲鱼大盘、厂家用料分析与 3D 装机预览；用内置参考行情 + 手动录入报价在浏览器本地生成兼容配置与方案对比。平台登录抓价、抖音评测与本机检测需电脑版。</span>
        <span style="display:flex;gap:8px;flex-wrap:wrap">
          ${noDownload ? '' : `<a class="primary small-btn" href="./download.html">下载电脑版 ${VERSION}</a>`}
          ${apkName && !noDownload ? `<a class="ghost small-btn" href="./download/${apkName}" download>下载安卓版</a>` : ''}
        </span>
      </div>\n      `;
html = html.replace('<main id="main" tabindex="-1">', banner + '<main id="main" tabindex="-1">');
fs.writeFileSync(path.join(WEB, 'index.html'), html, 'utf8');

// manifest 改相对路径，便于部署到任何子路径
let manifest = fs.readFileSync(path.join(WEB, 'manifest.webmanifest'), 'utf8');
manifest = manifest.replace('"id": "/"', '"id": "./"').replace('"start_url": "/"', '"start_url": "./"').replace('"scope": "/"', '"scope": "./"');
manifest = manifest.replace(/\/icons\//g, './icons/');
fs.writeFileSync(path.join(WEB, 'manifest.webmanifest'), manifest, 'utf8');

// 静态版专用 Service Worker：相对路径预缓存（含 webprices 与数据文件）
const SW = `// Rem装机参谋网页版 Service Worker（静态部署，相对路径）
const CACHE = 'pcb-web-shell-v2';
const SHELL = [
  './', './index.html', './styles.css', './app.js', './share.html', './share.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png',
  './images/rem.png', './images/douyin-avatar.jpg',
  './engine/parser.mjs', './engine/compat.mjs', './engine/recommend.mjs', './engine/fps.mjs', './engine/diy.mjs', './engine/xianyu.mjs', './engine/webprices.mjs', './engine/tiers.mjs',
  './data/parts.json', './data/reference-builds.json', './data/market.json', './data/zhuoxing-prices.json', './data/price-index.json', './data/mfg.json', './data/wechat-configs.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(SHELL.map(async (u) => {
      try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok) await cache.put(u, r.clone()); } catch {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('pcb-')).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/download/')) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(req); }
      catch { return (await caches.match('./index.html')) || (await caches.match('./')) || Response.error(); }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const fresh = await fetch(req);
      if (fresh.ok) (await caches.open(CACHE)).put(req, fresh.clone()).catch(() => {});
      return fresh;
    } catch {
      return new Response('', { status: 504 });
    }
  })());
});
`;
fs.writeFileSync(path.join(WEB, 'sw.js'), SW, 'utf8');

fs.writeFileSync(path.join(WEB, 'README.txt'), `Rem装机参谋 ${VERSION} 网页版（纯静态）
- 直接部署：把整个 web 文件夹上传到任意静态托管（Cloudflare Pages / Netlify / GitHub Pages / Surge / 自己的服务器）即可在线访问。
- 本地预览：node scripts/serve-web.mjs（或任意静态服务器指向 web 目录）。
- 功能：行情天梯（17 条真实价格走势、CPU/显卡天梯、闲鱼大盘、厂家用料分析）、作者提供的批发报价单参考价（2026-12-13）、浏览器本地生成配置（内置参考行情 + 本地手动/批量导入报价）、帧数预测、配置老虎机、3D 装机效果预览、参考配置与微信小程序配置、已保存方案（存浏览器 localStorage）。
- 平台登录抓价、抖音评测抓取、本机硬件检测需使用电脑版（download.html 分片下载页）。
`, 'utf8');

console.log('web 站点已生成:', WEB);
const total = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((s, d) => s + (d.isDirectory() ? total(path.join(dir, d.name)) : fs.statSync(path.join(dir, d.name)).size), 0);
console.log('文件总大小:', (total(WEB) / 1048576).toFixed(1), 'MB', '| exe:', exeName || '无', '| apk:', apkName || '无');
