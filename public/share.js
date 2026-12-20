/* Rem装机参谋 · 配置单分享页（纯静态，无后端） */
(function () {
  var app = document.getElementById('app');
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '¥' + (Number(n) || 0).toLocaleString('zh-CN'); }
  function fail(msg) {
    app.innerHTML = '<div class="card bad"><h1>这张配置单读不出来</h1><p>' + esc(msg || '链接不完整，可能被聊天软件截断了') + '</p>' +
      '<p style="margin-top:18px"><a class="btn pri" href="./index.html" style="text-decoration:none">打开 Rem装机参谋</a></p></div>';
  }
  function b64urlDecode(s) {
    s = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    var pad = s.length % 4 ? 4 - (s.length % 4) : 0;
    var bin = atob(s + new Array(pad + 1).join('='));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  var raw = new URLSearchParams(location.search).get('p');
  if (!raw) { fail('没有找到配置数据'); return; }
  var data;
  try { data = JSON.parse(b64urlDecode(raw)); } catch (e) { fail('数据格式不对'); return; }
  if (!data || data.v !== 1 || !Array.isArray(data.items)) { fail('版本不匹配'); return; }

  var items = data.items;
  var sum = items.reduce(function (s, it) { return s + (Number(it.p) || 0) * (Number(it.q) || 1); }, 0);
  var total = Number(data.tot) || sum;
  var budget = Number(data.b) || 0;
  var rows = items.map(function (it) {
    var link = it.u ? ' <a href="' + esc(it.u) + '" target="_blank" rel="noopener" style="color:#3b82f6;font-size:12px;text-decoration:none">平台</a>' : '';
    return '<tr><td class="c">' + esc(it.c) + '</td><td class="n">' + esc(it.n) + (it.s ? '<small>' + esc(it.s) + '</small>' : '') + '</td>' +
      '<td class="p"><b>' + money(it.p) + '</b>' + link + '</td></tr>';
  }).join('');

  var plain = '【' + (data.t || '配置单') + '】' + (budget ? ' 预算 ' + money(budget) : '') + '\n' +
    items.map(function (it) { return it.c + '：' + it.n + (it.s ? '（' + it.s + '）' : '') + ' ' + money(it.p); }).join('\n') +
    '\n合计：' + money(total) + '（基准价，生成于 ' + (data.d || '') + '）';

  app.innerHTML = '<div class="card" id="shareCard">' +
    '<p class="k">Configuration · ' + esc(data.d || '') + '</p>' +
    '<h1>' + esc(data.t || '配置单') + '</h1>' +
    '<div class="meta"><span>预算 <b>' + (budget ? money(budget) : '未填') + '</b></span><span>合计 <b>' + money(total) + '</b></span>' +
    (budget ? '<span>' + (total <= budget ? '预算内' : '超出 ' + money(total - budget)) + '</span>' : '') + '<span>共 ' + items.length + ' 件</span></div>' +
    '<div class="tot"><strong>' + money(total) + '</strong><em>基准价 / 区间，非成交价</em></div>' +
    '<table><thead><tr><th>类别</th><th>配件</th><th style="text-align:right">价格</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<div class="note">价格来自作者提供的批发报价单与公开价格区间，按生成日期折算；不同平台、不同批次会有差异，下单前请点开平台链接核对当前价与版本。</div>' +
    '<div class="actions"><button class="btn pri" id="copyBtn" type="button">复制配置单文字</button>' +
    '<button class="btn" id="saveBtn" type="button">下载 .txt</button>' +
    '<a class="btn" href="./index.html" style="text-decoration:none">我也要配一台</a></div></div>';

  document.getElementById('copyBtn').addEventListener('click', function () {
    navigator.clipboard && navigator.clipboard.writeText(plain).then(function () { alert('已复制配置单文字'); }, function () { prompt('复制下面的内容：', plain); });
  });
  document.getElementById('saveBtn').addEventListener('click', function () {
    var blob = new Blob([plain], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Rem配置单-' + (data.d || '') + '.txt';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  });
})();
