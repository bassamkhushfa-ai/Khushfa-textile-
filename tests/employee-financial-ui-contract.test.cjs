'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('js/measurement-app.js','utf8');

const contracts=[
  /var isEmployeeSession=!!\(window\.__khEmployeeSessionScope&&window\.__khEmployeeSessionScope\.role==='employee'\)/,
  /\(isEmployeeSession\?'':'<div><label>المدفوع/,
  /\(isEmployeeSession\?'':'<div class="calc" id="skProfit"><\/div>'\)/,
  /if\(pb\)\{pb\.hidden=isEmployeeSession;if\(!isEmployeeSession\)/,
  /\(isEmployeeSession\?'':skPriceF\("mBuy","سعر الشراء/,
  /if\(!isEmployeeSession\)h\+='<section class="job"><h2>ذمم الزبائن/,
  /if\(!isEmployeeSession\)h\+='<section class="job"><h2>قيمة المخزون الحالي/,
  /if\(isEmployeeSession&&\['fx','backup','restore','accounts','accountnew'/,
  /'purchaseopen','purchaseprint','salevoid','grpnew','grpren','grpdel','matdel','rolldel','imp'\]\.indexOf\(a\)>=0/,
  /if\(!isEmployeeSession\)tot\.push\(\["المتبقي"/,
  /!isEmployeeSession&&t\.rem>0\?/,
  /!isEmployeeSession&&!priceEditing\?'<button type="button" class="del" data-act="salevoid"/,
  /paid:isEmployeeSession\?'0':String\(r2\(skNum\(s\.paid\)\)\)/,
  /function enterSection\(k\)\{if\(isEmployeeSession\)\{stkGo\("salesHome"\);return;\}/,
  /function showCurtainsHome\(\)\{\s*if\(isEmployeeSession\)\{stkGo\("salesHome"\);return;\}/,
  /function showFab\(\)\{\s*if\(isEmployeeSession\)\{stkGo\("salesHome"\);return;\}/,
  /function showForm\(\)\{if\(isEmployeeSession\)\{stkGo\("salesHome"\);return;\}/,
  /function showList\(\)\{\s*if\(isEmployeeSession\)\{stkGo\("salesHome"\);return;\}/,
  /if\(tab==="curtains"\)\{if\(isEmployeeSession\)\{stkGo\("salesHome"\);return;\}/,
  /if\(!isEmployeeSession\)skEnsureRollCosts\(\)/,
  /load\(\);if\(!isEmployeeSession\)Object\.keys\(store\.jobs\)/,
  /if\(!isEmployeeSession\)h\+='<div class="bar noprint"[^]*data-act="grpnew"/,
  /\(isEmployeeSession\?'':' <button type="button" class="del" data-act="rolldel"/,
  /'grpnew','grpren','grpdel','matdel','rolldel','imp'/,
  /if\(!isEmployeeSession\)\{\s*var p=prompt\("سعر الشراء الجديد للمتر/
];
for(const contract of contracts)assert.match(source,contract,'missing employee UI privacy contract: '+contract);
console.log('Employee financial UI privacy contract tests passed');
