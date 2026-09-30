// Export the selected artwork without redrawing or typesetting its letterforms.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'docs/brand/easy-flow-selected.png');
const output = path.join(root, 'public/brand');
const {data, info} = await sharp(source).removeAlpha().raw().toBuffer({resolveWithObject:true});
const ink = [48, 21, 72], accent = [255, 159, 96], paper = [250, 248, 244];
const pixel = (x,y) => [...data.subarray((y*info.width+x)*3, (y*info.width+x)*3+3)];
const opacity = value => value < .04 ? 0 : value > .96 ? 255 : Math.round(Math.max(0, Math.min(1,value))*255);
await fs.mkdir(output, {recursive:true});

async function extract(name, region, reversed, dotRegion) {
  const bytes = Buffer.alloc(region.width*region.height*4);
  for(let y=0;y<region.height;y++) for(let x=0;x<region.width;x++) {
    const sx=x+region.left, sy=y+region.top, rgb=pixel(sx,sy);
    const dot=sx>=dotRegion.left&&sx<=dotRegion.right&&sy>=dotRegion.top&&sy<=dotRegion.bottom;
    // Background is sampled from the same row; remove the presentation paper,
    // while retaining the original anti-aliased edge coverage and counters.
    const bg=pixel(reversed ? 1520 : 15, sy);
    const alpha=dot ? (reversed ? (rgb[1]-bg[1])/(accent[1]-bg[1]) : (bg[2]-rgb[2])/(bg[2]-accent[2]))
      : reversed ? (rgb[1]-bg[1])/(paper[1]-bg[1]) : (bg[1]-rgb[1])/(bg[1]-ink[1]);
    const offset=(y*region.width+x)*4;
    bytes.set(dot ? accent : ink, offset);bytes[offset+3]=opacity(alpha);
  }
  const base=sharp(bytes,{raw:{width:region.width,height:region.height,channels:4}});
  const tight=await base.trim({threshold:0}).extend({top:3,bottom:3,left:3,right:3,background:{r:0,g:0,b:0,alpha:0}}).png().toBuffer();
  await fs.writeFile(path.join(output,`${name}.png`),tight);
  const light=await sharp(tight).raw().toBuffer({resolveWithObject:true});
  for(let i=0;i<light.data.length;i+=4) if(light.data[i]<100) light.data.set(paper,i);
  await sharp(light.data,{raw:{width:light.info.width,height:light.info.height,channels:4}}).png().toFile(path.join(output,`${name}-light.png`));
  console.log(`${name}: ${light.info.width} x ${light.info.height}`);
}

await extract('awiw-wordmark', {left:32,top:354,width:940,height:266}, false, {left:530,right:620,top:360,bottom:434});
await extract('awiw-compact', {left:1344,top:832,width:160,height:124}, true, {left:1370,right:1400,top:882,bottom:906});
await sharp(path.join(output,'awiw-compact.png')).resize(64,64,{fit:'contain',background:{r:0,g:0,b:0,alpha:0}}).png().toFile(path.join(output,'awiw-favicon.png'));
await sharp(path.join(output,'awiw-compact-light.png')).resize(64,64,{fit:'contain',background:{r:0,g:0,b:0,alpha:0}}).png().toFile(path.join(output,'awiw-favicon-light.png'));
