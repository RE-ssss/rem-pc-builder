// 装机参谋测试：node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog, loadQuotes, loadReferenceBuilds, DATA_DIR } from '../lib/store.mjs';
import { parseBudget, parseRequest } from '../lib/parser.mjs';
import { generatePlans, enrichReferenceBuilds, buildToMarkdown } from '../lib/recommend.mjs';
import { checkBuild, estimatePower, upgradeAdvice } from '../lib/compat.mjs';
import { importQuotesText, computePartStats, resolvePartId, adapterStatuses, priceCatalog, PLATFORMS } from '../lib/quotes.mjs';
import { verifySignature, parseWechatXml, buildTextReply, answerWechatText } from '../lib/wechat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quotesFile = path.join(DATA_DIR, 'quotes.json');

test('parseBudget 识别预算并排除分辨率', () => {
  assert.equal(parseBudget('预算8000 白色海景房'), 8000);
  assert.equal(parseBudget('8k 游戏 颜值优先'), 8000);
  assert.equal(parseBudget('预算 1.2万 剪辑'), 12000);
  assert.equal(parseBudget('5000 2K游戏 性能优先'), 5000);
  assert.equal(parseBudget('4000 4K显示器 办公'), 4000);
  assert.equal(parseBudget('2K显示器 6000预算'), 6000);
  assert.equal(parseBudget('没有预算数字'), null);
});

test('parseRequest 解析用途/侧重/配色/配件', () => {
  const req = parseRequest('预算8000 白色海景房 颜值优先 打游戏 带显示器');
  assert.equal(req.budget, 8000);
  assert.equal(req.usage, 'gaming');
  assert.equal(req.priority, 'aesthetic');
  assert.equal(req.color, 'white');
  assert.equal(req.caseType, 'sea');
  assert.equal(req.includeMonitor, true);
  assert.equal(parseRequest('3000 办公 稳定').priority, 'stability');
  assert.equal(parseRequest('5000 剪辑').usage, 'content');
});

test('生成配置单满足预算且兼容', () => {
  const { parts } = loadCatalog();
  for (const text of ['预算8000 白色海景房 颜值优先 打游戏', '5000 2K游戏 性能优先', '3000 办公 稳定优先', '10000 剪辑 带显示器', '15000 游戏 带显示器 外设']) {
    const req = parseRequest(text);
    const r = generatePlans(parts, req);
    assert.equal(r.ok, true, text);
    assert.ok(r.plans.length >= 1);
    for (const plan of r.plans) {
      assert.ok(plan.total <= plan.budget * 1.02, `${text} ${plan.label} total=${plan.total}`);
      assert.equal(plan.compatibility.ok, true, `${text} ${plan.label} issues=${JSON.stringify(plan.compatibility.issues)}`);
      assert.ok(plan.items.cpu && plan.items.mb && plan.items.ram && plan.items.ssd && plan.items.psu && plan.items.case, `${text} 缺少必选件`);
      if (req.usage !== 'office') assert.ok(plan.items.gpu, `${text} 缺少显卡`);
      else assert.equal(plan.items.gpu, undefined, `${text} 办公不应配独显`);
      assert.ok(plan.power.recommendedWatt >= 450);
    }
  }
});

test('颜值优先选白色主题；办公不配独显', () => {
  const { parts } = loadCatalog();
  const white = generatePlans(parts, parseRequest('8000 白色海景房 颜值优先 打游戏')).plans[0];
  assert.equal(white.items.case.color, 'white');
  assert.equal(white.items.gpu.color, 'white');
  const office = generatePlans(parts, parseRequest('3000 办公 稳定优先')).plans[0];
  assert.equal(office.items.gpu, undefined);
});

test('compat 检测内存/CPU 插槽与电源', () => {
  const { parts } = loadCatalog();
  const by = (id) => parts.find((p) => p.id === id);
  const bad = { cpu: by('amd-r5-7500f'), mb: by('mb-b650m-snowdream'), ram: by('ram-ddr4-32g-3200-silver'), psu: by('psu-650w-7500f') };
  const chk = checkBuild(bad);
  assert.equal(chk.ok, false);
  assert.ok(chk.issues.some((i) => /DDR|不支持/.test(i.message)));
  const pw = estimatePower({ cpu: by('amd-r5-7500f'), gpu: by('gpu-rtx5060-8g-ultraw'), mb: by('mb-b650m-snowdream'), ram: by('ram-ddr5-32g-6000-silver'), psu: by('psu-650w-7500f') });
  assert.ok(pw.peakWatt > 0 && pw.recommendedWatt >= 450);
});

test('参考配置可匹配并生成 Markdown', () => {
  const { parts } = loadCatalog();
  const refs = loadReferenceBuilds();
  const matched = enrichReferenceBuilds(parts, refs, parseRequest('8000 游戏'));
  assert.ok(matched.length >= 1);
  const r = generatePlans(parts, parseRequest('8000 游戏'));
  const md = buildToMarkdown(r.plans[0]);
  assert.match(md, /配置单/);
  assert.match(md, /合计参考价/);
  assert.match(md, /非实时/);
});

test('多平台报价均价、稳健过滤与过期判断', () => {
  const part = { id: 'x', name: '测试件', price: 100 };
  const stats = computePartStats(part, [
    { partId: 'x', platform: '京东', price: 100, date: '2026-12-14' },
    { partId: 'x', platform: '京东', price: 110, date: '2026-12-14' },
    { partId: 'x', platform: '淘宝', price: 105, date: '2026-12-14' },
    { partId: 'x', platform: '闲鱼', price: 9999, date: '2026-12-14' },
  ]);
  assert.equal(stats.count, 4);
  assert.equal(stats.effectivePrice, 105);
  assert.equal(stats.byPlatform['京东'].avg, 105);
  assert.equal(stats.stale, false);
  const stale = computePartStats(part, [{ partId: 'x', platform: '京东', price: 100, date: '2020-01-01' }]);
  assert.equal(stale.stale, true);
  assert.equal(computePartStats(part, []).source, 'reference');
});

test('报价导入：自然格式、分隔格式、歧义与错误', () => {
  const { parts } = loadCatalog();
  const backup = readFileSync(quotesFile, 'utf8');
  try {
    writeFileSync(quotesFile, JSON.stringify({ meta: {}, quotes: [] }, null, 2), 'utf8');
    const r = importQuotesText(parts, '淘宝 TiPlus7100 1TB 529\n京东 7500F 779\n拼多多 RTX 5060 2699\namd-r5-7500f, 京东, 699, https://jd.com/x\n没有价格的行');
    assert.ok(r.added.length >= 3);
    const added = r.added.map((q) => q.partId);
    assert.ok(added.includes('ssd-nvme-1tb-gen4'));
    assert.ok(added.includes('amd-r5-7500f'));
    assert.ok(r.errors.some((e) => e.error === '无法识别价格'));
    assert.equal(resolvePartId(parts, '7500F').partId, 'amd-r5-7500f');
    assert.equal(resolvePartId(parts, '不存在的型号').partId, null);
    const q = loadQuotes();
    assert.ok(q.quotes.length >= 3);
    const first = parts.find((p) => p.id === 'amd-r5-7500f');
    const priced = priceCatalog([first], q.quotes)[0];
    assert.ok(priced.priceStats.count >= 2);
  } finally {
    writeFileSync(quotesFile, backup, 'utf8');
  }
});

test('平台适配器状态结构完整', () => {
  const list = adapterStatuses();
  assert.ok(list.length >= 5);
  for (const a of list) {
    assert.ok(a.id && a.name && a.platform && typeof a.configured === 'boolean' && a.hint);
  }
  assert.deepEqual(PLATFORMS.slice(0, 4), ['京东', '淘宝', '拼多多', '闲鱼']);
});

test('upgradeAdvice 针对本机检测给出建议', () => {
  const advice = upgradeAdvice({
    CPU: [{ name: '12th Gen Intel(R) Core(TM) i5-12600KF', cores: 10, threads: 16 }],
    Memory: [{ capacityGb: 8, configuredSpeed: 2667, speed: 2667 }, { capacityGb: 8, configuredSpeed: 2667 }],
    MemoryType: 'DDR4',
    GPU: [{ name: 'NVIDIA GeForce RTX 3070', vramMb: 4095 }],
    Disks: [{ model: 'kimtigo SSD 1TB', sizeGb: 953.9 }, { model: 'SKHynix_HFS512GEJ4X112N', sizeGb: 476.9 }],
    OS: [{ caption: 'Microsoft Windows 11 专业版', version: '10.0.26300', arch: '64-bit' }],
    Computer: [{ totalMemoryGb: 15.8 }],
  });
  assert.ok(advice.length >= 4);
  assert.ok(advice.some((a) => /内存/.test(a.title)));
  assert.ok(advice.some((a) => /CPU/.test(a.title)));
});

test('微信公众号签名、XML 解析与回复', async () => {
  // 已知 sha1 测试：token=abc, timestamp=123, nonce=456
  const { createHash } = await import('node:crypto');
  const sig = createHash('sha1').update(['123', '456', 'abc'].sort().join('')).digest('hex');
  assert.equal(verifySignature('abc', sig, '123', '456'), true);
  assert.equal(verifySignature('abc', 'bad', '123', '456'), false);
  const xml = '<xml><ToUserName><![CDATA[to]]></ToUserName><FromUserName><![CDATA[from]]></FromUserName><MsgType><![CDATA[text]]></MsgType><Content><![CDATA[配置 8000 游戏 颜值]]></Content></xml>';
  const msg = parseWechatXml(xml);
  assert.equal(msg.msgType, 'text');
  assert.equal(msg.content, '配置 8000 游戏 颜值');
  const reply = buildTextReply({ toUser: msg.fromUser, fromUser: msg.toUser, content: 'hi' });
  assert.match(reply, /<ToUserName><!\[CDATA\[from\]\]><\/ToUserName>/);
  assert.match(reply, /<Content><!\[CDATA\[hi\]\]><\/Content>/);
});

test('微信公众号文本指令生成配置单', async () => {
  const reply = await answerWechatText('配置 8000 游戏 颜值');
  assert.match(reply, /CPU/);
  assert.match(reply, /合计/);
  const help = await answerWechatText('帮助');
  assert.match(help, /配置 8000/);
});
