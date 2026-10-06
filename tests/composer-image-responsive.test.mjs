import test from 'node:test';
import assert from 'node:assert/strict';
import {imageComposerColumnLayout} from '../src/composer-image.js';

const fullHD={availableWidth:1774,previewHeight:946*.62,ratio:2/3};
const ultraHD={availableWidth:3782,previewHeight:2026*.62,ratio:2/3};
const closeTo=(actual,expected,message)=>assert.ok(Math.abs(actual-expected)<.001,message||`${actual} differs from ${expected}`);
const total=(layout,dividerWidth=12)=>Object.values(layout.widths).reduce((sum,width)=>sum+width,dividerWidth);

test('1080 Image has one boundary and inline LoRAs do not change portrait or landscape proportions',()=>{
  const portrait=imageComposerColumnLayout(fullHD),landscape=imageComposerColumnLayout({...fullHD,ratio:16/9}),withLoras=imageComposerColumnLayout({...fullHD,hasLoras:true,preferredWidths:{loras:520}});
  assert.ok(portrait.widths.result>416&&portrait.widths.result<436);assert.equal(landscape.widths.result,840);assert.deepEqual(withLoras,portrait);assert.equal(Object.hasOwn(portrait.widths,'loras'),false);
  for(const layout of [portrait,landscape,withLoras]){assert.equal(layout.workspaceWidth,1774);closeTo(total(layout),1774);assert.ok(layout.widths.settings>=320);}
});

test('4K uses the available width without oversized settings and ignores old LoRA rail widths',()=>{
  for(const geometry of [{dividerWidth:12,collapsedWidth:20},{dividerWidth:18,collapsedWidth:26}])for(const result of [undefined,400]){
    const layout=imageComposerColumnLayout({...ultraHD,...geometry,hasLoras:true,collapsedColumns:{loras:true},preferredWidths:{loras:900,...(result?{result}:{})}});
    assert.ok(layout.widths.settings<=1400.001);assert.ok(layout.widths.settings>=320);assert.ok(layout.widths.result>=3782-geometry.dividerWidth-1400);closeTo(total(layout,geometry.dividerWidth),3782);
    assert.deepEqual(layout,imageComposerColumnLayout({...ultraHD,...geometry,preferredWidths:{...(result?{result}:{})}}));
  }
});

test('collapsing either Image region gives the full remainder to its peer and leaves one named rail',()=>{
  for(const geometry of [{dividerWidth:12,collapsedWidth:20},{dividerWidth:18,collapsedWidth:26}])for(const availableWidth of [1774,3782])for(const name of ['settings','result']){
    const layout=imageComposerColumnLayout({...fullHD,availableWidth,...geometry,collapsedColumns:{[name]:true},preferredWidths:{result:400,loras:900}});
    assert.equal(layout.widths[name],geometry.collapsedWidth);assert.equal(layout.widths[name==='settings'?'result':'settings'],availableWidth-geometry.collapsedWidth-geometry.dividerWidth);closeTo(total(layout,geometry.dividerWidth),availableWidth);
  }
});

test('constrained Image workspaces conserve width and maintain useful authoring and result minimums',()=>{
  for(const availableWidth of [1000,1200,1600])for(const dividerWidth of [12,18]){const layout=imageComposerColumnLayout({availableWidth,previewHeight:1280,ratio:16/9,dividerWidth});closeTo(total(layout,dividerWidth),availableWidth);assert.ok(layout.widths.settings>=320);assert.ok(layout.widths.result>=320);}
});

test('pathological viewport, ratio and obsolete saved widths produce finite nonnegative Image geometry',()=>{
  for(const availableWidth of [-100,0,1,320,NaN,Infinity])for(const ratio of [-1,0,NaN,Infinity]){
    const layout=imageComposerColumnLayout({availableWidth,previewHeight:NaN,ratio,preferredWidths:{loras:-400,result:NaN}});assert.ok(Number.isFinite(layout.workspaceWidth)&&layout.workspaceWidth>=0);for(const width of Object.values(layout.widths))assert.ok(Number.isFinite(width)&&width>=0);
  }
  closeTo(imageComposerColumnLayout({...fullHD,ratio:NaN}).widths.result,imageComposerColumnLayout(fullHD).widths.result);
});
