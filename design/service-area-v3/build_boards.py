"""Build editable SVG review boards using Python 3 standard library only."""
from pathlib import Path
from html import escape
import math, random
out=Path(__file__).resolve().parent
BG='#09171d'; PANEL='#10242b'; RULE='#2a4046'; INK='#ecf2ed'; MID='#b1c6c4'; DIM='#8da6a6'; GREEN='#a7ee9b'; AQUA='#58c5c0'; GOLD='#f1b565'
F='Microsoft YaHei,Segoe UI,sans-serif'; NUM='Bahnschrift,Arial,Microsoft YaHei,sans-serif'
def n(x): return f'{x:.2f}' if isinstance(x,float) else str(x)
def R(x,y,w,h,c=PANEL,r=0,stroke='none'):return f'<rect x="{n(x)}" y="{n(y)}" width="{n(w)}" height="{n(h)}" rx="{r}" fill="{c}" stroke="{stroke}"/>'
def T(x,y,s,size=16,col=INK,b=400,anchor='start',font=F,space=0):return f'<text x="{n(x)}" y="{n(y)}" fill="{col}" font-family="{font}" font-size="{size}" font-weight="{b}" text-anchor="{anchor}" letter-spacing="{space}">{escape(str(s))}</text>'
def E(x,y,s,size=13,col=DIM,b=500):return T(x,y,s,size,col,b,font=NUM,space=1.3)
def L(x,y,a,b,col=RULE,sw=1,dash=''):return f'<line x1="{n(x)}" y1="{n(y)}" x2="{n(a)}" y2="{n(b)}" stroke="{col}" stroke-width="{sw}" stroke-dasharray="{dash or "none"}"/>'
def C(x,y,r,c,stroke='none'):return f'<circle cx="{n(x)}" cy="{n(y)}" r="{r}" fill="{c}" stroke="{stroke}"/>'
def P(pts,col,stroke='none',sw=1):return '<polygon points="'+' '.join(n(x)+','+n(y) for x,y in pts)+f'" fill="{col}" stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round"/>'
def G(s,x=0,y=0,k=1):return f'<g transform="translate({n(x)} {n(y)}) scale({n(k)})">{s}</g>'
def txtbtn(x,y,w,label,sel=False):return R(x,y,w,34,GREEN if sel else '#173038',6,'none' if sel else RULE)+T(x+w/2,y+23,label,15,BG if sel else MID,600 if sel else 400,'middle')
def logo(x,y):return G(R(0,0,38,38,GREEN,9)+P([(6,27),(12,12),(19,12),(13,27)],BG)+P([(18,27),(23,12),(31,12),(25,27)],BG)+L(9,21,27,21,GREEN,2),x,y)
def shell(w=1920,h=1080):return R(0,0,w,h,BG)
def nav(w=1920,active='数据大屏'):
    s=R(0,0,w,63,'#0b1d23')+L(0,63,w,63)+logo(35,12)+T(85,40,'路能观测站',23,INK,700)+E(237,39,'WAYFIELD  /  ENERGY',13,AQUA)
    for i,z in enumerate(['数据大屏','业务管理']):
        x=w/2-105+i*126;s+=T(x,39,z,17,GREEN if active==z else DIM,600)+ (R(x,60,66,3,GREEN,1) if active==z else '')
    return s+E(w-228,39,'HISTORICAL',12,MID)+C(w-248,34,4,GOLD)+T(w-102,40,'模拟数据',16,GOLD)
def top(x,y,index,name,unit='',width=330):
    return E(x,y,index,13,GREEN)+T(x,y+34,name,25,INK,650)+(T(x+width,y+34,unit,14,DIM,400,'end') if unit else '')
pv=[4.2,12.7,28.1,46.4,63.5,80.2,96.8,91.2,78.5,58.1,32.4,14.8]
meter=[18,24,30,None,None,43,47,44,38,41,32,27]
load=sum(v or 0 for v in meter);coverage=sum(v is not None for v in meter)/12*100
def plot(x,y,w,h,vals,maxv,col,bar=False,hi=False):
    s='';dx=w/len(vals); xy=[]
    for frac in (0,.5,1):
        yy=y+h-h*frac;s+=L(x+32,yy,x+w,yy,RULE,1,'3 5')+T(x+25,yy+4,int(frac*maxv),12,DIM,400,'end',NUM)
    xx=x+33; ww=w-36; dx=ww/len(vals)
    for i,v in enumerate(vals):
        cx=xx+(i+.5)*dx
        if v is None:s+=R(cx-dx*.32,y,dx*.64,h,'url(#gap)',1);continue
        yy=y+h-h*v/maxv;xy.append((cx,yy))
        if bar:s+=R(cx-dx*.26,yy,dx*.52,y+h-yy,col,2)
    if not bar:
        s+=P([(xy[0][0],y+h),*xy,(xy[-1][0],y+h)],'url(#wash)')
        s+='<polyline points="'+' '.join(n(a)+','+n(b) for a,b in xy)+f'" stroke="{col}" stroke-width="3" fill="none" stroke-linejoin="round"/>'
        if hi:
            q=xy[vals.index(max(vals))];s+=C(*q,5,GREEN,BG)+T(q[0],q[1]-10,'96.8',14,GREEN,600,'middle',NUM)
        s+=C(*xy[-1],4,col,BG)
    for idx in [0,3,6,9,11]:
        s+=T(xx+(idx+.5)*dx,y+h+20,f'{6+idx:02d}h',12,DIM,400,'middle',NUM)
    return s
# Isometric axonometric model: two traffic directions, road furniture, canopies and buildings.
# All positions below are illustrative; they are not surveys or service-area coordinates.
def scene():
    def iso(x,y,z=0):return (408+2.95*x-2.8*y,60+1.38*x+1.45*y-2*z)
    def surf(points,c,st='none',sw=.8):return P([iso(*p) for p in points],c,st,sw)
    def slab(x,y,w,d,z,c):return surf([(x,y,z),(x+w,y,z),(x+w,y+d,z),(x,y+d,z)],c)
    def edge(a,b,c,sw=1):return L(*iso(*a),*iso(*b),c,sw)
    def cube(x,y,w,d,z,h,roof,face,side):
        return surf([(x+w,y,z),(x+w,y+d,z),(x+w,y+d,z+h),(x+w,y,z+h)],side)+surf([(x,y+d,z),(x+w,y+d,z),(x+w,y+d,z+h),(x,y+d,z+h)],face)+slab(x,y,w,d,z+h,roof)
    def tree(x,y,h):
        s=cube(x,y,1,1,0,h*.53,'#627264','#515e47','#414e41')
        for a,k in [(h*.37,1),(h*.62,.73)]:
            r=h*.39*k;points=[(x-r,y,a),(x,y-r,a),(x+r,y,a),(x,y+r,a)]
            top=(x,y,a+h*.65*k);s+=surf([points[0],points[3],top],'#547d67')+surf([points[3],points[2],top],'#487260')+surf([points[2],points[1],top],'#3c5c53')
        return s
    def solar(x,y,w,d,z):
        s=slab(x,y,w,d,z,'#246674')+surf([(x,y,z),(x+w,y,z),(x+w,y+d,z),(x,y+d,z)],'none','#90cfc3')
        for i in range(1,round(w/3)):s+=edge((x+i*w/round(w/3),y,z),(x+i*w/round(w/3),y+d,z),'#76afa9',.65)
        for i in range(1,round(d/2.7)):s+=edge((x,y+i*d/round(d/2.7),z),(x+w,y+i*d/round(d/2.7),z),'#81b5ab',.65)
        return s
    s=cube(-61,-34,125,91,-4,4,'#476254','#30483f','#263e38')
    s+=slab(-60,-32,123,10,.1,'#54745d')+slab(-61,13,125,13,.1,'#596c61')
    for y in (28,40):
        s+=slab(-61,y,125,11,.2,'#364950')
        for yy in [y+.6,y+10.4]:s+=edge((-61,yy,.3),(64,yy,.3),'#a7b3a3',.95)
        for j in range(-59,62,7):s+=slab(j,y+5.3,3.2,.35,.3,'#d3caa7')
    s+=cube(-61,39.3,125,.65,.2,.8,'#98a593','#6a7a6d','#3d534f')+slab(-54,-21,115,33,.25,'#778579')+slab(-56,11,117,10,.4,'#63766f')
    for j in range(-46,58,5):
        s+=edge((j,12,.5),(j,17,.5),'#c4c5a5',1)
    # rear tree belt
    for j in range(-56,64,7):s+=tree(j,-29,8+((j+63)%7))
    # offices and administrative annex
    s+=cube(-42,-16,32,21,.3,10,'#c5c7ab','#9eaa95','#7a9383')+cube(-43,-17,34,23,10.3,1.2,'#e5ddbf','#c6cab1','#a1b59f')
    s+=solar(-41,-15,30,19,11.6)
    for xx in range(-41,-11,4):s+=surf([(xx,5.1,3),(xx+2.4,5.1,3),(xx+2.4,5.1,8.3),(xx,5.1,8.3)],'#384e4a')
    s+=cube(-9,-10,12,15,.3,6,'#e2d6b8','#b7af94','#95a491')+cube(-10,-11,14,17,6.3,.9,'#c1c9ab','#abbaa2','#87a18e')
    # canopy structural piers, vehicles, panel roofs
    for a in [15,37]:
        for xx in [a+2,a+11]:
            for yy in [-10,3]:s+=cube(xx,yy,1.1,1.1,0,7,'#a3b8a8','#94a899','#6a857a')
        s+=cube(a,-12,16,18,7,.8,'#a2c6b8','#afc4ad','#75988c')+solar(a+.3,-11.7,15.4,17.4,7.9)
    def car(x,y,color):
        return cube(x,y,4.2,1.9,.4,1.3,color,color,'#395353')+cube(x+.9,y+.18,2.2,1.5,1.7,.6,'#74928d','#536965','#344c4b')
    for j in range(-40,52,10):s+=car(j,14,['#dbd9be','#87aeb0','#d89c65'][(j+40)//10%3])
    for j,y in [(-35,32),(4,35),(49,32),(-8,46),(32,43)]:s+=car(j,y,'#d9d8bd')
    for j in [-48,-28,-8,12,32,52]:s+=tree(j,23,6.2)
    for j in [-54,-36,-18,0,18,36,54]:s+=tree(j,54,6.5)
    return s
DEFS='<defs><linearGradient id="hero" x2=".85" y2="1"><stop stop-color="#19383b"/><stop offset="1" stop-color="#10242a"/></linearGradient><linearGradient id="wash" x2="0" y2="1"><stop stop-color="#9ddf99" stop-opacity=".27"/><stop offset="1" stop-color="#9ddf99" stop-opacity=".025"/></linearGradient><pattern id="gap" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M-2 2L2 -2M0 7L7 0M5 9L9 5" fill="none" stroke="#af925d" stroke-width="1.2"/></pattern><pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".8" fill="#416061"/></pattern></defs>'
def model(x,y,k):
    return G(scene(),x,y,k)
def pin(x,y,a,b,num,label,color):
    return L(x,y,a,b,color,1.5)+C(x,y,4,color,BG)+R(a-8,b-23,125,30,'#10262a',4,'#436159')+T(a,b-3,num,14,color,700,font=NUM)+T(a+25,b-3,label,14,INK,600)
def board():
    s=shell()+nav()+E(38,105,'FIELD ATLAS   /   01',14,GREEN)+T(36,162,'高速服务区光伏与用能',43,INK,700)+T(502,160,'历史观测大屏',23,MID)
    s+=T(38,195,'以服务区为空间单元，对照光伏出力、用电曲线与历史数据完整度。',17,DIM)
    for x,w,label,value in [(1110,278,'服务区  /  AREA','云岭服务区 · 示范'),(1402,246,'数据日期  /  DATE','2026 / 11 / 16')]:
        s+=E(x,116,label,13,DIM)+R(x,128,w,50,'#11282e',7,RULE)+T(x+18,160,value,20,INK,550)+T(x+w-28,159,'⌄',18,AQUA)
    s+=txtbtn(1665,139,103,'业务管理')+txtbtn(1778,139,105,'全屏展示')
    s+=T(1110,201,'数据所属时段  06:00–18:00  /  北京时间',15,MID)
    cards=[('01  /  INVENTORY','目录资产','04','项','选定服务区 · 目录快照',AQUA),('02  /  GENERATION','末次光伏功率','14.8','kW','PV-01  ·  17:00 采样',GREEN),('03  /  DEMAND','已覆盖用电量',str(load),'kWh','M-01 总表  ·  不叠加分表',AQUA),('04  /  COVERAGE','用能时间覆盖',f'{coverage:.1f}','%','10 / 12 小时  ·  缺 2 小时',GOLD)]
    for i,(cap,title,value,unit,note,col) in enumerate(cards):
        x=36+i*465;s+=R(x,222,453,146,PANEL,10,RULE)+E(x+19,248,cap,12,col)+T(x+19,280,title,18,INK,600)+T(x+17,337,value,50,col,600,font=NUM)+T(x+24+len(value)*25,335,unit,18,col)+T(x+19,357,note,14,DIM)
    # Main triptych
    x,y,w,h=36,387,402,408
    s+=R(x,y,w,h,PANEL,10,RULE)+top(57,418,'02.A    /    SOLAR','光伏出力')+txtbtn(57,470,210,'屋顶阵列   ·   PV-01  ⌄')
    s+=T(58,550,'14.8',45,GREEN,600,font=NUM)+T(160,547,'kW',18,GREEN)+T(58,577,'末次采样 17:00   /   峰值在 12:00',15,MID)+plot(55,617,355,110,pv,100,GREEN,hi=True)
    s+=L(55,752,416,752)+T(58,778,'采样点功率 · 点值不累加为电量',15,DIM)
    s+=R(452,387,1000,408,'url(#hero)',10,RULE)+R(453,452,998,293,'url(#dots)')
    s+=top(475,418,'01    /    SITE ATLAS','服务区资产分布')+T(1425,441,'轴测示意  /  非实测坐标',15,MID,400,'end')
    s+=model(546,529,1.04)
    s+=pin(907,523,748,501,'01','屋顶光伏',GREEN)+pin(1128,631,1207,518,'02','车棚光伏',GREEN)+pin(915,566,735,638,'03','综合楼总表',AQUA)+pin(1004,643,1158,674,'04','充电区分表',AQUA)
    s+=L(474,752,1429,752)+C(486,774,5,GREEN)+T(499,779,'光伏站点',15,MID)+C(615,774,5,AQUA)+T(629,779,'计量对象',15,MID)+T(1424,780,'不表示供电拓扑或实时能流',14,DIM,400,'end')
    s+=R(1466,387,418,408,PANEL,10,RULE)+top(1487,418,'02.B    /    LOAD','分时用电')+txtbtn(1487,470,218,'综合楼总表   ·   M-01  ⌄')
    s+=T(1487,550,str(load),45,AQUA,600,font=NUM)+T(1589,547,'kWh',18,AQUA)+T(1487,577,'按小时汇总   /   仅合计已覆盖区间',15,MID)+plot(1483,617,377,110,meter,50,AQUA,True)
    s+=L(1486,752,1861,752)+R(1488,764,14,14,'url(#gap)',1)+T(1514,778,'09:00–11:00 缺失，不计为 0',15,GOLD)
    # aligned trend strip; two units on independent rows.
    s+=R(36,812,1848,205,PANEL,10,RULE)+top(58,842,'03    /    TIME ALIGNMENT','同刻趋势对读')+T(58,908,'同一横轴 · 指标独立刻度',16,MID)+T(58,941,'选中 12:00  /  UTC+8',16,GREEN,600)
    s+=T(58,978,'功率 96.8 kW    用能 47 kWh',16,INK)+L(328,834,328,995)
    bx,by,ww=410,872,1020
    for vals,base,mv,cc,name in [(pv,901,100,GREEN,'kW'),(meter,960,50,AQUA,'kWh')]:
        s+=T(361,base-6,name,14,cc,500,font=NUM)+L(bx,base,bx+ww,base)
        seq=[]
        for i,v in enumerate(vals):
            x1=bx+i*ww/11
            if v is None:
                s+=R(x1-12,base-31,24,31,'url(#gap)');continue
            yy=base-38*v/mv
            if vals is pv:seq.append((x1,yy))
            else:s+=R(x1-7,yy,14,base-yy,cc,2)
        if seq:s+='<polyline points="'+' '.join(n(a)+','+n(b) for a,b in seq)+'" fill="none" stroke="'+cc+'" stroke-width="2.8"/>'
    for i in [0,2,4,6,8,10,11]:s+=T(bx+i*ww/11,986,f'{6+i:02d}:00',13,DIM,400,'middle',NUM)
    hx=bx+6*ww/11;s+=L(hx,858,hx,964,GREEN,1,'4 4')+C(hx,901-38*.968,5,GREEN,BG)
    s+=L(1491,834,1491,995)+T(1521,855,'分析窗口  /  北京时间',16,MID)+txtbtn(1521,874,75,'6 小时')+txtbtn(1604,874,83,'12 小时',True)+txtbtn(1696,874,80,'全天')+T(1521,947,'06:00 至 18:00（不含）',18,INK)+T(1521,983,'进入历史明细   →',18,GREEN,600)
    s+=E(37,1056,'WAYFIELD   /   SERVICE AREA ENERGY OBSERVATORY',12,DIM)+T(1880,1056,'方案 01     /     历史数据 · 固定模拟快照 · 非实时监控',15,DIM,400,'end')
    return s

def login():
    w,h=1440,900;s=shell(w,h)+logo(54,40)+T(104,70,'路能观测站',24,INK,650)+E(258,67,'WAYFIELD',14,AQUA)
    s+=R(50,117,790,720,'url(#hero)',14,RULE)+R(51,118,788,718,'url(#dots)',14)
    s+=E(88,174,'SERVICE AREA FIELD ATLAS     /     NO.01',16,GREEN)+T(84,259,'沿高速，看见能源。',50,INK,700)+T(88,307,'高速服务区光伏与用能观测平台',23,MID)+model(61,504,1.08)
    s+=L(89,767,802,767)+E(88,800,'01    /    SITE MODEL',14,AQUA)+T(800,798,'服务区场景示意 · 非实测坐标',15,MID,400,'end')
    s+=E(917,202,'WORKSPACE ACCESS',14,GREEN)+T(914,265,'登录工作空间',38,INK,650)+T(917,305,'使用现有业务账号，按权限进入对应模块。',18,MID)
    for yy,title,v in [(367,'账号','请输入账号'),(475,'密码','请输入密码')]:
        s+=T(917,yy,title,17,INK)+R(915,yy+17,436,55,'#10282e',6,RULE)+T(933,yy+51,v,17,DIM)
    s+=T(917,591,'验证码（后端启用时显示）',16,MID)+R(915,603,308,47,PANEL,6,RULE)+T(933,633,'请输入验证码',16,DIM)+R(1235,603,118,47,'#233b42',6)+T(1295,633,'示意',17,AQUA,500,'middle')
    s+=R(915,679,436,56,GREEN,7)+T(1132,715,'登录并进入数据大屏   →',19,BG,650,'middle')+T(1132,780,'登录后前往业务管理   →',17,AQUA,550,'middle')
    return s+E(54,870,'WAYFIELD    /    ENERGY OBSERVATORY',13,DIM)+T(1350,870,'设计样稿   /   不收集账号信息',14,DIM,400,'end')
def history():
    w,h=1440,900;s=shell(w,h)+nav(w,'业务管理')+R(0,64,202,836,'#0e2128')+L(202,64,202,900)
    s+=E(25,116,'OPERATIONS',13,AQUA)
    for i,v in enumerate(['资产维护','数据导入','历史查询','导出任务']):
        yy=148+i*61
        if i==2:s+=R(12,yy,176,46,'#213e3c',8)+R(12,yy+10,3,25,GREEN,1)
        s+=T(28,yy+29,'0'+str(i+1),15,GREEN if i==2 else DIM,500,font=NUM)+T(64,yy+29,v,18,INK if i==2 else MID,550)
    s+=T(27,837,'←  返回数据大屏',16,AQUA)+E(239,109,'DATA EXPLORER    /    03',13,GREEN)+T(237,157,'历史查询',36,INK,650)+T(240,187,'核对资产来源、采样时刻与缺失区间。',17,MID)+txtbtn(1243,124,144,'导出当前结果')
    s+=R(238,211,1164,111,PANEL,9,RULE)
    for x,wd,title,v in [(260,205,'服务区','云岭服务区'),(482,190,'计量资产','综合楼总表'),(691,181,'指标','小时用电量'),(890,309,'查询时段 · 北京时间','11 / 16    06:00 — 18:00')]:
        s+=T(x,242,title,14,DIM)+R(x,256,wd,44,'#0e2027',6,RULE)+T(x+12,284,v,17,INK)+T(x+wd-18,284,'⌄',15,AQUA)
    s+=txtbtn(1218,260,156,'查询记录',True)
    s+=R(238,341,1164,235,PANEL,9,RULE)+E(260,373,'INTERVAL ENERGY',13,AQUA)+T(259,412,'综合楼总表 · 小时用电量',24,INK,650)+T(259,462,str(load)+' kWh',35,AQUA,650,font=NUM)+T(260,496,f'覆盖 {coverage:.1f}%   /   10 个有效区间',16,MID)+T(260,536,'09:00–11:00 缺失，不做插值',16,GOLD)+plot(655,392,710,129,meter,50,AQUA,True)
    s+=R(238,596,1164,266,PANEL,9,RULE)+T(260,634,'时段明细',23,INK,650)+T(1377,632,'标准层  /  按小时对齐  /  共 12 个时段',15,DIM,400,'end')+R(239,650,1162,36,'#193138')
    xx=[261,510,720,903,1127]
    for x,lab in zip(xx,['北京时间','资产','区间用电量','质量','来源说明']):s+=T(x,674,lab,15,MID)
    for i,(time,val,q,source) in enumerate([('08:00–09:00','30 kWh','有效','模拟记录 / E-03'),('09:00–10:00','—','缺失','无来源记录'),('10:00–11:00','—','缺失','无来源记录'),('11:00–12:00','43 kWh','有效','模拟记录 / E-04')]):
        yy=710+i*40
        for j,v in enumerate([time,'M-01 总表',val,q,source]):s+=T(xx[j],yy,v,16,GOLD if q=='缺失' and j==3 else MID)
        s+=L(258,yy+12,1380,yy+12)
    return s
def laptop():
    s=shell(1366,768)+nav(1366)+T(25,110,'高速服务区光伏与用能',31,INK,700)+T(363,110,'历史观测大屏',18,MID)+E(26,137,'FIELD ATLAS  /  01',12,GREEN)+T(222,137,'模拟历史 · 北京时间 06:00–18:00',14,DIM)
    for x,w,v in [(757,208,'云岭服务区 · 示范  ⌄'),(977,176,'2026 / 11 / 16  ⌄'),(1166,80,'业务管理'),(1255,85,'全屏展示')]:s+=txtbtn(x,87,w,v)
    for i,(lab,value,note,col) in enumerate([('目录资产','4 项','目录快照',AQUA),('末次光伏功率','14.8 kW','PV-01 · 17:00',GREEN),('已覆盖用电量',str(load)+' kWh','M-01 · 总表',AQUA),('用能时间覆盖',f'{coverage:.1f}%','10 / 12 小时',GOLD)]):
        x=24+332*i;s+=R(x,157,322,92,PANEL,8,RULE)+T(x+15,184,lab,16,MID)+T(x+15,226,value,31,col,600,font=NUM)+T(x+306,225,note,13,DIM,400,'end')
    s+=R(24,265,317,310,PANEL,9,RULE)+top(39,291,'02.A   /   SOLAR','光伏出力')+T(40,355,'PV-01  屋顶阵列   ⌄',16,MID)+plot(37,387,288,104,pv,100,GREEN,hi=True)+T(40,550,'末次 17:00 · 14.8 kW',16,MID)
    s+=R(351,265,662,310,'url(#hero)',9,RULE)+R(353,336,658,199,'url(#dots)')+top(368,291,'01   /   SITE ATLAS','服务区资产分布')+model(385,381,.73)+T(369,552,'屋顶 / 车棚光伏     ·     综合楼总表 / 充电区分表',15,MID)
    s+=R(1023,265,317,310,PANEL,9,RULE)+top(1039,291,'02.B   /   LOAD','分时用电')+T(1040,355,'M-01  综合楼总表   ⌄',16,MID)+plot(1036,387,288,104,meter,50,AQUA,True)+T(1040,550,'09:00–11:00 缺失，不补零',16,GOLD)
    s+=R(24,589,1316,145,PANEL,9,RULE)+T(39,628,'同刻趋势对读',22,INK,650)+T(39,664,'焦点 12:00   /   12 小时',15,MID)+T(39,699,'96.8 kW   ·   47 kWh',18,GREEN)
    s+=T(302,622,'功率 / kW',14,GREEN)+plot(298,638,409,59,pv,100,GREEN)+T(738,622,'用电 / kWh',14,AQUA)+plot(733,638,408,59,meter,50,AQUA,True)+txtbtn(1170,644,145,'历史明细  →')
    return s+T(1338,756,'模拟数据  /  历史导入  /  场景位置示意',12,DIM,400,'end')
def save(name,w,h,s):
    (out/(name+'.svg')).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><title>{name} · 模拟数据 · 设计稿</title>{DEFS}{s}</svg>',encoding='utf8')
if __name__=='__main__':
    save('01-screen',1920,1080,board());save('02-login',1440,900,login());save('03-history',1440,900,history());save('04-laptop',1366,768,laptop())
    assert len(pv)==len(meter)==12 and load==344 and round(coverage,1)==83.3 and pv[-1]==14.8
