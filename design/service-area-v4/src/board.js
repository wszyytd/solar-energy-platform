/* Unified 2-Page State Router + Field Overview Controller + Native 3D Dynamic Scene Engine */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const D = window.SceneData;
  const reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  // Global synchronized state shared by Page 1 (Overview) and Page 2 (Detail Analysis)
  const state = {
    page: location.hash === '#detail' || location.hash === '#ledger' ? 'detail' : 'overview',
    subTab: location.hash === '#ledger' ? 'ledger' : 'charts',
    area: 'yl',
    date: '2026-11-16',
    range: 'day',
    pv: 'PV-01',
    meter: 'M-01',
    asset: 'PV-01', // active single asset on Overview & Ledger
    focus: 17, // default Overview PV-01 last sample 17:00
    carriedFromOverview: false,
    overviewSnapshot: null
  };

  let motionOn = !reducedMotion.matches;
  let rafId = 0;
  let animClock = 0;
  let lastTs = 0;
  let chartCtrl = null;
  let numRafId = 0;
  let lastNumericVal = null;

  // ── 1. Prepare Native 3D Isometric SVG with Dynamic Traffic, Solar Sheen & Focus Ripples ──
  const pv01Polys = [
    '383.66,129.43 475.18,163.75 454.72,179.56 363.2,145.24',
    '481.34,166.06 579.9,203.02 559.44,218.83 460.88,181.87',
    '358.58,148.81 450.1,183.13 428.32,199.96 336.8,165.64',
    '456.26,185.44 554.82,222.4 533.04,239.23 434.48,202.27'
  ];
  const pv02Polys = [
    '626.98,303.91 680.31,323.91 656.02,342.68 602.69,322.68',
    '601.24,323.8 654.57,343.8 630.54,362.36 577.22,342.36',
    '682.86,324.87 736.19,344.86 711.9,363.63 658.57,343.63',
    '657.12,344.75 710.45,364.75 686.42,383.32 633.1,363.32',
    '738.74,345.82 792.07,365.82 767.78,384.59 714.45,364.59',
    '713,365.71 766.33,385.71 742.3,404.27 688.98,384.27'
  ];

  // Exact 1-based line ranges of the 8 native 3D highway vehicles in scene.svg
  const nativeFleet = [
    { start: 563, end: 568, u0: -158, dir: 1, speed: 46 }, // upper lane 1 sedan
    { start: 633, end: 640, u0: -52, dir: 1, speed: 38 },  // upper lane 3 van
    { start: 1036, end: 1041, u0: 168, dir: 1, speed: 42 }, // upper lane 2 sedan A
    { start: 1151, end: 1156, u0: 266, dir: 1, speed: 38 }, // upper lane 3 sedan
    { start: 1299, end: 1304, u0: 610, dir: 1, speed: 42 }, // upper lane 2 sedan B
    { start: 968, end: 973, u0: 36, dir: -1, speed: 44 },  // lower lane 2 symmetric sedan
    // Cloned forward-facing symmetric sedans replace reversed-cab static trucks at lines 1305..1312 and 1348..1355
    { cloneOf: 5, u0: 496, duShift: 460, dvShift: 4, dir: -1, speed: 44 },
    { cloneOf: 5, u0: 826, duShift: 790, dvShift: -18, dir: -1, speed: 48 }
  ];

  const sceneAnchors = {
    'PV-01': [466, 180],
    'M-01': [290, 241],
    'PV-02': [688, 360],
    'M-02': [695, 451]
  };

  function mountAnimatedSceneSvg() {
    const rawLines = JSON.parse($('map-data').textContent);
    const out = [];
    const skipRanges = new Set();
    const wrapStarts = new Map();

    // Mark reversed-cab lower-lane static trucks for clean replacement by symmetric sedans
    for (let ln = 1305; ln <= 1312; ln++) skipRanges.add(ln);
    for (let ln = 1348; ln <= 1355; ln++) skipRanges.add(ln);

    nativeFleet.forEach((v, idx) => {
      if (v.start) wrapStarts.set(v.start, { ...v, idx });
    });

    const sedanTemplate = rawLines.slice(967, 973).join('\n');

    for (let i = 0; i < rawLines.length; i++) {
      const ln = i + 1;
      if (skipRanges.has(ln)) continue;

      const wrap = wrapStarts.get(ln);
      if (wrap) {
        const chunk = rawLines.slice(wrap.start - 1, wrap.end).join('\n');
        out.push(`<g class="hw-vehicle" data-car-idx="${wrap.idx}">${chunk}</g>`);
        i = wrap.end - 1;
        continue;
      }

      let line = rawLines[i];
      if (line.includes('</defs>')) {
        const extraDefs = `
          <clipPath id="v4-clip-pv01">${pv01Polys.map((pts) => `<polygon points="${pts}"/>`).join('')}</clipPath>
          <clipPath id="v4-clip-pv02">${pv02Polys.map((pts) => `<polygon points="${pts}"/>`).join('')}</clipPath>
          <linearGradient id="v4-pv-sheen" x1="0" y1="0" x2="1" y2="0.25">
            <stop offset="0%" stop-color="#85d8bf" stop-opacity="0"/>
            <stop offset="46%" stop-color="#a5e1c6" stop-opacity="0.32"/>
            <stop offset="56%" stop-color="#ffffff" stop-opacity="0.5"/>
            <stop offset="100%" stop-color="#85d8bf" stop-opacity="0"/>
          </linearGradient>`;
        line = line.replace('</defs>', extraDefs + '</defs>');
      }

      if (ln === 1365) {
        // Inject 2 forward-facing symmetric lower-lane sedans + PV sheen + flat isometric focus ripples right before pick-shape
        const extraLowerCars = nativeFleet
          .map((v, idx) => {
            if (v.cloneOf == null) return '';
            const ox = (0.88 * v.duShift - 0.66 * v.dvShift).toFixed(1);
            const oy = (0.33 * v.duShift + 0.51 * v.dvShift).toFixed(1);
            return `<g class="hw-vehicle" data-car-idx="${idx}"><g transform="translate(${ox}, ${oy})">${sedanTemplate}</g></g>`;
          })
          .join('');

        const dynamicLayers = `${extraLowerCars}
        <g class="scene-pv-live" pointer-events="none">
          <g clip-path="url(#v4-clip-pv01)">
            <rect class="pv-irrad" data-pv-irrad="PV-01" x="325" y="120" width="275" height="135" fill="#85d8bf" fill-opacity="0.16"/>
            <g class="pv-sheen-mover" data-pv-sheen="PV-01" transform="translate(360, 0)">
              <rect x="-42" y="100" width="84" height="190" transform="skewX(-24)" fill="url(#v4-pv-sheen)" opacity="0"/>
            </g>
          </g>
          <g clip-path="url(#v4-clip-pv02)">
            <rect class="pv-irrad" data-pv-irrad="PV-02" x="570" y="298" width="235" height="118" fill="#85d8bf" fill-opacity="0.1"/>
            <g class="pv-sheen-mover" data-pv-sheen="PV-02" transform="translate(620, 0)">
              <rect x="-38" y="280" width="76" height="165" transform="skewX(-24)" fill="url(#v4-pv-sheen)" opacity="0"/>
            </g>
          </g>
        </g>
        <g class="scene-pulses" pointer-events="none">
          ${Object.entries(sceneAnchors)
            .map(
              ([id, [ax, ay]]) =>
                `<ellipse class="scene-pulse-ring" data-pulse-id="${id}" cx="${ax}" cy="${ay}" rx="8" ry="5" fill="none" stroke="${
                  id.startsWith('PV') ? '#85d8bf' : '#e6b77e'
                }" stroke-width="1.3" opacity="0"/>`
            )
            .join('')}
        </g>`;
        out.push(dynamicLayers);
      }
      out.push(line);
    }

    $('atlasBody').insertAdjacentHTML('afterbegin', out.join('\n'));
  }

  mountAnimatedSceneSvg();

  // ── 2. Mount Interactive Building Pins & Shapes ──
  const pinPlan = [
    ['PV-01', 46.6, 25.714, 24, -43, '0%', '-80%'],
    ['M-01', 29.0, 34.429, -24, 32, '-100%', '-20%'],
    ['PV-02', 68.8, 51.429, 23, -34, '0%', '-80%'],
    ['M-02', 69.5, 64.429, 22, 34, '0%', '-20%']
  ];
  const pins = new Map();
  const pinWraps = new Map();
  const pinReadings = new Map();
  for (const [id, x, y, dx, dy, tx, ty] of pinPlan) {
    const wrap = document.createElement('div');
    const btn = document.createElement('button');
    const line = document.createElement('i');
    const key = document.createElement('i');
    wrap.className = 'pin' + (id.startsWith('M') ? ' meter' : '');
    btn.className = 'pin-button';
    btn.type = 'button';
    btn.dataset.asset = id;
    btn.textContent = D.assets[id];
    btn.setAttribute('aria-label', D.assets[id] + ' ' + id + '，查看历史数据');
    const reading = document.createElement('span');
    reading.className = 'pin-reading';
    reading.setAttribute('aria-hidden', 'true');
    const when = document.createElement('span');
    const number = document.createElement('strong');
    reading.append(when, number);
    btn.append(reading);
    pinReadings.set(id, { when, number });
    key.className = 'pin-key';
    line.className = 'pin-lead';
    key.setAttribute('aria-hidden', 'true');
    line.setAttribute('aria-hidden', 'true');
    for (const [k, v] of Object.entries({
      x: x + '%',
      y: y + '%',
      dx: dx + 'px',
      dy: dy + 'px',
      tx,
      ty,
      lift: Math.hypot(dx, dy).toFixed(1) + 'px',
      tilt: Math.atan2(dx, -dy).toFixed(3) + 'rad'
    })) {
      wrap.style.setProperty('--' + k, v);
    }
    wrap.append(line, key, btn);
    $('pins').append(wrap);
    pins.set(id, btn);
    pinWraps.set(id, wrap);
    wrap.addEventListener('click', () => pickAsset(id));
  }

  const shapes = [...document.querySelectorAll('.pick-shape')];
  for (const shape of shapes) {
    const id = shape.dataset.pick;
    shape.addEventListener('click', () => pickAsset(id));
    // Preview an unselected footprint without moving the chart, the hour, or keyboard focus.
    shape.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'touch') pinWraps.get(id)?.classList.add('is-preview');
    });
    shape.addEventListener('pointerleave', () => pinWraps.get(id)?.classList.remove('is-preview'));
    const tip = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    tip.textContent = D.assets[id] + ' · 点击查看';
    shape.prepend(tip);
  }

  // ── 3. Smooth Tabular Numeric Morph (220ms ease-out) ──
  function animateValue(el, rawTarget) {
    cancelAnimationFrame(numRafId);
    if (rawTarget == null || reducedMotion.matches) {
      el.textContent = rawTarget == null ? '—' : String(rawTarget);
      lastNumericVal = rawTarget;
      return;
    }
    const startVal = typeof lastNumericVal === 'number' ? lastNumericVal : rawTarget;
    if (Math.abs(startVal - rawTarget) < 0.05) {
      el.textContent = String(rawTarget);
      lastNumericVal = rawTarget;
      return;
    }
    const decimals = String(rawTarget).includes('.') ? 1 : 0;
    const t0 = performance.now();
    const dur = 220;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - p, 3);
      const cur = startVal + (rawTarget - startVal) * ease;
      el.textContent = decimals ? cur.toFixed(1) : String(Math.round(cur));
      if (p < 1) numRafId = requestAnimationFrame(tick);
      else {
        el.textContent = String(rawTarget);
        lastNumericVal = rawTarget;
      }
    };
    numRafId = requestAnimationFrame(tick);
  }

  // ── 4. Scene Dynamic Loop (Native 3D Highway Cars + Solar Sheen + Isometric Ripple) ──
  const vehicleEls = [...document.querySelectorAll('.hw-vehicle')];
  const sheenEls = {
    'PV-01': document.querySelector('[data-pv-sheen="PV-01"]'),
    'PV-02': document.querySelector('[data-pv-sheen="PV-02"]')
  };
  const pulseEls = new Map([...document.querySelectorAll('.scene-pulse-ring')].map((el) => [el.dataset.pulseId, el]));
  // The animation only consumes readings. Resolve series on user interaction, not on every frame.
  const solarAtFocus = { 'PV-01': null, 'PV-02': null };

  function stepScene(ts) {
    if (state.page !== 'overview' || !motionOn || reducedMotion.matches || document.hidden) {
      rafId = 0;
      lastTs = 0;
      return;
    }
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    animClock += dt;

    // 1. Glide native 3D isometric cars smoothly along exact highway lanes
    const uMin = -300;
    const uMax = 1260;
    const span = uMax - uMin;
    for (const el of vehicleEls) {
      const v = nativeFleet[Number(el.dataset.carIdx)];
      if (!v) continue;
      let uNow = v.u0 + v.dir * v.speed * animClock;
      uNow = ((((uNow - uMin) % span) + span) % span) + uMin;
      const du = uNow - v.u0;
      const dx = 0.88 * du;
      const dy = 0.33 * du;
      el.setAttribute('transform', `translate(${dx.toFixed(1)}, ${dy.toFixed(1)})`);
      const edgeFade = Math.min(1, (uNow - uMin) / 110, (uMax - uNow) / 110);
      el.setAttribute('opacity', Math.max(0, edgeFade).toFixed(2));
    }

    // 2. Gentle diagonal solar glint on active PV glass arrays scaled by actual kW
    const r1 = solarAtFocus['PV-01'] ?? 0;
    const r2 = solarAtFocus['PV-02'] ?? 0;
    const cyc = (animClock % 5.6) / 5.6;

    if (sheenEls['PV-01']) {
      sheenEls['PV-01'].setAttribute('transform', `translate(${(230 + cyc * 430).toFixed(1)}, 0)`);
      const op1 = state.asset === 'PV-01' ? (r1 / 100) * 0.58 : (r1 / 100) * 0.22;
      sheenEls['PV-01'].firstElementChild.setAttribute('opacity', op1.toFixed(2));
    }
    if (sheenEls['PV-02']) {
      sheenEls['PV-02'].setAttribute('transform', `translate(${(500 + ((cyc + 0.38) % 1) * 360).toFixed(1)}, 0)`);
      const op2 = state.asset === 'PV-02' ? (r2 / 50) * 0.55 : (r2 / 50) * 0.2;
      sheenEls['PV-02'].firstElementChild.setAttribute('opacity', op2.toFixed(2));
    }

    // 3. Flat isometric focus ripple ellipse on selected building
    for (const [id, ring] of pulseEls) {
      if (id !== state.asset) {
        ring.setAttribute('opacity', '0');
        continue;
      }
      const p = (animClock % 2.5) / 2.5;
      const ease = 1 - Math.pow(1 - p, 2);
      const rx = 6 + ease * 22;
      const ry = rx * 0.62;
      ring.setAttribute('rx', rx.toFixed(1));
      ring.setAttribute('ry', ry.toFixed(1));
      ring.setAttribute('opacity', ((1 - p) * 0.58).toFixed(2));
    }

    rafId = requestAnimationFrame(stepScene);
  }

  function syncMotionLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    lastTs = 0;
    const active = motionOn && !reducedMotion.matches;
    const btn = $('motion-toggle');
    if (btn) {
      btn.setAttribute('aria-pressed', String(active));
      $('motion-glyph').setAttribute('href', active ? '#i-pause' : '#i-play');
      $('motion-label').textContent = active ? '动态' : '静止';
    }
    if (state.page === 'overview' && active && !document.hidden) {
      rafId = requestAnimationFrame(stepScene);
    } else {
      for (const ring of pulseEls.values()) ring.setAttribute('opacity', '0');
      if (sheenEls['PV-01']) sheenEls['PV-01'].firstElementChild.setAttribute('opacity', '0');
      if (sheenEls['PV-02']) sheenEls['PV-02'].firstElementChild.setAttribute('opacity', '0');
    }
  }

  function syncSceneVisuals(s) {
    const pv = s.kind === 'pv';
    const focusRow = s.rows.find((r) => r.h === state.focus);
    const isGap = !pv && s.hasData && focusRow?.v === null;

    for (const [id, btn] of pins) {
      const sel = id === state.asset;
      const series = sel ? s : D.getSeries(state.area, state.date, id, state.range);
      const v = series.rows[state.focus - series.start]?.v;
      const solar = series.kind === 'pv';
      const valueText = v != null ? v + ' ' + series.unit : !series.hasData ? '无记录' : solar ? '无采样' : '缺失';
      const fullTime = solar ? D.hour(state.focus) : D.hour(state.focus) + '–' + D.hour(state.focus + 1);
      const shortTime = (n) => String(n).padStart(2, '0');
      const cap = pinReadings.get(id);
      cap.when.textContent = solar ? D.hour(state.focus) : shortTime(state.focus) + '–' + shortTime(state.focus + 1) + '时';
      cap.number.textContent = valueText;
      btn.setAttribute('aria-label', series.name + ' ' + id + '，' + fullTime + '，' + valueText + '，查看历史数据');
      btn.setAttribute('aria-pressed', String(sel));
      pinWraps.get(id)?.classList.toggle('is-gap', sel && isGap);
      if (solar) {
        solarAtFocus[id] = v ?? null;
        const pane = document.querySelector('[data-pv-irrad="' + id + '"]');
        const roof = id === 'PV-01';
        const intensity = v > 0 ? 0.04 + Math.min(1, v / (roof ? 100 : 50)) * (roof ? 0.24 : 0.22) : 0;
        pane?.setAttribute('fill-opacity', intensity.toFixed(3));
      }
    }
    for (const shape of shapes) {
      const sel = shape.dataset.pick === state.asset;
      shape.classList.toggle('selected', sel);
      shape.classList.toggle('is-gap', sel && isGap);
    }
    for (const [id, ring] of pulseEls) {
      const gapColor = id === state.asset && isGap ? '#e08e6d' : id.startsWith('PV') ? '#85d8bf' : '#e6b77e';
      ring.setAttribute('stroke', gapColor);
    }
  }

  // ── 5. Overview Render & Controls ──
  const fmtVal = (n, unit) => (n != null ? n + ' ' + unit : '—');

  function updateStepperButtons(s) {
    $('step-prev').disabled = !s.hasData || state.focus <= s.start;
    $('step-next').disabled = !s.hasData || state.focus >= s.end - 1;
    const pv = s.kind === 'pv';
    const focusRow = s.rows.find((r) => r.h === state.focus);
    const isGap = !pv && s.hasData && focusRow?.v === null;
    $('to-history').textContent = s.hasData
      ? (isGap ? '追溯 ' : '查看 ') + D.hour(state.focus) + (pv ? '' : '–' + D.hour(state.focus + 1)) + (isGap ? ' 缺口明细' : ' 明细')
      : '进入详细分析';
  }

  function renderOverview(animateChart = true, showInitialFocus = false) {
    const s = D.getSeries(state.area, state.date, state.asset, state.range);
    const pv = s.kind === 'pv';
    const col = pv ? '#85d8bf' : '#e6b77e';
    const [winStart, winEnd] = D.windows[state.range];
    if (state.focus == null || state.focus < winStart || state.focus >= winEnd) {
      state.focus = s.last?.h ?? winStart;
    }

    $('appShell').style.setProperty('--accent', col);
    $('site-title').textContent = D.places[state.area];
    $('asset-id').textContent = s.assetId;
    $('asset-name').textContent = s.name;
    $('asset-type').textContent = pv ? '光伏站' : '电表';
    $('asset-icon').setAttribute('href', pv ? '#i-solar' : '#i-meter');
    $('metric-label').textContent = pv ? '末次采样功率' : '已覆盖时段用电量';
    $('unit').textContent = s.unit;
    animateValue($('value'), pv ? s.last?.v ?? null : s.sum);
    $('stamp').textContent = s.hasData
      ? pv
        ? s.date + ' · ' + D.hour(s.last.h) + ' 采样'
        : s.date + ' · ' + D.hour(s.start) + '–' + D.hour(s.end)
      : state.date + ' · 无有效记录';
    $('stat-a-name').textContent = pv ? '时段峰值' : '用电最多的小时';
    $('stat-a').textContent = s.peak
      ? (pv ? D.hour(s.peak.h) : D.hour(s.peak.h) + '–' + D.hour(s.peak.h + 1)) + '  /  ' + fmtVal(s.peak.v, s.unit)
      : '—';
    $('stat-b-name').textContent = pv ? '有效采样' : '有效小时';
    $('stat-b').textContent = pv ? s.count + ' 个点' : s.count + ' / ' + s.total + ' 小时';
    $('chart-title').textContent = pv ? '功率曲线' : '逐小时用电';
    $('axis-unit').textContent = s.unit;
    $('help').textContent = pv
      ? '功率为整点历史采样，单位 kW；不将功率点相加当作电量。两服务区共用示意布局，非实测底图。时间均为北京时间。'
      : '每根柱代表一小时用电量，单位 kWh。仅汇总当前单表已有记录；总表与分表不相加。缺数留空，真实零值在基线标记。';
    $('no-samples').hidden = s.hasData;
    $('range').value = state.range;

    syncSceneVisuals(s);
    updateStepperButtons(s);

    chartCtrl = D.renderChart($('plot'), s, {
      color: col,
      focusHour: state.focus,
      animate: animateChart,
      showInitial: showInitialFocus,
      onRead: (r) => {
        state.focus = r.h;
        syncSceneVisuals(s);
        updateStepperButtons(s);
      }
    });
  }

  function pickAsset(id) {
    state.asset = id;
    if (id.startsWith('PV')) state.pv = id;
    else state.meter = id;
    // Keep the selected hour when switching buildings so like-for-like readings can be compared.
    renderOverview(true, true);
    $('announce').textContent = D.places[state.area] + '，已选 ' + D.assets[id];
    if (matchMedia('(max-width:960px)').matches) {
      $('detail').scrollIntoView({ block: 'start' });
      $('back-map').focus({ preventScroll: true });
    }
  }

  // ── 6. Unified 2-Page Switcher ──
  function switchPage(targetPage, opts = {}) {
    const prev = state.page;
    state.page = targetPage;
    if (opts.subTab) state.subTab = opts.subTab;
    if (opts.carry) {
      state.carriedFromOverview = true;
      state.overviewSnapshot = {
        area: state.area,
        date: state.date,
        range: state.range,
        asset: state.asset,
        pv: state.pv,
        meter: state.meter,
        focus: state.focus
      };
    } else if (targetPage === 'overview' && opts.restore && state.overviewSnapshot) {
      Object.assign(state, state.overviewSnapshot);
      state.carriedFromOverview = false;
    } else if (targetPage === 'detail' && !opts.carry) {
      state.carriedFromOverview = false;
    }

    $('area').value = state.area;
    $('date').value = state.date;

    const ov = $('view-overview');
    const dt = $('view-detail');
    const isOv = targetPage === 'overview';
    ov.hidden = !isOv;
    dt.hidden = isOv;

    $('nav-overview').setAttribute('aria-current', isOv ? 'page' : 'false');
    $('nav-detail').setAttribute('aria-current', !isOv ? 'page' : 'false');
    if (isOv) $('nav-detail').removeAttribute('aria-current');
    else $('nav-overview').removeAttribute('aria-current');

    const activePanel = isOv ? ov : dt;
    if (prev !== targetPage && !reducedMotion.matches) {
      activePanel.classList.remove('is-entering');
      void activePanel.offsetWidth;
      activePanel.classList.add('is-entering');
    }

    if (isOv) {
      renderOverview(prev !== 'overview', Boolean(opts.restore));
      syncMotionLoop();
    } else {
      syncMotionLoop();
      window.DetailWorkspace?.render(prev !== 'detail');
    }

    const nextHash = isOv ? '#overview' : state.subTab === 'ledger' ? '#ledger' : '#detail';
    if (location.hash !== nextHash) history.replaceState(null, '', nextHash);
  }

  // Expose unified bridge for workbench.js
  window.AppBridge = {
    state,
    switchPage,
    syncGlobalInputs() {
      $('area').value = state.area;
      $('date').value = state.date;
    }
  };

  // ── 7. Wire Persistent Topbar & Overview Events ──
  $('nav-overview').addEventListener('click', () => switchPage('overview'));
  $('nav-detail').addEventListener('click', () => switchPage('detail', { subTab: 'charts', carry: false }));
  $('to-history').addEventListener('click', () => switchPage('detail', { subTab: 'ledger', carry: true }));

  $('area').addEventListener('change', (e) => {
    state.area = e.target.value;
    state.carriedFromOverview = false;
    if (state.page === 'overview') renderOverview(true, false);
    else window.DetailWorkspace?.render(true);
  });

  $('date').addEventListener('change', (e) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) {
      e.target.value = state.date;
      return;
    }
    state.date = e.target.value;
    state.carriedFromOverview = false;
    if (state.page === 'overview') renderOverview(true, false);
    else window.DetailWorkspace?.render(true);
  });

  $('range').addEventListener('change', (e) => {
    state.range = e.target.value;
    const [a, b] = D.windows[state.range];
    state.focus = Math.max(a, Math.min(b - 1, state.focus));
    renderOverview(true, false);
  });

  $('step-prev').addEventListener('click', () => {
    const [a] = D.windows[state.range];
    if (state.focus > a) {
      state.focus -= 1;
      chartCtrl?.focus(state.focus, true);
    }
  });

  $('step-next').addEventListener('click', () => {
    const [, b] = D.windows[state.range];
    if (state.focus < b - 1) {
      state.focus += 1;
      chartCtrl?.focus(state.focus, true);
    }
  });

  $('example').addEventListener('click', () => {
    state.date = '2026-11-16';
    $('date').value = state.date;
    renderOverview(true, false);
  });

  $('back-map').addEventListener('click', () => {
    document.querySelector('.map').scrollIntoView({ block: 'start' });
    pins.get(state.asset)?.focus({ preventScroll: true });
  });

  function setHelp(open) {
    $('help').hidden = !open;
    $('help-toggle').setAttribute('aria-expanded', String(open));
  }
  $('help-toggle').addEventListener('click', () => setHelp($('help').hidden));
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.help-wrap') && !$('help').hidden) setHelp(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('help').hidden) {
      setHelp(false);
      $('help-toggle').focus();
    }
  });

  $('motion-toggle').addEventListener('click', () => {
    motionOn = !motionOn;
    syncMotionLoop();
  });

  document.addEventListener('visibilitychange', () => syncMotionLoop());
  if (reducedMotion.addEventListener) {
    reducedMotion.addEventListener('change', () => syncMotionLoop());
  }

  const fs = $('fullscreen');
  if (!document.fullscreenEnabled) {
    fs.hidden = true;
  } else {
    fs.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        $('announce').textContent = '当前查看器未开放全屏，请按 F11。';
      }
    });
    document.addEventListener('fullscreenchange', () => {
      const yes = !!document.fullscreenElement;
      fs.setAttribute('aria-label', yes ? '退出全屏' : '全屏');
      fs.title = yes ? '退出全屏' : '全屏';
      $('full-glyph').setAttribute('href', yes ? '#i-exit' : '#i-full');
    });
  }

  // Initial boot (after workbench.js registers DetailWorkspace)
  queueMicrotask(() => {
    switchPage(state.page, { subTab: state.subTab });
  });
})();
