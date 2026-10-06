import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderComposerExecution, paintComposerExecution } from '../src/composer-execution.js';

const fixture=()=>{
  const dom=new JSDOM(`<main>${renderComposerExecution({label:'Generation',actions:'<button>Cancel</button>'})}</main>`);
  return {host:dom.window.document.querySelector('main'),document:dom.window.document};
};

test('observed progress updates without replacing the focused cancel control',()=>{
  const {host,document}=fixture(),button=host.querySelector('button'),gauge=host.querySelector('progress');button.focus();
  paintComposerExecution(host,{state:'running',active:true,title:'Sampling',value:3,max:20,elapsedMs:61000});
  assert.equal(gauge.value,3);assert.equal(gauge.max,20);assert.equal(document.activeElement,button);
  assert.equal(host.querySelector('[data-composer-measurement]').textContent,'15%');
  assert.equal(host.querySelector('[data-composer-elapsed]').textContent,'1:01');
  assert.equal(host.querySelector('.composer-execution-heading').contains(host.querySelector('[data-composer-elapsed]')),true);
  assert.equal(host.querySelector('[data-composer-detail]').hidden,true);
  paintComposerExecution(host,{state:'running',active:true,title:'Sampling',value:25,max:20});
  assert.equal(host.querySelector('progress'),gauge);assert.equal(gauge.value,20);assert.equal(document.activeElement,button);
});

test('unknown, disconnected and terminal phases never carry a stale measured percentage',()=>{
  const {host}=fixture(),gauge=host.querySelector('progress'),slot=host.querySelector('[data-composer-progress]');
  paintComposerExecution(host,{state:'running',active:true,value:7,max:10});
  paintComposerExecution(host,{state:'running',active:true,title:'Loading models'});
  assert.equal(gauge.hasAttribute('value'),false);assert.equal(slot.hidden,false);assert.equal(gauge.getAttribute('aria-label'),'Loading models');
  paintComposerExecution(host,{state:'disconnected',active:true,value:7,max:10});
  assert.equal(gauge.hasAttribute('value'),false);assert.equal(host.firstElementChild.dataset.active,'false');
  paintComposerExecution(host,{state:'complete',active:false});
  assert.equal(slot.hidden,true);assert.equal(gauge.hasAttribute('value'),false);
});

test('titles are literal text and invalid timing or counters do not imply observed work',()=>{
  const {host}=fixture();
  paintComposerExecution(host,{state:'running',active:true,title:'<b>work</b>',detail:'<script>bad</script>',value:NaN,max:Infinity,elapsedMs:-1});
  assert.equal(host.querySelector('[data-composer-title]').textContent,'<b>work</b>');assert.equal(host.querySelector('b'),null);
  assert.equal(host.querySelector('script'),null);assert.equal(host.querySelector('progress').hasAttribute('value'),false);
  assert.equal(host.querySelector('[data-composer-elapsed]').hidden,true);
  assert.equal(host.querySelector('[data-composer-detail]').title,'<script>bad</script>');
  assert.equal(host.querySelector('[data-composer-detail]').hidden,false);
  paintComposerExecution(host,{state:'blocked',title:'Choose a style',detail:'Choose a style'});
  assert.equal(host.querySelector('[data-composer-detail]').hidden,true);
});
