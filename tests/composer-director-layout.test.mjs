import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const css = readFileSync(new URL('../src/composer-director.css', import.meta.url), 'utf8');

// JSDOM does not evaluate viewport media queries or lay out pixels. Resolve this
// sheet's width/height queries so its overflow contracts can still be exercised;
// real browser verification supplies the geometry check.
function viewportCss(dom, width, height) {
  const source = dom.window.document.createElement('style');
  source.textContent = css;
  dom.window.document.head.append(source);
  const matches = query => query.split(',').some(branch => [...branch.matchAll(/\((min|max)-(width|height):\s*(\d+)px\)/g)].every(([, limit, axis, value]) => limit === 'min' ? (axis === 'width' ? width : height) >= Number(value) : (axis === 'width' ? width : height) <= Number(value)));
  const flatten = rules => [...rules].flatMap(rule => rule.type === dom.window.CSSRule.MEDIA_RULE ? matches(rule.conditionText) ? flatten(rule.cssRules) : [] : [rule.cssText]).join('\n');
  const resolved = flatten(source.sheet.cssRules);
  source.remove();
  return resolved;
}

function fixture(t, width = 1920, height = 900) {
  const dom = new JSDOM(`<html data-ui="studio" data-studio-page="director"><body class="composer-page"><main id="director-composer-content"><section class="cd-workspace"><div class="cd-workbar"><div class="composer-workbar"></div></div><header class="cd-studio-heading"></header><p class="cd-message" hidden></p><div class="cd-columns cd-stage-workspace"><section class="cd-step-page cd-plan-page"><main class="cd-center"><div class="cd-board">Storyboard</div></main><aside class="cd-inspector"><section class="cd-panel">Shot settings</section><div class="cd-note-list">Comments</div></aside></section><section class="cd-step-page cd-story-page" hidden><aside class="cd-sidebar cd-story-body"><section class="cd-panel">Story</section><section class="cd-panel">References</section></aside></section><section class="cd-step-page cd-takes-page" hidden><aside class="cd-center cd-takes-selector"></aside><main class="cd-center cd-takes-content"><section class="cd-review"><div class="cd-stage"><video></video></div></section></main></section></div><footer class="composer-execution cd-execution-dock" data-composer-execution>Generation progress</footer></section></main></body></html>`);
  const style = dom.window.document.createElement('style');
  style.textContent = viewportCss(dom, width, height);
  dom.window.document.head.append(style);
  t.after(() => dom.window.close());
  return { find: selector => dom.window.document.querySelector(selector), style: selector => dom.window.getComputedStyle(dom.window.document.querySelector(selector)) };
}

test('Director participates in the Composer flex height chain with the execution dock outside the authoring scroll', t => {
  const f = fixture(t);
  for (const selector of ['#director-composer-content', '.cd-workspace']) {
    assert.equal(f.style(selector).display, 'flex');
    assert.equal(f.style(selector).flex, '1 1 0px');
    assert.equal(f.style(selector).minHeight, '0px');
    assert.equal(f.style(selector).overflow, 'hidden');
  }
  assert.equal(f.find('[data-composer-execution]').parentElement, f.find('.cd-workspace'));
  assert.equal(f.find('.cd-columns').contains(f.find('[data-composer-execution]')), false);
  assert.equal(f.style('.cd-execution-dock').flex, '0 0 auto');
  assert.equal(f.style('.cd-execution-dock').height, 'auto');
});

test('desktop panes remain independently scrollable at 1080-monitor browser heights and 4K', t => {
  for (const [width, height] of [[1920, 768], [1920, 900], [1920, 950], [1920, 1080], [3840, 2160]]) {
    const f = fixture(t, width, height);
    assert.equal(f.style('.cd-step-page').alignItems, 'stretch');
    assert.equal(f.style('.cd-columns').minHeight, '0px');
    for (const selector of ['.cd-sidebar', '.cd-center', '.cd-inspector']) {
      assert.equal(f.style(selector).minHeight, '0px', `${selector} at ${width}x${height}`);
      assert.equal(f.style(selector).overflow, 'auto');
      assert.equal(f.style(selector).maxHeight, 'none');
    }
    assert.equal(f.style('.cd-board').maxHeight, 'none');
    assert.equal(f.style('.cd-review').flexShrink, '0', 'the result is reachable by scrolling the center pane');
  }
});

test('film export keeps its result and settings scrollable without making portrait playback fill the workspace', t => {
  const dom = new JSDOM('<section class="cd-step-page cd-export-page"><aside class="cd-center cd-export-content"></aside><main class="cd-center cd-film-content"><div class="cd-film-preview"><video></video></div></main></section>');
  t.after(()=>dom.window.close());
  for (const [width,height] of [[1920,768],[1920,950],[900,768],[320,768]]) {
    const style=dom.window.document.querySelector('style') || dom.window.document.createElement('style');style.textContent=viewportCss(dom,width,height);dom.window.document.head.append(style);
    for (const selector of ['.cd-export-content','.cd-film-content']) assert.equal(dom.window.getComputedStyle(dom.window.document.querySelector(selector)).overflow,width>1000?'auto':'visible');
    const preview=dom.window.getComputedStyle(dom.window.document.querySelector('.cd-film-preview'));
    assert.equal(preview.maxWidth,width>680?'65%':'100%');
    if(width<=1000)assert.equal(dom.window.getComputedStyle(dom.window.document.querySelector('.cd-export-page')).gridTemplateColumns.replaceAll(' ',''),'minmax(0,1fr)');
  }
});

test('timed direction stays in the existing inspector scroll with shrinkable text columns', t => {
  for(const [width,height] of [[1920,900],[3840,2160],[900,768],[320,768]]) {
    const f=fixture(t,width,height);
    f.find('.cd-inspector .cd-panel').insertAdjacentHTML('beforeend','<section class="cd-shot-timeline"><ol class="cd-timeline-segments"><li class="cd-timeline-segment"><strong class="cd-timeline-time">0–2.5 s</strong><div class="cd-timeline-directions"><p><strong>Courier</strong><span>A complete saved action with long readable content.</span></p><details class="cd-timeline-result"><summary>State and framing</summary><dl><div><dt>Position</dt><dd>Beside the gate</dd></div></dl></details></div></li></ol></section>');
    assert.equal(f.style('.cd-shot-timeline').minWidth,'0px');
    assert.equal(f.style('.cd-timeline-segment').gridTemplateColumns.replaceAll(' ',''),'max-contentminmax(0,1fr)');
    assert.equal(f.style('.cd-timeline-directions').minWidth,'0px');
    assert.equal(f.style('.cd-timeline-directions > p').overflowWrap,'anywhere');
    assert.equal(f.style('.cd-timeline-result dd').overflowWrap,'anywhere');
    assert.equal(f.style('.cd-shot-timeline').maxHeight,'none');
    assert.equal(f.style('.cd-shot-timeline').overflow || 'visible','visible');
    assert.equal(f.style('.cd-inspector').overflow,width>1000?'auto':'visible');
  }
});

test('narrow Director stage scroll reaches all authoring controls without trapping scroll in hidden panes', t => {
  for (const width of [768, 900]) {
    const f = fixture(t, width, 768);
    assert.equal(f.style('.cd-columns').overflow, 'auto');
    assert.equal(f.style('.cd-inspector').gridColumn, 'auto');
    for (const selector of ['.cd-sidebar', '.cd-center', '.cd-inspector']) assert.equal(f.style(selector).overflow, 'visible');
    assert.equal(f.style('.cd-execution-dock').flex, '0 0 auto');
  }
  const phone = fixture(t, 320, 768);
  assert.equal(phone.style('.cd-step-page').gridTemplateColumns.replaceAll(' ', ''), 'minmax(0,1fr)');
  assert.equal(phone.style('.cd-inspector').gridTemplateColumns.replaceAll(' ', ''), 'minmax(0,1fr)');
});

test('very short panes fall back to a full reachable workspace scroll instead of clipping the footer', t => {
  for (const width of [320, 1920]) {
    const f = fixture(t, width, 320);
    assert.equal(f.style('.cd-workspace').overflow, 'auto');
    assert.equal(f.style('.cd-columns').flex, '0 0 auto');
    assert.equal(f.style('.cd-columns').overflow, 'visible');
    assert.equal(f.style('.cd-execution-dock').height, 'auto');
  }
  assert.doesNotMatch(css, /calc\(100dvh\s*-/);
});

test('Story draft remains beside inputs at 1920 by 950 and flows into one reachable column on narrow screens',t=>{
  const dom=new JSDOM('<aside class="cd-sidebar cd-story-body"><section class="cd-panel" data-cd-section="story">Brief and reference thumbnails</section><section class="cd-panel cd-story-review"><textarea data-cd-story="script"></textarea></section></aside>');t.after(()=>dom.window.close());
  for(const [width,height] of [[1920,950],[900,768],[320,768]]) {
    const style=dom.window.document.querySelector('style') || dom.window.document.createElement('style');style.textContent=viewportCss(dom,width,height);dom.window.document.head.append(style);const sheet=selector=>dom.window.getComputedStyle(dom.window.document.querySelector(selector));
    assert.equal(sheet('.cd-story-review').gridColumn,width>1000?'2':'auto');assert.equal(sheet('.cd-story-review').gridRow,width>1000?'1':'auto');assert.equal(sheet('.cd-story-body').overflow,width>1000?'auto':'visible');assert.match(sheet('[data-cd-story=script]').minHeight,/^clamp\(230px,\s*32dvh,\s*440px\)$/);
  }
});
