'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('js/measurement-app.js','utf8');

assert.match(source,/var isEmployeeSession=!!\(window\.__khEmployeeSessionScope&&window\.__khEmployeeSessionScope\.role==='employee'\)/);
assert.match(source,/isEmployeeSession\?'':'<div><label>المدفوع/);
assert.match(source,/id="skProfit"\'\+\(isEmployeeSession\?' hidden':' '\)/);
assert.match(source,/if\(pb\)\{pb\.hidden=isEmployeeSession;if\(!isEmployeeSession\)/);
assert.match(source,/isEmployeeSession\?'':'<div class="full"><small[^]*سعر الصرف الحالي/);
assert.match(source,/isEmployeeSession\?'':skPriceF\("mBuy","سعر الشراء/);
assert.match(source,/if\(!isEmployeeSession\)h\+='<section class="job"><h2>ذمم الزبائن/);
assert.match(source,/if\(!isEmployeeSession\)h\+='<section class="job"><h2>قيمة المخزون الحالي/);
assert.match(source,/if\(isEmployeeSession&&\[[^\]]*'accountnew'[^\]]*'purchaseopen'[^\]]*'salevoid'[^\]]*\]/);
assert.match(source,/if\(!isEmployeeSession\)tot\.push\(\["المتبقي"/);
assert.match(source,/!isEmployeeSession&&t\.rem>0\?/);
assert.match(source,/if\(!isEmployeeSession\)h\+='<div class="bar noprint"/);
assert.match(source,/paid:isEmployeeSession\?'0':String\(r2\(skNum\(s\.paid\)\)\)/);
console.log('Employee financial UI privacy contract tests passed');
