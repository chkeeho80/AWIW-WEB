import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderComposerIconButton, renderComposerIconLink, mountComposerTooltips } from '../src/composer-controls.js';

test('compact tools retain accessible labels, disabled actions and literal filenames', () => {
  const dom = new JSDOM(renderComposerIconButton({icon:'copy',label:'Copy "draft"',attributes:'data-action="copy"',disabled:true}) + renderComposerIconLink({icon:'download',label:'Download image',href:'/api/comfy/output?name=a&b',download:'a"b.png'}));
  const button = dom.window.document.querySelector('button');
  assert.equal(button.getAttribute('aria-label'), 'Copy "draft"');
  assert.equal(button.title, button.getAttribute('aria-label'));
  assert.equal(button.disabled, true);
  assert.equal(button.querySelector('img').alt, '');
  const link = dom.window.document.querySelector('a');
  assert.equal(link.getAttribute('href'), '/api/comfy/output?name=a&b');
  assert.equal(link.download, 'a"b.png');
  dom.window.close();
});

test('keyboard tooltip preserves existing descriptions and cleans up after collapse, escape and unmount', () => {
  const dom = new JSDOM(`<p id="help">Keep your source</p>${renderComposerIconButton({icon:'panel-left',label:'Show materials',attributes:'aria-describedby="help"'})}`, {pretendToBeVisual:true});
  const {document, FocusEvent, KeyboardEvent, AbortController} = dom.window;
  const controller = new AbortController();
  mountComposerTooltips(document,controller.signal);
  const button = document.querySelector('button'), tooltip = document.querySelector('[role="tooltip"]');
  button.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
  assert.equal(tooltip.hidden,false);
  assert.equal(tooltip.textContent,'Show materials');
  assert.equal(button.hasAttribute('title'),false);
  assert.equal(button.getAttribute('aria-describedby'),'help composer-control-tooltip');
  button.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(tooltip.hidden,true);
  assert.equal(button.getAttribute('aria-describedby'),'help');
  assert.equal(button.title,'Show materials');
  button.setAttribute('data-composer-tooltip','Hide materials');
  button.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
  assert.equal(tooltip.textContent,'Hide materials');
  document.dispatchEvent(new dom.window.Event('scroll'));
  assert.equal(tooltip.hidden,true);
  controller.abort();
  assert.equal(document.querySelector('[role="tooltip"]'),null);
  assert.equal(button.getAttribute('aria-describedby'),'help');
  dom.window.close();
});

test('a clicked toggle keeps its updated fallback label when the tooltip closes', () => {
  const dom = new JSDOM(renderComposerIconButton({icon:'panel-left',label:'Show materials'}),{pretendToBeVisual:true});
  const doc = dom.window.document, button = doc.querySelector('button');
  const dispose = mountComposerTooltips(doc);
  button.focus();
  button.addEventListener('click',()=>{
    button.title='Hide materials';
    button.setAttribute('aria-label','Hide materials');
    button.setAttribute('data-composer-tooltip','Hide materials');
  });
  button.click();
  assert.equal(button.title,'Hide materials');
  assert.equal(doc.querySelector('[role="tooltip"]').hidden,true);
  dispose();
  dom.window.close();
});

test('visible tooltips follow asynchronous labels and dismiss when their trigger is removed, disabled or hidden', async () => {
  const dom = new JSDOM(`<fieldset>${renderComposerIconButton({icon:'save',label:'Save draft',attributes:'aria-describedby="existing-help"'})}</fieldset>`,{pretendToBeVisual:true});
  const doc = dom.window.document, button = doc.querySelector('button'), group = doc.querySelector('fieldset');
  const dispose = mountComposerTooltips(doc), tooltip = doc.querySelector('[role="tooltip"]');
  const hover = () => button.dispatchEvent(new dom.window.Event('pointerover',{bubbles:true}));
  const closed = () => { assert.equal(tooltip.hidden,true); assert.equal(button.getAttribute('aria-describedby'),'existing-help'); };
  hover();assert.equal(tooltip.hidden,false);
  button.setAttribute('data-composer-tooltip','Saving draft');await Promise.resolve();
  assert.equal(tooltip.textContent,'Saving draft');assert.equal(button.hasAttribute('title'),false);
  button.disabled=true;await Promise.resolve();closed();assert.equal(button.title,'Saving draft');
  button.disabled=false;hover();assert.equal(tooltip.hidden,false);group.disabled=true;await Promise.resolve();closed();
  group.disabled=false;hover();group.hidden=true;await Promise.resolve();closed();
  group.hidden=false;hover();button.hidden=true;await Promise.resolve();closed();
  button.hidden=false;hover();assert.equal(tooltip.hidden,false);button.remove();await Promise.resolve();closed();assert.equal(button.title,'Saving draft');
  group.append(button);hover();assert.equal(tooltip.hidden,false);dispose();assert.equal(doc.querySelector('[role="tooltip"]'),null);
  button.remove();await Promise.resolve();assert.equal(button.getAttribute('aria-describedby'),'existing-help');
  dom.window.close();
});
