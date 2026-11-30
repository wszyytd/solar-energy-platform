// node build.cjs: create a portable, standalone review file, without npm or network.
const fs=require('node:fs'),path=require('node:path');
const src=n=>fs.readFileSync(path.join(__dirname,'src',n),'utf8').replace(/\r\n/g,'\n');
const isolated=(id,css)=>'@scope ('+id+') {\n'+css.replaceAll(':root',':scope').replace(/(^|})\s*html,\s*body\s*\{/g,'$1\n:scope{').replace(/(^|})\s*body\s*\{/g,'$1\n:scope{')+'\n}\n';
const styles='html,body{margin:0;min-height:100%;background:#12191b;color:#edf1ed;color-scheme:dark} [hidden]{display:none!important}\n'+isolated('#sceneSurface',src('board.css'))+isolated('#app',src('workbench.css'));
const files={'/*SCREEN_CSS*/':styles,'/*MAP_JSON*/':JSON.stringify(src('scene.svg').trimEnd().split('\n'),null,1).replace(/</g,'\\u003c'),'/*CHART_JS*/':src('chart.js'),'/*SCREEN_JS*/':src('board.js'),'/*WORKBENCH_JS*/':src('workbench.js')};
let html=src('screen.template.html');for(const [key,value] of Object.entries(files)){if(!html.includes(key))throw Error('Missing '+key);html=html.replace(key,()=>value);}
fs.writeFileSync(path.join(__dirname,'modao-preview.html'),html);
