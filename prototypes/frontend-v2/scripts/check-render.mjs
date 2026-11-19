import { createServer } from 'vite'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'

// Structural rendering only. No browser is launched and no canvas, layout or
// user interactions are verified by this check.
const server=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom',logLevel:'error'})
const cases=[
  {name:'PV default data and rule evidence',query:{},contains:['能源驾驶舱','91.6','合成对照','08:00','15:00','时刻透镜','覆盖率未定义']},
  {name:'Energy gaps retain interval units',query:{assetId:'meter-1'},contains:['综合楼总用能表','kWh','87.5','09:00','缺少']},
  {name:'Empty asset is not zero data',query:{assetId:'pv-2'},contains:['这个范围还没有样本','没有采样记录','不把没有数据画成零']},
  {name:'Unknown date shows empty without fabricated records',query:{date:'2026-11-18'},contains:['这个范围还没有样本']},
  {name:'Unknown asset produces recoverable error',query:{assetId:'unknown'},contains:['请检查分析条件','恢复光伏样例']},
  {name:'Invalid calendar date produces recoverable error',query:{date:'2026-02-30'},contains:['日期不存在','请检查分析条件']},
]
const results=[]
try{
  const {renderCockpit}=await server.ssrLoadModule('/scripts/render-check-entry.js')
  for(const item of cases){
    const html=await renderCockpit(item.query)
    for(const content of item.contains)assert.ok(html.includes(content),`${item.name}: missing ${content}`)
    assert.ok(!html.includes('NaN'),'No NaN text in rendered output')
    results.push({case:item.name,result:'PASS',renderedBytes:Buffer.byteLength(html)})
    console.log('PASS',item.name)
  }
  await mkdir('artifacts-v2',{recursive:true})
  await writeFile('artifacts-v2/structural-render-check.json',JSON.stringify({scope:'Vue SSR structural rendering; NOT a browser or visual test',cases:results},null,2))
}finally{await server.close()}
