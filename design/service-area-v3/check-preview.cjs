// Run with Playwright installed: node check-preview.cjs. Use --capture to refresh review PNGs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const capture=process.argv.includes('--capture'),reference=process.argv.includes('--source')?'review.html':'modao-preview.html';
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
try{const page=await browser.newPage({viewport:{width:1440,height:900},offline:true,acceptDownloads:true});
page.setDefaultTimeout(4500);const errors=[],http=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))http.push(r.url())});
const url=pathToFileURL(path.join(__dirname,reference)).href,B=(t)=>page.getByRole('button',{name:t,exact:true}), asset=id=>page.locator('[data-asset="'+id+'"]'), check=async(sel,t)=>assert((await page.locator(sel).innerText()).includes(t),sel+' ≠ '+t);
const open=async()=>{await page.goto(url);await page.evaluate(()=>document.fonts.ready);await page.waitForFunction(()=>Array.from(document.images).every(i=>i.complete))};
const shot=async(name)=>{if(capture){await page.waitForTimeout(110);await page.screenshot({path:path.join(__dirname,name+'.png'),animations:'disabled'})}};
const size=async(w,h)=>{await page.setViewportSize({width:w,height:h});await page.waitForTimeout(90)};
const plot=async(h,rail)=>{const svg=page.locator('.timeline');const box=await svg.boundingBox();const range=await svg.evaluate(s=>[+s.getAttribute('aria-valuemin'),+s.getAttribute('aria-valuemax')+1]);const big=(await page.viewportSize()).width>=1650,left=big?60:45,right=big?27:22;
await svg.click({position:{x:left+(h-range[0]+.35)*(box.width-left-right)/(range[1]-range[0]),y:box.height*(rail==='pv'?.25:.73)}});};
const download=async()=>{const promise=page.waitForEvent('download');await B('导出 CSV').click();const f=await promise;return fs.readFileSync(await f.path(),'utf8')};
await open();await shot('02-login');await B('演示登录并进入 →').click();
for(const [w,h] of [[1920,1080],[1366,768],[1366,678]]){
await size(w,h);await check('.cards','96.8');await check('.cards','344');await check('.cards','83.3');await check('.context','06:00–18:00');
assert.equal(await page.locator('[data-asset]:visible').count(),4);assert.equal(await page.locator('[data-asset][aria-pressed=true]').count(),2);
assert.equal(await page.locator('svg.timeline text').getByText('18:00',{exact:true}).count(),1);await check('.chartpanel','缺失 2 小时');await check('.focusread','12:00–13:00 用电 47 kWh');
if(w===1920)await shot('01-screen');if(h===768)await shot('04-laptop');
const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);assert.equal(overflow,false,'horizontal overflow');
await asset('M-01').click();await plot(9,'meter');await B('查看 M-01 · 09:00–10:00 明细 →').click();
await check('.sourcebar','从大屏带入');await check('.picked','09:00–10:00');await check('.picked','无来源记录');await check('#rowcount','10 条记录 · 2 个缺失占位');
const info=await page.evaluate(()=>{const box=document.querySelector('.table-scroll').getBoundingClientRect(),end=Math.min(box.bottom,innerHeight),head=document.querySelector('thead').getBoundingClientRect().bottom;const r=[...document.querySelectorAll('tbody tr')].filter(t=>t.getBoundingClientRect().top>=head-1&&t.getBoundingClientRect().bottom<=end+1);return {n:r.length,visible:r.some(t=>t.classList.contains('picked')),back:document.querySelector('[data-act=back]').getBoundingClientRect().bottom<innerHeight}});assert(info.n>=6&&info.visible&&info.back,JSON.stringify(info));
if(h===768)await shot('05-history-laptop');
await plot(12,'meter');await check('.picked','12:00–13:00');await check('.picked','47');

await B('← 返回数据大屏').click();await check('.entry','09:00–10:00');await plot(12,'meter');if(w===1920){await page.locator('[data-act=detail]').click();await check('.sourcebar','12:00–13:00');await shot('03-history');await B('← 返回数据大屏').click()}
}
await asset('PV-02').click();await check('.cards','46.3');await check('.cards','344');await B('查看 PV-02 · 12:00 明细 →').click();await check('.historyplot','不适用');await check('.picked','46.3');await check('thead','采样时刻');await check('thead','采样功率');await check('#rowcount','12 条记录');await size(1366,768);await shot('06-history-pv');const pvCsv=await download();assert(pvCsv.includes('采样时刻')&&!pvCsv.includes('区间终点'));
await page.locator('[data-field=asset]').selectOption('M-02');await plot(6,'meter');await check('.picked','有效');assert.equal(await page.locator('.picked td').nth(2).innerText(),'0');assert((await download()).includes('"0","kWh","有效"'));
await page.locator('[data-field=asset]').selectOption('M-01');const csv=await download();assert(csv.includes('"09:00","10:00","M-01","区间用电","","kWh","缺失",""'));assert.equal(csv.trim().split(/\r?\n/).length,13);
await B('← 返回数据大屏').click();assert.equal(await asset('PV-02').getAttribute('aria-pressed'),'true');await check('.entry','PV-02 · 12:00');
await page.locator('[data-field=area]').selectOption('qx');await page.locator('[data-field=date]').fill('2026-11-15');await page.locator('[data-field=window]').selectOption('half');await check('.context','清溪服务区');await check('.context','12:00–18:00');await page.locator('.timeline').focus();await page.keyboard.press('End');await check('.entry','17:00');
await page.locator('[data-act=detail]').click();await check('.sourcebar','清溪服务区 · 2026-11-15 · 12:00–18:00 · PV-02 · 17:00');await B('← 返回数据大屏').click();await check('.entry','17:00');
await page.locator('[data-field=window]').selectOption('all');await check('.context','00:00–24:00');await page.locator('[data-field=date]').fill('2026-12-01');await check('.cards','无有效采样');await page.locator('[data-act=detail]').click();await check('.empty','窗口内无采样记录');await open();await page.getByRole('radio',{name:'业务管理'}).check();await B('演示登录并进入 →').click();await check('.sourcebar','自主查询');assert.deepEqual(errors,[]);assert.deepEqual(http,[]);
console.log('PASS '+reference+' · 1920×1080 / 1366×768 / 1366×678 · shared axis, gap drill-through, ≥6 detail rows, return state, PV, true zero, CSV, filters, keyboard, no data, offline.');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
