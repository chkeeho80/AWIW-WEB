import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
import {MATERIAL_CATALOG,materialIllustration} from '../../../src/prompts-materials.js';

const themes=[{name:'Light',scene:'#e4eae6',surface:'#fafbf8',ink:'#23433e'},{name:'Dark',scene:'#263936',surface:'#1b2526',ink:'#deebe3'}];
const overlays=[],width=1320,rowHeight=203;
let row=0;
for(const theme of themes)for(const category of ['lighting','camera']){
  const heading=`<svg width="${width}" height="${rowHeight}"><rect width="100%" height="100%" fill="${theme.surface}"/><text x="12" y="22" font-family="sans-serif" font-size="15" font-weight="600" fill="${theme.ink}">${theme.name} · ${category}</text></svg>`;
  overlays.push({input:Buffer.from(heading),top:row*rowHeight,left:0});
  for(const[index,item]of MATERIAL_CATALOG[category].entries()){
    const svg=materialIllustration(item).replace('var(--material-scene-bg,#e4eae6)',theme.scene).replace('<svg ','<svg width="200" height="128" ');
    overlays.push({input:await sharp(Buffer.from(svg)).png().toBuffer(),top:row*rowHeight+33,left:index*220+10});
    overlays.push({input:Buffer.from(`<svg width="200" height="30"><text x="100" y="21" text-anchor="middle" font-family="sans-serif" font-size="13" fill="${theme.ink}">${item.name}</text></svg>`),top:row*rowHeight+164,left:index*220+10});
  }
  row++;
}
await sharp({create:{width,height:row*rowHeight,channels:4,background:'#fafbf8'}}).composite(overlays).png().toFile(fileURLToPath(new URL('./material-illustrations.png',import.meta.url)));
await fs.writeFile(new URL('./material-illustrations.html',import.meta.url),`<!doctype html><html lang="en"><meta charset="utf-8"><title>Material illustrations</title><style>body{margin:24px;font:14px system-ui;background:#fafbf8;color:#23433e}main{max-width:1320px}img{width:100%;height:auto}h1{font-size:22px}</style><main><h1>Lighting and camera · visual verification</h1><p>Same diagram geometry in light and dark surfaces; no prompt or model behavior changes.</p><img src="material-illustrations.png" alt="Twelve distinct lighting and camera diagrams, each shown on light and dark backgrounds"></main>`);
