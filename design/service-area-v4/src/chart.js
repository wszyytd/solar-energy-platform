/* Shared historical fixture & overview chart renderer (Asia/Shanghai local wall time) */
(() => {
  'use strict';

  const assets = Object.freeze({
    'PV-01': '屋顶光伏',
    'PV-02': '车棚光伏',
    'M-01': '综合楼总表',
    'M-02': '充电区分表'
  });
  const places = Object.freeze({ yl: '云岭服务区', qx: '清溪服务区' });
  const windows = Object.freeze({ day: [6, 18], half: [12, 18], all: [0, 24] });

  const fixture = {
    'PV-01': [4.2, 12.7, 28.1, 46.4, 63.5, 80.2, 96.8, 91.2, 78.5, 58.1, 32.4, 14.8],
    'PV-02': [1.2, 4.8, 13.0, 21.6, 31.2, 39.1, 46.3, 45.0, 41.2, 30.8, 18.0, 7.6],
    'M-01': [18, 24, 30, null, null, 43, 47, 44, 38, 41, 32, 27],
    'M-02': [0, 5, 6, 8, 9, 11, 13, 16, 14, 11, 8, 4]
  };
  const dayFactors = { '2026-11-15': 0.86, '2026-11-16': 1 };

  const round = (n) => Math.round(n * 10) / 10;
  const hour = (n) => String(n).padStart(2, '0') + ':00';
  const bounds = (h) => hour(h) + '–' + hour(h + 1);
  const readLabel = (r, s) =>
    (s.kind === 'pv' ? hour(r.h) : bounds(r.h)) +
    ' · ' +
    (r.v === null ? (s.kind === 'pv' ? '无采样' : '缺失') : r.v + ' ' + s.unit);

  function getPrevDate(date) {
    if (date === '2026-11-16') return '2026-11-15';
    return null;
  }

  function getSeries(area, date, assetId, range = 'day') {
    if (!Object.hasOwn(assets, assetId) || !Object.hasOwn(places, area) || !Object.hasOwn(windows, range)) {
      throw new RangeError('未知的服务区、资产或时段');
    }
    const [start, end] = windows[range];
    const kind = assetId.startsWith('PV') ? 'pv' : 'meter';
    const unit = kind === 'pv' ? 'kW' : 'kWh';
    const scale = Object.hasOwn(dayFactors, date) ? dayFactors[date] * (area === 'yl' ? 1 : 0.78) : null;
    const rows = Array.from({ length: end - start }, (_, i) => {
      const h = start + i;
      const v = fixture[assetId][h - 6];
      return { h, v: scale === null || v == null ? null : round(v * scale) };
    });
    const valid = rows.filter((r) => r.v !== null);
    const gaps = [];
    for (const r of rows) {
      if (r.v === null) {
        const prev = gaps[gaps.length - 1];
        if (prev && prev.end === r.h) prev.end += 1;
        else gaps.push({ start: r.h, end: r.h + 1 });
      }
    }
    const peak = valid.reduce((p, r) => (!p || r.v > p.v ? r : p), null);
    return {
      area,
      place: places[area],
      date,
      assetId,
      name: assets[assetId],
      range,
      start,
      end,
      kind,
      unit,
      rows,
      count: valid.length,
      total: rows.length,
      hasData: valid.length > 0,
      gaps,
      peak,
      last: valid.at(-1) || null,
      sum: kind === 'meter' && valid.length ? round(valid.reduce((a, r) => a + r.v, 0)) : null,
      pct: ((100 * valid.length) / rows.length).toFixed(1)
    };
  }

  // Monotone cubic Hermite spline (Fritsch-Carlson) for smooth multi-chart trend lines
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
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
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

  const ns = 'http://www.w3.org/2000/svg';
  const instances = new WeakMap();

  function svgNode(tag, attrs = {}, content) {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
    if (content != null) n.textContent = content;
    return n;
  }

  const niceTop = (v) => {
    if (v <= 0) return 1;
    const factor = 10 ** Math.floor(Math.log10(v));
    return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((t) => t * factor >= v) || 10) * factor;
  };

  function renderChart(host, s, opts = {}) {
    if (!host) return null;
    instances.get(host)?.destroy();
    const pv = s.kind === 'pv';
    const color = opts.color || (pv ? '#85d8bf' : '#e6b77e');
    const animate = opts.animate !== false;

    const holder = document.createElement('div');
    const definiteHeight = host.clientHeight > 70;
    holder.style.cssText =
      'position:relative;width:100%;min-width:0;height:' +
      (definiteHeight ? '100%' : 'clamp(155px,20vh,225px)') +
      ';font-family:inherit;';

    const svg = svgNode('svg', {
      'data-scene-chart': '',
      class: animate ? 'animate-in' : '',
      role: s.hasData ? 'slider' : 'img',
      tabindex: s.hasData ? '0' : null,
      'aria-label':
        s.name + ' · ' + s.date + ' · ' + (pv ? '采样功率' : '小时用电') + (s.hasData ? '，方向键逐时查看' : '，所选日期无历史记录'),
      'aria-orientation': s.hasData ? 'horizontal' : null,
      'aria-valuemin': s.hasData ? s.start : null,
      'aria-valuemax': s.hasData ? s.end - 1 : null
    });
    svg.style.cssText = 'display:block;width:100%;height:100%;overflow:visible;outline-offset:2px;touch-action:pan-y;color:inherit;cursor:crosshair;';
    holder.append(svg);

    const tip = document.createElement('div');
    tip.setAttribute('data-chart-tooltip', '');
    tip.setAttribute('aria-hidden', 'true');
    tip.style.cssText =
      'display:none;position:absolute;z-index:3;pointer-events:none;white-space:nowrap;line-height:1.4;font-size:12px;letter-spacing:.01em;border-radius:4px;padding:4px 8px;background:#1f3233;color:#edf8f2;border:1px solid #476060;font-variant-numeric:tabular-nums;box-shadow:0 6px 16px rgba(0,0,0,.4);';
    holder.append(tip);
    host.replaceChildren(holder);

    let marker;
    let readLine;
    let gapSlotBox;
    let dot;
    let geom;
    let bars = [];
    let index = Math.max(0, Math.min(s.rows.length - 1, opts.focusHour == null ? 0 : opts.focusHour - s.start));
    let showing = Boolean(opts.showInitial);
    let pinned = Boolean(opts.showInitial);
    let lastNotify = -1;

    const aria = () => {
      if (s.hasData) {
        svg.setAttribute('aria-valuenow', String(s.rows[index].h));
        svg.setAttribute('aria-valuetext', readLabel(s.rows[index], s));
      }
    };

    function draw(withAnim = animate) {
      const { width: w, height: h } = svg.getBoundingClientRect();
      if (w < 44 || h < 50) return;
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svg.setAttribute('class', withAnim ? 'animate-in' : '');
      svg.replaceChildren();
      bars = [];

      const ft = w >= 420 ? 13.5 : w >= 330 ? 12 : 11.5;
      const top = 16;
      const bottom = h - ft - 14;
      const left = ft * 2.3 + 4;
      const right = w - 10;
      const x = (h0) => left + ((h0 - s.start) / (s.end - s.start)) * (right - left);
      const dx = x(s.start + 1) - left;
      const max = niceTop(s.peak?.v ?? 1);
      const y = (v) => bottom - (v / max) * (bottom - top);
      geom = { w, h, top, bottom, left, right, x, y, dx };

      const put = (tag, attrs, text) => svg.appendChild(svgNode(tag, attrs, text));
      const text = (xx, yy, val, align = 'start', other = {}) =>
        put('text', { x: xx, y: yy, 'text-anchor': align, fill: '#9db1ac', 'font-size': ft, ...other }, val);

      if (!s.hasData) {
        text(w / 2, h / 2, '所选时段暂无记录', 'middle', { 'data-chart-empty': '', fill: '#9db1ac', 'font-size': 13.5 });
        return;
      }

      for (const value of [max, max / 2, 0]) {
        const yy = y(value);
        put('path', {
          d: 'M' + left + ' ' + yy + ' H' + right,
          stroke: value === 0 ? '#3a4e50' : 'rgba(236,242,237,0.08)',
          'stroke-width': 1,
          'stroke-dasharray': value === 0 ? null : '2 4',
          fill: 'none'
        });
        text(left - 7, yy + 3.5, String(Math.round(value * 100) / 100), 'end');
      }

      const divisions = Math.min(w >= 330 ? 4 : 2, s.end - s.start);
      const ticks = [...new Set(Array.from({ length: divisions + 1 }, (_, i) => Math.round(s.start + (i / divisions) * (s.end - s.start))))];
      for (const t of ticks) text(x(t), h - 4, hour(t), t === s.start ? 'start' : t === s.end ? 'end' : 'middle');

      if (pv) {
        let segment = [];
        const flush = () => {
          if (!segment.length) return;
          const coords = segment.map((r) => [x(r.h), y(r.v)]);
          const pathD = coords.map(([xx, yy], i) => (i ? 'L' : 'M') + xx.toFixed(1) + ' ' + yy.toFixed(1)).join(' ');
          if (segment.length > 1) {
            put('path', {
              d: pathD + ' L' + coords.at(-1)[0].toFixed(1) + ' ' + bottom + ' L' + coords[0][0].toFixed(1) + ' ' + bottom + ' Z',
              fill: color,
              'fill-opacity': 0.06
            });
          }
          if (segment.length === 1) {
            put('circle', { cx: coords[0][0], cy: coords[0][1], r: 3, fill: color });
          } else {
            const pNode = put('path', {
              class: 'chart-curve',
              d: pathD,
              stroke: color,
              fill: 'none',
              'stroke-width': 2.3,
              'stroke-linejoin': 'round',
              'stroke-linecap': 'round'
            });
            try {
              pNode.style.setProperty('--curve-len', String(Math.ceil(pNode.getTotalLength())));
            } catch {}
          }
          segment = [];
        };
        for (const r of s.rows) {
          if (r.v === null) flush();
          else segment.push(r);
        }
        flush();
      } else {
        const bar = Math.max(2.5, Math.min(dx * 0.64, 34));
        s.rows.forEach((r, idx) => {
          const mid = x(r.h) + dx / 2;
          if (r.v === null) return;
          if (r.v === 0) {
            bars.push([
              r.h,
              put('line', {
                x1: mid - bar / 2,
                x2: mid + bar / 2,
                y1: bottom - 1.5,
                y2: bottom - 1.5,
                stroke: color,
                'stroke-width': 2.4,
                'data-zero-hour': r.h
              })
            ]);
            return;
          }
          const grp = put('g', { class: 'chart-bar-wrap', style: `--i:${idx}` });
          const rect = svgNode('rect', {
            x: mid - bar / 2,
            y: y(r.v),
            width: bar,
            height: Math.max(2, bottom - y(r.v)),
            rx: 1.5,
            fill: color,
            'fill-opacity': 0.9
          });
          grp.append(rect);
          bars.push([r.h, rect]);
        });

        for (const gap of s.gaps) {
          const x1 = x(gap.start) + 1.5;
          const x2 = x(gap.end) - 1.5;
          put('rect', {
            x: x1,
            y: top,
            width: Math.max(2, x2 - x1),
            height: bottom - top,
            rx: 2,
            fill: 'rgba(224,142,109,0.08)',
            stroke: 'rgba(224,142,109,0.34)',
            'stroke-width': 1,
            'stroke-dasharray': '3 3',
            'data-missing-start': gap.start
          });
          if (x2 - x1 > 28) {
            text((x1 + x2) / 2, bottom - 10, '缺失', 'middle', { 'font-size': 11, fill: '#e8b39a' });
          }
        }
      }

      marker = put('g', { 'aria-hidden': 'true', visibility: 'hidden' });
      gapSlotBox = svgNode('rect', {
        rx: 2,
        fill: 'rgba(224,142,109,0.16)',
        stroke: '#e08e6d',
        'stroke-width': 1.2,
        visibility: 'hidden'
      });
      readLine = svgNode('line', { stroke: '#d7e2dd', 'stroke-width': 1, 'stroke-opacity': 0.65, 'stroke-dasharray': '3 3' });
      dot = svgNode('circle', { r: 4, fill: color, stroke: '#142023', 'stroke-width': 2 });
      marker.append(gapSlotBox, readLine, dot);
      aria();
      if (showing) display(index, false);
    }

    function display(i, notify = true) {
      if (!s.hasData || !geom || !marker) return;
      index = Math.max(0, Math.min(s.rows.length - 1, Math.round(i)));
      showing = true;
      const r = s.rows[index];
      const g = geom;
      const isMissing = r.v === null;
      const xx = g.x(r.h) + (pv ? 0 : g.dx / 2);
      const yy = isMissing ? g.top + 8 : g.y(r.v);

      for (const [h, n] of bars) n.setAttribute('opacity', h === r.h ? '1' : '0.46');
      marker.setAttribute('visibility', 'visible');

      if (!pv && isMissing) {
        gapSlotBox.setAttribute('visibility', 'visible');
        gapSlotBox.setAttribute('x', (g.x(r.h) + 1.5).toFixed(1));
        gapSlotBox.setAttribute('y', g.top.toFixed(1));
        gapSlotBox.setAttribute('width', Math.max(2, g.dx - 3).toFixed(1));
        gapSlotBox.setAttribute('height', (g.bottom - g.top).toFixed(1));
      } else {
        gapSlotBox.setAttribute('visibility', 'hidden');
      }

      readLine.setAttribute('x1', xx.toFixed(1));
      readLine.setAttribute('x2', xx.toFixed(1));
      readLine.setAttribute('y1', g.top.toFixed(1));
      readLine.setAttribute('y2', g.bottom.toFixed(1));
      readLine.setAttribute('stroke', isMissing ? '#e08e6d' : '#d7e2dd');

      dot.setAttribute('cx', xx.toFixed(1));
      dot.setAttribute('cy', yy.toFixed(1));
      dot.setAttribute('visibility', isMissing ? 'hidden' : 'visible');

      tip.style.display = 'block';
      tip.style.borderColor = isMissing ? 'rgba(224,142,109,0.58)' : '#476060';
      tip.style.color = isMissing ? '#f5c7b1' : '#edf8f2';
      tip.textContent = readLabel(r, s);
      const tw = tip.offsetWidth;
      const th = tip.offsetHeight;
      tip.style.left = Math.max(0, Math.min(g.w - tw, xx - tw / 2)) + 'px';
      // Lift missing-hour tooltip to top zone so it NEVER overlaps the bottom "缺失" label!
      const tipTop = isMissing ? Math.max(0, g.top - 2) : yy - th - 10 >= 0 ? yy - th - 10 : Math.min(g.h - th - 2, yy + 10);
      tip.style.top = tipTop + 'px';

      aria();
      if (notify && lastNotify !== index) {
        lastNotify = index;
        opts.onRead?.(r, s);
      }
    }

    function hide() {
      showing = false;
      lastNotify = -1;
      tip.style.display = 'none';
      marker?.setAttribute('visibility', 'hidden');
      for (const [, n] of bars) n.removeAttribute('opacity');
    }

    const fromPointer = (e) => {
      if (!geom) return index;
      const xx = (e.clientX - svg.getBoundingClientRect().left - geom.left) / geom.dx;
      return pv ? Math.round(xx) : Math.floor(xx);
    };

    svg.addEventListener('pointermove', (e) => {
      if (!pinned && e.pointerType !== 'touch') display(fromPointer(e));
    });
    svg.addEventListener('pointerleave', () => {
      if (!pinned && document.activeElement !== svg) hide();
    });
    svg.addEventListener('click', (e) => {
      if (!s.hasData) return;
      const i = Math.max(0, Math.min(s.rows.length - 1, fromPointer(e)));
      pinned = !(pinned && i === index);
      if (pinned) display(i);
      else hide();
    });
    svg.addEventListener('focus', () => display(index));
    svg.addEventListener('blur', () => {
      pinned = false;
      hide();
    });
    svg.addEventListener('keydown', (e) => {
      if (!s.hasData) return;
      const map = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: s.rows.length - 1 };
      if (e.key === 'Escape') {
        pinned = false;
        hide();
        e.preventDefault();
      } else if (Object.hasOwn(map, e.key)) {
        pinned = true;
        display(map[e.key]);
        e.preventDefault();
      }
    });

    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => draw(false)) : null;
    ro?.observe(svg);
    if (!ro) window.addEventListener('resize', () => draw(false));
    draw(animate);
    aria();

    const controller = {
      focus(h, shouldPin = true) {
        if (!s.hasData) return;
        const i = Math.max(0, Math.min(s.rows.length - 1, h - s.start));
        pinned = shouldPin;
        display(i, true);
      },
      destroy() {
        ro?.disconnect();
        if (!ro) window.removeEventListener('resize', () => draw(false));
        holder.remove();
        if (instances.get(host) === controller) instances.delete(host);
      }
    };
    instances.set(host, controller);
    return controller;
  }

  window.SceneData = Object.freeze({
    assets,
    places,
    windows,
    getSeries,
    getPrevDate,
    renderChart,
    smoothPath,
    hour,
    bounds,
    readLabel
  });
})();
