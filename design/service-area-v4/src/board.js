(() => {
 'use strict';
 const $=id=>document.getElementById(id), D=window.SceneData;
 const q={area:'yl',date:'2026-11-16',asset:'PV-01',range:'day',focus:null};
 const pinPlan=[
  ['PV-01',46.6,25.714,24,-43,'0%','-80%'],
  ['M-01',29.0,34.429,-24,32,'-100%','-20%'],
  ['PV-02',68.8,51.429,23,-34,'0%','-80%'],
  ['M-02',69.5,64.429,22,34,'0%','-20%']
 ];
 const pins=new Map();
 for(const [id,x,y,dx,dy,tx,ty] of pinPlan){
  const wrap=document.createElement('div'),btn=document.createElement('button'),line=document.createElement('i'),key=document.createElement('i');
  wrap.className='pin'+(id.startsWith('M')?' meter':'');btn.className='pin-button';btn.type='button';btn.dataset.asset=id;btn.textContent=D.assets[id];btn.setAttribute('aria-label',D.assets[id]+' '+id+'，查看历史数据');
  key.className='pin-key';line.className='pin-lead';key.setAttribute('aria-hidden','true');line.setAttribute('aria-hidden','true');
  for(const [k,v] of Object.entries({x:x+'%',y:y+'%',dx:dx+'px',dy:dy+'px',tx,ty,lift:Math.hypot(dx,dy)+'px',tilt:Math.atan2(dx,-dy)+'rad'}))wrap.style.setProperty('--'+k,v);
  wrap.append(line,key,btn);$('pins').append(wrap);pins.set(id,btn);wrap.addEventListener('click',()=>pick(id));
 }
 const shapes=[...document.querySelectorAll('.pick-shape')];
 for(const shape of shapes){
  const id=shape.dataset.pick;
  shape.addEventListener('click',()=>pick(id));
  const tip=document.createElementNS('http://www.w3.org/2000/svg','title');tip.textContent=D.assets[id]+' · 点击查看';shape.prepend(tip);
 }
 const val=(n,unit)=>n!=null?n+' '+unit:'—';
 function pick(id){
  q.asset=id;render();$('announce').textContent=D.places[q.area]+'，已选'+D.assets[id]+'，'+$('metric-label').textContent+'，'+$('value').textContent+' '+$('unit').textContent;
  if(matchMedia('(max-width:800px)').matches){$('detail').scrollIntoView({block:'start'});$('back-map').focus({preventScroll:true})}
 }
 function render(){
  const s=D.getSeries(q.area,q.date,q.asset,q.range),pv=s.kind==='pv',col=pv?'#85d8bf':'#e6b77e';
  $('sceneSurface').style.setProperty('--accent',col);$('asset-id').textContent=s.assetId;$('asset-name').textContent=s.name;
  $('asset-type').textContent=pv?'光伏站':'电表';$('asset-icon').setAttribute('href',pv?'#i-solar':'#i-meter');
  $('metric-label').textContent=pv?'末次采样功率':'已覆盖时段用电量';
  $('unit').textContent=s.unit;$('value').textContent=(pv?s.last?.v:s.sum)??'—';
  $('stamp').textContent=s.hasData?(pv?s.date+' · '+D.hour(s.last.h)+' 采样':s.date+' · '+D.hour(s.start)+'–'+D.hour(s.end)):q.date+' · 无有效记录';
  $('stat-a-name').textContent=pv?'时段峰值':'用电最多的小时';
  $('stat-a').textContent=s.peak?(pv?D.hour(s.peak.h):D.hour(s.peak.h)+'–'+D.hour(s.peak.h+1))+'  /  '+val(s.peak.v,s.unit):'—';
  $('stat-b-name').textContent=pv?'有效采样':'有效小时';
  $('stat-b').textContent=pv?s.count+' 个点':s.count+' / '+s.total+' 小时';
  $('chart-title').textContent=pv?'功率曲线':'逐小时用电';
  $('axis-unit').textContent=s.unit;
  $('help').textContent=pv?'功率为整点历史采样，单位 kW；不将功率点相加当作电量。两服务区使用同一套示意布局，非实测底图。日期和时间均为北京时间。':'每根柱代表一小时用电量，单位 kWh。仅汇总当前这块表已有的记录；总表与分表不相加。缺数留空，真实的零值在基线标记。时间为北京时间。';
  $('no-samples').hidden=s.hasData;
  for(const [id,b] of pins)b.setAttribute('aria-pressed',String(id===s.assetId));
  for(const shape of shapes)shape.classList.toggle('selected',shape.dataset.pick===s.assetId);
  const hh=q.focus===null?(s.last?.h??s.start):Math.max(s.start,Math.min(s.end-1,q.focus));q.focus=hh;
  function readLabel(h){$('to-history').textContent=s.hasData?'查看 '+D.hour(h)+(pv?'':'–'+D.hour(h+1))+' 明细':'历史查询';}
  readLabel(hh);
  D.renderChart($('plot'),s,{color:col,focusHour:hh,onRead:r=>{q.focus=r.h;readLabel(r.h)}});
 }
 $('area').addEventListener('change',e=>{q.area=e.target.value;render()});
 $('range').addEventListener('change',e=>{q.range=e.target.value;render()});
 $('date').addEventListener('change',e=>{if(!e.target.value){e.target.value=q.date;return}q.date=e.target.value;render()});
 $('example').onclick=()=>{$('date').value=q.date='2026-11-16';render();$('date').focus()};
 $('back-map').onclick=()=>{document.querySelector('.map').scrollIntoView({block:'start'});pins.get(q.asset).focus({preventScroll:true})};
 function help(on){$('help').hidden=!on;$('help-toggle').setAttribute('aria-expanded',String(on))}
 $('help-toggle').onclick=()=>help($('help').hidden);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('help').hidden){help(false);$('help-toggle').focus()}});
 document.addEventListener('click',e=>{if(!e.target.closest('.help-wrap')&&!$('help').hidden)help(false)});
 const fs=$('fullscreen');
 const menu=$('more-views');
 function enter(view){menu.open=false;window.routeEnergy?.(view,{...q})}
 $('to-history').onclick=()=>enter('history');$('to-analysis').onclick=()=>enter('analysis');$('to-login').onclick=()=>enter('login');
 document.addEventListener('click',e=>{if(menu.open&&!menu.contains(e.target))menu.open=false});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu.open){menu.open=false;menu.querySelector('summary').focus()}});
 window.showEnergyScene=(state,from)=>{if(state){q.area=state.area;q.date=state.date;q.range=state.window;q.asset=state[state.kind];q.focus=state.focus;}
  $('date').value=q.date;$('area').value=q.area;$('range').value=q.range;render();
  if(from){(from==='history'?$('to-history'):pins.get(q.asset)).focus({preventScroll:true})}};
 if(!document.fullscreenEnabled){fs.hidden=true}else{
  fs.onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch(_){$('announce').textContent='当前窗口未进入全屏。'}};
  document.addEventListener('fullscreenchange',()=>{const yes=!!document.fullscreenElement;fs.setAttribute('aria-label',yes?'退出全屏':'全屏');fs.title=yes?'退出全屏':'全屏';$('full-glyph').setAttribute('href',yes?'#i-exit':'#i-full')});
 }
 render();
})();
