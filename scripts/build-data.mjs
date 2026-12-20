// 生成 data/parts.json 与 data/reference-builds.json
import { writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { parts as seedParts } from '../data/parts.seed.mjs';
import { deriveProsCons } from '../lib/notes.mjs';

/* 渠道基准价：data/price-baseline.json 优先于种子价，并记录来源 */
const basePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'price-baseline.json');
let baseline = null;
try { baseline = JSON.parse(readFileSync(basePath, 'utf8')); } catch { baseline = null; }
const baseMap = new Map((baseline?.items ?? []).map((b) => [b.id, b]));

const parts = seedParts.map((p) => {
  const out = { ...p };
  const b = baseMap.get(p.id);
  if (b) {
    out.seedPrice = p.price;
    out.price = b.price;
    out.priceRange = b.range ?? [Math.round(b.price * 0.92), Math.round(b.price * 1.1)];
    out.priceBasis = b.basis;
    out.priceSource = b.sourceLabel;
    out.priceSourceLabel = b.sourceLabel;
    out.priceRef = b.ref || '';
    out.priceDate = baseline?.meta?.asOf ?? '2026-12-17';
  } else {
    out.priceBasis = 'estimate';
    out.priceSource = '综合参考行情（未取到该型号渠道价）';
    out.priceSourceLabel = out.priceSource;
    out.priceDate = '2026-12-17';
  }
  if (out.pros && out.cons) return out;
  const { pros, cons } = deriveProsCons(out);
  return { ...out, pros, cons };
});

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'data');

const meta = {
  updatedAt: '2026-12-17',
  referenceDate: '2026-12-17',
  currency: 'CNY',
  note: '零件基准价优先取昆明Excel 报价单 2026-12-13 渠道报价（data/price-baseline.json），二级取公开行情指数折算，未取到渠道价的标为「折算参考」。每个零件带 priceBasis / priceSource / priceRef，界面如实展示来源。',
  priceSources: [
    '昆明Excel 报价单电脑批发平台 2026-12-13 综合报价（Excel，1927 条，见 data/zhuoxing-prices.json）',
    'vramglass DDR5 / 显卡行情（2026-12-17）',
    'ComponentPrices 历史价格指数（2026-12-17）',
    'GPUVram 闲鱼二手行情快照（2026-12-12）',
    '公开电商页面标价整理',
  ],
};

writeFileSync(path.join(dataDir, 'parts.json'), JSON.stringify({ meta, parts }, null, 2), 'utf8');

const referenceBuilds = [
  {
    id: 'ref-office-2500',
    title: '2500 元 办公/家用 核显主机',
    budget: 2500,
    usage: 'office',
    source: '参考公开入门核显配置思路整理',
    sourceUrl: '',
    date: '2026-12-14',
    note: '无独显，5600G 核显 + 16GB 双通道 + 1TB PCIe4 固态，办公影音流畅。',
    parts: {
      cpu: 'amd-r5-5600g', mb: 'mb-b550m-pro-vdh', ram: 'ram-ddr4-16g-3200',
      ssd: 'ssd-nvme-1tb-gen4', psu: 'psu-550w-bronze', case: 'case-xianma-pingtouge-m1',
      cooler: 'cooler-stock',
    },
    highlights: ['核显免独显', '省电静音', 'PM2 低成本'],
    aesthetic: 42, stability: 82, performance: 55,
  },
  {
    id: 'ref-game-4500',
    title: '4500 元 1080P 入门游戏',
    budget: 4500,
    usage: 'gaming',
    source: '参考 ZOL 2026-12 入门游戏配置',
    sourceUrl: 'https://zol.zol.com.cn/',
    date: '2026-12-14',
    note: 'i5-12400F + RTX 5050 8G，1080P 主流网游/轻度 3A 够用。',
    parts: {
      cpu: 'intel-i5-12400f', mb: 'mb-h610m-k-d4', ram: 'ram-ddr4-16g-3200',
      gpu: 'gpu-rtx5050-8g', ssd: 'ssd-nvme-1tb-gen4', psu: 'psu-550w-bronze',
      case: 'case-xianma-pingtouge-m1', cooler: 'cooler-stock',
    },
    highlights: ['1080P 主流网游', '预算紧凑', '后期可加内存'],
    aesthetic: 42, stability: 82, performance: 68,
  },
  {
    id: 'ref-white-8000',
    title: '8000 元 白色海景房 2K 游戏',
    budget: 8000,
    usage: 'gaming',
    source: '参考 ZOL 2026-12 7500F 配置（改白色主题）',
    sourceUrl: '',
    date: '2026-12-14',
    note: '7500F + RTX 5060 Ultra W 白色 + 白色海景房机箱 + 2TB 固态，颜值性能兼顾。',
    parts: {
      cpu: 'amd-r5-7500f', mb: 'mb-b650m-snowdream', ram: 'ram-ddr5-32g-6000-silver',
      gpu: 'gpu-rtx5060-8g-ultraw', ssd: 'ssd-nvme-2tb-gen4', psu: 'psu-750w-white',
      case: 'case-hangjia-s960-white', cooler: 'cooler-thermalright-ak400-white',
      fan: 'fan-thermalright-tlc12cw-3pack',
    },
    highlights: ['白色主题', '32GB DDR5', '2TB 固态', '海景房 4 风扇'],
    aesthetic: 90, stability: 82, performance: 78,
  },
  {
    id: 'ref-game-10000',
    title: '10000 元 2K 高刷 性能主机',
    budget: 10000,
    usage: 'gaming',
    source: '参考 ZOL 2026-12 9600X 配置',
    sourceUrl: '',
    date: '2026-12-14',
    note: '9600X + RX 9070 GRE，2K 高刷游戏性价比组合。',
    parts: {
      cpu: 'amd-r5-9600x', mb: 'mb-b650m-gaming-plus-wifi', ram: 'ram-ddr5-32g-6000-silver',
      gpu: 'gpu-rx9070gre-12g', ssd: 'ssd-nvme-1tb-990pro', psu: 'psu-750w-gold',
      case: 'case-msi-mag-forge-m100r', cooler: 'cooler-thermalright-pa120-se',
    },
    highlights: ['2K 高刷', 'PCIe4 旗舰固态', '双塔风冷'],
    aesthetic: 62, stability: 86, performance: 92,
  },
  {
    id: 'ref-game-15000',
    title: '15000 元 2K 高刷 游戏钢炮',
    budget: 15000,
    usage: 'gaming',
    source: '参考公开高端游戏配置思路整理',
    sourceUrl: '',
    date: '2026-12-14',
    note: '9800X3D + RX 9070 白色超白金，2K 高刷游戏天花板级别。',
    parts: {
      cpu: 'amd-r7-9800x3d', mb: 'mb-b650m-mortar-wifi', ram: 'ram-ddr5-32g-6400-rgb-white',
      gpu: 'gpu-rx9070-16g-white', ssd: 'ssd-nvme-2tb-gen4', psu: 'psu-850w-white',
      case: 'case-jonsbo-d31-white', cooler: 'cooler-valkyrie-a360w',
      fan: 'fan-thermalright-tlc12cw-3pack',
    },
    highlights: ['游戏神U', '360 白色水冷', '16GB 显存', '2K 高刷'], aesthetic: 90, stability: 86, performance: 100,
  },
];

const douyinFetchedAt = '2026-12-14';
const douyinSrc = (merchant, title, url, articleUrl, publishedAt) => ({
  platform: '抖音商城', merchant, title, url, articleUrl, publishedAt, fetchedAt: douyinFetchedAt,
});
// 抖音商城官方旗舰店 / 公开报道收录的配置单（范围 2000-25000，来源为 2026-10 至 2026-12 公开报道，非实时成交价）
referenceBuilds.push(
  {
    id: 'ref-douyin-pansheng-9600x-3000', title: '攀升 9600X 主机（抖音 3000 元档）', budget: 3000, usage: 'gaming',
    source: 'IT之家 2026-10-14 报道（整理自抖音商品页）· 攀升官方旗舰店', sourceAccount: '攀升官方旗舰店',
    sourceType: '抖音商城', date: '2026-10-14', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3532663206046740739&origin_type=604',
    note: '页面价 3000 元档，平台大额券满 3000 减 420；详情页 11 档，低档为 DDR4，DDR5 从配置七起；标题 9600X/5060Ti 不是每档配置。',
    partDetails: [
      { cat: 'cpu', partId: 'amd-r5-9600x', name: 'AMD 锐龙 5 9600X', spec: 'Zen5 平台，65W', source: douyinSrc('攀升官方旗舰店', '9600X 主机（3000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3532663206046740739&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'gpu', partId: 'gpu-rtx5060-8g-techan', name: 'RTX 5060（报道：标题上 9600X / 5060 Ti 只是中间档）', source: douyinSrc('攀升官方旗舰店', '9600X 主机（3000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3532663206046740739&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
    ],
    highlights: ['抖音官方旗舰店', '满3000减420'], aesthetic: 55, stability: 75, performance: 72,
  },
  {
    id: 'ref-douyin-pansheng-14600kf-4000', title: '攀升 X2·暴风雪 i5-14600KF 主机（抖音 4000 元档）', budget: 4000, usage: 'gaming',
    source: 'IT之家 2026-10-14 报道（整理自抖音商品页）· 攀升官方旗舰店', sourceAccount: '攀升官方旗舰店',
    sourceType: '抖音商城', date: '2026-10-14', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3677890313818603752&origin_type=604',
    note: '页面价 4000 元档，券后 3000 元档；i5-14600KF 14 核 20 线程 + RTX 5060 Ti + 32G 内存 + 1T 固态，6 档配置，配置五/六为 5060 Ti；整机三年质保、365 天上门、7 天保价。',
    partDetails: [
      { cat: 'cpu', partId: 'intel-i5-14600kf', name: 'Intel 酷睿 i5-14600KF', spec: '14核20线程', source: douyinSrc('攀升官方旗舰店', 'X2·暴风雪 i5-14600KF 主机（4000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3677890313818603752&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'gpu', partId: 'gpu-rtx5060ti-8g', name: 'RTX 5060 Ti（配置五/六）', source: douyinSrc('攀升官方旗舰店', 'X2·暴风雪 i5-14600KF 主机（4000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3677890313818603752&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'ram', partId: 'ram-ddr4-32g-3200-silver', name: '32G 内存（报道未注明代数/频率）', source: douyinSrc('攀升官方旗舰店', 'X2·暴风雪 i5-14600KF 主机（4000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3677890313818603752&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'ssd', partId: 'ssd-nvme-1tb-gen4', name: '1T 固态（报道未注明型号）', source: douyinSrc('攀升官方旗舰店', 'X2·暴风雪 i5-14600KF 主机（4000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3677890313818603752&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
    ],
    highlights: ['三年质保', '30天上门/保价'], aesthetic: 58, stability: 82, performance: 80,
  },
  {
    id: 'ref-douyin-pansheng-270k-8000', title: '攀升 Ultra 7 270K Plus 主机（抖音 8000 元档）', budget: 8000, usage: 'allround',
    source: 'IT之家 2026-10-14 报道（整理自抖音商品页）· 攀升官方旗舰店', sourceAccount: '攀升官方旗舰店',
    sourceType: '抖音商城', date: '2026-10-14', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3789385313311392049&origin_type=604',
    note: 'Ultra 7 270K Plus 24 核 24 线程、睿频 5.5GHz，微星 Z890，乔思伯 X400 海景房，全系 1T PCIe5.0 固态 + 360 水冷；4 档里一档无显卡，另三档为 5060Ti / 5070 / 5070Ti。',
    partDetails: [
      { cat: 'cpu', name: 'Intel Core Ultra 7 270K Plus', spec: '24核24线程，睿频最高5.5GHz（目录暂未收录该型号）', source: douyinSrc('攀升官方旗舰店', 'Ultra 7 270K Plus 主机（8000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3789385313311392049&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'mb', name: '微星 Z890 主板', source: douyinSrc('攀升官方旗舰店', 'Ultra 7 270K Plus 主机（8000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3789385313311392049&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'case', name: '乔思伯 X400 海景房', source: douyinSrc('攀升官方旗舰店', 'Ultra 7 270K Plus 主机（8000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3789385313311392049&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'ssd', partId: 'ssd-nvme-1tb-gen5', name: '1T PCIe 5.0 固态', source: douyinSrc('攀升官方旗舰店', 'Ultra 7 270K Plus 主机（8000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3789385313311392049&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'gpu', partId: 'gpu-rtx5070-12g', name: '可选 5060Ti / 5070 / 5070Ti（本档仅列档位）', source: douyinSrc('攀升官方旗舰店', 'Ultra 7 270K Plus 主机（8000 元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3789385313311392049&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
    ],
    highlights: ['海景房', 'PCIe5 固态', '360水冷'], aesthetic: 82, stability: 80, performance: 86,
  },
  {
    id: 'ref-douyin-pansheng-9800x3d-13000', title: '攀升 9800X3D 主机（抖音 1.3 万元档）', budget: 13000, usage: 'gaming',
    source: 'IT之家 2026-10-14 报道（整理自抖音商品页）· 攀升官方旗舰店', sourceAccount: '攀升官方旗舰店',
    sourceType: '抖音商城', date: '2026-10-14', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3764703287278961059&origin_type=604',
    note: '页面价 1.3 万元档，券后 1.2 万元档；锐龙 7 9800X3D（104MB 游戏缓存），华硕 B850M，360 水冷，几何未来 Model 3 哪吒；4 档从华硕 5060 Ti 到七彩虹 5080（5070 Ti 对应配置三）；配置二起 32G 内存 + PCIe5.0 固态。',
    partDetails: [
      { cat: 'cpu', partId: 'amd-r7-9800x3d', name: 'AMD 锐龙 7 9800X3D', source: douyinSrc('攀升官方旗舰店', '9800X3D 主机（1.3 万元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3764703287278961059&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'gpu', partId: 'gpu-rtx5080-16g', name: '可选 5060Ti / 5070Ti / 5080（档位不同）', source: douyinSrc('攀升官方旗舰店', '9800X3D 主机（1.3 万元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3764703287278961059&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'mb', name: '华硕 B850M 主板', source: douyinSrc('攀升官方旗舰店', '9800X3D 主机（1.3 万元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3764703287278961059&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'cooler', name: '360 水冷', source: douyinSrc('攀升官方旗舰店', '9800X3D 主机（1.3 万元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3764703287278961059&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
      { cat: 'case', name: '几何未来 Model 3 哪吒', source: douyinSrc('攀升官方旗舰店', '9800X3D 主机（1.3 万元档）', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3764703287278961059&origin_type=604', 'https://it.ithome.com/archiver/1/012/873.htm', '2026-10-14T14:51:19+08:00') },
    ],
    highlights: ['9800X3D', '360水冷', '可约直播装机'], aesthetic: 80, stability: 82, performance: 96,
  },
  {
    id: 'ref-douyin-wanli-14600kf-7199', title: '万丽 卷王2号 星云 RTX 5060 Ti 8G + i5-14600KF（配置6）', budget: 7199, usage: 'gaming',
    source: '太平洋科技 2026-10-19 报道（整理自抖音活动）· 万丽DIY电脑旗舰店', sourceAccount: '万丽DIY电脑旗舰店',
    sourceType: '抖音商城', date: '2026-10-19', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3845439021845184916&origin_type=604',
    note: '配置6性价比款：日常价 7999 元，活动价 7199 元（配置7 电竞旗舰配件款日常 8799、活动 7999）。海景房整机。',
    partDetails: [
      { cat: 'cpu', partId: 'intel-i5-14600kf', name: 'Intel 酷睿 i5-14600KF', source: douyinSrc('万丽DIY电脑旗舰店', '卷王2号 配置6 性价比款', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3845439021845184916&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
      { cat: 'gpu', name: '万丽 星云 RTX 5060 Ti 8G', source: douyinSrc('万丽DIY电脑旗舰店', '卷王2号 配置6 性价比款', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3845439021845184916&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
      { cat: 'case', partId: 'case-hangjia-s960-white', name: '海景房机箱（报道未注明型号）', source: douyinSrc('万丽DIY电脑旗舰店', '卷王2号 配置6 性价比款', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3845439021845184916&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
    ],
    highlights: ['抖音活动价', '海景房'], aesthetic: 78, stability: 72, performance: 80,
  },
  {
    id: 'ref-douyin-wanli-9600x-7799', title: '万丽 卷王3号 星云 RTX 5060 Ti 8G + 9700X/9600X（配置7）', budget: 7799, usage: 'gaming',
    source: '太平洋科技 2026-10-19 报道（整理自抖音活动）· 万丽DIY电脑旗舰店', sourceAccount: '万丽DIY电脑旗舰店',
    sourceType: '抖音商城', date: '2026-10-19', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3845590558793924735&origin_type=604',
    note: '配置7 高帧主流款：日常价 8599 元，活动价 7799 元；标题写 R7 9700X/R5 9600X；配置8 高帧电竞款日常 9499、活动 8699。',
    partDetails: [
      { cat: 'cpu', partId: 'amd-r5-9600x', name: 'AMD 锐龙 5 9600X 或 R7 9700X（按档位）', source: douyinSrc('万丽DIY电脑旗舰店', '卷王3号 配置7 高帧主流款', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3845590558793924735&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
      { cat: 'gpu', name: '万丽 星云 RTX 5060 Ti 8G', source: douyinSrc('万丽DIY电脑旗舰店', '卷王3号 配置7 高帧主流款', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3845590558793924735&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
    ],
    highlights: ['抖音活动价', '5060Ti'], aesthetic: 76, stability: 74, performance: 84,
  },
  {
    id: 'ref-douyin-wanli-9800x3d-5070-14499', title: '万丽 雪狐 RTX 5070 + R7 9800X3D 旗舰海景房', budget: 14499, usage: 'gaming',
    source: '太平洋科技 2026-10-19 报道（整理自抖音活动）· 万丽DIY电脑旗舰店', sourceAccount: '万丽DIY电脑旗舰店',
    sourceType: '抖音商城', date: '2026-10-19', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3818152896785154341&origin_type=604',
    note: '旗舰海景房三档之一：日常价 15299 元，活动价 14499 元。',
    partDetails: [
      { cat: 'cpu', partId: 'amd-r7-9800x3d', name: 'AMD 锐龙 7 9800X3D', source: douyinSrc('万丽DIY电脑旗舰店', '雪狐 RTX 5070 + 9800X3D 旗舰海景房', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3818152896785154341&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
      { cat: 'gpu', name: '万丽 雪狐 RTX 5070', source: douyinSrc('万丽DIY电脑旗舰店', '雪狐 RTX 5070 + 9800X3D 旗舰海景房', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3818152896785154341&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
    ],
    highlights: ['9800X3D', '旗舰海景房'], aesthetic: 86, stability: 80, performance: 94,
  },
  {
    id: 'ref-douyin-wanli-9800x3d-5070ti-17699', title: '万丽 星云 RTX 5070 Ti + R7 9800X3D 旗舰海景房', budget: 17699, usage: 'gaming',
    source: '太平洋科技 2026-10-19 报道（整理自抖音活动）· 万丽DIY电脑旗舰店', sourceAccount: '万丽DIY电脑旗舰店',
    sourceType: '抖音商城', date: '2026-10-19', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3818152896785154341&origin_type=604',
    note: '旗舰海景房三档之一：日常价 18499 元，活动价 17699 元。',
    partDetails: [
      { cat: 'cpu', partId: 'amd-r7-9800x3d', name: 'AMD 锐龙 7 9800X3D', source: douyinSrc('万丽DIY电脑旗舰店', '星云 RTX 5070 Ti + 9800X3D 旗舰海景房', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3818152896785154341&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
      { cat: 'gpu', name: '万丽 星云 RTX 5070 Ti', source: douyinSrc('万丽DIY电脑旗舰店', '星云 RTX 5070 Ti + 9800X3D 旗舰海景房', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3818152896785154341&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
    ],
    highlights: ['9800X3D', '5070Ti', '旗舰海景房'], aesthetic: 86, stability: 80, performance: 97,
  },
  {
    id: 'ref-douyin-wanli-9800x3d-5080-24099', title: '万丽 雪狐 RTX 5080 + R7 9800X3D 旗舰海景房', budget: 24099, usage: 'gaming',
    source: '太平洋科技 2026-10-19 报道（整理自抖音活动）· 万丽DIY电脑旗舰店', sourceAccount: '万丽DIY电脑旗舰店',
    sourceType: '抖音商城', date: '2026-10-19', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3818152896785154341&origin_type=604',
    note: '旗舰海景房三档之一：日常价 24899 元，活动价 24099 元。',
    partDetails: [
      { cat: 'cpu', partId: 'amd-r7-9800x3d', name: 'AMD 锐龙 7 9800X3D', source: douyinSrc('万丽DIY电脑旗舰店', '雪狐 RTX 5080 + 9800X3D 旗舰海景房', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3818152896785154341&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
      { cat: 'gpu', name: '万丽 雪狐 RTX 5080', source: douyinSrc('万丽DIY电脑旗舰店', '雪狐 RTX 5080 + 9800X3D 旗舰海景房', 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=3818152896785154341&origin_type=604', 'https://diy.pconline.com.cn/2183/21838336.html', '2026-10-19T12:32:00+08:00') },
    ],
    highlights: ['9800X3D', '5080', '旗舰海景房'], aesthetic: 88, stability: 80, performance: 100,
  },
  {
    id: 'ref-douyin-14600kf-5060ti-8899', title: '抖音主播整机：i5-14600KF + 华硕 RTX 5060 Ti 8G（券前 8899）', budget: 8899, usage: 'gaming',
    source: 'NGA 2026-11-09 网友转述（非官方商品页，具体店铺未提供）', sourceAccount: '',
    sourceType: '抖音（网友转述）', date: '2026-11-09', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://ngabbs.com/read.php?tid=47884175&page=e&rand=140',
    note: '网友朋友找抖音配的整机；帖内列配置：i5-14600KF、航嘉 GX612 Duo 双擎、华硕 PRIME B760M-A WIFI D4、华硕 DUAL-RTX5060TI-O8G 雪豹 2 风扇、华硕 SI-A03 海王星 EVO 黑、华硕 TUF-GAMING-700B-EVO 全模组、铭瑄 黑猎鹰 32G(16×2) 3600 C18、梵想 S790E 1TB；卷前 8899，看你 dy 券 -550~1100 不等。',
    partDetails: [
      { cat: 'cpu', partId: 'intel-i5-14600kf', name: 'Intel i5-14600KF', source: douyinSrc('抖音主播（名字未提供）', 'NGA 帖内配置单', 'https://ngabbs.com/read.php?tid=47884175&page=e&rand=140', 'https://ngabbs.com/read.php?tid=47884175&page=e&rand=140', '2026-11-09T16:32:00+08:00') },
      { cat: 'gpu', partId: 'gpu-rtx5060ti-8g', name: '华硕 DUAL-RTX5060TI-O8G 雪豹', source: douyinSrc('抖音主播（名字未提供）', 'NGA 帖内配置单', 'https://ngabbs.com/read.php?tid=47884175&page=e&rand=140', 'https://ngabbs.com/read.php?tid=47884175&page=e&rand=140', '2026-11-09T16:32:00+08:00') },
      { cat: 'ram', partId: 'ram-ddr4-32g-3200-silver', name: '铭瑄 黑猎鹰 32G(16×2) 3600 C18', source: douyinSrc('抖音主播（名字未提供）', 'NGA 帖内配置单', 'https://ngabbs.com/read.php?tid=47884175&page=e&rand=140', 'https://ngabbs.com/read.php?tid=47884175&page=e&rand=140', '2026-11-09T16:32:00+08:00') },
      { cat: 'ssd', partId: 'ssd-nvme-1tb-gen4', name: '梵想 S790E 1TB 7100MB/s', source: douyinSrc('抖音主播（名字未提供）', 'NGA 帖内配置单', 'https://ngabbs.com/read.php?tid=47884175&page=e&rand=140', 'https://ngabbs.com/read.php?tid=47884175&page=e&rand=140', '2026-11-09T16:32:00+08:00') },
    ],
    highlights: ['华硕显卡主板', '网友转述'], aesthetic: 55, stability: 74, performance: 82,
  },
  {
    id: 'ref-douyin-gigabyte-5999', title: '技嘉 14600KF/270K + 5060Ti/5070 组装电脑（抖音商城 5999 元）', budget: 5999, usage: 'gaming',
    source: '什么值得买 2026-12-04 优惠爆料（过期）· 抖音商城', sourceAccount: '',
    sourceType: '抖音商城', date: '2026-12-04', collectedAt: douyinFetchedAt,
    sourceUrl: 'https://www.smzdm.com/p/187279170/',
    note: '爆料原文：抖音商城此款目前活动售价 5999 元，下单 1 件实付低至 5999 元；标题列出 14600KF/270K + 5060Ti/5070，具体档位未在爆料中说明。',
    partDetails: [
      { cat: 'cpu', partId: 'intel-i5-14600kf', name: 'i5-14600KF 或 270K（按档位）', source: douyinSrc('抖音商城商家（爆料未列店名）', '技嘉组装电脑 5999 元爆料', 'https://www.smzdm.com/p/187279170/', 'https://www.smzdm.com/p/187279170/', '2026-12-04T00:00:00+08:00') },
      { cat: 'gpu', partId: 'gpu-rtx5060ti-8g', name: 'RTX 5060 Ti 或 5070（按档位）', source: douyinSrc('抖音商城商家（爆料未列店名）', '技嘉组装电脑 5999 元爆料', 'https://www.smzdm.com/p/187279170/', 'https://www.smzdm.com/p/187279170/', '2026-12-04T00:00:00+08:00') },
    ],
    highlights: ['抖音商城爆料', '已过期价格'], aesthetic: 55, stability: 70, performance: 85,
  }
);

writeFileSync(path.join(dataDir, 'reference-builds.json'), JSON.stringify({ meta, builds: referenceBuilds }, null, 2), 'utf8');

const quotesPath = path.join(dataDir, 'quotes.json');
if (!existsSync(quotesPath)) {
  writeFileSync(quotesPath, JSON.stringify({ meta: { updatedAt: '2026-12-14', note: '用户与适配器导入的真实报价；为空时使用零件参考价。' }, quotes: [] }, null, 2), 'utf8');
}
const savedPath = path.join(dataDir, 'saved.json');
if (!existsSync(savedPath)) {
  writeFileSync(savedPath, JSON.stringify({ builds: [] }, null, 2), 'utf8');
}

console.log(`parts: ${parts.length}, reference builds: ${referenceBuilds.length}`);
