// node build.cjs: create a portable, standalone offline review file without npm or network.
const fs = require('node:fs');
const path = require('node:path');

const src = (name) => fs.readFileSync(path.join(__dirname, 'src', name), 'utf8').replace(/\r\n/g, '\n');

const files = {
  '/*SCREEN_CSS*/': ['board.css','field-refine.css','analysis-refine.css'].map(src).join('\n'),
  '/*MAP_JSON*/': JSON.stringify(src('scene.svg').trimEnd().split('\n'), null, 1).replace(/</g, '\\u003c'),
  '/*CHART_JS*/': src('chart.js'),
  '/*SCREEN_JS*/': src('board.js'),
  '/*WORKBENCH_JS*/': src('workbench.js')
};

let html = src('screen.template.html');
for (const [key, value] of Object.entries(files)) {
  if (!html.includes(key)) throw new Error('Missing placeholder: ' + key);
  html = html.replace(key, () => value);
}

const outPath = path.join(__dirname, 'modao-preview.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Built standalone ${path.basename(outPath)} (${Math.round(Buffer.byteLength(html) / 1024)} KB)`);
