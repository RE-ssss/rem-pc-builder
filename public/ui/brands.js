/* 配件品牌库：中文名 / 英文名 / 别名 / 拼音首字母
   内置品牌不可删除；用户可新增（localStorage: pcb-user-brands-v1）。
   选择器支持 "耕" → 耕升、"asus" → 华硕、"gs" → 耕升。
   也支持运行时注册（registerBrands）：价格库/配置单里出现的新品牌会自动并入对应分类。 */

export const BRAND_CATEGORIES = {
  gpuMaker: '显卡品牌',
  gpuChip: '显卡芯片',
  gpu: '显卡品牌',
  cpu: 'CPU 品牌',
  mb: '主板品牌',
  ram: '内存品牌',
  ssd: '固态品牌',
  cooler: '散热品牌',
  psu: '电源品牌',
  case: '机箱品牌',
  fan: '风扇品牌',
  monitor: '显示器品牌',
  peripheral: '外设品牌'
};

/* 旧代码里用过 gpu 指代显卡品牌，这里统一成 gpuMaker */
const CATEGORY_ALIAS = { gpu: 'gpuMaker' };

const B = (name, en = '', aliases = [], initials = '') => ({ name, en, aliases, initials: initials || '' });

export const BUILTIN_BRANDS = {
  /* 显卡芯片：只放芯片厂，AI 识别/NVIDIA 筛选用这一栏 */
  gpuChip: [
    B('NVIDIA', 'NVIDIA', ['nvidia', 'nv', '英伟达', 'geforce', 'rtx', 'gtx', 'taitan', '黄氏'], 'nv'),
    B('AMD', 'AMD', ['amd', 'radeon', 'rx', '超威', '红厂'], 'amd rx'),
    B('Intel', 'Intel', ['intel', 'arc', '锐炫', '蓝厂'], 'intel arc'),
    B('摩尔线程', 'Moore Threads', ['moore', 'moorethreads', '摩尔', '衡山', 's80', 's70'], 'mt'),
    B('砺算科技', 'Lisuan', ['lisuan', '砺算'], 'ls')
  ],
  /* 显卡 AIB 品牌（市面上能买到的整卡厂牌） */
  gpuMaker: [
    B('华硕', 'ASUS', ['asus', 'tuf', 'rog', '玩家国度', '猛禽', '巨齿鲨'], 'hs asus tuf rog'),
    B('微星', 'MSI', ['msi', '魔龙', '超龙', '万图师', 'suprim', 'gaming x'], 'wx msi'),
    B('技嘉', 'GIGABYTE', ['gigabyte', 'giga', '魔鹰', '猎鹰', '雕', 'aorus', '超级雕'], 'jg gigabyte aorus'),
    B('七彩虹', 'Colorful', ['colorful', 'igame', '战斧', '火神', 'ultra w', '九段'], 'qch colorful igame'),
    B('影驰', 'GALAX', ['galax', 'hof', '名人堂', '星曜', '金属大师'], 'yc galax'),
    B('索泰', 'ZOTAC', ['zotac', 'amp', 'trinity', 'xg'], 'st zotac'),
    B('耕升', 'Gainward', ['gainward', 'gs', '炫光', '星极'], 'gs gainward'),
    B('铭瑄', 'MAXSUN', ['maxsun', '终结者', '电竞之心', 'icraft'], 'mx maxsun'),
    B('蓝宝石', 'SAPPHIRE', ['sapphire', '超白金', '毒药', '白金版'], 'lbs sapphire'),
    B('撼讯', 'PowerColor', ['powercolor', '红魔', 'hellhound', '暗黑犬'], 'hx powercolor'),
    B('讯景', 'XFX', ['xfx', '海外版', '雪狼'], 'xj xfx'),
    B('迪兰', 'DATALAND', ['dataland', '迪兰恒进', 'rx'], 'dl dataland'),
    B('盈通', 'Yeston', ['yeston', '花嫁', '游戏高手'], 'yt yeston'),
    B('映众', 'Inno3D', ['inno3d', '映众', '冰龙', 'ichill'], 'yz inno3d'),
    B('丽台', 'Leadtek', ['leadtek', '专业卡', 'quadro'], 'lt leadtek'),
    B('翔升', 'ASL', ['asl', '翔升'], 'xs asl'),
    B('万丽', 'Manli', ['manli', '万丽', 'gallardo'], 'wl manli'),
    B('瀚铠', 'VASTARMOR', ['vastarmor', '瀚铠', '合金'], 'hk vastarmor'),
    B('华擎', 'ASRock', ['asrock', '太极', '挑战者', '钢铁传奇'], 'hq asrock'),
    B('蓝戟', 'GUNNIR', ['gunnir', '蓝戟', 'intel', 'arc'], 'lj gunnir'),
    B('电竞叛客', 'AX Gaming', ['ax', '电竞叛客', '叛客', 'axgaming'], 'djp ax'),
    B('EVGA', 'EVGA', ['evga', 'ftw', 'kingpin'], 'evga'),
    B('PNY', 'PNY', ['pny'], 'pny'),
    B('同德', 'Palit', ['palit', '同德', '耕升母公司'], 'td palit'),
    B('希仕', 'HIS', ['his', '希仕', 'iceq'], 'his'),
    B('艾尔莎', 'ELSA', ['elsa', '艾尔莎'], 'elsa'),
    B('旌宇', 'SPARKLE', ['sparkle', '旌宇', 'calibre'], 'jy sparkle'),
    B('铭鑫', 'Mingxin', ['mingxin', '铭鑫'], 'm x'),
    B('卡诺基', 'KANOGI', ['kanogi', '卡诺基'], 'knj'),
    B('祺祥', 'Qixiang', ['qixiang', '祺祥'], 'qx'),
    B('双敏', 'UNIKA', ['unika', '双敏'], 'sm unika'),
    B('升技', 'ABIT', ['abit', '升技'], 'sj abit'),
    B('小影霸', 'XiaoYingBa', ['xiaoyingba', '小影霸', '小影'], 'xyb'),
    B('镭风', 'Colorfire', ['colorfire', '镭风'], 'lf'),
    B('精影', 'JingYing', ['jingying', '精影'], 'jy'),
    B('梅捷', 'SOYO', ['soyo', '梅捷'], 'mj soyo'),
    B('昂达', 'ONDA', ['onda', '昂达'], 'ad onda'),
    B('磐镭', 'PELADN', ['peladn', '磐镭'], 'pl peladn'),
    B('磐正', 'EPoX', ['epox', '磐正'], 'pz epox'),
    B('映泰', 'BIOSTAR', ['biostar', '映泰'], 'yt biostar'),
    B('精粤', 'JGINYUE', ['jginyue', '精粤'], 'jy jginyue'),
    B('劲鲨', 'KINGSHARK', ['kingshark', '劲鲨'], 'js'),
    B('撼与科技', 'AG', ['ag', '撼与', '撼与科技'], 'hy'),
    B('发行者', 'FXX', ['fxx', '发行者'], 'fxz'),
    B('傲世', 'AOSHI', ['aoshi', '傲世'], 'as'),
    B('欧比亚', 'OUBIYA', ['oubiya', '欧比亚'], 'oby'),
    B('星齐美', 'XINGQIMEI', ['xingqimei', '星齐美'], 'xqm'),
    B('网易严选', 'YANXUAN', ['yanxuan', '网易严选'], 'wyx'),
    B('宏碁', 'Acer', ['acer', '宏基', 'predator', '掠夺者'], 'ac'),
    B('苹果', 'Apple', ['apple', 'mac', 'macbook'], 'pg'),
    B('华为', 'HUAWEI', ['huawei', '华为', '昇腾'], 'hw'),
    B('砺算科技', 'Lisuan', ['lisuan', '砺算'], 'ls'),
    B('摩尔线程', 'Moore Threads', ['moore', 'moorethreads', '摩尔', 's80', 's70'], 'mt')
  ],
  cpu: [
    B('Intel', 'Intel', ['intel', '酷睿', 'core', 'i3', 'i5', 'i7', 'i9', 'ultra', '蓝厂'], 'intel cn'),
    B('AMD', 'AMD', ['amd', '锐龙', 'ryzen', 'r3', 'r5', 'r7', 'r9', '红厂', '线程撕裂者'], 'amd rl')
  ],
  mb: [
    B('华硕', 'ASUS', ['asus', 'tuf', 'rog', '重炮手', '吹雪', 'b850'], 'hs asus'),
    B('微星', 'MSI', ['msi', '迫击炮', 'bomber', 'mortar', 'tomahawk'], 'wx msi'),
    B('技嘉', 'GIGABYTE', ['gigabyte', '雕', '小雕', '超级雕', 'aorus'], 'jg gigabyte'),
    B('华擎', 'ASRock', ['asrock', '太极', '钢铁传奇', 'b850m'], 'hq asrock'),
    B('七彩虹', 'Colorful', ['colorful', 'cvn', '战斧', 'battle axe'], 'qch colorful'),
    B('铭瑄', 'MAXSUN', ['maxsun', '终结者', 'icraft', 'b760m'], 'mx maxsun'),
    B('映泰', 'BIOSTAR', ['biostar', '映泰'], 'yt biostar'),
    B('梅捷', 'SOYO', ['soyo', '梅捷'], 'mj soyo'),
    B('昂达', 'ONDA', ['onda', '昂达'], 'ad onda'),
    B('影驰', 'GALAX', ['galax', '影驰'], 'yc galax'),
    B('精粤', 'JGINYUE', ['jginyue', '精粤'], 'jy jginyue'),
    B('磐正', 'EPoX', ['epox', '磐正'], 'pz epox'),
    B('双敏', 'UNIKA', ['unika', '双敏'], 'sm unika'),
    B('翔升', 'ASL', ['asl', '翔升'], 'xs asl'),
    B('华南金牌', 'HUANANZHI', ['huananzhi', '华南金牌', '华南'], 'hnj'),
    B('尔英', 'ERYING', ['erying', '尔英'], 'ey'),
    B('蓝宝石', 'SAPPHIRE', ['sapphire', '蓝宝石', 'nitro'], 'lbs sapphire'),
    B('科脑', 'KENAO', ['kenao', '科脑'], 'kn'),
  ],
  ram: [
    B('金士顿', 'Kingston', ['kingston', 'fury', '骇客神条', 'ks'], 'jst kingston'),
    B('威刚', 'ADATA', ['adata', 'xpg', '威刚', 'd50', 'd35'], 'wg adata'),
    B('海盗船', 'Corsair', ['corsair', '复仇者', 'vengenance', 'lpx'], 'hdc corsair'),
    B('芝奇', 'G.Skill', ['gskill', '芝奇', '幻锋戟', '皇家戟', 'trident'], 'zq gskill'),
    B('光威', 'GLOWAY', ['gloway', '光威', '天策', '弈'], 'gw gloway'),
    B('金百达', 'KingBank', ['kingbank', '金百达', '银爵', '黑爵'], 'jbd kingbank'),
    B('阿斯加特', 'Asgard', ['asgard', '阿斯加特', '女武神', '洛极'], 'asjt'),
    B('英睿达', 'Crucial', ['crucial', '英睿达', '美光', 'ballistix', '铂胜'], 'yrd crucial'),
    B('三星', 'Samsung', ['samsung', '三星', 'bdie', 'b-die'], 'sx samsung'),
    B('海力士', 'SK Hynix', ['hynix', '海力士', 'sk海力士', 'cjr', 'djr'], 'hls hynix'),
    B('美光', 'Micron', ['micron', '美光', '英睿达'], 'mg micron'),
    B('十铨', 'TeamGroup', ['teamgroup', '十铨', 't-force', 'delta'], 'sq team'),
    B('宇瞻', 'Apacer', ['apacer', '宇瞻', '黑豹'], 'yz apacer'),
    B('影驰', 'GALAX', ['galax', '影驰', '星曜', 'hof'], 'yc galax'),
    B('七彩虹', 'Colorful', ['colorful', '七彩虹', '战斧'], 'qch colorful'),
    B('铭瑄', 'MAXSUN', ['maxsun', '铭瑄'], 'mx maxsun'),
    B('玖合', 'Jiuhe', ['jiuhe', '玖合'], 'jh'),
    B('朗科', 'Netac', ['netac', '朗科'], 'lk netac'),
    B('雷克沙', 'Lexar', ['lexar', '雷克沙', 'ares'], 'lks lexar'),
    B('金泰克', 'Kimtigo', ['kimtigo', '金泰克'], 'jtk'),
    B('宏想', 'Hongxiang', ['hongxiang', '宏想'], 'hx2'),
    B('科赋', 'Klevv', ['klevv', '科赋', 'cras'], 'kf klevv'),
    B('朗宁', 'Longline', ['longline', '朗宁'], 'ln2'),
    B('酷兽', 'KUSHU', ['kushu', '酷兽'], 'ks2'),
    B('海盗船', 'Corsair', ['corsair'], 'hdc2')
  ],
  ssd: [
    B('三星', 'Samsung', ['samsung', '三星', '990pro', '970', 'evo', 'pm9a1'], 'sx samsung'),
    B('西部数据', 'WD', ['wd', '西部数据', '西数', 'sn850', 'sn770', 'sn580', '黑盘', '蓝盘'], 'xbsj wd'),
    B('铠侠', 'KIOXIA', ['kioxia', '铠侠', 'rc20', 'se10', 'rd20', '东芝'], 'kx kioxia'),
    B('致态', 'ZhiTai', ['zhitai', '致态', 'tiplus', 'ti600', 'ti7100', '长江存储'], 'zt zhital'),
    B('英睿达', 'Crucial', ['crucial', '英睿达', 'p3', 'p5', 't500', 't700'], 'yrd crucial'),
    B('金士顿', 'Kingston', ['kingston', '金士顿', 'kc3000', 'nve2', 'a2000'], 'jst kingston'),
    B('闪迪', 'SanDisk', ['sandisk', '闪迪', '至尊超极速'], 'sd sandisk'),
    B('美光', 'Micron', ['micron', '美光', '3400'], 'mg micron'),
    B('海力士', 'SK Hynix', ['hynix', '海力士', 'p41', 'pc801'], 'hls hynix'),
    B('浦科特', 'PLEXTOR', ['plextor', '浦科特', 'm10p'], 'pkt'),
    B('建兴', 'Lite-On', ['liteon', '建兴', 'mu3'], 'jx'),
    B('光威', 'GLOWAY', ['gloway', '光威', '奕pro', '弈'], 'gw gloway'),
    B('影驰', 'GALAX', ['galax', '影驰', '星曜', 'hof'], 'yc galax'),
    B('七彩虹', 'Colorful', ['colorful', '七彩虹', 'cn600'], 'qch colorful'),
    B('铭瑄', 'MAXSUN', ['maxsun', '铭瑄'], 'mx maxsun'),
    B('金百达', 'KingBank', ['kingbank', '金百达', 'kp260'], 'jbd kingbank'),
    B('朗科', 'Netac', ['netac', '朗科', 'nv3000'], 'lk netac'),
    B('雷克沙', 'Lexar', ['lexar', '雷克沙', 'nm620', 'nm790'], 'lks lexar'),
    B('威刚', 'ADATA', ['adata', '威刚', 'sx8200', 'legend'], 'wg adata'),
    B('希捷', 'Seagate', ['seagate', '希捷', '酷鱼', 'barracuda', 'firecuda'], 'xj seagate'),
    B('联想', 'Lenovo', ['lenovo', '联想', '拯救者', 'sl700'], 'lx lenovo'),
    B('京东京造', 'J.ZAO', ['jzao', '京东京造', '京造'], 'jdjz'),
    B('移速', 'MOVESPEED', ['movespeed', '移速'], 'ys2'),
    B('梵想', 'FANXIANG', ['fanxiang', '梵想', 's500pro'], 'fx fanxiang'),
    B('奥睿科', 'ORICO', ['orico', '奥睿科'], 'ork'),
    B('爱国者', 'aigo', ['aigo', '爱国者'], 'agz aigo'),
    B('台电', 'Teclast', ['teclast', '台电'], 'td teclast'),
    B('惠普', 'HP', ['hp', '惠普', 'ex900'], 'hp'),
    B('威刚', 'ADATA', ['xpg', 'gammix'], 'wg2'),
  ],
  cooler: [
    B('利民', 'Thermalright', ['thermalright', '利民', 'ax120', 'pa120', 'fc140', 'assassin'], 'lm thermalright'),
    B('猫头鹰', 'Noctua', ['noctua', '猫头鹰', 'nh-d15', 'nf-a12'], 'mty noctua'),
    B('九州风神', 'DeepCool', ['deepcool', '九州', '九州风神', 'ak620', 'lt720', '冰立方'], 'jzfs deepcool'),
    B('乔思伯', 'JONSBO', ['jonsbo', '乔思伯', 'hxw', 'cr1000', 'tg360'], 'jsb jonsbo'),
    B('酷冷至尊', 'CoolerMaster', ['coolermaster', '酷冷', 't620', 'ml360', 'hyper'], 'klzz'),
    B('超频三', 'PCCOOLER', ['pccooler', '超频三', '东海', 'k4'], 'cps'),
    B('追风者', 'Phanteks', ['phanteks', '追风者', 'glacier', 't30'], 'zfz phanteks'),
    B('恩杰', 'NZXT', ['nzxt', '恩杰', 'kraken', 'x63'], 'ej nzxt'),
    B('瓦尔基里', 'Valkyrie', ['valkyrie', '瓦尔基里', 'vk', 'e360', 'c360'], 'wej'),
    B('雅浚', 'Jonsbo-Yajun', ['yajun', '雅浚', 'g3', 'b3'], 'yj'),
    B('冰曼', 'Bingman', ['bingman', '冰曼'], 'bm'),
    B('阿尔法酷', 'Alphacool', ['alphacool', '阿尔法酷', 'eisbaer'], 'aefk'),
    B('华硕', 'ASUS', ['asus', 'rog', '龙神', '飞龙', 'tuf'], 'hs asus'),
    B('微星', 'MSI', ['msi', '微星', 'mag', 'coreliquid', '寒霜'], 'wx msi'),
    B('技嘉', 'GIGABYTE', ['gigabyte', 'aorus', '水雕'], 'jg gigabyte'),
    B('先马', 'SAMA', ['sama', '先马', '冰立方', 'kw360'], 'xm sama'),
    B('爱国者', 'aigo', ['aigo', '爱国者', '冰魄'], 'agz aigo'),
    B('鑫谷', 'Segotep', ['segotep', '鑫谷', '冰封'], 'xg segotep'),
    B('海盗船', 'Corsair', ['corsair', '海盗船', 'h150i', 'h100i'], 'hdc corsair'),
    B('安钛克', 'Antec', ['antec', '安钛克', '水魔方'], 'atk antec'),
    B('赛普雷', 'SEPRE', ['sepre', '赛普雷'], 'spl'),
    B('ID-COOLING', 'ID-COOLING', ['idcooling', 'id-cooling', 'is-40'], 'idc'),
    B('雷神', 'ThundeRobot', ['thunderobot', '雷神'], 'ls thunde')
  ],
  psu: [
    B('海韵', 'Seasonic', ['seasonic', '海韵', 'focus', 'prime', 'vertex'], 'hy seasonic'),
    B('振华', 'Super Flower', ['superflower', '振华', 'leadex', '冰山金蝶'], 'zh superflower'),
    B('长城', 'Great Wall', ['greatwall', '长城', '巨龙', '猎金'], 'cc greatwall'),
    B('航嘉', 'Huntkey', ['huntkey', '航嘉', 'wd500', 'jumper'], 'hj huntkey'),
    B('酷冷至尊', 'CoolerMaster', ['coolermaster', '酷冷', 'mwe', 'v750'], 'klzz cm'),
    B('海盗船', 'Corsair', ['corsair', '海盗船', 'rm750', 'rm850', 'sf'], 'hdc corsair'),
    B('安钛克', 'Antec', ['antec', '安钛克', 'ne750', 'hcg'], 'atk antec'),
    B('全汉', 'FSP', ['fsp', '全汉', 'hydro', 'dager'], 'qh fsp'),
    B('台达', 'Delta', ['delta', '台达', 'nx', 'mk'], 'td delta'),
    B('鑫谷', 'Segotep', ['segotep', '鑫谷', '昆仑', 'gp'], 'xg segotep'),
    B('先马', 'SAMA', ['sama', '先马', '金牌', '黑洞'], 'xm sama'),
    B('爱国者', 'aigo', ['aigo', '爱国者', '电竞'], 'agz aigo'),
    B('金河田', 'Golden Field', ['goldenfield', '金河田', '智能芯'], 'jht'),
    B('超频三', 'PCCOOLER', ['pccooler', '超频三', 'gi-p'], 'cps'),
    B('利民', 'Thermalright', ['thermalright', '利民', 'tr-tg'], 'lm tr'),
    B('美商艾湃', 'Apexgaming', ['apexgaming', '艾湃', 'aj'], 'msap'),
    B('曜越', 'Thermaltake', ['thermaltake', 'tt', '曜越', 'toughpower'], 'yy tt'),
    B('骨伽', 'Cougar', ['cougar', '骨伽', 'gx'], 'gg cougar'),
    B('迎广', 'InWin', ['inwin', '迎广', 'a1'], 'yg inwin'),
    B('银欣', 'SilverStone', ['silverstone', '银欣', 'strider'], 'yx silverstone'),
    B('微星', 'MSI', ['msi', '微星', 'mag a650'], 'wx msi'),
    B('华硕', 'ASUS', ['asus', 'rog', '雷鹰', 'tuf'], 'hs asus'),
    B('恩杰', 'NZXT', ['nzxt', '恩杰', 'c750'], 'ej nzxt'),
    B('骨伽', 'COUGAR', ['cougar'], 'gg2')
  ],
  case: [
    B('乔思伯', 'JONSBO', ['jonsbo', '乔思伯', 'd31', 'tk1', 'u4'], 'jsb jonsbo'),
    B('先马', 'SAMA', ['sama', '先马', '黑洞', '趣造', '鲁班'], 'xm sama'),
    B('爱国者', 'aigo', ['aigo', '爱国者', '星璨', '曜'], 'agz aigo'),
    B('酷冷至尊', 'CoolerMaster', ['coolermaster', '酷冷', 'haf', 'q300'], 'klzz cm'),
    B('九州风神', 'DeepCool', ['deepcool', '九州', 'ch360', '魔方'], 'jzfs deepcool'),
    B('追风者', 'Phanteks', ['phanteks', '追风者', 'p500a', 'nv5'], 'zfz phanteks'),
    B('恩杰', 'NZXT', ['nzxt', '恩杰', 'h5', 'h7', 'h9'], 'ej nzxt'),
    B('海盗船', 'Corsair', ['corsair', '海盗船', '4000d', '5000d'], 'hdc corsair'),
    B('金河田', 'Golden Field', ['goldenfield', '金河田', '峥嵘'], 'jht'),
    B('鑫谷', 'Segotep', ['segotep', '鑫谷', '拉克丝', '开元'], 'xg segotep'),
    B('航嘉', 'Huntkey', ['huntkey', '航嘉', 'gs500'], 'hj huntkey'),
    B('大水牛', 'BUBALUS', ['bubalus', '大水牛', '牛仔'], 'dsn'),
    B('曜越', 'Thermaltake', ['thermaltake', 'tt', '曜越', 'core'], 'yy tt'),
    B('骨伽', 'Cougar', ['cougar', '骨伽', 'mx'], 'gg cougar'),
    B('银欣', 'SilverStone', ['silverstone', '银欣', 'fara'], 'yx silverstone'),
    B('联力', 'Lian Li', ['lianli', '联力', 'o11', '包豪斯', 'lancool'], 'll lianli'),
    B('华硕', 'ASUS', ['asus', 'rog', 'tuf', 'gt502'], 'hs asus'),
    B('微星', 'MSI', ['msi', '微星', '刀锋', 'mpg'], 'wx msi'),
    B('技嘉', 'GIGABYTE', ['gigabyte', 'aorus'], 'jg gigabyte'),
    B('炽果', 'CHIGUO', ['chiguo', '炽果'], 'cg'),
    B('安钛克', 'Antec', ['antec', '安钛克', 'p120'], 'atk antec'),
    B('迎广', 'InWin', ['inwin', '迎广', 'a1'], 'yg inwin'),
    B('撒哈拉', 'Sahara', ['sahara', '撒哈拉'], 'shl'),
    B('橘子猫', 'OrangeCat', ['orangecat', '橘子猫'], 'jzm'),
    B('美商海盗船', 'Corsair', ['corsair'], 'mshdc')
  ],
  fan: [
    B('利民', 'Thermalright', ['thermalright', '利民', 'tl-c12', 'c12c'], 'lm tr'),
    B('猫头鹰', 'Noctua', ['noctua', '猫头鹰', 'nf-a12', 'nf-f12'], 'mty noctua'),
    B('九州风神', 'DeepCool', ['deepcool', '九州', 'fc120', 'mf120'], 'jzfs dc'),
    B('酷冷至尊', 'CoolerMaster', ['coolermaster', '酷冷', 'mf120', 'sf120'], 'klzz cm'),
    B('乔思伯', 'JONSBO', ['jonsbo', '乔思伯', 'fr-701', 'hf120'], 'jsb jonsbo'),
    B('追风者', 'Phanteks', ['phanteks', '追风者', 't30', 'd30'], 'zfz phanteks'),
    B('恩杰', 'NZXT', ['nzxt', '恩杰', 'aer', 'f120'], 'ej nzxt'),
    B('先马', 'SAMA', ['sama', '先马', '冰风'], 'xm sama'),
    B('爱国者', 'aigo', ['aigo', '爱国者', '极光'], 'agz aigo'),
    B('骨伽', 'Cougar', ['cougar', '骨伽', 'vortex'], 'gg cougar'),
    B('曜越', 'Thermaltake', ['thermaltake', 'tt', '曜越', 'riing'], 'yy tt'),
    B('鑫谷', 'Segotep', ['segotep', '鑫谷'], 'xg segotep'),
    B('联力', 'Lian Li', ['lianli', '联力', 'uni fan', 'sl120'], 'll lianli'),
    B('超频三', 'PCCOOLER', ['pccooler', '超频三', '皓月'], 'cps'),
    B('雅浚', 'Yajun', ['yajun', '雅浚'], 'yj yajun'),
    B('冰曼', 'Bingman', ['bingman', '冰曼'], 'bm'),
    B('阿尔法酷', 'Alphacool', ['alphacool', '阿尔法酷'], 'aefk'),
    B('安钛克', 'Antec', ['antec', '安钛克', 'prizm'], 'atk'),
    B('华硕', 'ASUS', ['asus', 'rog', 'tuf'], 'hs asus'),
    B('微星', 'MSI', ['msi', '微星', 'torx'], 'wx msi')
  ],
  monitor: [
    B('华硕', 'ASUS', ['asus', 'rog', 'tuf', 'pg', 'vg'], 'hs asus'),
    B('微星', 'MSI', ['msi', '微星', 'mag', 'g27'], 'wx msi'),
    B('技嘉', 'GIGABYTE', ['gigabyte', 'aorus', 'm27'], 'jg gigabyte'),
    B('戴尔', 'DELL', ['dell', '戴尔', 'u2723', 'alienware', '外星人'], 'de dell'),
    B('AOC', 'AOC', ['aoc', '冠捷', 'ag273'], 'aoc'),
    B('HKC', 'HKC', ['hkc', '惠科', 'g27h'], 'hkc'),
    B('三星', 'Samsung', ['samsung', '三星', 'odyssey', '玄龙骑士'], 'sx samsung'),
    B('LG', 'LG', ['lg', 'ultragear', '27gp'], 'lg'),
    B('小米', 'Xiaomi', ['xiaomi', '小米', 'redmi', '红米'], 'xm xiaomi'),
    B('创维', 'SKYWORTH', ['skyworth', '创维', 'f27'], 'cw'),
    B('泰坦军团', 'TITAN ARMY', ['titanarmy', '泰坦军团', 'p27'], 'ttjt'),
    B('KTC', 'KTC', ['ktc', 'h27'], 'ktc'),
    B('优派', 'ViewSonic', ['viewsonic', '优派', 'vx'], 'yp viewsonic'),
    B('明基', 'BenQ', ['benq', '明基', 'mobiuz', 'ew'], 'mj benq'),
    B('宏碁', 'Acer', ['acer', '宏基', 'predator', 'xv'], 'ac acer'),
    B('飞利浦', 'Philips', ['philips', '飞利浦', 'evnia'], 'flp philips'),
    B('联想', 'Lenovo', ['lenovo', '联想', '拯救者', 'legion'], 'lx lenovo'),
    B('雷神', 'ThundeRobot', ['thunderobot', '雷神'], 'ls thunder'),
    B('机械师', 'Machenike', ['machenike', '机械师'], 'jxs'),
    B('熊猫', 'Panda', ['panda', '熊猫'], 'xm2 panda'),
    B('松人', 'SONGREN', ['songren', '松人'], 'sr'),
    B('攀升', 'IPASON', ['ipason', '攀升'], 'ps'),
    B('惠普', 'HP', ['hp', '惠普', 'omen'], 'hp'),
    B('海信', 'Hisense', ['hisense', '海信'], 'hx hisense')
  ],
  peripheral: [
    B('罗技', 'Logitech', ['logitech', '罗技', 'gpro', 'gpw', 'g502'], 'lj logitech'),
    B('雷蛇', 'Razer', ['razer', '雷蛇', '毒蝰', 'viper', '炼狱蝰蛇'], 'ls razer'),
    B('赛睿', 'SteelSeries', ['steelseries', '赛睿', 'arctx', 'prime'], 'sr steelseries'),
    B('达尔优', 'DAREU', ['dareu', '达尔优', 'a950'], 'dey dareu'),
    B('双飞燕', 'A4TECH', ['a4tech', '双飞燕'], 'sfy'),
    B('雷柏', 'Rapoo', ['rapoo', '雷柏', 'vt9'], 'lb rapoo'),
    B('狼蛛', 'AULA', ['aula', '狼蛛', 'f87'], 'lz aula'),
    B('黑爵', 'AJAZZ', ['ajazz', '黑爵', 'ak820'], 'hj ajazz'),
    B('樱桃', 'CHERRY', ['cherry', '樱桃', 'mx'], 'yt cherry'),
    B('海盗船', 'Corsair', ['corsair', '海盗船', 'k70'], 'hdc corsair'),
    B('华硕', 'ASUS', ['asus', 'rog', 'tuf', '玩家国度'], 'hs asus'),
    B('冰豹', 'ROCCAT', ['roccat', '冰豹', 'kone'], 'bb roccat'),
    B('VGN', 'VGN', ['vgn', '蜻蜓'], 'vgn'),
    B('迈从', 'MCHOSE', ['mchose', '迈从', 'gx'], 'mc mchose'),
    B('ATK', 'ATK', ['atk'], 'atk'),
    B('漫步者', 'EDIFIER', ['edifier', '漫步者', 'hecate'], 'mbz'),
    B('飞利浦', 'Philips', ['philips', '飞利浦'], 'flp philips'),
    B('惠普', 'HP', ['hp', '惠普'], 'hp'),
    B('联想', 'Lenovo', ['lenovo', '联想', '拯救者'], 'lx lenovo'),
    B('小米', 'Xiaomi', ['xiaomi', '小米', 'redmi'], 'xm xiaomi'),
    B('牧马人', 'Mumaren', ['mumaren', '牧马人'], 'mmr'),
    B('腹灵', 'FLEsports', ['flesports', '腹灵', 'fl'], 'fl'),
    B('艾石头', 'AISHI', ['aishi', '艾石头'], 'ast'),
    B('黑峡谷', 'HEIXIAOGU', ['heixiaogu', '黑峡谷'], 'hxg'),
    B('御斧', 'YUFU', ['yufu', '御斧'], 'yf'),
    B('玄派', 'XUANPAI', ['xuanpai', '玄派'], 'xp')
  ]
};

const USER_KEY = 'pcb-user-brands-v1';
const RUNTIME = new Map(); // category -> Map(name -> brand)

function readUserBrands() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : {};
  } catch { return {}; }
}

function writeUserBrands(all) {
  try { localStorage.setItem(USER_KEY, JSON.stringify(all)); } catch { /* ignore */ }
}

export function userBrands(category) {
  const all = readUserBrands();
  const key = CATEGORY_ALIAS[category] || category;
  const list = Array.isArray(all[key]) ? all[key] : [];
  return list.filter((b) => b && b.name).map((b) => ({ name: b.name, en: b.en || '', aliases: b.aliases || [], initials: b.initials || '', user: true }));
}

function mergeBrands(base, extra) {
  const out = base.slice();
  const seen = new Set(out.map((b) => b.name));
  for (const b of extra) {
    if (!b || !b.name || seen.has(b.name)) continue;
    seen.add(b.name);
    out.push({ en: '', aliases: [], initials: '', ...b });
  }
  return out;
}

/* 运行时注册：价格库/配置单里出现的品牌，避免再次出现「下拉只有不限」 */
export function registerBrands(category, names) {
  const key = CATEGORY_ALIAS[category] || category;
  const list = Array.isArray(names) ? names : [names];
  const bucket = RUNTIME.get(key) || new Map();
  for (const item of list) {
    const name = typeof item === 'string' ? item.trim() : String(item?.name || '').trim();
    if (!name || name === '不限' || name === '其他') continue;
    if (bucket.has(name)) continue;
    bucket.set(name, { name, en: '', aliases: [], initials: '' });
  }
  RUNTIME.set(key, bucket);
  return bucket.size;
}

export function brandsFor(category) {
  const key = CATEGORY_ALIAS[category] || category;
  const builtin = (BUILTIN_BRANDS[key] || []).map((b) => ({ ...b, builtin: true }));
  const runtime = [...(RUNTIME.get(key)?.values() || [])].map((b) => ({ ...b, builtin: true }));
  return mergeBrands(mergeBrands(mergeBrands([], builtin), userBrands(key)), runtime);
}

export function addUserBrand(category, brand) {
  const key = CATEGORY_ALIAS[category] || category;
  const name = String(brand.name || '').trim();
  if (!name) return { ok: false, error: '品牌名不能为空' };
  if (name === '不限' || name === '其他') return { ok: false, error: '「' + name + '」是保留名，换一个吧' };
  const all = readUserBrands();
  const list = Array.isArray(all[key]) ? all[key] : [];
  const dup = list.some((b) => b.name === name) || (BUILTIN_BRANDS[key] || []).some((b) => b.name === name);
  if (dup) return { ok: false, error: '「' + name + '」已经在列表里了' };
  list.push({ name, en: brand.en || '', aliases: brand.aliases || [], initials: brand.initials || '' });
  all[key] = list;
  writeUserBrands(all);
  return { ok: true };
}

export function removeUserBrand(category, name) {
  const key = CATEGORY_ALIAS[category] || category;
  const all = readUserBrands();
  const list = Array.isArray(all[key]) ? all[key] : [];
  const next = list.filter((b) => b.name !== name);
  if (next.length === list.length) return { ok: false, error: '内置品牌不可删除' };
  all[key] = next;
  writeUserBrands(all);
  return { ok: true };
}

export function matchBrand(brand, q) {
  if (!brand) return false;
  const s = String(q || '').trim().toLowerCase();
  if (!s) return true;
  const hay = [brand.name, brand.en, ...(brand.aliases || []), ...(brand.initials || '').split(/\s+/)].join(' ').toLowerCase();
  return hay.includes(s) || (brand.initials || '').toLowerCase().replace(/\s+/g, '').startsWith(s);
}

/* 兼容：某些视图用 gpu 表示显卡品牌 */
export const BRAND_CATEGORY_FOR = (cat) => CATEGORY_ALIAS[cat] || cat;
