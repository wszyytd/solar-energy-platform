// Run: node check.cjs [--capture]. Requires local Playwright + Chromium.
// PLAYWRIGHT_PATH and CHROMIUM_PATH optionally select an existing installation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const source = pathToFileURL(path.join(__dirname,'modao-preview.html')).href;
const output = path.join(__dirname,'screenshots');
const capture = process.argv.includes('--capture');
const ids = ['PV-01','PV-02','M-01','M-02'];
async function settle(p){await p.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))});}
const isShown = selector => selector.first().isVisible();
async function scene(p) {
  if(await isShown(p.locator('#sceneFrame'))) {
    const f=await (await p.locator('#sceneFrame').elementHandle()).contentFrame();
    assert(f,'未加载场景子页面'); await f.locator('#detail').waitFor({state:'visible'}); return f;
  }
  await p.locator('#detail').waitFor({state:'visible'}); return p.mainFrame();
}
async function fit(f) {
  const pos=await f.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
  assert(pos[0]<=pos[1]+1,'页面横向溢出：'+pos);
}
async function shot(p,name){if(!capture)return;await p.mouse.move(0,0);await settle(p);await p.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});}
async function date(f,value){await f.locator('#date').fill(value);await f.locator('#date').dispatchEvent('change');}
async function filters(f,place,day,range){await f.locator('#area').selectOption(place);await date(f,day);await f.locator('#range').selectOption(range);}
async function pick(f,id,keyboard=false){
  const btn=f.locator('[data-asset="'+id+'"]:visible');assert.equal(await btn.count(),1);
  if(keyboard)await btn.press('Enter');else await btn.click();await settle(f);
  assert.equal(await btn.getAttribute('aria-pressed'),'true');
  assert.equal(await f.locator('[data-asset][aria-pressed=true]:visible').count(),1);
  assert.equal(await f.locator('#asset-id').innerText(),id);assert.equal(await f.locator('#unit').innerText(),id.startsWith('PV')?'kW':'kWh');
}
async function delta(chart,h){await chart.press('Home');for(let i=6;i<h;i++)await chart.press('ArrowRight');}
async function csv(p){
  const [file]=await Promise.all([p.waitForEvent('download'),p.locator('[data-act=csv]').click()]);
  return fs.readFileSync(await file.path(),'utf8');
}

async function main() {
  if(capture)fs.mkdirSync(output,{recursive:true});
  const b=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  try {
    for(const [width,height] of [[1920,1080],[1366,768],[390,844]]){
      const p=await b.newPage({viewport:{width,height},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce',acceptDownloads:true,offline:true});
      p.setDefaultTimeout(4500);
      const errors=[],network=[];
      p.on('pageerror',e=>errors.push(String(e.message)));
      p.on('request',r=>{if(/^https?:/.test(r.url()) || (r.url().startsWith('file:') && r.url().split('#')[0]!==source))network.push(r.url());});
      await p.goto(source);let f=await scene(p);await settle(f);await fit(p);await fit(f);
      assert.match(await f.locator('body').innerText(),/模拟|样例/,'首页应标注模拟数据');
      if(width===1920)await shot(p,'01-scene');
      if(width===1366)await shot(p,'02-laptop');
      const chart=()=>f.locator('[data-scene-chart]');
      for(const id of ids)await pick(f,id,id==='PV-02');
      await pick(f,'PV-01');
      const roof=f.locator('[data-pick="PV-02"]:visible').first();await roof.scrollIntoViewIfNeeded();
      const at=await roof.evaluate(el=>{const r=el.getBoundingClientRect();for(let y=.2;y<.85;y+=.1)for(let x=.2;x<.85;x+=.1)if(document.elementFromPoint(r.x+x*r.width,r.y+y*r.height)===el)return{x:x*r.width,y:y*r.height};return null;});
      assert(at,'遮挡了车棚点击区域');await roof.click({position:at});assert.equal(await f.locator('#asset-id').innerText(),'PV-02','应能直接点车棚而不仅是标注');
      await pick(f,'M-02');await delta(chart(),6);assert.match(await chart().getAttribute('aria-valuetext'),/0\s*kWh/);
      await pick(f,'M-01');assert.equal(await f.locator('#value').innerText(),'344','总表与分表不应合并');await delta(chart(),9);assert.match(await chart().getAttribute('aria-valuetext'),/09:00.*缺失/);
      if(width===1920)await shot(p,'03-meter');
      await pick(f,'PV-01');await chart().hover();assert(await isShown(f.locator('[data-chart-tooltip]')),'鼠标应能读值');
      await filters(f,'qx','2026-11-15','half');await settle(f);
      assert.notEqual(await f.locator('#value').innerText(),'14.8');
      assert.equal(await chart().getAttribute('aria-valuemin'),'12');
      await date(f,'2026-11-01');assert.match(await f.locator('#detail').innerText(),/无有效|暂无|无记录/);assert.equal(await chart().getAttribute('role'),'img');
      await filters(f,'yl','2026-11-16','day');
      if(width===1920){
        await f.locator('#fullscreen').click();
        await p.waitForFunction(()=>!!document.fullscreenElement);
        await f.locator('#fullscreen').click();
        await p.waitForFunction(()=>!document.fullscreenElement);
      }
      await pick(f,'M-01');await delta(chart(),9);
      await routes(p,f,width);
      assert.deepEqual(errors,[],'出现运行时错误');assert.deepEqual(network,[],'离线演示不应请求外部资源或相邻本地文件');
      await p.close();console.log('PASS '+width+'×'+height+'：场景、数据口径、键鼠、筛选、往返、CSV、离线。');
    }
  }finally{await b.close();}
}

async function routes(p,f,width){
  // Controls for entering sibling workspaces are deliberately tested through the UI.
  await f.locator('#to-history').click();
  const hist=p.locator('.hist-main');await hist.waitFor();await settle(p);await fit(p);
  assert.equal(await p.locator('[data-field=asset]').inputValue(),'M-01');
  assert.match(await p.locator('tr.picked').innerText(),/09:00.*10:00[\s\S]*?缺失/,'资产及选中的时段必须跨页带入');
  if(width===1920)await shot(p,'04-history');
  const m=await csv(p);assert.match(m,/"09:00","10:00","M-01","区间用电","","kWh","缺失",""/);assert.equal(m.trim().split(/\r?\n/).length,13);
  await p.locator('[data-field=asset]').selectOption('M-02');assert.match(await csv(p),/"0","kWh","有效"/);
  await p.locator('[data-act=back]').click();f=await scene(p);assert.equal(await f.locator('#asset-id').innerText(),'M-01','返回场景应还原进入前的资产');
  async function more(selector){
    if(!(await f.locator(selector).isVisible()))await f.locator('#more-views summary').click();
    await f.locator(selector).click();
  }
  await more('#to-analysis');await p.locator('.plotbox[data-mode=both] svg').waitFor();
  const track=p.locator('svg.timeline');await track.press('Home');await track.press('ArrowRight');assert.equal(await track.getAttribute('aria-valuenow'),'7');
  await fit(p);
  await p.locator('[data-act=detail]').click();await hist.waitFor();await p.locator('[data-act=back]').click();await p.locator('.plotbox[data-mode=both] svg').waitFor();
  await p.locator('[data-act=sceneHome]').click();f=await scene(p);
  await more('#to-login');await p.locator('#loginform').waitFor();await fit(p);
  if(width===1920)await shot(p,'05-entry');
  await p.locator('#loginform [value=history]').check();await p.locator('#loginform [type=submit]').click();await hist.waitFor();await p.locator('[data-act=sceneHome]').click();await scene(p);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
