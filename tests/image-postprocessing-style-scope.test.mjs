import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const css=['composer-image','studio-image'].map(name=>readFileSync(new URL(`../src/${name}.css`,import.meta.url),'utf8')).join('\n');
const before=css.replaceAll(':not(:where(.FIE_root *))','');
const vendor='.SfxInput-Base{display:block;width:100%;min-width:fit-content;margin:0;padding:0;border:0;border-radius:0;background-color:transparent;outline:none;font-size:12px;}';
const markup='<div class="ci-workspace"><form class="ci-form"><label class="field"><input id="authoring" type="number" value="1024"></label><select id="authoring-select"><option>Original</option></select></form><div class="ipp-editor"><div class="FIE_root"><div class="SfxInput-root FIE_resize-width-option"><input class="SfxInput-Base" id="vendor" type="number" value="1024"></div><select id="vendor-select"><option>Local</option></select></div></div></div>';
function fixture(styles,studio){return new JSDOM(`<html ${studio?'data-ui="studio"':''}><head><style>:root{--line:#ddd;--ink:#222;--studio-input:#fff;--background:#fff;--studio-card-alt:#eee;--muted:#666;--border-strong:#999;}</style><style>${vendor}</style><style>${styles}</style></head><body>${markup}</body></html>`);}
function dimensions(dom,id){const style=dom.window.getComputedStyle(dom.window.document.getElementById(id));return Object.fromEntries(['paddingTop','paddingRight','paddingBottom','paddingLeft','borderTopWidth','borderRightWidth','borderRadius','width','minWidth','fontSize','height'].map(key=>[key,style[key]]));}

for(const studio of [false,true])test(`${studio?'Studio':'Classic'} Image controls retain their existing sizes while Filerobot inner inputs keep the vendor's borderless layout`,()=>{
  const previous=fixture(before,studio),current=fixture(css,studio);
  try{
    for(const id of ['authoring','authoring-select'])assert.deepEqual(dimensions(current,id),dimensions(previous,id),id+' must retain its original authoring style');
    const oldVendor=dimensions(previous,'vendor'),fixedVendor=dimensions(current,'vendor');
    assert.notEqual(oldVendor.paddingLeft,'0px','The fixture reproduces the inherited Composer input padding');
    assert.equal(fixedVendor.paddingLeft,'0px');assert.equal(fixedVendor.paddingRight,'0px');assert.equal(fixedVendor.borderTopWidth,'0px');assert.equal(fixedVendor.borderRadius,'0px');assert.equal(fixedVendor.fontSize,'12px');
    const exclusions=[...current.window.document.styleSheets].flatMap(sheet=>[...sheet.cssRules]).filter(rule=>rule.selectorText?.includes(':not(:where(.FIE_root *))'));
    assert.ok(exclusions.length>=6);for(const rule of exclusions)assert.equal(current.window.document.getElementById('vendor').matches(rule.selectorText.replaceAll('::placeholder','')),false,'A scoped Composer control rule must not select the Filerobot input');
  }finally{previous.window.close();current.window.close();}
});
