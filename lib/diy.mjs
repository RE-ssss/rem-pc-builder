// DIY 人群梗：低调的「圈子人设」，只作为方案卡片里的小字风格标注，不影响推荐本身
export const DIY_PERSONAS = {
  value: {
    name: '图吧垃圾佬',
    tag: '省钱流',
    note: '花小钱办大事，能用、够用、好折腾',
  },
  performance: {
    name: '参数懂哥',
    tag: '帧数流',
    note: '参数得亮眼，跑分和帧数才说话',
  },
  aesthetic: {
    name: '海景房颜值党',
    tag: '颜值流',
    note: '灯效、配色和质感先到位',
  },
  stability: {
    name: '稳字党',
    tag: '省心流',
    note: '牌子正、售后稳、不折腾',
  },
  balanced: {
    name: '均衡实用派',
    tag: '通吃流',
    note: '不偏科，把钱花在刀刃上',
  },
};

export function personaFor(priority, request = {}) {
  const p = DIY_PERSONAS[priority] ?? DIY_PERSONAS.balanced;
  let name = p.name, note = p.note;
  // 高预算颜值/性能向：低调提一句「信仰税」梗
  if (request.budget >= 12000 && (priority === 'performance' || priority === 'aesthetic')) {
    name = priority === 'aesthetic' ? 'ROG 信仰党' : '高配懂哥';
    note = priority === 'aesthetic' ? '预算到位，信仰和颜值一起拉满' : '预算到位，性能信仰两开花';
  }
  if (priority === 'value' && request.budget >= 8000) {
    note = '预算不低也不乱花，精打细算才是真懂';
  }
  if (priority === 'performance' && request.budget <= 6000) {
    name = '预算有限的懂哥';
    note = '铁皮机箱也要把帧数抠出来';
  }
  return { id: priority, name, tag: p.tag, note };
}
