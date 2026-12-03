// Run: node check.cjs [--capture]. Requires local Playwright + Chromium.
// PLAYWRIGHT_PATH and CHROMIUM_PATH optionally select an existing installation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const source = pathToFileURL(path.join(__dirname, 'modao-preview.html')).href;
const output = path.join(__dirname, 'screenshots');
const capture = process.argv.includes('--capture');
const ids = ['PV-01', 'PV-02', 'M-01', 'M-02'];

async function settle(p) {
  await p.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

async function fit(p, expectNoVerticalScroll = true) {
  const m = await p.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    iw: innerWidth,
    sh: document.documentElement.scrollHeight,
    ih: innerHeight
  }));
  assert(m.sw <= m.iw + 1, `页面横向溢出：${m.sw} > ${m.iw}`);
  if (expectNoVerticalScroll) assert(m.sh <= m.ih + 2, `页面纵向溢出：${m.sh} > ${m.ih}`);
}

async function shot(p, name) {
  if (!capture) return;
  await p.mouse.move(0, 0);
  await settle(p);
  await p.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled' });
}

async function setDate(p, value) {
  await p.locator('#date').fill(value);
  await p.locator('#date').dispatchEvent('change');
}

async function pick(p, id, keyboard = false) {
  const btn = p.locator('[data-asset="' + id + '"]:visible');
  assert.equal(await btn.count(), 1);
  if (keyboard) await btn.press('Enter');
  else await btn.click();
  await settle(p);
  assert.equal(await btn.getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('[data-asset][aria-pressed="true"]:visible').count(), 1);
  assert.equal(await p.locator('#asset-id').innerText(), id);
  assert.equal(await p.locator('#unit').innerText(), id.startsWith('PV') ? 'kW' : 'kWh');
}

// overflow-x:hidden can conceal inaccessible controls without making scrollWidth grow.
async function fitsWidth(locator, label) {
  const cut = await locator.evaluateAll(els => els.filter(e => e.getClientRects().length).map(e => {
    const r=e.getBoundingClientRect();return {name:e.getAttribute('aria-label')||e.textContent.trim(),x:r.x,right:r.right,width:innerWidth};
  }).filter(r => r.x < -1 || r.right > r.width+1));
  assert.deepEqual(cut, [],label+'被屏幕边缘截断');
}

async function checkMotion(browser) {
  const p=await browser.newPage({viewport:{width:1366,height:768},offline:true,reducedMotion:'no-preference'});
  try {
    await p.goto(source);await settle(p);
    const button=p.locator('#motion-toggle');
    if(await button.getAttribute('aria-pressed')!=='true')await button.click();
    const car=p.locator('.hw-vehicle').first();
    const before=await car.getAttribute('transform');
    await p.waitForFunction(last=>document.querySelector('.hw-vehicle')?.getAttribute('transform')!==last,before);
    await button.click();assert.equal(await button.getAttribute('aria-pressed'),'false');
    const paused=await car.getAttribute('transform');await settle(p);assert.equal(await car.getAttribute('transform'),paused);
  } finally {await p.close();}
}

async function csv(p) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.locator('[data-act=csv]').click()]);
  return fs.readFileSync(await file.path(), 'utf8');
}

async function main() {
  if (capture) fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  });
  try {
    await checkMotion(browser);
    for (const [width, height] of [[1920, 1080], [1366, 768], [1366, 678], [390, 844]]) {
      const desktop = width >= 961;
      const p = await browser.newPage({
        viewport: { width, height },
        locale: 'zh-CN',
        timezoneId: 'Asia/Shanghai',
        reducedMotion: 'reduce',
        acceptDownloads: true,
        offline: true
      });
      p.setDefaultTimeout(4500);
      const errors = [];
      const network = [];
      p.on('pageerror', (e) => errors.push(String(e.message)));
      p.on('request', (r) => {
        if (/^https?:/.test(r.url()) || (r.url().startsWith('file:') && r.url().split('#')[0] !== source)) {
          network.push(r.url());
        }
      });

      await p.goto(source);
      await p.locator('#detail').waitFor({ state: 'visible' });
      await settle(p);
      await fit(p, desktop);
      assert.match(await p.locator('body').innerText(), /模拟历史数据/);
      assert(await p.locator('.history-flag').isVisible(),'模拟历史提示应在实际画面可见');
      assert.equal(await p.locator('#motion-toggle').getAttribute('aria-pressed'),'false','尊重系统减弱动态效果');
      await fitsWidth(p.locator('.topbar button,.topbar input,.topbar select,.history-flag'),'顶栏');
      if (width === 1920) await shot(p, '01-overview-1920');

      const chart = () => p.locator('[data-scene-chart]');
      for (const id of ids) await pick(p, id, id === 'PV-02');
      await pick(p, 'PV-01');

      // Direct building click on PV-02 carport
      const roof = p.locator('[data-pick="PV-02"]:visible').first();
      await roof.scrollIntoViewIfNeeded();
      const at = await roof.evaluate((el) => {
        const r = el.getBoundingClientRect();
        for (let y = 0.2; y < 0.85; y += 0.1) {
          for (let x = 0.2; x < 0.85; x += 0.1) {
            if (document.elementFromPoint(r.x + x * r.width, r.y + y * r.height) === el) {
              return { x: x * r.width, y: y * r.height };
            }
          }
        }
        return null;
      });
      assert(at, '遮挡了车棚点击区域');
      await roof.click({ position: at });
      assert.equal(await p.locator('#asset-id').innerText(), 'PV-02');

      // M-01 09:00 gap via stepper + tooltip non-overlap check
      await pick(p, 'M-01');
      assert.equal(await p.locator('#value').innerText(), '344');
      await chart().press('End');
      for (let i = 0; i < 8; i++) await p.locator('#step-prev').click();
      await settle(p);
      assert.match(await chart().getAttribute('aria-valuetext'), /09:00.*缺失/);
      assert.match(await p.locator('[data-asset="M-01"] .pin-reading').innerText(),/缺失/,'地图与读数必须同时标出缺失');
      assert.match(await p.locator('[data-chart-tooltip]').innerText(), /09:00–10:00\s*缺失/);
      const tooltip=await p.locator('[data-chart-tooltip]').boundingBox(),svg=await chart().boundingBox();
      assert(tooltip && svg && tooltip.y >= svg.y + svg.height-1,'逐时读数应在曲线或柱形下，不能盖住数据');
      if(desktop)assert(tooltip.y>=0&&tooltip.y+tooltip.height<=height,'桌面读数需在首屏');
      await fitsWidth(p.locator('[data-chart-tooltip]'),'逐时读数');
      if (width === 1366 && height===768) await shot(p, '02-overview-gap-1366');

      // Jump from Overview gap directly to Page 2 Ledger
      await p.locator('#to-history').click();
      await p.locator('.ledger-workspace').waitFor({ state: 'visible' });
      await settle(p);
      await fit(p, desktop);
      assert.match(await p.locator('tr.picked').innerText(), /09:00.*10:00[\s\S]*?缺失[\s\S]*?无来源记录/);
      if (width === 1366 && height===768) await shot(p, '05-detail-ledger-1366');

      // CSV export verification (M-01 missing blank vs M-02 valid zero)
      const m1Csv = await csv(p);
      assert.match(m1Csv, /"09:00","10:00","M-01","区间用电","","kWh","缺失",""/);
      assert.equal(m1Csv.trim().split(/\r?\n/).length, 13);

      await p.locator('[data-ledger-asset="M-02"]').click();
      await p.locator('tr[data-hour="6"]').click();
      assert.equal(await p.locator('tr.picked td').nth(2).innerText(), '0');
      assert.match(await csv(p), /"0","kWh","有效"/);

      // Page 2 Multi-Chart comparison sub-tab (4 synchronized charts)
      await p.locator('[data-subtab="charts"]').click();
      await p.locator('#chart-dual svg').waitFor({ state: 'visible' });
      await settle(p);
      await fit(p, desktop);
      assert.equal(await p.locator('#chart-pvcomp svg').count(), 1);
      assert.equal(await p.locator('#chart-dod svg').count(), 1);
      assert.equal(await p.locator('.matrix-row').count(), 4);
      await fitsWidth(p.locator('.detail-subbar button'),'分析筛选及读数控件');
      const dual=p.locator('#chart-dual svg');
      await dual.focus();await p.keyboard.press('Home');await settle(p);await p.keyboard.press('ArrowRight');await settle(p);
      assert.equal(await dual.getAttribute('aria-valuenow'),'7','连续按键应在同一张图内移动，不应把焦点还给页面');
      await p.locator('[data-mcell-asset="M-01"][data-mcell-hour="9"]').click();
      await settle(p);assert.equal(await dual.getAttribute('aria-valuenow'),'9');
      assert.match(await p.locator('[data-mcell-asset="M-01"][data-mcell-hour="9"]').getAttribute('aria-label'),/缺失/);
      assert.match(await p.locator('[data-mcell-asset="M-02"][data-mcell-hour="6"]').getAttribute('aria-label'),/0\s*kWh/);
      // Capture a useful mid-day four-chart comparison, not a zero-valued early interval.
      await p.locator('[data-mcell-asset="PV-01"][data-mcell-hour="12"]').click();await settle(p);
      if (width === 1920) await shot(p, '03-detail-charts-1920');
      if (width === 1366 && height===768) await shot(p, '04-detail-charts-1366');

      // Return to Overview and verify date empty state
      await p.locator('#nav-overview').click();
      await p.locator('#detail').waitFor({ state: 'visible' });
      await setDate(p, '2026-11-01');
      assert.match(await p.locator('#detail').innerText(), /无有效|暂无|无记录/);
      await setDate(p, '2026-11-16');
      await pick(p,'M-02');await chart().press('Home');
      assert.match(await p.locator('[data-asset="M-02"] .pin-reading').innerText(),/0\s*kWh/,'场景应能显示真实零值');
      await pick(p,'PV-02');assert.equal(await chart().getAttribute('aria-valuenow'),'6','在地图上切换资产需保留时刻');
      await p.locator('#area').selectOption('qx');await pick(p,'PV-01');await chart().press('End');
      assert.match(await chart().getAttribute('aria-valuetext'),/11\.5\s*kW/,'清溪不能沿用云岭的读数');
      await setDate(p,'2026-11-15');await chart().press('End');
      assert.match(await chart().getAttribute('aria-valuetext'),/9\.9\s*kW/,'切换日期应同步数据与图');

      assert.deepEqual(errors, [], '出现运行时错误');
      assert.deepEqual(network, [], '离线演示不应请求外部资源');
      await p.close();
      console.log(`PASS ${width}×${height}：双页导航、场区概览、4图分析、明细台账、CSV、离线。`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
