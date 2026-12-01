import {readFileSync as read,writeFileSync as write} from 'node:fs';
const file=n=>new URL(n,import.meta.url), get=n=>read(file(n),'utf8');
let js=get('src/energy.js').replaceAll('src/atlas.svg','data:image/svg+xml;base64,'+read(file('src/atlas.svg')).toString('base64'));
let html=get('review.html').replace('<link rel="stylesheet" href="src/energy.css">',()=>'<style>'+get('src/energy.css')+'</style>').replace('<script src="src/energy.js"></script>',()=>'<script>'+js+'</script>');
write(file('modao-preview.html'),html);console.log('Built self-contained modao-preview.html');
