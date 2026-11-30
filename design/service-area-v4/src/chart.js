/* Local design-review fixture, derived from service-area-v3/src/energy.js.
 * Hour labels in this module are Asia/Shanghai local wall time, not UTC.
 */
(() => {
  'use strict';
  const assets = Object.freeze({'PV-01':'屋顶光伏','PV-02':'车棚光伏','M-01':'综合楼总表','M-02':'充电区分表'});
  const places = Object.freeze({yl:'云岭服务区',qx:'清溪服务区'});
  const windows = {day:[6,18],half:[12,18],all:[0,24]};
  const fixture = {
    'PV-01':[4.2,12.7,28.1,46.4,63.5,80.2,96.8,91.2,78.5,58.1,32.4,14.8],
    'PV-02':[1.2,4.8,13,21.6,31.2,39.1,46.3,45,41.2,30.8,18,7.6],
    'M-01':[18,24,30,null,null,43,47,44,38,41,32,27],
    'M-02':[0,5,6,8,9,11,13,16,14,11,8,4]
  };
  const dayFactors = {'2026-11-15':.86,'2026-11-16':1};
  const round = n => Math.round(n*10)/10;
  const hour = n => String(n).padStart(2,'0')+':00';
  const bounds = h => hour(h)+'–'+hour(h+1);
  const readLabel = (r,s) => (s.kind==='pv'?hour(r.h):bounds(r.h))+' · '+
    (r.v===null ? (s.kind==='pv'?'无采样':'缺失') : r.v+' '+s.unit);

  function getSeries(area,date,assetId,range='day'){
    if (!Object.hasOwn(assets,assetId)||!Object.hasOwn(places,area)||!Object.hasOwn(windows,range))
      throw new RangeError('未知的服务区、资产或时段');
    const [start,end]=windows[range],kind=assetId.startsWith('PV')?'pv':'meter',unit=kind==='pv'?'kW':'kWh';
    const scale=Object.hasOwn(dayFactors,date)?dayFactors[date]*(area==='yl'?1:.78):null;
    const rows=Array.from({length:end-start},(_,i)=>{
      const h=start+i,v=fixture[assetId][h-6];
      return {h,v:scale===null||v==null?null:round(v*scale)};
    });
    const valid=rows.filter(r=>r.v!==null),gaps=[];
    for (const r of rows) if(r.v===null){
      const prev=gaps[gaps.length-1]; if(prev&&prev.end===r.h)prev.end+=1;
      else gaps.push({start:r.h,end:r.h+1});
    }
    const peak=valid.reduce((p,r)=>!p||r.v>p.v?r:p,null);
    return {area,place:places[area],date,assetId,name:assets[assetId],range,start,end,kind,unit,rows,
      count:valid.length,total:rows.length,hasData:valid.length>0,gaps,peak,last:valid.at(-1)||null,
      sum:kind==='meter'&&valid.length?round(valid.reduce((a,r)=>a+r.v,0)):null};
  }

  const ns='http://www.w3.org/2000/svg', instances=new WeakMap();
  function svgNode(tag,attrs={},content){
    const n=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs)) if(v!=null)n.setAttribute(k,v);
    if(content!=null)n.textContent=content;
    return n;
  }
  const niceTop=v=>{
    if(v<=0)return 1;
    const factor=10**Math.floor(Math.log10(v));
    return ([1,1.5,2,2.5,3,4,5,6,8,10].find(t=>t*factor>=v)||10)*factor;
  };

  function renderChart(host,s,opts={}){
    if(!host) return;
    instances.get(host)?.destroy();
    const pv=s.kind==='pv', color=opts.color||(pv?'#85d8bf':'#e6b77e');
    const holder=document.createElement('div');
    const definiteHeight=host.clientHeight>70;
    holder.style.cssText='position:relative;width:100%;min-width:0;height:'+(definiteHeight?'100%':'clamp(165px,22vh,225px)')+';font-family:inherit;';
    const svg=svgNode('svg',{'data-scene-chart':'',role:s.hasData?'slider':'img',tabindex:s.hasData?'0':null,
      'aria-label':s.name+' · '+s.date+' · '+(pv?'采样功率':'小时用电')+(s.hasData?'，方向键逐时查看':'，所选日期无历史记录'),
      'aria-orientation':s.hasData?'horizontal':null,'aria-valuemin':s.hasData?s.start:null,'aria-valuemax':s.hasData?s.end-1:null});
    svg.style.cssText='display:block;width:100%;height:100%;overflow:visible;outline-offset:2px;touch-action:pan-y;color:inherit;';
    holder.append(svg);
    const tip=document.createElement('div');
    tip.setAttribute('data-chart-tooltip','');tip.setAttribute('aria-hidden','true');
    tip.style.cssText='display:none;position:absolute;z-index:2;pointer-events:none;white-space:nowrap;line-height:1.4;font-size:12px;letter-spacing:.01em;border-radius:4px;padding:5px 8px;background:#233838;color:#edf8f2;border:1px solid #496361;font-variant-numeric:tabular-nums;';
    holder.append(tip);host.replaceChildren(holder);
    let marker, readLine, dot, geom,bars=[];
    let index=Math.max(0,Math.min(s.rows.length-1,opts.focusHour==null?0:opts.focusHour-s.start));
    let showing=false,pinned=false, lastNotify=-1;
    const aria=()=>{if(s.hasData){svg.setAttribute('aria-valuenow',String(s.rows[index].h));svg.setAttribute('aria-valuetext',readLabel(s.rows[index],s));}};
    function draw(){
      const {width:w,height:h}=svg.getBoundingClientRect(); if(w<44||h<50)return;
      svg.setAttribute('viewBox','0 0 '+w+' '+h);
      svg.replaceChildren();bars=[];
      const ft=w>=425?15:w>=340?13:12,top=15,bottom=h-ft-16,left=ft*2.25+3,right=w-10;
      const x=h0=>left+(h0-s.start)/(s.end-s.start)*(right-left),dx=x(s.start+1)-left;
      const max=niceTop(s.peak?.v??1), y=v=>bottom-v/max*(bottom-top);
      geom={w,h,top,bottom,left,right,x,y,dx};
      const put=(tag,attrs,text)=>svg.appendChild(svgNode(tag,attrs,text));
      const text=(xx,yy,val,align='start',other={})=>put('text',{x:xx,y:yy,'text-anchor':align,
        fill:'#b1c1bb','font-size':ft,'font-family':'Segoe UI, Microsoft YaHei, sans-serif',...other},val);
      if(!s.hasData){
        text(w/2,h/2,'所选时段暂无记录','middle',{'data-chart-empty':'',fill:'#b6c6c1','font-size':14});
        return;
      }
      for(const value of [max,max/2,0]){
        const yy=y(value);
        put('path',{d:'M'+left+' '+yy+' H'+right,stroke:value===0?'#3b4e4f':'#304143',
          'stroke-width':1,'stroke-dasharray':value===0?null:'2 5',fill:'none'});
        text(left-7,yy+3.5,String(Math.round(value*100)/100),'end');
      }
      const divisions=Math.min(w>=340?4:2,s.end-s.start);
      const ticks=[...new Set(Array.from({length:divisions+1},(_,i)=>Math.round(s.start+i/divisions*(s.end-s.start))))];
      for(const t of ticks) text(x(t),h-7,hour(t),t===s.start?'start':t===s.end?'end':'middle');
      if(pv){
        let segment=[];
        const flush=()=>{
          if(!segment.length)return;
          const coords=segment.map(r=>[x(r.h),y(r.v)]);
          const path=coords.map(([xx,yy],i)=>(i?'L':'M')+xx+' '+yy).join(' ');
          // Straight joins avoid suggesting measured peaks between hourly samples.
          if(segment.length>1)put('path',{d:path+' L'+coords.at(-1)[0]+' '+bottom+' L'+coords[0][0]+' '+bottom+' Z',fill:color,'fill-opacity':.038});
          if(segment.length===1) put('circle',{cx:coords[0][0],cy:coords[0][1],r:2.7,fill:color});
          else put('path',{d:path,stroke:color,fill:'none','stroke-width':2.5,'stroke-linejoin':'round','stroke-linecap':'round'});
          segment=[];
        };
        for(const r of s.rows){if(r.v===null)flush();else segment.push(r)}flush();
      } else {
        const bar=Math.max(2,Math.min(dx*.63,34));
        for(const r of s.rows){
          const mid=x(r.h)+dx/2;
          if(r.v===null)continue;
          if(r.v===0){bars.push([r.h,put('line',{x1:mid-bar/2,x2:mid+bar/2,y1:bottom-1,y2:bottom-1,stroke:color,'stroke-width':2,'data-zero-hour':r.h})]);continue}
          bars.push([r.h,put('rect',{x:mid-bar/2,y:y(r.v),width:bar,height:bottom-y(r.v),rx:1.5,fill:color,'fill-opacity':.92})]);
        }
        for(const gap of s.gaps){
          const x1=x(gap.start)+2,x2=x(gap.end)-2;
          // A suspended dashed line labels unavailable intervals, not zero-valued bars.
          put('path',{d:'M'+x1+' '+(bottom-10)+' H'+x2,stroke:'#9d9e96','stroke-width':1.2,'stroke-dasharray':'2 4',fill:'none','data-missing-start':gap.start});
          if(x2-x1>28)text((x1+x2)/2,bottom-17,'缺失','middle',{'font-size':Math.max(11,ft-1),fill:'#d4ccba'});
        }
      }
      marker=put('g',{'aria-hidden':'true',visibility:'hidden'});
      readLine=svgNode('line',{stroke:'#d7e2dd','stroke-width':1,'stroke-opacity':.65,'stroke-dasharray':'3 3'});
      dot=svgNode('circle',{r:4,fill:color,stroke:'#142023','stroke-width':2});
      marker.append(readLine,dot);aria();if(showing)display(index,false);
    }
    function display(i,notify=true){
      if(!s.hasData||!geom||!marker)return;
      index=Math.max(0,Math.min(s.rows.length-1,Math.round(i)));showing=true;
      const r=s.rows[index],g=geom,xx=g.x(r.h)+(pv?0:g.dx/2),yy=r.v==null?g.bottom-10:g.y(r.v);
      for(const [h,n] of bars)n.setAttribute('opacity',h===r.h?'1':'.62');
      marker.setAttribute('visibility','visible');
      for(const [key,val] of Object.entries({x1:xx,x2:xx,y1:g.top,y2:g.bottom}))readLine.setAttribute(key,val);
      for(const [key,val] of Object.entries({cx:xx,cy:yy,visibility:r.v===null?'hidden':'visible'}))dot.setAttribute(key,val);
      tip.style.display='block';tip.textContent=readLabel(r,s);
      const tw=tip.offsetWidth,th=tip.offsetHeight;
      tip.style.left=Math.max(0,Math.min(g.w-tw,xx-tw/2))+'px';
      tip.style.top=(yy-th-10>=0?yy-th-10:Math.min(g.h-th,yy+9))+'px';aria();
      if(notify&&lastNotify!==index){lastNotify=index;opts.onRead?.(r,s)}
    }
    function hide(){showing=false;lastNotify=-1;tip.style.display='none';marker?.setAttribute('visibility','hidden');for(const [,n] of bars)n.removeAttribute('opacity')}
    const fromPointer=(e)=>{
      if(!geom)return index;
      let xx=(e.clientX-svg.getBoundingClientRect().left-geom.left)/geom.dx;
      return pv?Math.round(xx):Math.floor(xx);
    };
    svg.addEventListener('pointermove',e=>{if(!pinned&&e.pointerType!=='touch')display(fromPointer(e))});
    svg.addEventListener('pointerleave',()=>{if(!pinned&&document.activeElement!==svg)hide()});
    svg.addEventListener('click',e=>{if(!s.hasData)return;const i=Math.max(0,Math.min(s.rows.length-1,fromPointer(e)));pinned=!(pinned&&i===index);if(pinned)display(i);else hide()});
    svg.addEventListener('focus',()=>display(index));svg.addEventListener('blur',()=>{pinned=false;hide()});
    svg.addEventListener('keydown',e=>{
      if(!s.hasData)return;
      const map={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:s.rows.length-1};
      if(e.key==='Escape'){pinned=false;hide();e.preventDefault()}
      else if(Object.hasOwn(map,e.key)){pinned=true;display(map[e.key]);e.preventDefault()}
    });
    const ro=typeof ResizeObserver==='function'?new ResizeObserver(draw):null;
    ro?.observe(svg);if(!ro)window.addEventListener('resize',draw);draw();aria();
    const controller={destroy(){ro?.disconnect();if(!ro)window.removeEventListener('resize',draw);holder.remove();if(instances.get(host)===controller)instances.delete(host)}};
    instances.set(host,controller);return controller;
  }
  window.SceneData=Object.freeze({getSeries,renderChart,assets,places,hour,readLabel});
})();
