/* Page 2: Detailed Multi-Chart Analysis & Single-Screen Ledger (Unified V4 Pine-Slate System) */
(() => {
  'use strict';

  const D = window.SceneData;
  const host = document.getElementById('view-detail');
  if (!host || !D) return;

  const isPV = (id) => id.startsWith('PV');
  const fmtNum = (n) => (n == null ? '—' : String(Math.round(n * 10) / 10));
  const datum = (v, unit) => (v == null ? (unit === 'kW' ? '无采样' : '缺失') : `${fmtNum(v)} ${unit}`);
  const svgIco = (id) => `<svg class="ico" aria-hidden="true"><use href="#${id}"/></svg>`;

  let resizeObs = null;
  let rafDraw = 0;

  function clampFocus(st) {
    const [a, b] = D.windows[st.range];
    if (st.focus == null || st.focus < a || st.focus >= b) st.focus = Math.min(b - 1, Math.max(a, 12));
  }

  function readAt(series, h) {
    return series.rows.find((r) => r.h === h)?.v ?? null;
  }

  const shortNames = {
    'PV-01': '屋顶',
    'PV-02': '车棚',
    'M-01': '总表',
    'M-02': '分表'
  };

  // ── Shared Sub-Header Bar (Sub-Tabs + Window + Asset Pills + Synced Hour Stepper) ──
  function renderSubbar(st) {
    const [a, b] = D.windows[st.range];
    const meterSeries = D.getSeries(st.area, st.date, st.meter, st.range);
    const activeSeries = D.getSeries(st.area, st.date, st.asset, st.range);
    const isGap = !isPV(st.asset) && activeSeries.hasData && readAt(activeSeries, st.focus) == null;
    const isDualGap = st.subTab === 'charts' && meterSeries.hasData && readAt(meterSeries, st.focus) == null;

    const assetControls =
      st.subTab === 'charts'
        ? `<div class="seg-group" role="group" aria-label="选择光伏站">
            <button type="button" class="seg-btn is-pv" data-pick-pv="PV-01" aria-pressed="${st.pv === 'PV-01'}">PV-01 屋顶</button>
            <button type="button" class="seg-btn is-pv" data-pick-pv="PV-02" aria-pressed="${st.pv === 'PV-02'}">PV-02 车棚</button>
          </div>
          <div class="seg-group" role="group" aria-label="选择电表">
            <button type="button" class="seg-btn is-meter" data-pick-meter="M-01" aria-pressed="${st.meter === 'M-01'}">M-01 总表</button>
            <button type="button" class="seg-btn is-meter" data-pick-meter="M-02" aria-pressed="${st.meter === 'M-02'}">M-02 分表</button>
          </div>`
        : `<div class="seg-group" role="group" aria-label="选择台账资产">
            ${Object.keys(D.assets)
              .map(
                (id) =>
                  `<button type="button" class="seg-btn ${isPV(id) ? 'is-pv' : 'is-meter'}" data-ledger-asset="${id}" aria-pressed="${
                    st.asset === id
                  }">${id} ${shortNames[id]}</button>`
              )
              .join('')}
          </div>`;

    const carryHtml = st.carriedFromOverview
      ? `<span class="carry-pill">来自概览</span>
         <button type="button" class="back-overview-btn" data-act="returnOverview">${svgIco('i-left')}<span>返回概览</span></button>`
      : '';

    return `<div class="detail-subbar">
      <div class="subbar-left">
        <div class="seg-group" role="tablist" aria-label="详细分析视图">
          <button type="button" class="seg-btn" role="tab" data-subtab="charts" aria-selected="${st.subTab === 'charts'}">多图对比</button>
          <button type="button" class="seg-btn" role="tab" data-subtab="ledger" aria-selected="${st.subTab === 'ledger'}">明细台账</button>
        </div>
        <div class="seg-group" role="tablist" aria-label="分析时段">
          ${Object.entries(D.windows)
            .map(
              ([k, [s, e]]) =>
                `<button type="button" class="seg-btn num" role="tab" data-range="${k}" aria-selected="${st.range === k}">${D.hour(s)}–${D.hour(e)}</button>`
            )
            .join('')}
        </div>
        ${assetControls}
      </div>
      <div class="subbar-right">
        <div class="focus-stepper" role="group" aria-label="同步切换焦点时刻">
          <button type="button" data-act="stepPrev" aria-label="上一小时" ${st.focus <= a ? 'disabled' : ''}>${svgIco('i-left')}</button>
          <span class="focus-stepper-val num ${isGap || isDualGap ? 'is-gap' : ''}" id="detail-focus-clock">${D.hour(st.focus)}${
            isGap || isDualGap ? ' · 缺失' : ''
          }</span>
          <button type="button" data-act="stepNext" aria-label="下一小时" ${st.focus >= b - 1 ? 'disabled' : ''}>${svgIco('i-right')}</button>
        </div>
        ${carryHtml}
      </div>
    </div>`;
  }

  // ── Sub-Tab 2A Markup: 4 Complementary Synchronized Charts ──
  function renderChartsMarkup(st) {
    const sPV = D.getSeries(st.area, st.date, st.pv, st.range);
    const sM = D.getSeries(st.area, st.date, st.meter, st.range);
    const sPV1 = D.getSeries(st.area, st.date, 'PV-01', st.range);
    const sPV2 = D.getSeries(st.area, st.date, 'PV-02', st.range);
    const sActive = D.getSeries(st.area, st.date, st.asset, st.range);
    const prevDate = D.getPrevDate(st.date);
    const sPrev = prevDate ? D.getSeries(st.area, prevDate, st.asset, st.range) : null;

    const pvVal = readAt(sPV, st.focus);
    const mVal = readAt(sM, st.focus);
    const mMiss = mVal == null && sM.hasData;
    const p1Val = readAt(sPV1, st.focus);
    const p2Val = readAt(sPV2, st.focus);
    const ratioTxt = p1Val != null && p2Val != null && p2Val > 0 ? ` · ${(p1Val / p2Val).toFixed(1)}×` : '';

    // Honest Day-over-Day delta for active asset
    let deltaHtml = `<span class="delta-badge is-muted">无昨日基准</span>`;
    if (sPrev && sActive.hasData && sPrev.hasData) {
      const curTot = isPV(st.asset) ? sActive.peak?.v : sActive.sum;
      const preTot = isPV(st.asset) ? sPrev.peak?.v : sPrev.sum;
      if (curTot != null && preTot != null && preTot > 0) {
        const pct = (((curTot - preTot) / preTot) * 100).toFixed(1);
        const sign = Number(pct) >= 0 ? '+' : '';
        deltaHtml = `<span class="delta-badge num ${isPV(st.asset) ? '' : 'is-meter'}">较 ${prevDate.slice(5)} ${sign}${pct}%</span>`;
      }
    }

    // Chart 4: 4-Asset x Hourly Data Quality Matrix
    const allIds = ['PV-01', 'PV-02', 'M-01', 'M-02'];
    const allSeries = allIds.map((id) => D.getSeries(st.area, st.date, id, st.range));
    const cols = allSeries[0].rows.length;
    const [winStart, winEnd] = D.windows[st.range];

    const matrixRowsHtml = allSeries
      .map((ser) => {
        const pv = ser.kind === 'pv';
        const maxV = ser.peak?.v || 1;
        const isRowActive = ser.assetId === st.asset;
        const cellsHtml = ser.rows
          .map((r) => {
            const isF = r.h === st.focus;
            let cls = 'm-cell';
            let txt = '';
            let style = '';
            if (r.v === null) {
              cls += ' is-missing';
              txt = '—';
            } else if (r.v === 0) {
              cls += ' is-zero';
              txt = '0';
            } else {
              cls += pv ? ' is-pv' : ' is-meter';
              const lvl = Math.round(18 + (r.v / maxV) * 66);
              style = `--lvl:${lvl}%`;
            }
            if (isF) cls += ' is-focus';
            const title = `${ser.assetId} ${ser.name} ${pv ? D.hour(r.h) : D.bounds(r.h)} · ${
              r.v === null ? (pv ? '无采样' : '缺失') : `${r.v} ${ser.unit}`
            }`;
            return `<button type="button" class="${cls}" style="${style}" data-mcell-asset="${ser.assetId}" data-mcell-hour="${r.h}" title="${title}" aria-label="${title}">${txt}</button>`;
          })
          .join('');
        const statTxt = pv ? `${ser.count} 点` : ser.gaps.length ? `缺 ${ser.total - ser.count}h` : `${ser.pct}%`;
        return `<div class="matrix-row ${isRowActive ? 'is-active' : ''}">
          <span class="matrix-row-label"><i class="dot ${pv ? 'dot-pv' : 'dot-meter'}" aria-hidden="true"></i>${ser.assetId} ${ser.name}</span>
          <div class="matrix-cells" style="--cols:${cols}">${cellsHtml}</div>
          <span class="matrix-row-stat num ${!pv && ser.gaps.length ? 'is-gap' : ''}">${statTxt}</span>
        </div>`;
      })
      .join('');

    const hourMid = Math.round((winStart + winEnd) / 2);

    return `<div class="charts-workspace">
      <div class="charts-row charts-row-top">
        <section class="chart-pane" aria-label="源荷双轨同步趋势">
          <div class="chart-pane-head">
            <div class="chart-pane-title">
              <h2>源荷双轨同步趋势</h2>
              <span class="chart-pane-sub">${st.pv} / ${st.meter}</span>
            </div>
            <div class="pane-readouts" id="dual-readouts">
              <button type="button" class="read-chip is-pv num" data-open-ledger="${st.pv}">
                <i class="dot dot-pv" aria-hidden="true"></i>${D.hour(st.focus)} ${datum(pvVal, 'kW')}
              </button>
              <button type="button" class="read-chip ${mMiss ? 'is-gap' : 'is-meter'} num" data-open-ledger="${st.meter}">
                <i class="dot ${mMiss ? 'dot-gap' : 'dot-meter'}" aria-hidden="true"></i>${D.bounds(st.focus)} ${mMiss ? '缺失' : datum(mVal, 'kWh')}
              </button>
            </div>
          </div>
          <div class="chart-stage" id="chart-dual"></div>
        </section>

        <section class="chart-pane" aria-label="双光伏站同轴出力对比">
          <div class="chart-pane-head">
            <div class="chart-pane-title">
              <h2>双光伏站同轴对比</h2>
              <span class="chart-pane-sub">kW</span>
            </div>
            <div class="pane-readouts" id="pvcomp-readouts">
              <span class="read-chip num"><i class="dot dot-pv" aria-hidden="true"></i>${fmtNum(p1Val)}<span style="color:var(--quiet)">vs</span><i class="dot dot-pv2" aria-hidden="true"></i>${fmtNum(p2Val)} kW${ratioTxt}</span>
            </div>
          </div>
          <div class="chart-stage" id="chart-pvcomp"></div>
        </section>
      </div>

      <div class="charts-row charts-row-bottom">
        <section class="chart-pane" aria-label="日际对比">
          <div class="chart-pane-head">
            <div class="chart-pane-title">
              <h2>日际对比</h2>
              <span class="chart-pane-sub">${st.asset} ${D.assets[st.asset]} · ${st.date.slice(5)}${prevDate ? ' vs ' + prevDate.slice(5) : ''}</span>
            </div>
            <div class="pane-readouts" id="dod-readouts">${deltaHtml}</div>
          </div>
          <div class="chart-stage" id="chart-dod"></div>
        </section>

        <section class="chart-pane" aria-label="全站数据质量矩阵">
          <div class="chart-pane-head">
            <div class="chart-pane-title">
              <h2>全站数据质量矩阵</h2>
              <span class="chart-pane-sub" id="matrix-hover-read">点击任一格定位时刻</span>
            </div>
            <button type="button" class="matrix-jump-btn" data-open-ledger="${st.asset}">查看 ${st.asset} 明细 →</button>
          </div>
          <div class="matrix-wrap">
            <div class="matrix-grid">${matrixRowsHtml}</div>
            <div class="matrix-hours num">
              <span></span>
              <div class="matrix-hours-inner">
                <span>${D.hour(winStart)}</span>
                <span>${D.hour(hourMid)}</span>
                <span>${D.hour(winEnd)}</span>
              </div>
              <span></span>
            </div>
            <div class="matrix-legend">
              <div class="matrix-legend-keys">
                <span class="matrix-key"><i class="dot dot-pv"></i>光伏有效</span>
                <span class="matrix-key"><i class="dot dot-meter"></i>电表有效</span>
                <span class="matrix-key"><i class="mk-box mk-zero"></i>真实零值 (0)</span>
                <span class="matrix-key"><i class="mk-box mk-miss"></i>缺失占位</span>
              </div>
              <span class="num">${D.places[st.area]} · 北京时间</span>
            </div>
          </div>
        </section>
      </div>
    </div>`;
  }

  // ── Sub-Tab 2B Markup: Single-Screen Ledger + Scrubber + CSV Export ──
  function renderLedgerMarkup(st) {
    const ser = D.getSeries(st.area, st.date, st.asset, st.range);
    const pv = ser.kind === 'pv';
    const shown = pv ? ser.rows.filter((r) => r.v !== null) : ser.rows;
    const batch = `DEMO-${st.area.toUpperCase()}-${st.date.replaceAll('-', '')}-${st.asset}`;
    const mainVal = pv ? ser.peak?.v : ser.sum;

    return `<div class="ledger-workspace">
      <div class="ledger-top">
        <div class="ledger-kpi">
          <div class="ledger-kpi-title">${ser.assetId} ${ser.name}</div>
          <div class="ledger-kpi-val num">${fmtNum(mainVal)}<span>${ser.unit}</span></div>
          <div class="ledger-kpi-sub num">${pv ? `窗口峰值 · ${ser.count} 个采样点` : `覆盖 ${ser.pct}% · ${ser.count}/${ser.total} h`}</div>
        </div>
        <div class="ledger-scrubber" id="ledger-scrubber"></div>
        <button type="button" class="csv-btn" data-act="csv" ${!shown.length ? 'disabled' : ''}>${svgIco('i-download')}<span>导出 CSV</span></button>
      </div>

      <div class="table-scroll" tabindex="0" aria-label="可滚动历史明细">
        <table>
          <thead>
            <tr>
              <th>${pv ? '采样时刻' : '用电区间'}（北京时间）</th>
              <th>资产</th>
              <th>${pv ? '采样功率 (kW)' : '区间用电 (kWh)'}</th>
              <th>质量</th>
              <th>模拟导入批次</th>
            </tr>
          </thead>
          <tbody>
            ${shown
              .map((r) => {
                const picked = r.h === st.focus;
                const cls = [picked ? 'picked' : '', r.v === null ? 'is-missing-row' : '', pv ? 'is-pv-row' : ''].filter(Boolean).join(' ');
                return `<tr class="${cls}" aria-selected="${picked}" data-hour="${r.h}">
                  <td><span class="row-time num"><i class="row-dot" aria-hidden="true"></i>${pv ? D.hour(r.h) : D.bounds(r.h)}</span></td>
                  <td>${ser.assetId} ${ser.name}</td>
                  <td class="num">${fmtNum(r.v)}</td>
                  <td><span class="status-tag ${r.v === null ? 'is-missing' : ''}">${r.v === null ? '缺失' : '有效'}</span></td>
                  <td class="code-id">${r.v == null ? '无来源记录' : batch}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
        ${shown.length ? '' : '<div class="empty-box"><b>所选窗口内无采样记录</b>请切换至示例日期 2026-11-15 或 2026-11-16。</div>'}
      </div>

      <div class="ledger-foot">
        <span class="num" id="ledger-focus-foot">当前定位：${pv ? D.hour(st.focus) : D.bounds(st.focus)} · ${
          pv ? `${ser.count} 条采样记录` : `${ser.count} 条有效，${ser.total - ser.count} 个缺失占位`
        }</span>
        <span>${pv ? '仅列出实测采样点，不推算缺失行' : '缺失占位在 CSV 中留空，真实零值导出为 0'}</span>
      </div>
    </div>`;
  }

  // ── SVG Chart Drawing Helpers (Charts 1, 2, 3 & Ledger Scrubber) ──
  function makeTip(container) {
    let tip = container.querySelector('.chart-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'chart-tip num';
      container.append(tip);
    }
    return tip;
  }

  function bindSvgInteraction(svg, container, meta, onHoverLines, onPickHour) {
    const tip = makeTip(container);
    const hoverLine = svg.querySelector('.hover-spine');
    const getH = (e) => {
      const bb = svg.getBoundingClientRect();
      const xx = e.clientX - bb.left;
      const raw = meta.a + Math.floor((xx - meta.left) / meta.dx + 0.0001);
      return Math.max(meta.a, Math.min(meta.b - 1, raw));
    };
    svg.onpointermove = (e) => {
      const bb = svg.getBoundingClientRect();
      const xx = e.clientX - bb.left;
      const yy = e.clientY - bb.top;
      const h = getH(e);
      if (hoverLine) {
        hoverLine.setAttribute('transform', `translate(${(meta.left + (h - meta.a) * meta.dx).toFixed(1)}, 0)`);
        hoverLine.setAttribute('opacity', '1');
      }
      tip.textContent = onHoverLines(h);
      tip.style.display = 'block';
      const tx = xx + 12 + tip.offsetWidth > bb.width ? Math.max(4, xx - tip.offsetWidth - 12) : xx + 12;
      const ty = Math.max(4, Math.min(bb.height - tip.offsetHeight - 4, yy - tip.offsetHeight - 8));
      tip.style.left = `${tx}px`;
      tip.style.top = `${ty}px`;
    };
    svg.onpointerleave = () => {
      tip.style.display = 'none';
      if (hoverLine) hoverLine.setAttribute('opacity', '0');
    };
    svg.onclick = (e) => onPickHour(getH(e));
    svg.onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const st = window.AppBridge.state;
      const next =
        e.key === 'Home'
          ? meta.a
          : e.key === 'End'
            ? meta.b - 1
            : Math.max(meta.a, Math.min(meta.b - 1, st.focus + (e.key === 'ArrowLeft' ? -1 : 1)));
      onPickHour(next);
    };
  }

  function drawDualChart(container, st, animate) {
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const W = Math.round(rect.width);
    const H = Math.round(rect.height);
    if (W < 60 || H < 80) return;

    const sPV = D.getSeries(st.area, st.date, st.pv, st.range);
    const sM = D.getSeries(st.area, st.date, st.meter, st.range);
    const [a, b] = D.windows[st.range];
    const big = window.innerWidth >= 1650;
    const ft = big ? 12.5 : 11;
    const left = big ? 44 : 36;
    const right = W - 14;
    const topPad = 22;
    const end = H - ft - 10;
    const sep = big ? 34 : 26;
    const trackH = Math.max(36, (end - topPad - sep) / 2);
    const dx = (right - left) / (b - a);
    const x = (h) => left + (h - a) * dx;
    const pvY0 = topPad;
    const pvY1 = pvY0 + trackH;
    const mY0 = pvY1 + sep;
    const mY1 = mY0 + trackH;
    const yPV = (v) => pvY1 - (trackH * v) / 100;
    const yM = (v) => mY1 - (trackH * v) / 50;

    let s = `<defs>
      <pattern id="dGapHatch" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="#231917" fill-opacity="0.82"/>
        <path d="M-2 2L2 -2M0 8L8 0M6 10L10 6" stroke="#e08e6d" stroke-opacity="0.45" stroke-width="1"/>
      </pattern>
      <linearGradient id="dPvWash" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#85d8bf" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#85d8bf" stop-opacity="0"/>
      </linearGradient>
    </defs>`;

    const line = (x1, y1, x2, y2, c, w = 1, dash = '') =>
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
    const txt = (xx, yy, t, c, anchor = 'start', sz = ft, wt = 450) =>
      `<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" font-size="${sz}" font-weight="${wt}" text-anchor="${anchor}" fill="${c}">${t}</text>`;

    // X-axis ticks
    const step = Math.max(1, Math.ceil((b - a) / Math.max(2, Math.floor((right - left) / (big ? 70 : 52)))));
    for (let h = a; h <= b; h++) {
      if ((h - a) % step !== 0 && h !== b) continue;
      if (h < b && b - h < step * 0.6) continue;
      s += txt(x(h), H - 1, D.hour(h), '#7d928e', 'middle', ft, 500);
    }

    // PV Track
    s += txt(0, pvY0 - 7, 'kW', '#85d8bf', 'start', ft, 600);
    s += txt(left, pvY0 - 7, `${st.pv} ${D.assets[st.pv]}`, '#a6b7b3', 'start', ft, 500);
    for (const v of [0, 50, 100]) {
      s += line(left, yPV(v), right, yPV(v), v === 0 ? '#324446' : 'rgba(236,242,237,0.065)', 1, v === 0 ? '' : '3 4');
      s += txt(left - 7, yPV(v) + (v === 100 ? ft * 0.6 : 3), String(v), '#7d928e', 'end', ft - 0.5);
    }
    const pvValid = sPV.rows.filter((r) => r.v !== null).map((r) => ({ h: r.h, v: r.v, x: x(r.h), y: yPV(r.v) }));
    if (pvValid.length) {
      const pD = D.smoothPath(pvValid);
      const aD = `${pD} L${pvValid.at(-1).x.toFixed(1)},${pvY1.toFixed(1)} L${pvValid[0].x.toFixed(1)},${pvY1.toFixed(1)} Z`;
      s += `<path d="${aD}" fill="url(#dPvWash)"/>`;
      s += `<path class="chart-curve" d="${pD}" fill="none" stroke="#85d8bf" stroke-width="${big ? 2.4 : 2}" stroke-linecap="round"/>`;
      if (sPV.peak) {
        const px = x(sPV.peak.h);
        const py = yPV(sPV.peak.v);
        const nearR = px + 115 > right;
        s += txt(nearR ? px - 8 : px + 8, Math.min(py - 7, pvY0 - 6), `峰值 ${sPV.peak.v} kW (${D.hour(sPV.peak.h)})`, '#85d8bf', nearR ? 'end' : 'start', ft - 0.5, 600);
      }
      for (const pt of pvValid) {
        const isF = pt.h === st.focus;
        s += `<circle class="pv-dot" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isF ? 4.8 : 2.5}" fill="#85d8bf" stroke="#111b1d" stroke-width="${isF ? 2.2 : 1.3}"/>`;
      }
    } else {
      s += txt((left + right) / 2, pvY0 + trackH * 0.54, '无有效采样', '#7d928e', 'middle');
    }

    // Meter Track
    s += txt(0, mY0 - 7, 'kWh', '#e6b77e', 'start', ft, 600);
    s += txt(left, mY0 - 7, `${st.meter} ${D.assets[st.meter]}`, '#a6b7b3', 'start', ft, 500);
    for (const v of [0, 25, 50]) {
      s += line(left, yM(v), right, yM(v), v === 0 ? '#324446' : 'rgba(236,242,237,0.065)', 1, v === 0 ? '' : '3 4');
      s += txt(left - 7, yM(v) + (v === 50 ? ft * 0.6 : 3), String(v), '#7d928e', 'end', ft - 0.5);
    }

    for (const g of sM.gaps) {
      const gx = x(g.start);
      const gw = dx * (g.end - g.start);
      s += `<rect x="${gx.toFixed(1)}" y="${mY0.toFixed(1)}" width="${gw.toFixed(1)}" height="${trackH.toFixed(1)}" rx="2" fill="url(#dGapHatch)" stroke="#e08e6d" stroke-opacity="0.65" stroke-width="1" stroke-dasharray="4 3"/>`;
      if (gw > 48) {
        s += `<rect x="${(gx + gw / 2 - 30).toFixed(1)}" y="${(mY0 + trackH * 0.5 - 9).toFixed(1)}" width="60" height="18" rx="3" fill="#1d1513" stroke="rgba(224,142,109,0.55)" stroke-width="0.9"/>`;
        s += txt(gx + gw / 2, mY0 + trackH * 0.5 + 3.5, `缺失 ${g.end - g.start} 小时`, '#f2b99d', 'middle', ft - 0.8, 600);
      }
    }

    const inset = Math.max(2.5, Math.min(dx * 0.16, 11));
    const barW = Math.max(4, dx - inset * 2);
    sM.rows.forEach((r, idx) => {
      if (r.v === null) return;
      const isF = r.h === st.focus;
      const bx = x(r.h) + inset;
      const cx = x(r.h) + dx / 2;
      if (r.v === 0) {
        s += `<line x1="${bx.toFixed(1)}" y1="${(mY1 - 1.5).toFixed(1)}" x2="${(bx + barW).toFixed(1)}" y2="${(mY1 - 1.5).toFixed(1)}" stroke="#e6b77e" stroke-width="2.4"/>`;
        s += `<circle cx="${cx.toFixed(1)}" cy="${(mY1 - 1.5).toFixed(1)}" r="3.6" fill="${isF ? '#e6b77e' : '#111b1d'}" stroke="#e6b77e" stroke-width="1.8"/>`;
      } else {
        const bh = Math.max(3, mY1 - yM(r.v));
        const by = mY1 - bh;
        s += `<g class="chart-bar-wrap" style="--i:${idx}">
          <rect class="meter-bar-rect" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${isF ? '#e6b77e' : '#364546'}" stroke="${isF ? '#f3cfa0' : '#495c5d'}" stroke-width="1"/>
          ${isF && bh > 18 ? txt(cx, by + 13, String(r.v), '#111b1d', 'middle', ft - 0.5, 700) : ''}
        </g>`;
      }
    });

    const fx = x(st.focus);
    const isGapFocus = readAt(sM, st.focus) == null && sM.hasData;
    const focusCol = isGapFocus ? '#e08e6d' : '#e6b77e';
    s += `<g class="hover-spine" opacity="0">${line(0, pvY0, 0, end, 'rgba(236,242,237,0.22)', 1, '3 3')}</g>`;
    s += `<g class="focus-spine" transform="translate(${fx.toFixed(1)}, 0)">
      <rect x="0" y="${mY0.toFixed(1)}" width="${dx.toFixed(1)}" height="${trackH.toFixed(1)}" fill="${focusCol}" fill-opacity="0.07" stroke="${focusCol}" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="3 2"/>
      ${line(0, pvY0 - 2, 0, end + 2, '#9db1ac', 1.1, '3 3')}
    </g>`;

    const svg = container.querySelector('svg') || container.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', animate ? 'animate-in' : '');
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('role', 'slider');
    svg.setAttribute('aria-label', '源荷双轨时间轴');
    svg.setAttribute('aria-valuemin', a);
    svg.setAttribute('aria-valuemax', b - 1);
    svg.setAttribute('aria-valuenow', st.focus);
    svg.innerHTML = s;
    svg.querySelectorAll('.chart-curve').forEach((p) => {
      try { p.style.setProperty('--curve-len', String(Math.ceil(p.getTotalLength()))); } catch {}
    });

    bindSvgInteraction(
      svg,
      container,
      { left, right, dx, a, b },
      (h) => `${D.hour(h)} 光伏 ${datum(readAt(sPV, h), 'kW')}\n${D.bounds(h)} 用电 ${datum(readAt(sM, h), 'kWh')}`,
      (h) => syncFocusAcrossDetail(h)
    );
  }

  function drawPVCompareChart(container, st, animate) {
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const W = Math.round(rect.width);
    const H = Math.round(rect.height);
    if (W < 60 || H < 70) return;

    const s1 = D.getSeries(st.area, st.date, 'PV-01', st.range);
    const s2 = D.getSeries(st.area, st.date, 'PV-02', st.range);
    const [a, b] = D.windows[st.range];
    const ft = window.innerWidth >= 1650 ? 12 : 10.5;
    const left = 34;
    const right = W - 12;
    const topPad = 22;
    const end = H - ft - 10;
    const hPlot = Math.max(36, end - topPad);
    const dx = (right - left) / (b - a);
    const x = (h) => left + (h - a) * dx;
    const y = (v) => end - (hPlot * v) / 100;

    let s = `<defs>
      <linearGradient id="pv1Fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#85d8bf" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#85d8bf" stop-opacity="0"/>
      </linearGradient>
    </defs>`;
    const line = (x1, y1, x2, y2, c, w = 1, dash = '') =>
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
    const txt = (xx, yy, t, c, anchor = 'start', sz = ft) =>
      `<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" font-size="${sz}" text-anchor="${anchor}" fill="${c}">${t}</text>`;

    for (const v of [0, 50, 100]) {
      s += line(left, y(v), right, y(v), v === 0 ? '#324446' : 'rgba(236,242,237,0.065)', 1, v === 0 ? '' : '3 4');
      s += txt(left - 6, y(v) + 3, String(v), '#7d928e', 'end');
    }
    const ticks = [a, Math.round((a + b) / 2), b];
    for (const t of ticks) s += txt(x(t), H - 1, D.hour(t), '#7d928e', t === a ? 'start' : t === b ? 'end' : 'middle');

    const p1 = s1.rows.filter((r) => r.v !== null).map((r) => ({ h: r.h, v: r.v, x: x(r.h), y: y(r.v) }));
    const p2 = s2.rows.filter((r) => r.v !== null).map((r) => ({ h: r.h, v: r.v, x: x(r.h), y: y(r.v) }));

    if (p1.length) {
      const d1 = D.smoothPath(p1);
      s += `<path d="${d1} L${p1.at(-1).x.toFixed(1)},${end.toFixed(1)} L${p1[0].x.toFixed(1)},${end.toFixed(1)} Z" fill="url(#pv1Fill)"/>`;
      s += `<path class="chart-curve" d="${d1}" fill="none" stroke="#85d8bf" stroke-width="2.2" stroke-linecap="round"/>`;
    }
    if (p2.length) {
      const d2 = D.smoothPath(p2);
      s += `<path class="chart-curve" d="${d2}" fill="none" stroke="#5ea995" stroke-width="1.9" stroke-dasharray="5 3" stroke-linecap="round"/>`;
    }
    if (!p1.length && !p2.length) {
      s += txt((left + right) / 2, topPad + hPlot * 0.52, '无有效采样', '#7d928e', 'middle');
    }

    const fx = x(st.focus);
    const v1 = readAt(s1, st.focus);
    const v2 = readAt(s2, st.focus);
    s += `<g class="hover-spine" opacity="0">${line(0, topPad, 0, end, 'rgba(236,242,237,0.2)', 1, '3 3')}</g>`;
    s += `<g class="focus-spine" transform="translate(${fx.toFixed(1)}, 0)">
      ${line(0, topPad, 0, end, '#9db1ac', 1, '3 3')}
      ${v1 != null ? `<circle cx="0" cy="${y(v1).toFixed(1)}" r="4.2" fill="#85d8bf" stroke="#111b1d" stroke-width="2"/>` : ''}
      ${v2 != null ? `<circle cx="0" cy="${y(v2).toFixed(1)}" r="3.8" fill="#5ea995" stroke="#111b1d" stroke-width="1.8"/>` : ''}
    </g>`;

    // Quiet inline series key cleanly above topPad so focus line never crosses text
    s += txt(right, 10, '— PV-01 屋顶   -- PV-02 车棚', '#7d928e', 'end', ft - 0.5);

    const svg = container.querySelector('svg') || container.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', animate ? 'animate-in' : '');
    svg.innerHTML = s;
    svg.querySelectorAll('.chart-curve').forEach((p) => {
      try { p.style.setProperty('--curve-len', String(Math.ceil(p.getTotalLength()))); } catch {}
    });

    bindSvgInteraction(
      svg,
      container,
      { left, right, dx, a, b },
      (h) => `${D.hour(h)}\nPV-01 屋顶 ${datum(readAt(s1, h), 'kW')}\nPV-02 车棚 ${datum(readAt(s2, h), 'kW')}`,
      (h) => syncFocusAcrossDetail(h)
    );
  }

  function drawDoDChart(container, st, animate) {
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const W = Math.round(rect.width);
    const H = Math.round(rect.height);
    if (W < 60 || H < 70) return;

    const cur = D.getSeries(st.area, st.date, st.asset, st.range);
    const prevDate = D.getPrevDate(st.date);
    const prev = prevDate ? D.getSeries(st.area, prevDate, st.asset, st.range) : null;
    const [a, b] = D.windows[st.range];
    const pv = cur.kind === 'pv';
    const col = pv ? '#85d8bf' : '#e6b77e';
    const ft = window.innerWidth >= 1650 ? 12 : 10.5;
    const left = 34;
    const right = W - 12;
    const topPad = 22;
    const end = H - ft - 10;
    const hPlot = Math.max(36, end - topPad);
    const dx = (right - left) / (b - a);
    const x = (h) => left + (h - a) * dx;
    const maxVal = pv ? (st.asset === 'PV-02' ? 60 : 100) : st.asset === 'M-02' ? 20 : 50;
    const y = (v) => end - (hPlot * v) / maxVal;

    let s = '';
    const line = (x1, y1, x2, y2, c, w = 1, dash = '') =>
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
    const txt = (xx, yy, t, c, anchor = 'start', sz = ft) =>
      `<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" font-size="${sz}" text-anchor="${anchor}" fill="${c}">${t}</text>`;

    for (const v of [0, maxVal / 2, maxVal]) {
      s += line(left, y(v), right, y(v), v === 0 ? '#324446' : 'rgba(236,242,237,0.065)', 1, v === 0 ? '' : '3 4');
      s += txt(left - 6, y(v) + 3, String(v), '#7d928e', 'end');
    }
    const ticks = [a, Math.round((a + b) / 2), b];
    for (const t of ticks) s += txt(x(t), H - 1, D.hour(t), '#7d928e', t === a ? 'start' : t === b ? 'end' : 'middle');

    const offsetX = pv ? 0 : dx / 2;

    // Yesterday dashed reference curve
    if (prev && prev.hasData) {
      const segs = [];
      let seg = [];
      for (const r of prev.rows) {
        if (r.v === null) {
          if (seg.length) segs.push(seg);
          seg = [];
        } else {
          seg.push({ h: r.h, v: r.v, x: x(r.h) + offsetX, y: y(r.v) });
        }
      }
      if (seg.length) segs.push(seg);
      for (const pts of segs) {
        s += `<path d="${D.smoothPath(pts)}" fill="none" stroke="#859a96" stroke-opacity="0.72" stroke-width="1.6" stroke-dasharray="4 4"/>`;
      }
    }

    // Current day solid series
    if (cur.hasData) {
      if (pv) {
        const pts = cur.rows.filter((r) => r.v !== null).map((r) => ({ h: r.h, v: r.v, x: x(r.h), y: y(r.v) }));
        s += `<path class="chart-curve" d="${D.smoothPath(pts)}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/>`;
      } else {
        const inset = Math.max(2, Math.min(dx * 0.2, 9));
        const bw = Math.max(3, dx - inset * 2);
        cur.rows.forEach((r, idx) => {
          if (r.v === null) return;
          const isF = r.h === st.focus;
          const bh = Math.max(2, end - y(r.v));
          s += `<g class="chart-bar-wrap" style="--i:${idx}">
            <rect x="${(x(r.h) + inset).toFixed(1)}" y="${(end - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${
            isF ? '#e6b77e' : '#3a4b4c'
          }" stroke="${isF ? '#f3cfa0' : '#4f6465'}" stroke-width="0.9"/>
          </g>`;
        });
      }
    } else {
      s += txt((left + right) / 2, topPad + hPlot * 0.52, '当日无有效记录', '#7d928e', 'middle');
    }

    const fx = x(st.focus) + offsetX;
    const cv = readAt(cur, st.focus);
    const pvPrev = prev ? readAt(prev, st.focus) : null;
    s += `<g class="hover-spine" opacity="0">${line(0, topPad, 0, end, 'rgba(236,242,237,0.2)', 1, '3 3')}</g>`;
    s += `<g class="focus-spine" transform="translate(${fx.toFixed(1)}, 0)">
      ${line(0, topPad, 0, end, '#9db1ac', 1, '3 3')}
      ${cv != null && pv ? `<circle cx="0" cy="${y(cv).toFixed(1)}" r="4" fill="${col}" stroke="#111b1d" stroke-width="2"/>` : ''}
      ${pvPrev != null ? `<circle cx="0" cy="${y(pvPrev).toFixed(1)}" r="3.2" fill="#111b1d" stroke="#a6b7b3" stroke-width="1.6"/>` : ''}
    </g>`;

    s += txt(right, 10, `— ${st.date.slice(5)}${prevDate ? '   -- ' + prevDate.slice(5) : ''}`, '#7d928e', 'end', ft - 0.5);

    const svg = container.querySelector('svg') || container.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', animate ? 'animate-in' : '');
    svg.innerHTML = s;
    svg.querySelectorAll('.chart-curve').forEach((p) => {
      try { p.style.setProperty('--curve-len', String(Math.ceil(p.getTotalLength()))); } catch {}
    });

    bindSvgInteraction(
      svg,
      container,
      { left, right, dx, a, b },
      (h) => {
        const lbl = pv ? D.hour(h) : D.bounds(h);
        const l1 = `${st.date.slice(5)} ${lbl}：${datum(readAt(cur, h), cur.unit)}`;
        const l2 = prevDate ? `\n${prevDate.slice(5)} ${lbl}：${datum(readAt(prev, h), cur.unit)}` : '';
        return l1 + l2;
      },
      (h) => syncFocusAcrossDetail(h)
    );
  }

  function drawLedgerScrubber(container, st, animate) {
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const W = Math.round(rect.width);
    const H = Math.round(rect.height);
    if (W < 60 || H < 50) return;

    const ser = D.getSeries(st.area, st.date, st.asset, st.range);
    const [a, b] = D.windows[st.range];
    const pv = ser.kind === 'pv';
    const col = pv ? '#85d8bf' : '#e6b77e';
    const ft = 11;
    const left = 36;
    const right = W - 12;
    const topPad = 12;
    const end = H - ft - 8;
    const hPlot = Math.max(28, end - topPad);
    const dx = (right - left) / (b - a);
    const x = (h) => left + (h - a) * dx;
    const maxVal = pv ? (st.asset === 'PV-02' ? 60 : 100) : st.asset === 'M-02' ? 20 : 50;
    const y = (v) => end - (hPlot * v) / maxVal;

    let s = `<defs>
      <pattern id="lGapHatch" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="#231917" fill-opacity="0.82"/>
        <path d="M-2 2L2 -2M0 8L8 0M6 10L10 6" stroke="#e08e6d" stroke-opacity="0.45" stroke-width="1"/>
      </pattern>
    </defs>`;
    const line = (x1, y1, x2, y2, c, w = 1, dash = '') =>
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
    const txt = (xx, yy, t, c, anchor = 'start', sz = ft) =>
      `<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" font-size="${sz}" text-anchor="${anchor}" fill="${c}">${t}</text>`;

    for (const v of [0, maxVal]) {
      s += line(left, y(v), right, y(v), v === 0 ? '#324446' : 'rgba(236,242,237,0.065)', 1, v === 0 ? '' : '3 4');
      s += txt(left - 6, y(v) + 3, String(v), '#7d928e', 'end');
    }
    const step = Math.max(1, Math.ceil((b - a) / Math.max(2, Math.floor((right - left) / 56))));
    for (let h = a; h <= b; h++) {
      if ((h - a) % step !== 0 && h !== b) continue;
      if (h < b && b - h < step * 0.6) continue;
      s += txt(x(h), H - 1, D.hour(h), '#7d928e', 'middle');
    }

    if (pv) {
      const pts = ser.rows.filter((r) => r.v !== null).map((r) => ({ h: r.h, v: r.v, x: x(r.h), y: y(r.v) }));
      if (pts.length) {
        s += `<path class="chart-curve" d="${D.smoothPath(pts)}" fill="none" stroke="${col}" stroke-width="2.2"/>`;
        for (const pt of pts) {
          const isF = pt.h === st.focus;
          s += `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isF ? 4.5 : 2.3}" fill="${col}" stroke="#111b1d" stroke-width="${isF ? 2 : 1.2}"/>`;
        }
      }
    } else {
      for (const g of ser.gaps) {
        const gx = x(g.start);
        const gw = dx * (g.end - g.start);
        s += `<rect x="${gx.toFixed(1)}" y="${topPad.toFixed(1)}" width="${gw.toFixed(1)}" height="${hPlot.toFixed(1)}" rx="2" fill="url(#lGapHatch)" stroke="#e08e6d" stroke-opacity="0.65" stroke-dasharray="4 3"/>`;
        if (gw > 44) s += txt(gx + gw / 2, topPad + hPlot * 0.54, `缺失 ${g.end - g.start} 小时`, '#f2b99d', 'middle', 10.5);
      }
      const inset = Math.max(2.5, Math.min(dx * 0.16, 12));
      const bw = Math.max(4, dx - inset * 2);
      ser.rows.forEach((r, idx) => {
        if (r.v === null) return;
        const isF = r.h === st.focus;
        const bx = x(r.h) + inset;
        if (r.v === 0) {
          s += `<line x1="${bx.toFixed(1)}" y1="${(end - 1.5).toFixed(1)}" x2="${(bx + bw).toFixed(1)}" y2="${(end - 1.5).toFixed(1)}" stroke="${col}" stroke-width="2.4"/>`;
        } else {
          const bh = Math.max(2, end - y(r.v));
          s += `<g class="chart-bar-wrap" style="--i:${idx}"><rect x="${bx.toFixed(1)}" y="${(end - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${isF ? col : '#364546'}" stroke="${isF ? '#f3cfa0' : '#495c5d'}"/></g>`;
        }
      });
    }

    const fx = x(st.focus);
    s += `<g class="hover-spine" opacity="0">${line(0, topPad, 0, end, 'rgba(236,242,237,0.2)', 1, '3 3')}</g>`;
    s += `<g class="focus-spine" transform="translate(${fx.toFixed(1)}, 0)">${line(0, topPad, 0, end, '#9db1ac', 1.1, '3 3')}</g>`;

    const svg = container.querySelector('svg') || container.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', animate ? 'animate-in' : '');
    svg.setAttribute('tabindex', '0');
    svg.innerHTML = s;
    svg.querySelectorAll('.chart-curve').forEach((p) => {
      try { p.style.setProperty('--curve-len', String(Math.ceil(p.getTotalLength()))); } catch {}
    });

    bindSvgInteraction(
      svg,
      container,
      { left, right, dx, a, b },
      (h) => `${pv ? D.hour(h) : D.bounds(h)} · ${datum(readAt(ser, h), ser.unit)}`,
      (h) => syncFocusAcrossDetail(h)
    );
  }

  function alignPickedRow() {
    const box = host.querySelector('.table-scroll');
    const row = host.querySelector('tr.picked');
    if (!box || !row) return;
    const theadH = box.querySelector('thead')?.offsetHeight || 34;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (bottom <= box.clientHeight - 4 && top >= theadH) {
      box.scrollTop = 0;
      return;
    }
    if (top < box.scrollTop + theadH || bottom > box.scrollTop + box.clientHeight) {
      box.scrollTop = Math.max(0, top - Math.max(theadH + 4, Math.floor(box.clientHeight * 0.36)));
    }
  }

  function exportCSV(st) {
    const ser = D.getSeries(st.area, st.date, st.asset, st.range);
    const pv = ser.kind === 'pv';
    const rows = ser.rows.filter((r) => !pv || r.v !== null);
    const head = ['服务区', '日期', '时区', pv ? '采样时刻' : '区间起点', ...(pv ? [] : ['区间终点']), '资产', '指标', '数值', '单位', '质量', '模拟导入批次'];
    const lines = [
      head,
      ...rows.map(({ h, v }) => [
        D.places[st.area],
        st.date,
        '北京时间',
        D.hour(h),
        ...(pv ? [] : [D.hour(h + 1)]),
        st.asset,
        pv ? '采样功率' : '区间用电',
        v ?? '',
        ser.unit,
        v === null ? '缺失' : '有效',
        v === null ? '' : `DEMO-${st.area.toUpperCase()}-${st.date.replaceAll('-', '')}-${st.asset}`
      ])
    ];
    const csv = '\uFEFF' + lines.map((line) => line.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `模拟-${st.asset}-${st.date}-${st.range}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 900);
  }

  function drawAllActiveCharts(animate = false) {
    const st = window.AppBridge.state;
    if (st.page !== 'detail') return;
    if (st.subTab === 'charts') {
      drawDualChart(host.querySelector('#chart-dual'), st, animate);
      drawPVCompareChart(host.querySelector('#chart-pvcomp'), st, animate);
      drawDoDChart(host.querySelector('#chart-dod'), st, animate);
    } else {
      drawLedgerScrubber(host.querySelector('#ledger-scrubber'), st, animate);
    }
  }

  function syncFocusAcrossDetail(hour) {
    const st = window.AppBridge.state;
    const [a, b] = D.windows[st.range];
    st.focus = Math.max(a, Math.min(b - 1, hour));
    render(false);
  }

  function render(animate = false) {
    const st = window.AppBridge.state;
    if (st.page !== 'detail') return;
    clampFocus(st);
    document.getElementById('appShell').style.setProperty('--accent', isPV(st.asset) ? '#85d8bf' : '#e6b77e');

    if (resizeObs) {
      resizeObs.disconnect();
      resizeObs = null;
    }
    cancelAnimationFrame(rafDraw);

    host.innerHTML = renderSubbar(st) + (st.subTab === 'charts' ? renderChartsMarkup(st) : renderLedgerMarkup(st));
    drawAllActiveCharts(animate);
    if (st.subTab === 'ledger') alignPickedRow();

    resizeObs = new ResizeObserver(() => {
      cancelAnimationFrame(rafDraw);
      rafDraw = requestAnimationFrame(() => drawAllActiveCharts(false));
    });
    resizeObs.observe(host);
  }

  // Event delegation inside Page 2
  host.addEventListener('click', (e) => {
    const st = window.AppBridge.state;

    const sub = e.target.closest('[data-subtab]');
    if (sub) {
      st.subTab = sub.dataset.subtab;
      const hash = st.subTab === 'ledger' ? '#ledger' : '#detail';
      if (location.hash !== hash) history.replaceState(null, '', hash);
      render(true);
      return;
    }

    const rng = e.target.closest('[data-range]');
    if (rng) {
      st.range = rng.dataset.range;
      st.carriedFromOverview = false;
      clampFocus(st);
      render(true);
      return;
    }

    const pvPick = e.target.closest('[data-pick-pv]');
    if (pvPick) {
      st.pv = pvPick.dataset.pickPv;
      st.asset = st.pv;
      render(true);
      return;
    }

    const mPick = e.target.closest('[data-pick-meter]');
    if (mPick) {
      st.meter = mPick.dataset.pickMeter;
      st.asset = st.meter;
      render(true);
      return;
    }

    const lAsset = e.target.closest('[data-ledger-asset]');
    if (lAsset) {
      st.asset = lAsset.dataset.ledgerAsset;
      if (isPV(st.asset)) st.pv = st.asset;
      else st.meter = st.asset;
      st.carriedFromOverview = false;
      render(true);
      return;
    }

    const openLed = e.target.closest('[data-open-ledger]');
    if (openLed) {
      st.asset = openLed.dataset.openLedger;
      if (isPV(st.asset)) st.pv = st.asset;
      else st.meter = st.asset;
      st.subTab = 'ledger';
      history.replaceState(null, '', '#ledger');
      render(true);
      return;
    }

    const mCell = e.target.closest('[data-mcell-asset]');
    if (mCell) {
      const id = mCell.dataset.mcellAsset;
      st.asset = id;
      if (isPV(id)) st.pv = id;
      else st.meter = id;
      st.focus = Number(mCell.dataset.mcellHour);
      render(false);
      return;
    }

    const tr = e.target.closest('tr[data-hour]');
    if (tr) {
      syncFocusAcrossDetail(Number(tr.dataset.hour));
      return;
    }

    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'stepPrev') syncFocusAcrossDetail(st.focus - 1);
    if (act === 'stepNext') syncFocusAcrossDetail(st.focus + 1);
    if (act === 'csv') exportCSV(st);
    if (act === 'returnOverview') window.AppBridge.switchPage('overview', { restore: true });
  });

  host.addEventListener('pointerover', (e) => {
    const cell = e.target.closest('[data-mcell-asset]');
    if (!cell) return;
    const lbl = host.querySelector('#matrix-hover-read');
    if (lbl) lbl.textContent = cell.getAttribute('title') || '';
  });

  window.DetailWorkspace = { render };
})();
