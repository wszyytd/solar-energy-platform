import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile, stat } from 'node:fs/promises'
import { spawn } from 'node:child_process'

const root = fileURLToPath(new URL('./dist/', import.meta.url))
const port = Number(process.env.PORT || 4173)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT must be an integer from 1024 to 65535')
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.json':'application/json; charset=utf-8', '.jpg':'image/jpeg', '.png':'image/png', '.ico':'image/x-icon' }
const server = http.createServer(async (req,res) => {
  try {
    if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405,{'Allow':'GET, HEAD'}); res.end(); return }
    const pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname)
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
    if (!file.startsWith(root)) { res.writeHead(403); res.end('Forbidden'); return }
    if (!(await stat(file)).isFile()) { res.writeHead(404); res.end('Not found'); return }
    const data = await readFile(file)
    res.writeHead(200, {'Content-Type':mime[path.extname(file)] || 'application/octet-stream','Content-Length':data.length,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'})
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch { res.writeHead(404); res.end('Not found') }
})
server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `Port ${port} is in use. Close the previous demo or set PORT=4174.` : error.message); process.exitCode=1 })
server.listen(port,'127.0.0.1', () => {
  const url=`http://127.0.0.1:${port}/`
  console.log(`Solar Energy local demo: ${url}\nAll data is synthetic. Press Ctrl+C to stop.`)
  if(process.argv.includes('--open')) {
    const [cmd,args] = process.platform === 'win32' ? ['rundll32.exe',['url.dll,FileProtocolHandler',url]] : process.platform === 'darwin' ? ['open',[url]] : ['xdg-open',[url]]
    const child=spawn(cmd,args,{stdio:'ignore',windowsHide:true}); child.on('error',()=>console.log(`Open ${url} in your browser.`)); child.unref()
  }
})
process.on('SIGINT',()=>server.close(()=>process.exit(0)))
process.on('SIGTERM',()=>server.close(()=>process.exit(0)))
