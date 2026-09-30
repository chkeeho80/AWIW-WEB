import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {JSDOM} from 'jsdom';
import {MATERIAL_CATALOG,materialIllustration} from '../src/prompts-materials.js';

for(const category of ['composition','lighting','action','camera','environment']){
  test(`${category} choices have visibly distinct educational illustrations`,async()=>{
    const renders=await Promise.all(MATERIAL_CATALOG[category].map(async item=>{
      const svg=materialIllustration(item).replace('var(--material-scene-bg,#e4eae6)','#e4eae6');
      const doc=new JSDOM(svg).window.document;
      assert.equal(doc.querySelector('svg').getAttribute('viewBox'),'0 0 200 128');
      assert.equal(doc.querySelector('svg').getAttribute('aria-hidden'),'true');
      assert.equal(doc.querySelector('script,image,foreignObject'),null,'illustrations remain self-contained diagrams');
      assert.equal(doc.querySelector('[id]'),null,'repeated catalogue cards must not collide through SVG IDs');
      const pixels=await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer();
      return{key:item.key,pixels};
    }));
    for(let a=0;a<renders.length;a++)for(let b=a+1;b<renders.length;b++){
      const left=renders[a],right=renders[b];
      let changedPixels=0;
      for(let pixel=0;pixel<left.pixels.length;pixel+=3){
        const difference=[0,1,2].reduce((sum,channel)=>sum+Math.abs(left.pixels[pixel+channel]-right.pixels[pixel+channel]),0);
        if(difference>60)changedPixels++;
      }
      // Raster comparison catches identical geometry despite cosmetic markup,
      // IDs or labels. Every pair must differ beyond tiny decorative changes.
      assert.ok(changedPixels/(left.pixels.length/3)>.04,`${left.key} and ${right.key} are too similar`);
    }
  });
}

test('text-only mood choices do not receive a misleading generic scene illustration',()=>{
  for(const item of MATERIAL_CATALOG.mood)assert.equal(materialIllustration(item),'');
});
