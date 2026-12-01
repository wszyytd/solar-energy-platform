(() => {
  'use strict';

  const $ = (q, el = document) => el.querySelector(q);
  const root = $('#app');

  const names = {
    'PV-01': '屋顶光伏',
    'PV-02': '车棚光伏',
    'M-01': '综合楼总表',
    'M-02': '充电区分表'
  };
  const meterScope = {
    'M-01': '单表独立查询（不叠加分表）',
    'M-02': '分表独立查询（不与总表相加）'
  };
  const places = { yl: '云岭服务区', qx: '清溪服务区' };
  const windows = { day: [6, 18], half: [12, 18], all: [0, 24] };

  // Default state: Yunling Service Area, 2026-11-16, 06:00–18:00, focused on 12:00 peak comparison
  const sel = { area: 'yl', date: '2026-11-16', window: 'day', pv: 'PV-01', meter: 'M-01', kind: 'meter', focus: 12 };

  const byHash = () => ({'#login':'login','#history':'history','#analysis':'screen','#scene':'scene'}[location.hash] || 'scene');
  let page = byHash(), previousView = null, returnTarget = 'scene';
  sel.kind = 'pv'; sel.focus = 17;
  let dest = 'screen';
  let hq = page === "history" ? { ...sel } : null;
  let origin = null;
  let showDemoBar = false;
  let showSceneModal = false;
  let hasAnimatedIntro = false;
  const reducedMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let sceneMotionOn = false;
  let tourPlaying = false;
  let tourTimer = 0;
  let sceneRafId = 0;
  let sceneAnimClock = 0;
  let sceneLastTs = 0;

  const isPV = (id) => id.startsWith('PV');
  const hr = (n) => String(n).padStart(2, '0') + ':00';
  const span = (h) => `${hr(h)}–${hr(h + 1)}`;
  const period = (q) => windows[q.window].map(hr).join('–');
  const num = (n) => (n == null ? '—' : String(Math.round(n * 10) / 10));

  // Both workspaces read one historical fixture; kW point values never become kWh.
  function data(q, id) { return window.SceneData.getSeries(q.area,q.date,id,q.window).rows; }

  function stats(rows) {
    const valid = rows.filter((x) => x.v != null);
    return {
      valid,
      n: valid.length,
      total: rows.length,
      sum: valid.length ? Math.round(valid.reduce((s, x) => s + x.v, 0) * 10) / 10 : null,
      peak: valid.reduce((m, x) => (!m || x.v > m.v ? x : m), null),
      last: valid.at(-1),
      pct: ((100 * valid.length) / rows.length).toFixed(1)
    };
  }

  function holes(rows) {
    const gaps = [];
    for (const r of rows) {
      if (r.v !== null) continue;
      const last = gaps.at(-1);
      if (last?.[1] === r.h) last[1]++;
      else gaps.push([r.h, r.h + 1]);
    }
    return gaps;
  }

  function readAt(q, id) {
    return data(q, id).find((x) => x.h === q.focus)?.v ?? null;
  }

  function datum(v, unit) {
    return v == null ? (unit === 'kW' ? '无采样' : '缺失') : `${num(v)} ${unit}`;
  }

  // Monotone cubic Hermite spline (Fritsch-Carlson): smooth without overshooting real hourly points
  function smoothPath(pts) {
    if (!pts.length) return '';
    if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    if (pts.length === 2) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)} L${pts[1].x.toFixed(1)},${pts[1].y.toFixed(1)}`;
    const n = pts.length;
    const dx = [];
    const dy = [];
    const m = [];
    for (let i = 0; i < n - 1; i++) {
      dx[i] = pts[i + 1].x - pts[i].x;
      dy[i] = pts[i + 1].y - pts[i].y;
      m[i] = dy[i] / dx[i];
    }
    const t = new Array(n);
    t[0] = m[0];
    t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) {
      t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    }
    for (let i = 0; i < n - 1; i++) {
      if (Math.abs(m[i]) < 1e-6) {
        t[i] = 0;
        t[i + 1] = 0;
      } else {
        const a = t[i] / m[i];
        const b = t[i + 1] / m[i];
        const s = a * a + b * b;
        if (s > 9) {
          const tau = 3 / Math.sqrt(s);
          t[i] = tau * a * m[i];
          t[i + 1] = tau * b * m[i];
        }
      }
    }
    let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const c1x = pts[i].x + dx[i] / 3;
      const c1y = pts[i].y + (dx[i] * t[i]) / 3;
      const c2x = pts[i + 1].x - dx[i] / 3;
      const c2y = pts[i + 1].y - (dx[i] * t[i + 1]) / 3;
      d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${pts[i + 1].x.toFixed(1)},${pts[i + 1].y.toFixed(1)}`;
    }
    return d;
  }

  // Unified SVG Icons (1.6px consistent stroke — zero emoji, zero unicode arrows)
  const icoBrand = `<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><path d="M2.4 13L5.4 3H7.8L4.8 13H2.4Z" fill="#090A0B"/><path d="M8.4 13L11.4 3H13.8L10.8 13H8.4Z" fill="#0E8F64"/></svg></span>`;
  const icoFull = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/></svg>`;
  const icoExit = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4m11-5v5h5m0 6h-5v5M4 15h5v5"/></svg>`;
  const icoLeft = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>`;
  const icoRight = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;
  const icoExpand = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>`;
  const icoClose = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>`;
  const icoPlay = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><polygon points="7,5 19,12 7,19" fill="currentColor" stroke="none"/></svg>`;
  const icoStop = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none"/></svg>`;
  const icoPause = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/></svg>`;

  const opt = (v, t, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${t}</option>`;

  function topbar(q, mode = 'screen') {
    const isFull = !!document.fullscreenElement;

    const center =
      mode === 'login'
        ? ''
        : `<div class="context">
            <span class="site-picker">
              <select aria-label="选择服务区" data-field="area">${Object.entries(places).map(([v, n]) => opt(v, n, q.area)).join('')}</select>
              <i class="chev" aria-hidden="true"></i>
            </span>
            <input class="date-input num" aria-label="查询日期（北京时间）" data-field="date" type="date" value="${q.date}">
            <div class="seg-tabs" role="tablist" aria-label="分析时段">
              ${Object.entries(windows)
                .map(
                  ([key, [a, b]]) =>
                    `<button type="button" class="seg-tab num" role="tab" aria-selected="${q.window === key}" data-window="${key}">${hr(a)}–${hr(b)}</button>`
                )
                .join('')}
            </div>
            ${
              mode === 'history'
                ? `<span class="site-picker">
                    <select aria-label="选择资产" data-field="asset">${Object.keys(names).map((id) => opt(id, `${id} ${names[id]}`, q[q.kind])).join('')}</select>
                    <i class="chev" aria-hidden="true"></i>
                  </span>`
                : ''
            }
            <span class="tz-note">北京时间</span>
          </div>`;

    const right =
      mode === 'screen'
        ? `<span class="sim-badge"><span class="sim-dot" aria-hidden="true"></span>模拟历史数据</span>
           <span class="v-sep" aria-hidden="true"></span>
           <button type="button" class="top-btn" data-act="toggleDemo" aria-pressed="${showDemoBar}">演示路径</button>
           <button type="button" class="top-btn" data-act="historyNav">历史查询</button>
           <button type="button" class="top-btn top-btn-icon" data-act="full" aria-label="${isFull ? '退出全屏' : '全屏'}" title="${isFull ? '退出全屏' : '全屏'}">${isFull ? icoExit : icoFull}</button>`
        : mode === 'history'
          ? `<span class="sim-badge"><span class="sim-dot" aria-hidden="true"></span>模拟历史数据</span>
             <span class="v-sep" aria-hidden="true"></span>
             <button type="button" class="top-btn top-btn-icon" data-act="full" aria-label="${isFull ? '退出全屏' : '全屏'}" title="${isFull ? '退出全屏' : '全屏'}">${isFull ? icoExit : icoFull}</button>`
          : `<span class="sim-badge"><span class="sim-dot" aria-hidden="true"></span>模拟历史数据</span>
             <span class="v-sep" aria-hidden="true"></span>
             <button type="button" class="top-btn" data-act="back">进入观测台</button>`;

    return `<header class="topbar">
      <div class="top-left">
        <div class="brand">${icoBrand}<span>路能观测站</span></div>
        ${mode !== 'login' ? '<span class="v-sep" aria-hidden="true"></span>' : ''}
        ${center}
      </div>
      <div class="top-right">${mode==='login'?'':'<button type="button" class="top-btn" data-act="sceneHome">场景大屏</button>'}${right}</div>
    </header>`;
  }

  // Isometric traffic definitions inside SVG highway transform matrix(.88 .33 -.66 .51 350 95)
  const trafficFleet = [
    { laneY: 524, minX: 60, maxX: 640, dir: 1, speed: 56, phase: 0.14, body: '#B8C2CE', len: 18 },
    { laneY: 524, minX: 60, maxX: 640, dir: 1, speed: 56, phase: 0.64, body: '#8E99A8', len: 16 },
    { laneY: 543, minX: 60, maxX: 640, dir: 1, speed: 44, phase: 0.39, body: '#CBD4DF', len: 21 },
    { laneY: 580, minX: 70, maxX: 570, dir: -1, speed: 52, phase: 0.22, body: '#9AA5B4', len: 17 },
    { laneY: 580, minX: 70, maxX: 570, dir: -1, speed: 52, phase: 0.74, body: '#C2CCD8', len: 19 },
    { laneY: 600, minX: 70, maxX: 570, dir: -1, speed: 40, phase: 0.51, body: '#8591A0', len: 16 },
    { laneY: 351, minX: 112, maxX: 352, dir: 1, speed: 20, phase: 0.32, body: '#AEB8C5', len: 15, softEdge: true }
  ];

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

  const sceneAnchors = {
    'PV-01': [466, 180],
    'M-01': [290, 241],
    'PV-02': [688, 360],
    'M-02': [695, 451]
  };

  function vehicleSvg(v, idx) {
    const half = v.len / 2;
    const flip = v.dir < 0 ? ' scale(-1, 1)' : '';
    const initX = v.dir > 0 ? v.minX + (v.maxX - v.minX) * v.phase : v.maxX - (v.maxX - v.minX) * v.phase;
    return `<g class="scene-car" data-car-idx="${idx}" transform="translate(${initX.toFixed(1)}, ${v.laneY})${flip}">
      <rect x="${(-half + 0.8).toFixed(1)}" y="-3.2" width="${v.len.toFixed(1)}" height="8.2" rx="2.5" fill="#090B0E" opacity="0.45"/>
      <polygon points="${half.toFixed(1)},-2.8 ${(half + 12).toFixed(1)},-5.2 ${(half + 12).toFixed(1)},5.2 ${half.toFixed(1)},2.8" fill="#E2E8F0" opacity="0.14"/>
      <rect x="${(-half).toFixed(1)}" y="-4.1" width="${v.len.toFixed(1)}" height="8.2" rx="2.4" fill="${v.body}"/>
      <rect x="${(-half * 0.42).toFixed(1)}" y="-3" width="${(v.len * 0.48).toFixed(1)}" height="6" rx="1.4" fill="#18202A"/>
      <rect x="${(half - 1.3).toFixed(1)}" y="-3.1" width="1.4" height="1.9" rx="0.4" fill="#F8FAFC"/>
      <rect x="${(half - 1.3).toFixed(1)}" y="1.2" width="1.4" height="1.9" rx="0.4" fill="#F8FAFC"/>
      <rect x="${(-half - 0.2).toFixed(1)}" y="-3" width="1.1" height="1.8" rx="0.4" fill="#D46666" opacity="0.85"/>
      <rect x="${(-half - 0.2).toFixed(1)}" y="1.2" width="1.1" height="1.8" rx="0.4" fill="#D46666" opacity="0.85"/>
    </g>`;
  }

  // Re-tone architectural SVG onto Linear neutral obsidian graphite + inject dynamic traffic, solar irradiance, and isometric focus rings
  function neutralSceneSvg(viewBox, prefix = 's-') {
    let svg = window.SCENE_SVG || '';
    const extraDefs = `
      <clipPath id="${prefix}clip-pv01">${pv01Polys.map((pts) => `<polygon points="${pts}"/>`).join('')}</clipPath>
      <clipPath id="${prefix}clip-pv02">${pv02Polys.map((pts) => `<polygon points="${pts}"/>`).join('')}</clipPath>
      <linearGradient id="${prefix}pv-sheen" x1="0" y1="0" x2="1" y2="0.25">
        <stop offset="0%" stop-color="#A7F3D0" stop-opacity="0"/>
        <stop offset="45%" stop-color="#A7F3D0" stop-opacity="0.34"/>
        <stop offset="55%" stop-color="#FFFFFF" stop-opacity="0.52"/>
        <stop offset="100%" stop-color="#A7F3D0" stop-opacity="0"/>
      </linearGradient>`;

    const trafficGroup = `<g class="scene-traffic" transform="matrix(.88 .33 -.66 .51 350 95)" pointer-events="none">${trafficFleet
      .map((v, idx) => vehicleSvg(v, idx))
      .join('')}</g>`;

    const dynamicOverlay = `<g class="scene-pv-live" pointer-events="none">
      <g clip-path="url(#${prefix}clip-pv01)">
        <rect class="pv-irrad" data-pv-irrad="PV-01" x="325" y="120" width="275" height="135" fill="#85D8BF" fill-opacity="0.24"/>
        <g class="pv-sheen-mover" data-pv-sheen="PV-01" transform="translate(360, 0)">
          <rect x="-45" y="100" width="90" height="190" transform="skewX(-24)" fill="url(#${prefix}pv-sheen)" opacity="0.55"/>
        </g>
      </g>
      <g clip-path="url(#${prefix}clip-pv02)">
        <rect class="pv-irrad" data-pv-irrad="PV-02" x="570" y="298" width="235" height="118" fill="#85D8BF" fill-opacity="0.16"/>
        <g class="pv-sheen-mover" data-pv-sheen="PV-02" transform="translate(620, 0)">
          <rect x="-40" y="280" width="80" height="165" transform="skewX(-24)" fill="url(#${prefix}pv-sheen)" opacity="0.4"/>
        </g>
      </g>
    </g>
    <g class="scene-pulses" pointer-events="none">
      ${Object.entries(sceneAnchors)
        .map(
          ([id, [ax, ay]]) =>
            `<ellipse class="scene-pulse-ring" data-pulse-id="${id}" cx="${ax}" cy="${ay}" rx="8" ry="5" fill="none" stroke="${
              isPV(id) ? '#85D8BF' : '#E6B77E'
            }" stroke-width="1.35" opacity="0"/>`
        )
        .join('')}
    </g>`;

    svg = svg
      .replace('viewBox="0 0 1000 700"', `viewBox="${viewBox}"`)
      .replace('<rect width="1000" height="700" fill="url(#sa-base)" opacity="0.62"/>', '')
      .replace('</defs>', `${extraDefs}</defs>`)
      .replace(
        '<g transform="matrix(.88 .33 -.66 .51 350 95)"><rect x="132" y="273"',
        `${trafficGroup}<g transform="matrix(.88 .33 -.66 .51 350 95)"><rect x="132" y="273"`
      )
      .replace('<polygon points="380.14,119.72 604.54,203.87', `${dynamicOverlay}<polygon points="380.14,119.72 604.54,203.87`);

    return svg.replace(/id="(sa-[\w-]+|sceneName)"/g, (m,id)=>'id="'+prefix+id+'"').replace(/url\(#(sa-[\w-]+)\)/g,(m,id)=>'url(#'+prefix+id+')').replace('aria-labelledby="sceneName"','aria-label="场区资产示意"');
  }

  const scenePins = [
    ['PV-01', 466, 180, -14, -26, '-52%', '-100%'],
    ['M-01', 290, 241, -12, 28, '-32%', '0%'],
    ['PV-02', 688, 360, 14, -28, '-18%', '-100%'],
    ['M-02', 695, 451, 14, 18, '-24%', '0%']
  ];

  function solarPhaseText(h) {
    if (h <= 7) return '晨间起升';
    if (h <= 10) return '上午爬坡';
    if (h <= 13) return '正午强辐照';
    if (h <= 15) return '午后平稳';
    return '傍晚回落';
  }

  function solarArcCoords(h) {
    const t = Math.max(0, Math.min(1, (h - 6) / 11));
    const angle = Math.PI * (1 - t); // pi (left 06:00) -> pi/2 (zenith 11:30-12:00) -> 0 (right 17:00)
    const cx = 29;
    const cy = 21;
    const rx = 24;
    const ry = 17;
    return {
      t,
      x: cx + rx * Math.cos(angle),
      y: cy - ry * Math.sin(angle)
    };
  }

  function buildSceneMarkup(q, fullModal = false) {
    const prefix = fullModal ? 'm-' : 's-';
    const vb = fullModal ? '60 40 880 560' : '95 45 830 520';
    const vx = fullModal ? 60 : 95;
    const vy = fullModal ? 40 : 45;
    const vw = fullModal ? 880 : 830;
    const vh = fullModal ? 560 : 520;
    const isGapFocused = readAt(q, q.meter) == null;
    const arc = solarArcCoords(q.focus);

    const pinsHtml = scenePins
      .map(([id, sx, sy, dx, dy, tx, ty]) => {
        const xPct = (((sx - vx) / vw) * 100).toFixed(2) + '%';
        const yPct = (((sy - vy) / vh) * 100).toFixed(2) + '%';
        const lift = Math.hypot(dx, dy).toFixed(1) + 'px';
        const tilt = Math.atan2(dx, -dy).toFixed(3) + 'rad';
        const pv = isPV(id);
        const active = pv ? q.pv === id : q.meter === id;
        const val = readAt(q, id);
        const gapAlert = !pv && active && isGapFocused;
        const cls = ['s-pin', !pv ? 'is-meter' : '', active ? 'is-active' : '', gapAlert ? 'is-gap-alert' : '']
          .filter(Boolean)
          .join(' ');
        const liveVal = !active
          ? ''
          : gapAlert
            ? '<span class="s-pin-val">缺失</span>'
            : `<span class="s-pin-val num">${pv ? datum(val, 'kW') : datum(val, 'kWh')}</span>`;
        return `<div class="${cls}" data-pin-id="${id}" style="--x:${xPct};--y:${yPct};--dx:${dx}px;--dy:${dy}px;--tx:${tx};--ty:${ty};--lift:${lift};--tilt:${tilt}">
          <i class="s-pin-lead" aria-hidden="true"></i>
          <i class="s-pin-dot" aria-hidden="true"></i>
          <button type="button" class="s-pin-tag" data-map-asset="${id}" aria-pressed="${active}" aria-label="选择 ${id} ${names[id]}"><span>${names[id]}</span>${liveVal}</button>
        </div>`;
      })
      .join('');

    const sunHud = `<div class="sun-hud" aria-hidden="true">
      <svg class="sun-hud-arc" viewBox="0 0 58 24">
        <path d="M5,21 A24,17 0 0,1 53,21" fill="none" stroke="#323842" stroke-width="1.2" stroke-dasharray="2.5 2.5"/>
        <line x1="2" y1="21" x2="56" y2="21" stroke="#22262C" stroke-width="1"/>
        <circle class="sun-hud-dot" cx="${arc.x.toFixed(1)}" cy="${arc.y.toFixed(1)}" r="3.4" fill="${
          q.focus >= 10 && q.focus <= 14 ? '#85D8BF' : '#B4BCC6'
        }" stroke="#090A0B" stroke-width="1.2"/>
      </svg>
      <span class="sun-hud-time num">${hr(q.focus)}</span>
    </div>`;

    return `<div class="scene-stage-inner">
      <div class="scene-svg-wrap">${neutralSceneSvg(vb, prefix)}</div>
      <div class="scene-pins">${pinsHtml}</div>
    </div>
    ${sunHud}`;
  }

  function syncSceneState(q) {
    const pv01Val = readAt(q, 'PV-01');
    const pv02Val = readAt(q, 'PV-02');
    const pvActiveVal = readAt(q, q.pv);
    const isGap = readAt(q, q.meter) == null;
    const pvTint = pvActiveVal == null ? 10 : Math.round(12 + Math.min(1, pvActiveVal / 100) * 20);
    const arc = solarArcCoords(q.focus);

    // Update header scene clock
    const clk = $('#scene-clock');
    if (clk) {
      clk.textContent = isGap ? `${span(q.focus)} 缺失时段` : `${hr(q.focus)} ${solarPhaseText(q.focus)}`;
      clk.classList.toggle('is-gap', isGap);
    }

    // Shift ambient site sunlight angle + tint seamlessly across the full-bleed scene frame
    const lightCx = (26 + arc.t * 50).toFixed(1) + '%';
    const lightCy = (50 - Math.sin(arc.t * Math.PI) * 20).toFixed(1) + '%';
    const lightCore = q.focus <= 8 ? '#1B242F' : q.focus <= 14 ? '#222B35' : '#282320';
    document.querySelectorAll('.scene-frame, .modal-stage').forEach((frame) => {
      frame.style.setProperty('--sun-x', lightCx);
      frame.style.setProperty('--sun-y', lightCy);
      frame.style.setProperty('--sun-core', lightCore);
    });

    // Update Sun-Azimuth HUD
    document.querySelectorAll('.sun-hud').forEach((hud) => {
      const dot = hud.querySelector('.sun-hud-dot');
      const tm = hud.querySelector('.sun-hud-time');
      if (dot) {
        dot.setAttribute('cx', arc.x.toFixed(1));
        dot.setAttribute('cy', arc.y.toFixed(1));
        dot.setAttribute('fill', q.focus >= 10 && q.focus <= 14 ? '#85D8BF' : '#B4BCC6');
      }
      if (tm) tm.textContent = hr(q.focus);
    });

    // Couple PV panel glass illumination directly to real hourly kW output
    const irrad01 = pv01Val == null ? 0 : Math.min(0.36, 0.04 + (pv01Val / 100) * 0.32);
    const irrad02 = pv02Val == null ? 0 : Math.min(0.34, 0.04 + (pv02Val / 50) * 0.28);
    document.querySelectorAll('[data-pv-irrad="PV-01"]').forEach((r) => r.setAttribute('fill-opacity', irrad01.toFixed(3)));
    document.querySelectorAll('[data-pv-irrad="PV-02"]').forEach((r) => r.setAttribute('fill-opacity', irrad02.toFixed(3)));

    document.querySelectorAll('.pick-shape').forEach((shape) => {
      const id = shape.dataset.pick;
      const pv = isPV(id);
      const selected = pv ? id === q.pv : id === q.meter;
      shape.classList.toggle('selected', selected);
      shape.classList.toggle('is-gap-alert', !pv && selected && isGap);
      if (selected && pv) shape.style.setProperty('--live-tint', `${pvTint}%`);
      else if (selected && !pv) shape.style.setProperty('--live-tint', isGap ? '24%' : '18%');
      else shape.style.removeProperty('--live-tint');
    });

    document.querySelectorAll('.s-pin').forEach((pin) => {
      const id = pin.dataset.pinId;
      const pv = isPV(id);
      const active = pv ? id === q.pv : id === q.meter;
      const val = readAt(q, id);
      const gapAlert = !pv && active && isGap;
      pin.classList.toggle('is-active', active);
      pin.classList.toggle('is-gap-alert', gapAlert);
      const b = pin.querySelector('.s-pin-tag');
      if (b) {
        b.setAttribute('aria-pressed', String(active));
        const liveVal = !active
          ? ''
          : gapAlert
            ? '<span class="s-pin-val">缺失</span>'
            : `<span class="s-pin-val num">${pv ? datum(val, 'kW') : datum(val, 'kWh')}</span>`;
        b.innerHTML = `<span>${names[id]}</span>${liveVal}`;
      }
    });

    // Update pulse ring colors immediately for static/paused frames
    document.querySelectorAll('.scene-pulse-ring').forEach((ring) => {
      const id = ring.dataset.pulseId;
      const pv = isPV(id);
      const active = pv ? id === q.pv : id === q.meter;
      const gapAlert = !pv && active && isGap;
      ring.setAttribute('stroke', gapAlert ? '#DBA4A2' : pv ? '#85D8BF' : '#E6B77E');
      if (!active || !sceneMotionOn || reducedMotionQuery.matches) {
        ring.setAttribute('opacity', '0');
      }
    });
  }

  function stepSceneMotion(ts) {
    if (page !== 'screen' || !sceneMotionOn || reducedMotionQuery.matches || document.hidden) {
      sceneRafId = 0;
      sceneLastTs = 0;
      return;
    }
    if (!sceneLastTs) sceneLastTs = ts;
    const dt = Math.min(0.05, (ts - sceneLastTs) / 1000);
    sceneLastTs = ts;
    sceneAnimClock += dt;

    const q = sel;
    const pv01Norm = Math.min(1, (readAt(q, 'PV-01') ?? 0) / 100);
    const pv02Norm = Math.min(1, (readAt(q, 'PV-02') ?? 0) / 50);
    const isGap = readAt(q, q.meter) == null;

    // 1. Glide minimalist isometric vehicles along highway carriageways & inner apron
    document.querySelectorAll('.scene-car').forEach((car) => {
      const v = trafficFleet[Number(car.dataset.carIdx)];
      if (!v) return;
      const spanLen = v.maxX - v.minX;
      const prog = (v.phase + (sceneAnimClock * v.speed) / spanLen) % 1;
      const x = v.dir > 0 ? v.minX + spanLen * prog : v.maxX - spanLen * prog;
      const flip = v.dir < 0 ? ' scale(-1, 1)' : '';
      car.setAttribute('transform', `translate(${x.toFixed(1)}, ${v.laneY})${flip}`);
      if (v.softEdge) {
        const edgeFade = Math.min(1, prog * 7, (1 - prog) * 7);
        car.setAttribute('opacity', (edgeFade * 0.85).toFixed(2));
      }
    });

    // 2. Sweep restrained solar specular glint across PV glass arrays scaled by actual kW output
    const sheenCycle = (sceneAnimClock % 5.4) / 5.4;
    const sheenX1 = 230 + sheenCycle * 430;
    const sheenX2 = 500 + ((sheenCycle + 0.35) % 1) * 370;
    document.querySelectorAll('[data-pv-sheen="PV-01"]').forEach((el) => {
      el.setAttribute('transform', `translate(${sheenX1.toFixed(1)}, 0)`);
      const rect = el.firstElementChild;
      if (rect) rect.setAttribute('opacity', (pv01Norm * 0.65).toFixed(2));
    });
    document.querySelectorAll('[data-pv-sheen="PV-02"]').forEach((el) => {
      el.setAttribute('transform', `translate(${sheenX2.toFixed(1)}, 0)`);
      const rect = el.firstElementChild;
      if (rect) rect.setAttribute('opacity', (pv02Norm * 0.6).toFixed(2));
    });

    // 3. Subtle isometric focus ripple rings on active PV & Meter buildings (zero blur)
    document.querySelectorAll('.scene-pulse-ring').forEach((ring) => {
      const id = ring.dataset.pulseId;
      const pv = isPV(id);
      const active = pv ? id === q.pv : id === q.meter;
      if (!active) {
        ring.setAttribute('opacity', '0');
        return;
      }
      const p = ((sceneAnimClock + (pv ? 0 : 1.1)) % 2.6) / 2.6;
      const ease = 1 - Math.pow(1 - p, 2);
      const rx = 5 + ease * 21;
      const ry = rx * 0.62;
      const op = (1 - p) * (isGap && !pv ? 0.8 : 0.55);
      ring.setAttribute('rx', rx.toFixed(1));
      ring.setAttribute('ry', ry.toFixed(1));
      ring.setAttribute('opacity', op.toFixed(2));
    });

    sceneRafId = requestAnimationFrame(stepSceneMotion);
  }

  function ensureSceneLoop() {
    if (sceneRafId) cancelAnimationFrame(sceneRafId);
    sceneRafId = 0;
    sceneLastTs = 0;
    if (page === 'screen' && sceneMotionOn && !reducedMotionQuery.matches && !document.hidden) {
      sceneRafId = requestAnimationFrame(stepSceneMotion);
    } else {
      document.querySelectorAll('.scene-pulse-ring').forEach((r) => r.setAttribute('opacity', '0'));
      document.querySelectorAll('.pv-sheen-mover rect').forEach((r) => r.setAttribute('opacity', '0'));
    }
  }

  function stopTour(updateBtn = true) {
    if (tourTimer) {
      clearInterval(tourTimer);
      tourTimer = 0;
    }
    if (tourPlaying) {
      tourPlaying = false;
      if (updateBtn) {
        const btn = document.querySelector('[data-act="toggleTour"]');
        if (btn) {
          btn.setAttribute('aria-pressed', 'false');
          btn.innerHTML = `${icoPlay}<span>巡演</span>`;
        }
      }
    }
  }

  function toggleTour() {
    if (tourPlaying) {
      stopTour(true);
      return;
    }
    const [a, b] = windows[sel.window];
    tourPlaying = true;
    sel.focus = a;
    if (!updateFocusInPlace()) render();
    const btn = document.querySelector('[data-act="toggleTour"]');
    if (btn) {
      btn.setAttribute('aria-pressed', 'true');
      btn.innerHTML = `${icoStop}<span>停止</span>`;
    }
    tourTimer = setInterval(() => {
      if (page !== 'screen') {
        stopTour(false);
        return;
      }
      if (sel.focus >= b - 1) {
        sel.focus = Math.min(b - 1, Math.max(a, 12));
        updateFocusInPlace();
        stopTour(true);
        return;
      }
      sel.focus += 1;
      updateFocusInPlace();
    }, 850);
  }

  function renderSyncReadoutInner(q) {
    const f = q.focus;
    const pvVal = readAt(q, q.pv);
    const meterVal = readAt(q, q.meter);
    const meterMissing = meterVal == null;
    return `
      <button type="button" class="sync-pill num ${q.kind === 'pv' ? 'is-active-pv' : ''}" data-pick-kind="pv" title="点击以该光伏站查询明细">
        <span class="swatch swatch-pv" aria-hidden="true"></span>
        <span>${hr(f)} 光伏功率 ${datum(pvVal, 'kW')}</span>
      </button>
      <button type="button" class="sync-pill num ${meterMissing ? 'is-gap' : q.kind === 'meter' ? 'is-active-meter' : ''}" data-pick-kind="meter" title="点击以该电表查询明细">
        <span class="swatch ${meterMissing ? 'swatch-gap' : 'swatch-meter'}" aria-hidden="true"></span>
        <span>${span(f)} 用电量 ${meterMissing ? '缺失' : `${num(meterVal)} kWh`}</span>
      </button>`;
  }

  function renderInspectorInner(q) {
    const f = q.focus;
    const [winStart, winEnd] = windows[q.window];
    const pvVal = readAt(q, q.pv);
    const meterVal = readAt(q, q.meter);
    const meterMissing = meterVal == null;
    const activeId = q[q.kind];
    const activePV = q.kind === 'pv';
    const focusStr = activePV ? hr(f) : span(f);
    const activeVal = activePV ? pvVal : meterVal;
    const batch = activeVal == null ? '无来源记录' : `DEMO-${q.area.toUpperCase()}-${q.date.replaceAll('-', '')}-${activeId}`;

    const ctaLabel = !activePV && meterMissing ? '查看缺数明细' : '查看当前时段明细';
    return `
      <div class="rail-head">
        <div class="rail-head-left">
          <h2 class="num">${focusStr}</h2>
          <span class="status-tag ${activeVal == null ? 'is-missing' : ''}">${activeVal == null ? (activePV ? '无采样' : '缺失') : '有效'}</span>
          <span class="inspector-batch">${names[activeId]}</span>
        </div>
        <div class="stepper-group" role="group" aria-label="逐小时移动焦点">
          <button type="button" class="stepper-btn" data-act="prev" aria-label="上一时刻" ${f <= winStart ? 'disabled' : ''}>${icoLeft}</button>
          <button type="button" class="stepper-btn" data-act="next" aria-label="下一时刻" ${f >= winEnd - 1 ? 'disabled' : ''}>${icoRight}</button>
        </div>
      </div>

      <button type="button" data-act="detail" class="entry ${!activePV && meterMissing ? 'is-gap-cta' : ''}">${ctaLabel}</button>`;
  }

  function screen() {
    const q = sel;
    const pvRows = data(q, q.pv);
    const meterRows = data(q, q.meter);
    const p = stats(pvRows);
    const m = stats(meterRows);
    const gapList = holes(meterRows);
    const gapText = gapList.map(([s, e]) => `${hr(s)}–${hr(e)}`).join('、');
    const firstGapHour = gapList[0]?.[0] ?? null;

    const aStats = {
      'PV-01': stats(data(q, 'PV-01')),
      'PV-02': stats(data(q, 'PV-02')),
      'M-01': stats(data(q, 'M-01')),
      'M-02': stats(data(q, 'M-02'))
    };

    const assetCell = (id) => {
      const pv = isPV(id);
      const active = pv ? q.pv === id : q.meter === id;
      const st = aStats[id];
      const valTxt = pv ? (st.peak ? `${num(st.peak.v)} kW` : '—') : (st.sum != null ? `${num(st.sum)} kWh` : '—');
      return `<button type="button" class="asset-cell ${pv ? 'is-pv' : 'is-meter'}" data-asset="${id}" aria-pressed="${active}">
        <span class="asset-cell-top">
          <span class="asset-cell-name-wrap">
            <span class="swatch ${pv ? 'swatch-pv' : 'swatch-meter'}" aria-hidden="true"></span>
            <span class="asset-cell-name">${names[id]}</span>
          </span>
          <span class="asset-cell-id code-id">${id}</span>
        </span>
        <span class="asset-cell-val num">${valTxt}</span>
      </button>`;
    };

    const covSegs = meterRows
      .map((r) => {
        const cls = [
          'cov-seg',
          r.v === null ? 'is-missing' : r.v === 0 ? 'is-zero' : '',
          r.h === q.focus ? 'is-focus' : ''
        ].filter(Boolean).join(' ');
        const title = `${span(r.h)} ${r.v === null ? '缺失' : `${num(r.v)} kWh`}`;
        return `<button type="button" class="${cls}" data-jump-hour="${r.h}" data-jump-kind="meter" title="${title}" aria-label="${title}"></button>`;
      })
      .join('');

    const demoBarHtml = showDemoBar
      ? `<div class="demo-bar" role="region" aria-label="现场演示步骤">
          <div class="demo-group">
            <button type="button" class="demo-chip ${q.focus === 12 && q.area === 'yl' && q.meter === 'M-01' ? 'is-current' : ''}" data-demo="peak">1　查看峰值</button>
            <button type="button" class="demo-chip ${q.focus === 9 && q.meter === 'M-01' ? 'is-current' : ''}" data-demo="gap">2　定位缺数</button>
            <button type="button" class="demo-chip" data-demo="drill">3　查看明细</button>
            <button type="button" class="demo-chip ${q.meter === 'M-02' && q.focus === 6 ? 'is-current' : ''}" data-demo="zero">4　核对零值</button>
          </div>

        </div>`
      : '';

    const modalHtml = showSceneModal
      ? `<div class="modal-backdrop" data-act="closeModal" role="dialog" aria-modal="true" aria-label="场站空间示意详图">
          <div class="modal-card">
            <div class="modal-head">
              <h2>${places[q.area]}空间示意</h2>
              <button type="button" class="top-btn" data-act="closeModal" aria-label="关闭弹窗">${icoClose}<span>关闭</span></button>
            </div>
            <div class="modal-stage">${buildSceneMarkup(q, true)}</div>
            <div class="modal-note">
              <span>点选建筑可切换资产</span>
              <span>场区示意，非实测坐标</span>
            </div>
          </div>
        </div>`
      : '';

    return `${topbar(q, 'screen')}
    ${demoBarHtml}
    <div class="workbench">
      <section class="main-stage" aria-label="光伏与用电核心观测区">
        <div class="summary-band ledger" aria-label="核心观测结论">
          <article class="summary-cell">
            <div class="sum-label">
              <span class="sum-label-left"><span class="swatch swatch-pv" aria-hidden="true"></span>光伏峰值</span>
              <span class="sum-asset-hint code-id">${q.pv}</span>
            </div>
            <div class="sum-value-row">
              <div class="sum-value num">${num(p.peak?.v)}<span class="sum-unit">kW</span></div>
            </div>
            <div class="sum-meta">
              ${
                p.peak
                  ? `<button type="button" class="sum-jump is-pv num" data-jump-hour="${p.peak.h}" data-jump-kind="pv">${hr(p.peak.h)}</button>
                     ${p.last ? `<span class="num">末次 ${num(p.last.v)} kW (${hr(p.last.h)})</span>` : ''}`
                  : `<span>无有效采样</span>`
              }
            </div>
          </article>

          <article class="summary-cell">
            <div class="sum-label">
              <span class="sum-label-left"><span class="swatch swatch-meter" aria-hidden="true"></span>${q.meter === 'M-01' ? '已记录用电' : '分表用电'}</span>
              <span class="sum-asset-hint code-id">${q.meter}</span>
            </div>
            <div class="sum-value-row">
              <div class="sum-value num">${num(m.sum)}<span class="sum-unit">kWh</span></div>
            </div>
            <div class="sum-meta">
              <span>${names[q.meter]}</span>
            </div>
          </article>

          <article class="summary-cell">
            <div class="sum-label">
              <span class="sum-label-left"><span class="swatch ${gapList.length ? 'swatch-gap' : 'swatch-pv'}" aria-hidden="true"></span>时间覆盖</span>
              <span class="sum-asset-hint num">${m.n} / ${m.total} h</span>
            </div>
            <div class="sum-value-row">
              <div class="sum-value ${gapList.length ? 'is-gap' : ''} num">${m.pct}<span class="sum-unit is-pct">%</span></div>
              <div class="cov-track" aria-label="逐小时覆盖状态">${covSegs}</div>
            </div>
            <div class="sum-meta">
              ${
                gapList.length
                  ? `<button type="button" class="sum-jump is-gap num" data-jump-hour="${firstGapHour}" data-jump-kind="meter">缺口 ${gapText}</button>`
                  : `<span>完整覆盖</span>`
              }
            </div>
          </article>
        </div>

        <section class="chartpanel" aria-label="双轨时序趋势图">
          <div class="chart-head">
            <div class="chart-heading">
              <h1>功率与用电量</h1>
            </div>
            <div class="focusread" id="focusread">${renderSyncReadoutInner(q)}</div>
          </div>

          <div class="plotbox" data-mode="both"></div>
        </section>

        <section class="asset-strip" aria-label="观测资产目录">
          <div class="asset-grid">
            ${assetCell('PV-01')}
            ${assetCell('PV-02')}
            ${assetCell('M-01')}
            ${assetCell('M-02')}
          </div>
        </section>
      </section>

      <aside class="inspector-rail" aria-label="场站示意与时刻检视器">
        <section class="scene-section">
          <div class="rail-head">
            <h2>场站示意</h2>
            <div class="scene-tools">
              <button type="button" class="rail-link-btn" data-act="toggleTour" aria-pressed="${tourPlaying}" title="按小时播放日内光照与趋势变化">${
                tourPlaying ? `${icoStop}<span>停止</span>` : `${icoPlay}<span>巡演</span>`
              }</button>
              <button type="button" class="rail-link-btn rail-icon-btn is-motion" data-act="toggleMotion" aria-pressed="${sceneMotionOn && !reducedMotionQuery.matches}" aria-label="${
                sceneMotionOn && !reducedMotionQuery.matches ? '暂停场站动态' : '开启场站动态'
              }" title="${sceneMotionOn && !reducedMotionQuery.matches ? '暂停动态' : '开启动态'}">${
                sceneMotionOn && !reducedMotionQuery.matches ? icoPause : icoPlay
              }</button>
              <button type="button" class="rail-link-btn rail-icon-btn" data-act="openModal" aria-label="放大场站示意" title="放大场站示意">${icoExpand}</button>
            </div>
          </div>
          <div class="scene-frame">${buildSceneMarkup(q, false)}</div>
        </section>

        <section class="inspector-section" id="inspector" aria-label="选中时刻检视">
          ${renderInspectorInner(q)}
        </section>
      </aside>
    </div>
    ${modalHtml}`;
  }

  function historyView() {
  const q = hq, id = q[q.kind], pv = q.kind === 'pv', rows = data(q,id), s = stats(rows);
  const shown = s.n ? (pv?s.valid:rows) : [];
  const batch = 'DEMO-'+q.area.toUpperCase()+'-'+q.date.replaceAll('-','')+'-'+id;
  const time = r=>pv?hr(r.h):span(r.h);
  const record = r=>{
    const cls=[r.h===q.focus?'picked':'',r.v==null?'is-missing-row':'',pv?'is-pv-row':''].join(' ');
    return '<tr class="'+cls+'" data-hour="'+r.h+'"><td><button type="button" class="row-time num" aria-pressed="'+(r.h===q.focus)+'" aria-label="定位 '+time(r)+'"><span class="row-dot" aria-hidden="true"></span>'+time(r)+'</button></td><td class="num hist-val">'+num(r.v)+'</td><td>'+(r.v==null?'<span class="hist-missing">缺失</span> <span class="no-source">无来源记录</span>':'有效')+'</td></tr>';
  };
  const carry = origin?'<p class="carry-note">从大屏带入：'+places[origin.area]+'，'+origin.date+'，'+origin[origin.kind]+'，'+(origin.kind==='pv'?hr(origin.focus):span(origin.focus))+'</p>':'';
  return topbar(q,'history')+'<div class="hist-main"><header class="sourcebar"><div><h1>历史查询</h1>'+carry+'</div><button class="back-btn" type="button" data-act="back">'+icoLeft+'<span>返回观测台</span></button></header>'+
    '<section class="historyplot" aria-label="历史趋势"><div class="hist-summary"><h2>'+names[id]+' <small>'+id+'</small></h2><span>'+(pv?'时段峰值':'已记录用电量')+'</span><strong class="num">'+num(pv?s.peak?.v:s.sum)+'<span class="sum-unit">'+(pv?'kW':'kWh')+'</span></strong><small>'+(pv?(s.peak?hr(s.peak.h)+' 达峰':'暂无采样'):'有效小时 '+s.n+' / '+s.total)+'</small></div><div class="plotbox" data-mode="'+q.kind+'"></div></section>'+
    '<section class="tablepanel"><div class="tablehead"><div class="tablehead-left"><h2>'+(pv?'采样明细':'用电明细')+'</h2><span class="rail-meta num" id="rowcount">'+s.n+' 条记录'+(!pv&&s.n&&s.n<s.total?'，缺 '+(s.total-s.n)+' 小时':'')+'</span></div><button type="button" data-act="csv" class="csv-btn" '+(s.n?'':'disabled')+'>导出 CSV</button></div>'+
    '<div class="table-scroll" tabindex="0" aria-label="历史明细"><table aria-label="'+names[id]+'历史记录"><thead><tr><th scope="col">'+(pv?'采样时刻':'用电区间')+'（北京时间）</th><th scope="col">'+(pv?'功率（kW）':'电量（kWh）')+'</th><th scope="col">数据状态</th></tr></thead><tbody>'+shown.map(record).join('')+'</tbody></table>'+
    (shown.length?'':'<div class="empty"><b>此时段没有记录</b>示例日期为 2026-11-15 和 2026-11-16。</div>')+'</div>'+
    '<footer class="tablefoot"><span id="hist-focus-foot">当前定位：'+(pv?hr(q.focus):span(q.focus))+'</span><details class="hist-source"><summary>数据说明</summary><div>'+(s.n?'模拟导入批次：'+batch+'。':'当前无来源记录。')+(pv?'仅列有效采样点，功率不相加。':'总表和分表单独查询。CSV 中缺失留空，零值保留为 0。')+'</div></details></footer></section></div>';
}

  function login() {
  const art = 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(window.SCENE_SVG);
  return topbar(sel,'login')+'<div class="entry-shell"><figure class="entry-atlas"><img src="'+art+'" alt="高速服务区屋顶光伏和停车棚示意图"><figcaption>云岭服务区　场区示意</figcaption></figure><form class="entry-card" id="loginform"><h1>进入观测站</h1><p>查看服务区光伏发电与用电记录。</p>'+
    '<fieldset class="entry-choice"><legend>选择入口</legend><label><input type="radio" name="dest" value="screen" '+(dest==='screen'?'checked':'')+'> 数据大屏</label><label><input type="radio" name="dest" value="history" '+(dest==='history'?'checked':'')+'> 历史查询</label></fieldset><button class="entry-submit" type="submit">进入演示</button><p class="entry-fine">离线演示，无需账号。</p></form></div>';
}

  // ── Clean Dual-Track SVG Renderer (Focus Dimming · Zero Glow · Horizontal Dashed Grid Only) ──
  let ro = null;
  let frameID = 0;
  let chartMeta = null;

  function updateFocusInPlace() {
    const q = page === 'screen' ? sel : hq;
    if (!q || !chartMeta) return false;
    const svg = $('.plotbox svg.timeline');
    if (!svg) return false;

    const { left, dx, a, mode, big } = chartMeta;
    const fx = left + (q.focus - a) * dx;
    const spine = svg.querySelector('.focus-spine');
    if (spine) spine.setAttribute('transform', `translate(${fx.toFixed(1)}, 0)`);

    // Update PV active node
    svg.querySelectorAll('.pv-dot').forEach((dot) => {
      const isF = Number(dot.dataset.h) === q.focus;
      dot.setAttribute('r', isF ? (big ? '5.5' : '4.8') : (big ? '3' : '2.5'));
      dot.setAttribute('stroke-width', isF ? '2.4' : '1.4');
    });

    // Focus Dimming update on Meter bars: ONLY focused hour lights up #E6B77E!
    svg.querySelectorAll('.meter-bar-group').forEach((grp) => {
      const isF = Number(grp.dataset.h) === q.focus;
      const rect = grp.querySelector('.meter-bar-rect');
      const valLbl = grp.querySelector('.meter-bar-val');
      if (rect) {
        rect.setAttribute('fill', isF ? '#E6B77E' : '#887866');
        rect.setAttribute('stroke', isF ? '#F1CA9B' : '#A18E76');
      }
      if (valLbl) valLbl.setAttribute('opacity', isF ? '1' : '0');
    });

    svg.querySelectorAll('.zero-marker').forEach((zm) => {
      zm.setAttribute('fill', Number(zm.dataset.h) === q.focus ? '#E6B77E' : '#0F1114');
    });

    const colWash = svg.querySelector('.focus-col-wash');
    if (colWash) {
      const isMissing = readAt(q, q.meter) == null;
      colWash.setAttribute('fill', isMissing ? '#DBA4A2' : '#E6B77E');
      colWash.setAttribute('stroke', isMissing ? '#DBA4A2' : '#E6B77E');
    }

    const u = q[mode === 'both' ? q.kind : mode];
    svg.setAttribute('aria-valuenow', q.focus);
    svg.setAttribute('aria-valuetext', names[u]+' '+(isPV(u)?hr(q.focus):span(q.focus))+'，'+datum(readAt(q,u),isPV(u)?'kW':'kWh'));

    document.querySelectorAll('.cov-seg').forEach((seg) => {
      seg.classList.toggle('is-focus', Number(seg.dataset.jumpHour) === q.focus);
    });

    if (page === 'screen') {
      const fr = $('#focusread');
      if (fr) fr.innerHTML = renderSyncReadoutInner(q);
      const ins = $('#inspector');
      if (ins) ins.innerHTML = renderInspectorInner(q);
      syncSceneState(q);
      if (showDemoBar) {
        document.querySelectorAll('.demo-chip').forEach((b) => {
          const step = b.dataset.demo;
          b.classList.toggle(
            'is-current',
            (step === 'peak' && q.focus === 12 && q.area === 'yl' && q.meter === 'M-01') ||
              (step === 'gap' && q.focus === 9 && q.meter === 'M-01') ||
              (step === 'zero' && q.meter === 'M-02' && q.focus === 6)
          );
        });
      }
    } else if (page === 'history') {
      document.querySelectorAll('tbody tr[data-hour]').forEach((tr) => {
        const isF = Number(tr.dataset.hour) === q.focus;
        tr.classList.toggle('picked', isF);
        tr.querySelector('.row-time')?.setAttribute('aria-pressed', String(isF));
      });
      const foot = $('#hist-focus-foot');
      if (foot) {
        const id = q[q.kind];
        const pv = q.kind === 'pv';
        foot.textContent = `当前定位：${pv ? hr(q.focus) : span(q.focus)}${pv && readAt(q, id) == null ? '（无对应采样）' : ''}`;
      }
      alignRow();
    }
    return true;
  }

  function chart(el, animate = false) {
    const mode = el.dataset.mode;
    const q = page === 'screen' ? sel : hq;
    if (!q) return;

    const probe = el.querySelector('svg') || el.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    const rect = el.getBoundingClientRect();
    const W = Math.round(rect.width);
    const H = Math.round(rect.height) || (mode === 'both' ? 280 : 120);
    if (W < 24) return;

    const big = window.innerWidth >= 1650;
    const ft = big ? 15 : 12.5;
    const left = big ? 50 : 40;
    const right = W - (big ? 22 : 16);
    const topPad = big ? 34 : 28;
    const end = H - ft - 12;
    const [a, b] = windows[q.window];
    const dx = (right - left) / (b - a);
    const x = (h) => left + (h - a) * dx;
    const dual = mode === 'both';
    const segments = dual ? ['pv', 'meter'] : [mode];
    const sep = dual ? (big ? 48 : 38) : 0;
    const height = (end - topPad - sep) / segments.length;
    const xFocus = x(q.focus);

    chartMeta = { left, right, topPad, end, dx, a, b, dual, mode, height, sep, big };

    let s = `<defs>
      <pattern id="gapHatch" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="#1F180D" fill-opacity="0.78"/>
        <path d="M-2 2L2 -2M0 8L8 0M6 10L10 6" stroke="#DBA4A2" stroke-opacity="0.38" stroke-width="1"/>
      </pattern>
    </defs>`;

    const line = (x1, y1, x2, y2, c, w = 1, d = '') =>
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="${w}" ${d ? `stroke-dasharray="${d}"` : ''}/>`;

    const txt = (xx, yy, text, color, anchor = 'start', size = ft, weight = 450) =>
      `<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${color}">${text}</text>`;

    // Clean X-axis labels ONLY (no cluttered vertical gridlines — antislop-design charts.md!)
    const axisStep = Math.max(1, Math.ceil((b - a) / Math.max(2, Math.floor((right - left) / (big ? 76 : 54)))));
    for (let h = a; h <= b; h++) {
      if ((h - a) % axisStep !== 0 && h !== b) continue;
      if (h < b && b - h < axisStep * 0.65) continue;
      s += txt(x(h), H - 1, hr(h), '#ADB7B7', 'middle', ft, 500);
    }

    let meterY0 = topPad;
    let meterH = height;

    segments.forEach((kind, k) => {
      const pv = kind === 'pv';
      const col = pv ? '#85D8BF' : '#E6B77E';
      const unit = pv ? 'kW' : 'kWh';
      const rows = data(q, q[kind]);
      const st = stats(rows);
      const max = pv ? 100 : 50;
      const y0 = topPad + k * (height + sep);
      const y1 = y0 + height;
      const yy = (v) => y1 - (height * v) / max;

      if (!pv) {
        meterY0 = y0;
        meterH = height;
      }

      // Draw only supported observations.
      if (!st.n) { s += txt((left+right)/2,y0+height*.55,(pv?"光伏":"电表")+"无有效记录","#ADB7B7","middle",ft,500); return; }
      // Track title & unit
      s += txt(0, y0 - 9, unit, col, 'start', ft, 600);
      s += txt(left, y0 - 9, `${q[kind]} ${names[q[kind]]}`, '#B4BCC6', 'start', ft, 500);

      // Horizontal dashed gridlines ONLY (zero-line subtle solid, no axis line)
      for (const v of [0, max / 2, max]) {
        s += line(
          left,
          yy(v),
          right,
          yy(v),
          v === 0 ? '#2C323B' : 'rgba(255,255,255,0.065)',
          1,
          v === 0 ? '' : '3 4'
        );
        s += txt(left - 8, yy(v) + (v === max ? ft * 0.65 : 3.5), String(v), '#ADB7B7', 'end', ft - 0.5, 450);
      }

      if (pv) {
        const validPts = rows.filter((r) => r.v !== null).map((r) => ({ h: r.h, v: r.v, x: x(r.h), y: yy(r.v) }));
        if (validPts.length) {
          const segs = [];
          let cur = [];
          for (const r of rows) {
            if (r.v === null) {
              if (cur.length) segs.push(cur);
              cur = [];
            } else {
              cur.push({ h: r.h, v: r.v, x: x(r.h), y: yy(r.v) });
            }
          }
          if (cur.length) segs.push(cur);

          for (const seg of segs) {
            const pathD = seg.map((p,i)=>(i?'L':'M')+p.x.toFixed(1)+','+p.y.toFixed(1)).join(' ');
            // Crisp sharp line with ZERO blur/glow filter
            s += `<path class="pv-curve" d="${pathD}" fill="none" stroke="${col}" stroke-width="${big ? 2.5 : 2.1}" stroke-linecap="round" stroke-linejoin="round"/>`;
          }

          // Clean hour sample nodes
          for (const pt of validPts) {
            const isF = pt.h === q.focus;
            s += `<circle class="pv-dot" data-h="${pt.h}" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isF ? (big ? 5.5 : 4.8) : (big ? 3 : 2.5)}" fill="${col}" stroke="#0F1114" stroke-width="${isF ? 2.4 : 1.4}"/>`;
          }
        } else {
          s += txt((left + right) / 2, y0 + height * 0.54, '所选窗口内无有效采样', '#ADB7B7', 'middle', ft, 500);
        }
      } else {
        // Missing Data Gap Bands (Interactive Amber Hatch)
        for (const [start, stop] of holes(rows)) {
          const gx = x(start);
          const gw = dx * (stop - start);
          const caption = `缺失 ${stop - start} 小时`;
          s += `<g class="gap-band" data-gap-start="${start}">
            <rect class="gap-frame" x="${gx.toFixed(1)}" y="${y0.toFixed(1)}" width="${gw.toFixed(1)}" height="${height.toFixed(1)}" rx="2" fill="url(#gapHatch)" stroke="#DBA4A2" stroke-opacity="0.65" stroke-width="1" stroke-dasharray="4 3"/>
            ${
              gw > ft * 4.5
                ? `<rect x="${(gx + gw / 2 - ft * 3.2).toFixed(1)}" y="${(y0 + height * 0.5 - ft * 0.9).toFixed(1)}" width="${(ft * 6.4).toFixed(1)}" height="${(ft * 1.75).toFixed(1)}" rx="3" fill="#18130B" stroke="rgba(219,164,162,0.5)" stroke-width="0.9"/>
                   ${txt(gx + gw / 2, y0 + height * 0.5 + ft * 0.34, caption, '#F3C7C3', 'middle', ft - 0.5, 600)}`
                : ''
            }
          </g>`;
        }

        // Focus-Dimmed Hourly Interval Bars (Unfocused = quiet #887866, Focused = bright #E6B77E!)
        const barInset = Math.max(3, Math.min(dx * 0.16, 13));
        const barW = Math.max(4, dx - barInset * 2);
        rows.forEach((r, idx) => {
          if (r.v === null) return;
          const isF = r.h === q.focus;
          const bx = x(r.h) + barInset;
          const cx = x(r.h) + dx / 2;
          if (r.v === 0) {
            s += `<g class="zero-group">
              <line x1="${bx.toFixed(1)}" y1="${(y1 - 1.5).toFixed(1)}" x2="${(bx + barW).toFixed(1)}" y2="${(y1 - 1.5).toFixed(1)}" stroke="#E6B77E" stroke-width="2.5"/>
              <circle class="zero-marker" data-h="${r.h}" cx="${cx.toFixed(1)}" cy="${(y1 - 1.5).toFixed(1)}" r="4" fill="${isF ? '#E6B77E' : '#0F1114'}" stroke="#E6B77E" stroke-width="2"/>
              ${txt(cx, y1 - 10, '0', '#F1CA9B', 'middle', ft - 1, 600)}
            </g>`;
          } else {
            const barH = Math.max(3, y1 - yy(r.v));
            const by = y1 - barH;
            const inside = barH >= ft + 12;
            const lblY = inside ? by + ft + 5 : by - 6;
            const lblCol = inside ? '#090A0B' : '#F1CA9B';
            s += `<g class="meter-bar-group" data-h="${r.h}" style="--i:${idx}">
              <rect class="meter-bar-rect" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="2" fill="${isF ? '#E6B77E' : '#887866'}" stroke="${isF ? '#F1CA9B' : '#A18E76'}" stroke-width="1"/>
              <text class="meter-bar-val" x="${cx.toFixed(1)}" y="${lblY.toFixed(1)}" font-size="${ft - 0.5}" font-weight="700" text-anchor="middle" fill="${lblCol}" opacity="${isF ? 1 : 0}">${num(r.v)}</text>
            </g>`;
          }
        });
      }
    });

    // Hover Ghost Hairline
    s += `<g class="hover-spine" opacity="0">
      <line x1="0" y1="${topPad}" x2="0" y2="${end}" stroke="rgba(255,255,255,0.24)" stroke-width="1" stroke-dasharray="3 3"/>
    </g>`;

    // Active Focus Reticle
    const isFocusMissing = readAt(q, q.meter) == null;
    const washCol = isFocusMissing ? '#DBA4A2' : '#E6B77E';
    s += `<g class="focus-spine" transform="translate(${xFocus.toFixed(1)}, 0)">
      ${segments.includes('meter') ? `<rect class="focus-col-wash" x="0" y="${meterY0.toFixed(1)}" width="${dx.toFixed(1)}" height="${meterH.toFixed(1)}" fill="${washCol}" fill-opacity="0.06" stroke="${washCol}" stroke-width="1" stroke-dasharray="3 2" stroke-opacity="0.38"/>` : ''}
      <line x1="0" y1="${(topPad - 3).toFixed(1)}" x2="0" y2="${(end + 2).toFixed(1)}" stroke="#9CA3AF" stroke-width="1.2" stroke-dasharray="3 3"/>
    </g>`;

    const u = q[mode === 'both' ? q.kind : mode];
    probe.setAttribute('viewBox', `0 0 ${W} ${H}`);
    probe.setAttribute('class', animate ? 'timeline animate-in' : 'timeline');
    probe.setAttribute('role', 'slider');
    probe.setAttribute('aria-label', '观测时间轴');
    probe.setAttribute('aria-valuemin', a);
    probe.setAttribute('aria-valuemax', b - 1);
    probe.setAttribute('aria-valuenow', q.focus);
    probe.setAttribute('aria-valuetext', names[u]+' '+(isPV(u)?hr(q.focus):span(q.focus))+'，'+datum(readAt(q,u),isPV(u)?'kW':'kWh'));
    probe.setAttribute('tabindex', '0');
    probe.innerHTML = s;

    if (animate) {
      probe.querySelectorAll('.pv-curve').forEach((p) => {
        try {
          p.style.setProperty('--curve-len', String(Math.ceil(p.getTotalLength())));
        } catch {}
      });
    }

    let tip = el.querySelector('.tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'tip';
      el.append(tip);
    }

    const pick = (e) => {
      const bb = probe.getBoundingClientRect();
      const xx = e.clientX - bb.left;
      const yy = e.clientY - bb.top;
      const kind = dual ? (yy < topPad + height + sep / 2 ? 'pv' : 'meter') : mode;
      const h = Math.max(a, Math.min(b - 1, a + Math.floor((xx - left) / dx + 0.00001)));
      return { h, kind, xx, yy };
    };

    const hoverGroup = probe.querySelector('.hover-spine');

    probe.onpointermove = (e) => {
      const { h, xx, yy } = pick(e);
      if (hoverGroup) {
        hoverGroup.setAttribute('transform', `translate(${x(h).toFixed(1)}, 0)`);
        hoverGroup.setAttribute('opacity', '1');
      }
      const lines = segments.map((kind) => {
        const id = q[kind];
        const v = data(q, id).find((r) => r.h === h)?.v;
        return kind === 'pv'
          ? `${hr(h)} 光伏功率 ${datum(v, 'kW')}（${id}）`
          : `${span(h)} 用电量 ${v == null ? '缺失（无记录）' : `${num(v)} kWh`}（${id}）`;
      });
      tip.textContent = lines.join('\n');
      tip.style.display = 'block';
      const tipX = xx + 14 + tip.offsetWidth > W ? Math.max(4, xx - tip.offsetWidth - 14) : xx + 14;
      const tipY = Math.max(4, Math.min(H - tip.offsetHeight - 4, yy - tip.offsetHeight - 10));
      tip.style.left = `${tipX}px`;
      tip.style.top = `${tipY}px`;
    };

    probe.onpointerleave = () => {
      tip.style.display = 'none';
      if (hoverGroup) hoverGroup.setAttribute('opacity', '0');
    };

    probe.onclick = (e) => {
      stopTour(true);
      const { h, kind } = pick(e);
      q.focus = h;
      q.kind = kind;
      if (!updateFocusInPlace()) render(true);
    };

    probe.onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      stopTour(true);
      q.focus =
        e.key === 'Home'
          ? a
          : e.key === 'End'
            ? b - 1
            : Math.max(a, Math.min(b - 1, q.focus + (e.key === 'ArrowLeft' ? -1 : 1)));
      if (!updateFocusInPlace()) render(true);
    };
  }

  function alignRow() {
    const box = $('.table-scroll');
    const row = $('.picked');
    if (!box || !row) return;
    const theadH = box.querySelector('thead')?.offsetHeight || 32;
    const rowTop = row.offsetTop;
    const rowBottom = rowTop + row.offsetHeight;
    if (rowBottom <= box.clientHeight - 4 && rowTop >= theadH) {
      box.scrollTop = 0;
      return;
    }
    const visTop = box.scrollTop + theadH;
    const visBottom = box.scrollTop + box.clientHeight;
    if (rowTop < visTop || rowBottom > visBottom) {
      box.scrollTop = Math.max(0, rowTop - Math.max(theadH + 4, Math.floor(box.clientHeight * 0.36)));
    }
  }

  function render(align = true) {
    if (ro) {
      ro.disconnect();
      ro = null;
    }
    cancelAnimationFrame(frameID);
    chartMeta = null;

    const outgoing=previousView, home=page==='scene';
    const route={scene:'scene',screen:'analysis',history:'history',login:'login'}[page];
    if(previousView!==page){
      if(outgoing && byHash()!==page)history.pushState(null,'','#'+route);
      previousView=page;
    }
    document.title=({scene:'场景大屏',screen:'双轨分析',history:'历史查询',login:'演示入口'}[page])+' · 路能观测站';
    document.querySelector('#sceneSurface').hidden=!home;
    root.hidden=home;
    if(home){stopTour(false);ensureSceneLoop();root.replaceChildren();window.showEnergyScene(sel,outgoing!==page?outgoing:null);return}
    root.innerHTML = `<div class="shell">${page === 'login' ? login() : page === 'screen' ? screen() : historyView()}</div>`;

    if (page === 'screen') {
      syncSceneState(sel);
      ensureSceneLoop();
    } else {
      stopTour(false);
      ensureSceneLoop();
    }

    const el = $('.plotbox');
    if (el) {
      const shouldAnimate = false;
      chart(el, shouldAnimate);
      if (shouldAnimate) hasAnimatedIntro = true;
      ro = new ResizeObserver(() => {
        cancelAnimationFrame(frameID);
        frameID = requestAnimationFrame(() => {
          if (el.isConnected) chart(el, false);
        });
      });
      ro.observe(el);
    }
    if (page === 'history' && align) alignRow();
  }

  function openHistory(carry) {
    returnTarget = page === "screen" ? "screen" : "scene";
    hq = { ...sel };
    origin = carry ? { ...sel } : null;
    page = 'history';
    render(true);
    window.scrollTo(0, 0);
  }

  function clamp(q) {
    const [a, b] = windows[q.window];
    q.focus = Math.max(a, Math.min(b - 1, q.focus));
  }

  function exportCSV() {
    const q = hq;
    const id = q[q.kind];
    const pv = q.kind === 'pv';
    const rows = data(q, id).filter((r) => !pv || r.v !== null);
    const head = ['服务区', '日期', '时区', pv ? '采样时刻' : '区间起点', ...(pv ? [] : ['区间终点']), '资产', '指标', '数值', '单位', '质量', '模拟导入批次'];
    const lines = [
      head,
      ...rows.map(({ h, v }) => [
        places[q.area],
        q.date,
        '北京时间',
        hr(h),
        ...(pv ? [] : [hr(h + 1)]),
        id,
        pv ? '采样功率' : '区间用电',
        v ?? '',
        pv ? 'kW' : 'kWh',
        v === null ? '缺失' : '有效',
        v === null ? '' : `DEMO-${q.area.toUpperCase()}-${q.date.replaceAll('-', '')}-${id}`
      ])
    ];
    const csvContent = '\uFEFF' + lines.map((line) => line.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `模拟-${id}-${q.date}-${q.window}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Event delegation
  root.addEventListener('submit', (e) => {
    if (e.target.id !== 'loginform') return;
    e.preventDefault();
    if (dest === 'history') openHistory(false);
    else {
      hasAnimatedIntro = false;
      page = 'scene';
      render();
      window.scrollTo(0, 0);
    }
  });

  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'dest') {
      dest = t.value;
      return;
    }
    const field = t.dataset.field;
    if (!field) return;
    stopTour(false);
    const q = page === 'screen' ? sel : hq;
    if (field === 'asset') {
      q.kind = isPV(t.value) ? 'pv' : 'meter';
      q[q.kind] = t.value;
    } else if (field === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t.value)) {
        t.value = q.date;
        return;
      }
      q.date = t.value;
    } else {
      q[field] = t.value;
    }
    clamp(q);
    if (page === 'history') origin = null;
    render();
  });

  root.addEventListener('click', async (e) => {
    // Segmented window tab switcher
    const winTab = e.target.closest('[data-window]');
    if (winTab) {
      stopTour(false);
      const q = page === 'screen' ? sel : hq;
      q.window = winTab.dataset.window;
      clamp(q);
      if (page === 'history') origin = null;
      render();
      return;
    }

    // Asset list row, scene pin, OR direct building polygon
    const assetEl = e.target.closest('[data-asset],[data-map-asset],[data-pick]');
    if (assetEl) {
      stopTour(false);
      const id = assetEl.dataset.asset || assetEl.dataset.mapAsset || assetEl.dataset.pick;
      sel.kind = isPV(id) ? 'pv' : 'meter';
      sel[sel.kind] = id;
      render();
      return;
    }

    const jumpEl = e.target.closest('[data-jump-hour]');
    if (jumpEl) {
      stopTour(true);
      sel.focus = Number(jumpEl.dataset.jumpHour);
      if (jumpEl.dataset.jumpKind) sel.kind = jumpEl.dataset.jumpKind;
      if (!updateFocusInPlace()) render();
      return;
    }

    const pickKind = e.target.closest('[data-pick-kind]');
    if (pickKind) {
      stopTour(true);
      sel.kind = pickKind.dataset.pickKind;
      if (!updateFocusInPlace()) render();
      return;
    }

    const demoEl = e.target.closest('[data-demo]');
    if (demoEl) {
      stopTour(true);
      const step = demoEl.dataset.demo;
      if (step === 'peak') {
        Object.assign(sel, { area: 'yl', date: '2026-11-16', window: 'day', pv: 'PV-01', meter: 'M-01', kind: 'meter', focus: 12 });
        render();
      } else if (step === 'gap') {
        Object.assign(sel, { area: 'yl', date: '2026-11-16', window: 'day', meter: 'M-01', kind: 'meter', focus: 9 });
        render();
      } else if (step === 'drill') {
        Object.assign(sel, { area: 'yl', date: '2026-11-16', window: 'day', meter: 'M-01', kind: 'meter', focus: 9 });
        openHistory(true);
      } else if (step === 'zero') {
        Object.assign(sel, { area: 'yl', date: '2026-11-16', window: 'day', meter: 'M-02', kind: 'meter', focus: 6 });
        render();
      }
      return;
    }

    const tr = e.target.closest('tr[data-hour]');
    if (tr) {
      hq.focus = Number(tr.dataset.hour);
      if (!updateFocusInPlace()) render(false);
      return;
    }

    const actionTarget=e.target.closest('[data-act]');
    if(actionTarget?.classList.contains('modal-backdrop') && e.target!==actionTarget) return;
    const action = actionTarget?.dataset.act;
    if (!action) return;
    if (action === 'detail') {
      stopTour(false);
      openHistory(true);
    }
    if (action === 'historyNav') {
      stopTour(false);
      openHistory(false);
    }
    if (action === 'sceneHome') { page='scene'; render(); window.scrollTo(0,0); return; }
    if (action === 'back') {
      page = page==='history' ? returnTarget : 'scene';
      render();
      window.scrollTo(0, 0);
    }
    if (action === 'prev' || action === 'next') {
      stopTour(true);
      sel.focus += action === 'prev' ? -1 : 1;
      clamp(sel);
      if (!updateFocusInPlace()) render();
    }
    if (action === 'csv') exportCSV();
    if (action === 'toggleDemo') {
      showDemoBar = !showDemoBar;
      render();
    }
    if (action === 'toggleTour') {
      toggleTour();
    }
    if (action === 'toggleMotion') {
      sceneMotionOn = !sceneMotionOn;
      const btn = document.querySelector('[data-act="toggleMotion"]');
      if (btn) {
        const active = sceneMotionOn && !reducedMotionQuery.matches;
        btn.setAttribute('aria-pressed', String(active));
        btn.setAttribute('aria-label', active ? '暂停场站动态' : '开启场站动态');
        btn.title = active ? '暂停动态' : '开启动态';
        btn.innerHTML = active ? icoPause : icoPlay;
      }
      syncSceneState(sel);
      ensureSceneLoop();
    }
    if (action === 'openModal') {
      showSceneModal = true;
      render();
    }
    if (action === 'closeModal') {
      showSceneModal = false;
      render();
    }
    if (action === 'full') {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        alert('当前查看器未开放全屏，请使用浏览器全屏快捷键（F11）。');
      }
    }
  });

  document.addEventListener('visibilitychange', () => ensureSceneLoop());
  if (reducedMotionQuery.addEventListener) {
    reducedMotionQuery.addEventListener('change', () => {
      if (reducedMotionQuery.matches) stopTour(true);
      if (page === 'screen') {
        const btn = document.querySelector('[data-act="toggleMotion"]');
        if (btn) {
          const active = sceneMotionOn && !reducedMotionQuery.matches;
          btn.setAttribute('aria-pressed', String(active));
          btn.setAttribute('aria-label', active ? '暂停场站动态' : '开启场站动态');
          btn.title = active ? '暂停动态' : '开启动态';
          btn.innerHTML = active ? icoPause : icoPlay;
        }
        syncSceneState(sel);
      }
      ensureSceneLoop();
    });
  }

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && showSceneModal) {
      showSceneModal = false;
      render();
    }
  });

  document.addEventListener('fullscreenchange', () => { if(page!=='scene')render() });
  window.routeEnergy=(view, scene)=>{
    if(!['analysis','history','login'].includes(view))return;
    const kind=isPV(scene.asset)?'pv':'meter';
    Object.assign(sel,{area:scene.area,date:scene.date,window:scene.range,kind,[kind]:scene.asset,focus:scene.focus});clamp(sel);
    if(view==='history'){openHistory(true);}else{page=view==='analysis'?'screen':'login';render();window.scrollTo(0,0)}
    const target=root.querySelector('h1,h2,.back-btn');if(target){target.setAttribute('tabindex','-1');target.focus({preventScroll:true})}
  };
  window.addEventListener('hashchange',()=>{
    const next=byHash();if(next===page)return;
    if(next==='history'&&!hq){hq={...sel};origin=null;}
    page=next;render();window.scrollTo(0,0);
  });
  render();
})();