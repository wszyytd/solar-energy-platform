import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { readdir, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// HTTP delivery only. This does not launch or emulate a browser.
const cwd=fileURLToPath(new URL('../',import.meta.url))
const port=4176
const results=[]
const child=spawn(process.execPath,['serve-demo.mjs'],{cwd,env:{...process.env,PORT:String(port)},windowsHide:true,stdio:['ignore','pipe','pipe']})
const get=(path,method='GET')=>new Promise((resolve,reject)=>{
  const req=request({hostname:'127.0.0.1',port,path,method},res=>{
    const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}))
  });req.setTimeout(5000,()=>req.destroy(new Error('HTTP check timeout')));req.on('error',reject);req.end()
})
try{
  await new Promise((resolve,reject)=>{
    let stdout='',stderr=''
    const timer=setTimeout(()=>reject(new Error('Static server startup timeout')),10000)
    child.stdout.on('data',data=>{stdout+=data;if(stdout.includes('Solar Energy local demo:')){clearTimeout(timer);resolve()}})
    child.stderr.on('data',data=>{stderr+=data})
    child.once('error',e=>{clearTimeout(timer);reject(e)})
    child.once('exit',code=>{clearTimeout(timer);reject(new Error(`Static server exited ${code}: ${stderr}`))})
  })
  const index=await get('/')
  assert.equal(index.status,200);assert.match(index.headers['content-type'],/^text\/html/)
  assert.ok(index.body.toString().includes('id="app"'))
  results.push({case:'Built index is served',result:'PASS'})
  const assets=(await readdir(new URL('../dist/assets/',import.meta.url))).filter(name=>/\.(js|css)$/.test(name))
  assert.ok(assets.length>0)
  for(const name of assets){
    const response=await get(`/assets/${encodeURIComponent(name)}`)
    assert.equal(response.status,200,name)
    assert.match(response.headers['content-type'],name.endsWith('.js')?/^text\/javascript/:/^text\/css/)
    assert.equal(response.headers['x-content-type-options'],'nosniff')
    assert.ok(response.body.length>0,name)
  }
  results.push({case:'All built script and style assets',result:'PASS',count:assets.length})
  const head=await get('/','HEAD');assert.equal(head.status,200);assert.equal(head.body.length,0)
  results.push({case:'HEAD returns headers without body',result:'PASS'})
  assert.equal((await get('/','POST')).status,405)
  assert.equal((await get('/missing-file.js')).status,404)
  assert.equal((await get('/%2e%2e%2fpackage.json')).status,403)
  results.push({case:'Method, missing file and directory traversal checks',result:'PASS'})
  const result={scope:'Local HTTP delivery only; NOT browser, canvas or visual QA',checkedAt:new Date().toISOString(),cases:results}
  await mkdir(new URL('../artifacts-v2/',import.meta.url),{recursive:true})
  await writeFile(new URL('../artifacts-v2/http-check.json',import.meta.url),JSON.stringify(result,null,2))
  console.log(JSON.stringify(result,null,2))
}finally{
  if(child.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM')})
}
