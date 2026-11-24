(() => {

'use strict';
const $=(q,el=document)=>el.querySelector(q),root=$('#app');
const names={'PV-01':'屋顶光伏','PV-02':'车棚光伏','M-01':'综合楼总表','M-02':'充电区分表'};
const places={yl:'云岭服务区',qx:'清溪服务区'};
const windows={day:[6,18],half:[12,18],all:[0,24]};
const sel={area:'yl',date:'2026-11-16',window:'day',pv:'PV-01',meter:'M-01',kind:'meter',focus:12};
let page='login',dest='screen',hq=null,origin=null;
const isPV=id=>id.startsWith('PV'), hr=n=>String(n).padStart(2,'0')+':00',span=h=>`${hr(h)}–${hr(h+1)}`,period=q=>windows[q.window].map(hr).join('–');
const num=n=>n==null?'—':String(Math.round(n*10)/10);
const D={
'PV-01':[4.2,12.7,28.1,46.4,63.5,80.2,96.8,91.2,78.5,58.1,32.4,14.8],
'PV-02':[1.2,4.8,13,21.6,31.2,39.1,46.3,45,41.2,30.8,18,7.6],
'M-01':[18,24,30,null,null,43,47,44,38,41,32,27],
'M-02':[0,5,6,8,9,11,13,16,14,11,8,4]};
function data(q,id){
 const [a,b]=windows[q.window],factor=({'2026-11-15':.86,'2026-11-16':1}[q.date]??null),site=q.area==='yl'?1:.78;
 return Array.from({length:b-a},(_,i)=>{const h=a+i,v=D[id][h-6];return {h,v:factor==null||v==null?null:Math.round(v*factor*site*10)/10}});
}
function stats(rows){
 const valid=rows.filter(x=>x.v!=null);
 return {valid,n:valid.length,total:rows.length,sum:valid.length?Math.round(valid.reduce((s,x)=>s+x.v,0)*10)/10:null,
 peak:valid.reduce((m,x)=>!m||x.v>m.v?x:m,null),last:valid.at(-1),pct:(100*valid.length/rows.length).toFixed(1)};
}
function holes(rows){const gaps=[];for(const r of rows){if(r.v!==null)continue;const last=gaps.at(-1);if(last?.[1]===r.h)last[1]++;else gaps.push([r.h,r.h+1])}return gaps}
const top=(extra='')=>`<header class="nav"><div class="brand"><i class="mark" aria-hidden="true"></i>路能观测站 <small>高速服务区光伏与用能</small></div><div class="nav-actions"><span class="tag">模拟历史数据</span>${extra}</div></header>`;
const btn=(action,txt,cls='ghost',more='')=>`<button type="button" data-act="${action}" class="${cls}" ${more}>${txt}</button>`;
const opt=(v,t,current)=>`<option value="${v}" ${current===v?'selected':''}>${t}</option>`;
function fields(q,history=false){return `<div class="${history?'filterbar':'selects'}"><label>服务区<select data-field="area">${Object.entries(places).map(([v,n])=>opt(v,n,q.area)).join('')}</select></label>
<label>日期<input aria-label="查询日期" data-field="date" type="date" value="${q.date}"></label>
<label>时段<select data-field="window">${Object.entries(windows).map(([v,[a,b]])=>opt(v,hr(a)+'–'+hr(b),q.window)).join('')}</select></label>
${history?`<label>资产<select data-field="asset">${Object.keys(names).map(id=>opt(id,id+' '+names[id],q[q.kind])).join('')}</select></label>`:''}</div>`}
function login(){return `${top()}<div class="login-shell"><article class="login-art"><div class="kicker">公路能源观测 / 示范站</div><h1>沿高速，看见能源。</h1><p>在同一条时间轴上，读懂光伏出力与服务区用电。</p><img src="src/atlas.svg" alt="服务区高速走廊、综合楼与光伏车棚轴测图"><footer>云岭服务区 · 场景示意，不代表实际地理坐标</footer></article>
<form class="loginform" id="loginform"><div class="kicker">工作空间</div><h2>登录路能观测站</h2><p class="capline">这是离线交互样稿，无需输入真实账号。</p><label class="field">账号<input disabled value="演示查看者"></label><label class="field">密码<input disabled value="••••••••"></label><fieldset class="login-choice"><legend>登录后进入</legend><label><input type="radio" name="dest" value="screen" ${dest==='screen'?'checked':''}> 数据大屏</label><label><input type="radio" name="dest" value="history" ${dest==='history'?'checked':''}> 业务管理</label></fieldset><button class="primary" type="submit">演示登录并进入 →</button><p class="fine">正式版沿用已有账号、验证码与权限；本稿不接收凭据。</p></form></div>`}
const card=(name,value,unit,note,col)=>`<article class="card" style="--accent:var(--${col})"><div class="cap">${name}</div><div class="value numeric">${value}<small>${unit}</small></div><div class="note">${note}</div></article>`;
function atlas(q){
 const coords={'PV-01':[301,-16,-41,-15,30,19,11.6],'PV-02':[516,85,15,-12,38,18,7.9],'M-01':[352,45],'M-02':[490,131]};
 const iso=(x,y,z)=>[408+2.95*x-2.8*y,60+1.38*x+1.45*y-2*z],colors=id=>isPV(id)?'#b7ed8e':'#78d6f4';
 const shape=(id)=>{const [, ,x,y,w,d,z]=coords[id],col=colors(id);if(x===undefined)return `<circle cx="${coords[id][0]}" cy="${coords[id][1]}" r="9" fill="#0b252d" stroke="${col}" stroke-width="3"/><circle cx="${coords[id][0]}" cy="${coords[id][1]}" r="3" fill="${col}"/>`;
 return `<polygon points="${[[x,y],[x+w,y],[x+w,y+d],[x,y+d]].map(([a,b])=>iso(a,b,z).join(',')).join(' ')}" fill="${col}" fill-opacity=".18" stroke="${col}" stroke-width="3"/>`};
 const pins=[['PV-01',60,-91],['PV-02',477,-91],['M-01',60,200],['M-02',477,200]];
 return `<svg viewBox="44 -102 690 352" role="group" aria-label="可选资产分布图"><image href="src/atlas.svg" x="50" y="-95" width="665" height="355"/>${[q.pv,q.meter].map(shape).join('')}${pins.map(([id,x,y])=>{const active=id===q.pv||id===q.meter,col=colors(id);const [cx,cy]=coords[id],a=x+108,b=y+(y<0?39:0);return `<path d="M${cx} ${cy} L${a} ${b}" stroke="${active?col:'#7d9694'}" stroke-width="${active?2:1.4}" fill="none"/><g class="mapbtn" data-asset="${id}" role="button" tabindex="0" aria-pressed="${active}" aria-label="${id} ${names[id]}"><title>切换至 ${id} ${names[id]}</title><rect x="${x}" y="${y}" width="215" height="39" rx="7" fill="${active?col:'#142a30'}" stroke="${active?col:'#68807f'}"/><text x="${x+107.5}" y="${y+26}" text-anchor="middle" font-size="21" font-weight="650" fill="${active?'#13282a':'#cadaD7'}">${id} ${names[id]}</text></g>`}).join('')}</svg>`
}
function readAt(q,id){return data(q,id).find(x=>x.h===q.focus)?.v??null}
function datum(v,unit){return v==null?(unit==='kW'?'无采样':'缺失'):num(v)+' '+unit}
function screen(){
 const q=sel,p=stats(data(q,q.pv)),m=stats(data(q,q.meter)),a=q[q.kind],f=q.focus;
 const gap=holes(data(q,q.meter)).map(([s,e])=>`${hr(s)}–${hr(e)}`).join('、');
 return `${top(btn('historyNav','业务管理')+btn('full',document.fullscreenElement?'退出全屏':'全屏'))}
 <section class="context frame"><div><div class="kicker">高速服务区能源观测 · 历史分析</div><h1>${places[q.area]} <span class="when">· ${q.date} · ${period(q)}</span> <span class="tz">北京时间</span></h1></div>${fields(q)}</section>
 <section class="cards">${card('窗口光伏峰值',num(p.peak?.v),'kW',p.peak?`${hr(p.peak.h)} 峰值 · 末次 ${num(p.last.v)} kW / ${hr(p.last.h)}`:'无有效采样','solar')}${card('已覆盖区间用电',num(m.sum),'kWh',`${q.meter} ${names[q.meter].endsWith('总表')?'总表 · 不叠加分表':'分表 · 不与总表相加'}`,'meter')}${card('用电时间覆盖率',m.pct,'%',`${m.n} / ${m.total} 小时 · 缺 ${m.total-m.n} 小时`,'gap')}${card('目录观测对象','4','项','光伏 2 / 电表 2','soft')}</section>
 <div class="panels"><section class="panel sitemap"><div class="panelhead"><h2>服务区资产分布</h2><span class="tiny muted">轴测示意</span></div><p class="capline">各选一个光伏站和电表，实底标签表示已选。</p><div class="mapframe">${atlas(q)}</div><div class="assetread">
 <div style="--accent:var(--solar)"><span>光伏观测对象</span><b>${q.pv} ${names[q.pv]}</b><span>点值 · 不累加为电量</span></div><div style="--accent:var(--meter)"><span>用电观测对象</span><b>${q.meter} ${names[q.meter]}</b><span>区间值 · 单表分别查询</span></div></div><p class="tiny muted">资产位置用于定位，不表示供电拓扑或实时能流。</p></section>
 <section class="panel chartpanel"><div class="panelhead"><h2>功率与用电对读</h2><span class="tiny muted">同一横轴 · 独立刻度</span></div><p class="capline">${gap?`<span class="amber">缺口 ${gap}</span> · 缺失不计为 0`:'所选电表在窗口内完整覆盖'}</p><div class="plotbox" data-mode="both"></div>
 <div class="focusread"><div><small class="solar">${q.pv} · 采样点</small><b>${hr(f)} 采样 ${datum(readAt(q,q.pv),'kW')}</b></div><div><small class="meter">${q.meter} · 小时区间</small><b>${span(f)} 用电 ${datum(readAt(q,q.meter),'kWh')}</b></div></div>
 <div class="details"><div class="focusnav">${btn('prev','←','ghost','aria-label="上一时刻"')}${btn('next','→','ghost','aria-label="下一时刻"')}</div>${btn('detail',`查看 ${a} · ${q.kind==='pv'?hr(f):span(f)} 明细 →`,'entry')}</div></section></div>
 <footer class="foot"><span>操作：点图上标签选资产，点曲线或区间锁定焦点。</span><span>能源观测 / 设计评审 · 非实时监控</span></footer>`
}
function historyView(){
 const q=hq,id=q[q.kind],pv=q.kind==='pv',rows=data(q,id),s=stats(rows),shown=pv?s.valid:rows;
 const batch=`DEMO-${q.area.toUpperCase()}-${q.date.replaceAll('-','')}-${id}`, info=origin?`从大屏带入：${places[origin.area]} · ${origin.date} · ${period(origin)} · ${origin[origin.kind]} · ${origin.kind==='pv'?hr(origin.focus):span(origin.focus)}`:'自主查询 · 修改筛选会更新趋势、汇总及明细';
 return `${top()}<header class="hhead frame"><div><div class="kicker">业务管理 / 观测数据</div><h1>历史查询</h1></div>${fields(q,true)}</header>
 <div class="sourcebar"><span>${info}（北京时间）</span>${btn('back','← 返回数据大屏')}</div>
 <section class="panel historyplot"><div class="summary"><h3>${id} ${names[id]}</h3><strong class="${pv?'solar':'meter'}">${num(pv?s.peak?.v:s.sum)} <small>${pv?'kW':'kWh'}</small></strong><small>${pv?'窗口峰值 · 点值不求和':'仅为已覆盖区间用电'}</small><small>时间覆盖率：${pv?'不适用':s.pct+'% · '+s.n+' / '+s.total+' 小时'}</small></div><div class="plotbox" data-mode="${q.kind}"></div></section>
 <section class="panel tablepanel"><div class="tablehead"><h2>${pv?'采样点明细':'用电区间明细'}</h2><small class="muted" id="rowcount">${s.n} 条记录${pv?'':` · ${s.total-s.n} 个缺失占位`}</small>${btn('csv','导出 CSV','ghost',!shown.length?'disabled':'')}</div>
 <div class="table-scroll" aria-label="可滚动明细"><table><thead><tr><th>${pv?'采样时刻':'用电区间'} · 北京时间</th><th>资产</th><th>${pv?'采样功率（kW）':'区间用电（kWh）'}</th><th>质量</th><th>来源 · 模拟导入批次</th></tr></thead><tbody>${shown.map(r=>`<tr class="${r.h===q.focus?'picked':''}" aria-selected="${r.h===q.focus}" data-hour="${r.h}"><td>${pv?hr(r.h):span(r.h)}</td><td>${id} ${names[id]}</td><td>${num(r.v)}</td><td><span class="badge ${r.v===null?'missing':''}">${r.v===null?'缺失':'有效'}</span></td><td>${r.v==null?'无来源记录':batch}</td></tr>`).join('')}</tbody></table>${shown.length?'':'<div class="empty"><b>窗口内无采样记录</b>请切换至示例日期 2026-11-15 或 2026-11-16。</div>'}</div>
 <div class="tablefoot">${pv?'只列实际采样；没有采样计划，不推算缺失点。':'CSV 保留缺失占位行，数值字段留空；真实零值导出为 0。'} ${shown.length?'可滚动查看全部；点趋势可定位到行。':''}</div></section>
 <footer class="foot"><span>当前焦点：${pv?hr(q.focus):span(q.focus)}${pv&&readAt(q,id)==null?' · 无对应采样':''}</span><span>历史模拟数据 · 不发起后端请求</span></footer>`
}


let ro=null,frameID=0;
function chart(el){
 const mode=el.dataset.mode,q=page==='screen'?sel:hq;if(!q)return;
 const probe=el.querySelector('svg')||el.appendChild(document.createElementNS('http://www.w3.org/2000/svg','svg'));
 const W=Math.round(el.getBoundingClientRect().width),H=Math.round(probe.getBoundingClientRect().height)||218;if(W<5)return;
 const big=window.innerWidth>=1650,ft=big?17:13,left=big?60:45,right=W-(big?27:22),t=25,end=H-ft-12,[a,b]=windows[q.window],dx=(right-left)/(b-a),x=h=>left+(h-a)*dx,dual=mode==='both';
 const segments=dual?['pv','meter']:[mode], sep=dual?(big?36:30):0,height=(end-t-sep)/segments.length;
 const xFocus=x(q.focus);
 let s=`<defs><pattern id="gapstripe" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#453a2c"/><path d="M-2 2L2 -2M0 8L8 0M6 10L10 6" stroke="#c49152" stroke-width="1.3"/></pattern></defs>`;
 function line(x1,y1,x2,y2,c,w=1,d=''){return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" ${d?`stroke-dasharray="${d}"`:''}/>`}
 function txt(xx,yy,text,color,anchor='start',size=ft){return `<text x="${xx}" y="${yy}" font-size="${size}" text-anchor="${anchor}" fill="${color}">${text}</text>`}
 const axisStep=Math.max(1,Math.ceil((b-a)/Math.max(2,Math.floor((right-left)/(big?68:52)))));
 for(let h=a;h<=b;h++){if((h-a)%axisStep!==0&&h!==b)continue;if(h<b&&b-h<axisStep*.65)continue;s+=line(x(h),t,x(h),end,'#456066',1,'2 5')+txt(x(h),H-3,hr(h),'#c5d5d4','middle',ft)}
 segments.forEach((kind,k)=>{
  const pv=kind==='pv',col=pv?'#b7ed8e':'#78d6f4',unit=pv?'kW':'kWh',rows=data(q,q[kind]),max=pv?100:50,y0=t+k*(height+sep),y1=y0+height,yy=v=>y1-height*v/max;
  s+=txt(4,y0-7,unit,col,'start',ft)+txt(left+1,y0-7,`${q[kind]} · ${pv?'采样功率':'区间用电'}`,col,'start',ft);
  for(const v of [0,max/2,max])s+=line(left,yy(v),right,yy(v),'#486167',1,v===0?'':'3 5')+txt(left-7,yy(v)+(v===max?ft*.8:2),String(v),'#c5d5d4','end',ft-1);
  if(!pv){for(const [start,stop] of holes(rows)){s+=`<rect x="${x(start)}" y="${y0}" width="${dx*(stop-start)}" height="${height}" fill="url(#gapstripe)"/>`;const caption=`缺失 ${stop-start} 小时`;if(dx*(stop-start)>ft*4.9)s+=txt((x(start)+x(stop))/2,y0+height*.63,caption,'#ffe2b3','middle',ft)}}
  if(!pv)s+=`<rect x="${xFocus}" y="${y0}" width="${dx}" height="${height}" fill="#d3efdb" fill-opacity=".1" stroke="#c5decf" stroke-width="1" stroke-dasharray="3 2"/>`;
  if(pv){let path='',pen=false;for(const r of rows){if(r.v===null){pen=false;continue}path+=`${pen?'L':'M'}${x(r.h)},${yy(r.v)} `;pen=true}
   s+=`<path d="${path}" fill="none" stroke="${col}" stroke-width="${big?3.4:2.8}" stroke-linejoin="round"/>`;
   for(const r of rows.filter(r=>r.v!==null))s+=`<circle cx="${x(r.h)}" cy="${yy(r.v)}" r="${q.focus===r.h?5:2.7}" fill="${col}" stroke="#182a2c"/>`;
   if(!stats(rows).n)s+=txt((left+right)/2,y0+height*.63,'无有效采样 · 不推算覆盖率','#c5d5d4','middle',ft);
  }else for(const r of rows.filter(r=>r.v!==null)){const px=x(r.h)+1,bar=Math.max(2,y1-yy(r.v));s+=`<rect x="${px}" y="${y1-bar}" width="${Math.max(dx-2,1)}" height="${bar}" fill="${col}" opacity="${q.focus===r.h?1:.8}"/>`}
 });
 s+=line(xFocus,t-2,xFocus,end,'#e7f5e6',1.7,'5 3');
 const u=q[mode==='both'?q.kind:mode],accessible=`${u} ${isPV(u)?hr(q.focus):span(q.focus)}；方向键切换`;
 probe.setAttribute('viewBox',`0 0 ${W} ${H}`);probe.setAttribute('class','timeline');probe.setAttribute('role','slider');probe.setAttribute('aria-label','观测时间轴');probe.setAttribute('aria-valuemin',a);probe.setAttribute('aria-valuemax',b-1);probe.setAttribute('aria-valuenow',q.focus);probe.setAttribute('aria-valuetext',accessible);probe.setAttribute('tabindex','0');probe.innerHTML=s;
 let tip=el.querySelector('.tip');if(!tip){tip=document.createElement('div');tip.className='tip';el.append(tip)}
 const pick=e=>{const bb=probe.getBoundingClientRect(),xx=e.clientX-bb.left,yy=e.clientY-bb.top,kind=dual?(yy<t+height+sep/2?'pv':'meter'):mode;return {h:Math.max(a,Math.min(b-1,a+Math.floor((xx-left)/dx+0.00001))),kind,xx,yy}};
 probe.onpointermove=e=>{const {h,xx,yy}=pick(e);tip.textContent=segments.map(kind=>{const id=q[kind],v=data(q,id).find(r=>r.h===h)?.v;return `${id}　${kind==='pv'?hr(h)+' 采样':span(h)+' 用电'}　${datum(v,kind==='pv'?'kW':'kWh')}`}).join('\n');tip.style.display='block';tip.style.left=Math.max(0,Math.min(W-tip.offsetWidth,xx+9))+'px';tip.style.top=Math.max(0,Math.min(H-tip.offsetHeight,yy-tip.offsetHeight-6))+'px'};
 probe.onpointerleave=()=>{tip.style.display='none'};
 probe.onclick=e=>{const {h,kind}=pick(e);q.focus=h;q.kind=kind;render(true);};
 probe.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();q.focus=e.key==='Home'?a:e.key==='End'?b-1:Math.max(a,Math.min(b-1,q.focus+(e.key==='ArrowLeft'?-1:1)));render(true);$('.timeline')?.focus({preventScroll:true})};
}
function alignRow(){
 const box=$('.table-scroll'),row=$('.picked');if(!box||!row)return;
 const top=row.getBoundingClientRect().top-box.getBoundingClientRect().top+box.scrollTop;
 box.scrollTop=Math.max(0,top-Math.max(box.querySelector('thead').offsetHeight+2,Math.floor(box.clientHeight*.37)));
}
function render(align=true){
 if(ro){ro.disconnect();ro=null}cancelAnimationFrame(frameID);
 root.innerHTML=`<div class="wrap">${page==='login'?login():page==='screen'?screen():historyView()}</div>`;
 const el=$('.plotbox');if(el){chart(el);ro=new ResizeObserver(()=>{cancelAnimationFrame(frameID);frameID=requestAnimationFrame(()=>{if(el.isConnected)chart(el)})});ro.observe(el)}
 if(page==='history'&&align)alignRow();
}
function openHistory(carry){
 hq={...sel};origin=carry?{...sel}:null;page='history';render();window.scrollTo(0,0);
}
function clamp(q){const [a,b]=windows[q.window];q.focus=Math.max(a,Math.min(b-1,q.focus))}
function exportCSV(){
 const q=hq,id=q[q.kind],pv=q.kind==='pv',rows=data(q,id).filter(r=>!pv||r.v!==null);
 const head=['服务区','日期','时区',pv?'采样时刻':'区间起点',...(pv?[]:['区间终点']),'资产','指标','数值','单位','质量','模拟导入批次'];
 const lines=[head,...rows.map(({h,v})=>[places[q.area],q.date,'北京时间',hr(h),...(pv?[]:[hr(h+1)]),id,pv?'采样功率':'区间用电',v??'',pv?'kW':'kWh',v===null?'缺失':'有效',v===null?'':`DEMO-${q.area.toUpperCase()}-${q.date.replaceAll('-','')}-${id}`])];
 const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.map(line=>line.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=`模拟-${id}-${q.date}-${q.window}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
root.addEventListener('submit',e=>{if(e.target.id!=='loginform')return;e.preventDefault();if(dest==='history'){openHistory(false)}else{page='screen';render();window.scrollTo(0,0)}});
root.addEventListener('change',e=>{
 const t=e.target;if(t.name==='dest'){dest=t.value;return}const field=t.dataset.field;if(!field)return;const q=page==='screen'?sel:hq;
 if(field==='asset'){q.kind=isPV(t.value)?'pv':'meter';q[q.kind]=t.value}
 else if(field==='date'){if(!/^\d{4}-\d{2}-\d{2}$/.test(t.value)){t.value=q.date;return}q.date=t.value}
 else q[field]=t.value;
 clamp(q);if(page==='history')origin=null;render();
});
root.addEventListener('click',async e=>{
 const p=e.target.closest('[data-asset]');if(p){const id=p.dataset.asset;sel.kind=isPV(id)?'pv':'meter';sel[sel.kind]=id;render();return}
 const tr=e.target.closest('tr[data-hour]');if(tr){hq.focus=Number(tr.dataset.hour);render();return}
 const action=e.target.closest('button[data-act]')?.dataset.act;
 if(action==='detail')openHistory(true);
 if(action==='historyNav')openHistory(false);
 if(action==='back'){page='screen';render();window.scrollTo(0,0)}
 if(action==='prev'||action==='next'){sel.focus+=action==='prev'?-1:1;clamp(sel);render()}
 if(action==='csv')exportCSV();
 if(action==='full')try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{alert('当前查看器未开放全屏，请使用墨刀演示端的全屏选项。')}
});
root.addEventListener('keydown',e=>{const p=e.target.closest('[data-asset]');if(p&&(e.key==='Enter'||e.key===' ')){e.preventDefault();const id=p.dataset.asset;p.dispatchEvent(new MouseEvent('click',{bubbles:true}));root.querySelector(`[data-asset="${id}"]`)?.focus()}});
document.addEventListener('fullscreenchange',()=>render());render();

})();
