import test from 'node:test';
import assert from 'node:assert/strict';
import { applyArticleFormat } from '../src/studio-article-tools.js';
import { renderStudioMarkdown, studioMarkdownImageIds } from '../src/studio-markdown.js';
import { Schema } from 'prosemirror-model';
import { schema as markdownSchema, defaultMarkdownSerializer, MarkdownSerializer } from 'prosemirror-markdown';
import { formatStudioImageReference, parseStudioImageReference, studioImageWidth } from '../src/studio-image-reference.js';

const selected = edit => edit.text.slice(edit.selectionStart, edit.selectionEnd);
const again = (edit, action, options) => applyArticleFormat(edit.text, edit.selectionStart, edit.selectionEnd, action, options);

test('inline formatting wraps the current selection and toggles without changing adjacent text', () => {
  for (const [action, marker] of [['bold', '**'], ['italic', '*'], ['strike', '~~']]) {
    const edit = applyArticleFormat('before words after', 7, 12, action);
    assert.equal(edit.text, `before ${marker}words${marker} after`);
    assert.equal(selected(edit), 'words');
    assert.deepEqual(again(edit, action), { text: 'before words after', selectionStart: 7, selectionEnd: 12 });
  }
  const edit = applyArticleFormat('a  words  z', 2, 9, 'bold');
  assert.equal(edit.text, 'a  **words**  z');
  assert.equal(selected(edit), 'words');
});

test('empty selections create an editable placeholder and existing selected markup can be removed', () => {
  for (const action of ['bold', 'italic', 'strike', 'inline-code', 'h1', 'h2', 'h3', 'quote', 'bullet-list', 'numbered-list', 'code-block']) {
    const edit = applyArticleFormat('', 0, 0, action);
    assert.ok(selected(edit).length, action);
    assert.doesNotMatch(renderStudioMarkdown(edit.text), /undefined|NaN/);
  }
  assert.equal(applyArticleFormat('**words**', 0, 9, 'bold').text, 'words');
  assert.equal(applyArticleFormat('~~words~~', 0, 9, 'strike').text, 'words');
});

test('bold and italic can combine and toggle independently', () => {
  const bold = applyArticleFormat('words', 0, 5, 'bold');
  const both = again(bold, 'italic');
  assert.equal(both.text, '***words***');
  assert.equal(renderStudioMarkdown(both.text), '<p><em><strong>words</strong></em></p>');
  assert.equal(again(both, 'italic').text, '**words**');
  assert.equal(again(both, 'bold').text, '*words*');
});

test('inline formatting spanning lines and paragraphs stays visible and can be toggled off', () => {
  const source = 'First\nSecond\n\nThird';
  const edit = applyArticleFormat(source, 0, source.length, 'bold');
  assert.equal(edit.text, '**First**\n**Second**\n\n**Third**');
  assert.equal(renderStudioMarkdown(edit.text), '<p><strong>First</strong>\n<strong>Second</strong></p>\n<p><strong>Third</strong></p>');
  assert.equal(again(edit, 'bold').text, source);
  assert.equal(renderStudioMarkdown('**First\nSecond**'), '<p><strong>First\nSecond</strong></p>');
});

test('headings change whole lines, replace prior block markers, and preserve a caret', () => {
  const caret = applyArticleFormat('Hello world\nNext', 8, 8, 'h2');
  assert.deepEqual(caret, { text: '## Hello world\nNext', selectionStart: 11, selectionEnd: 11 });
  assert.equal(again(caret, 'h3').text, '### Hello world\nNext');
  assert.equal(again(caret, 'h2').text, 'Hello world\nNext');
  assert.equal(applyArticleFormat('- First\n2. Second', 0, 18, 'h1').text, '# First\n# Second');
  assert.equal(applyArticleFormat('\nNext', 0, 0, 'h1').text, '# Heading\nNext');
});

test('line formatting excludes the next line when selection ends at its start', () => {
  const edit = applyArticleFormat('First\nSecond\nThird', 0, 13, 'bullet-list');
  assert.equal(edit.text, '- First\n- Second\nThird');
  assert.equal(again(edit, 'bullet-list').text, 'First\nSecond\nThird');
  const numbered = applyArticleFormat('First\nSecond\nThird', 0, 12, 'numbered-list');
  assert.equal(numbered.text, '1. First\n2. Second\nThird');
  assert.equal(again(numbered, 'bullet-list').text, '- First\n- Second\nThird');
});

test('quotes preserve selected content and render as one block', () => {
  const edit = applyArticleFormat('First\nSecond', 0, 12, 'quote');
  assert.equal(edit.text, '> First\n> Second');
  assert.equal(renderStudioMarkdown(edit.text), '<blockquote>\n<p>First\nSecond</p>\n</blockquote>');
  assert.equal(again(edit, 'quote').text, 'First\nSecond');
  assert.equal(renderStudioMarkdown('> ## Heading\n>\n> - One\n> - Two'), '<blockquote>\n<h2>Heading</h2>\n<ul>\n<li>One</li>\n<li>Two</li>\n</ul>\n</blockquote>');
  const paragraphs = applyArticleFormat('One\n\nTwo', 0, 8, 'quote');
  assert.equal(renderStudioMarkdown(paragraphs.text), '<blockquote>\n<p>One</p>\n<p>Two</p>\n</blockquote>');
  assert.equal(again(paragraphs, 'quote').text, 'One\n\nTwo');
});

test('inline code preserves backticks and treats markup as literal content', () => {
  for (const content of ['const x = 1', '`template` + value', '**literal** <script>', ' both spaces ']) {
    const edit = applyArticleFormat(content, 0, content.length, 'inline-code');
    assert.equal(selected(edit), content);
    assert.equal(again(edit, 'inline-code').text, content);
    const escaped = content.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    assert.equal(renderStudioMarkdown(edit.text), `<p><code>${escaped}</code></p>`);
  }
  assert.equal(applyArticleFormat('`template`', 0, 10, 'inline-code').text, 'template');
});

test('code blocks surround selected text with safe fences and preserve embedded fences', () => {
  const original = 'before\n\nconst x = 1;\n```\ntext\n```\n\nafter';
  const from = original.indexOf('const'), to = original.indexOf('\n\nafter');
  const edit = applyArticleFormat(original, from, to, 'code-block', { language: 'js' });
  assert.equal(selected(edit), original.slice(from, to));
  assert.ok(edit.text.includes('````js\nconst'));
  assert.equal(renderStudioMarkdown(edit.text), '<p>before</p>\n<pre><code class="language-js">const x = 1;\n```\ntext\n```\n</code></pre>\n<p>after</p>');
  assert.equal(again(edit, 'code-block').text, original);
});

test('dividers are placed between paragraphs with a following typing position', () => {
  const edit = applyArticleFormat('beforeafter', 6, 6, 'horizontal-rule');
  assert.equal(edit.text, 'before\n\n---\n\nafter');
  assert.equal(edit.selectionStart, edit.text.indexOf('after'));
  assert.equal(edit.selectionEnd, edit.selectionStart);
  assert.equal(renderStudioMarkdown(edit.text), '<p>before</p>\n<hr />\n<p>after</p>');
});

test('links apply to selection, allow editing at the caret, and remove cleanly', () => {
  const edit = applyArticleFormat('Go read this now', 3, 12, 'link', { url: 'https://example.com/article?q=one&v=2' });
  assert.equal(edit.text, 'Go [read this](https://example.com/article?q=one&v=2) now');
  assert.equal(selected(edit), 'read this');
  const changed = applyArticleFormat(edit.text, 7, 7, 'link', { url: 'https://example.com/new' });
  assert.equal(changed.text, 'Go [read this](https://example.com/new) now');
  assert.equal(again(changed, 'unlink').text, 'Go read this now');
  const placeholder = applyArticleFormat('read', 0, 4, 'link');
  assert.equal(selected(placeholder), 'https://');
});

test('link labels containing brackets round trip and URL parentheses are encoded', () => {
  const edit = applyArticleFormat('a [label]', 0, 9, 'link', { url: 'https://example.com/a_(b)' });
  assert.equal(edit.text, '[a \\[label\\]](https://example.com/a_%28b%29)');
  assert.ok(renderStudioMarkdown(edit.text).includes('>a [label]</a>'));
  assert.equal(again(edit, 'unlink').text, 'a [label]');
  assert.ok(renderStudioMarkdown('[manual](https://example.com/a_(b)) then [next](https://example.com)').includes('href="https://example.com/a_(b)"'));
});

test('formatting rejects unsafe links and leaves body image markup alone when unlinking', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,hi', 'https://user:password@example.com', '/relative', '']) {
    assert.deepEqual(applyArticleFormat('words', 0, 5, 'link', { url }), { text: 'words', selectionStart: 0, selectionEnd: 5 });
  }
  const image = '![photo](gallery:one)';
  assert.equal(applyArticleFormat(image, 2, 7, 'unlink').text, image);
});

test('selections are clamped and unknown actions do not edit content', () => {
  assert.deepEqual(applyArticleFormat('abc', 100, -10, 'unsupported'), { text: 'abc', selectionStart: 0, selectionEnd: 3 });
  assert.deepEqual(applyArticleFormat(null, undefined, undefined, 'unsupported'), { text: '', selectionStart: 0, selectionEnd: 0 });
});

test('shared rendering supports combined formatting and formatted link labels', () => {
  assert.equal(renderStudioMarkdown('**bold and *italic***'), '<p><strong>bold and <em>italic</em></strong></p>');
  assert.equal(renderStudioMarkdown('*italic and **bold***'), '<p><em>italic and <strong>bold</strong></em></p>');
  assert.equal(renderStudioMarkdown('~~**old**~~'), '<p><s><strong>old</strong></s></p>');
  assert.ok(renderStudioMarkdown('[**guide**](https://example.com/?a=1&b=2)').includes('href="https://example.com/?a=1&amp;b=2" rel="noopener noreferrer nofollow" target="_blank"><strong>guide</strong></a>'));
  assert.equal(renderStudioMarkdown('\\*literal\\* and snake_case_value'), '<p>*literal* and snake_case_value</p>');
});

test('shared rendering preserves ordered list starts, empty list items and variable code fences', () => {
  assert.equal(renderStudioMarkdown('4. Four\n5. Five'), '<ol start="4">\n<li>Four</li>\n<li>Five</li>\n</ol>');
  assert.equal(renderStudioMarkdown('- \n- Item'), '<ul>\n<li></li>\n<li>Item</li>\n</ul>');
  assert.equal(renderStudioMarkdown('````\n```\n<x>\n```\n````'), '<pre><code>```\n&lt;x&gt;\n```\n</code></pre>');
});

test('HTML, untrusted URLs and forged inline placeholders stay inert in shared rendering', () => {
  const html = renderStudioMarkdown('<script>alert(1)</script>\n\n[bad](javascript:alert(1))\n\n![remote](https://example.com/image.png)\n\n\\`<img onerror=x>\\`\n\n\uE0000\uE001 **safe**');
  assert.doesNotMatch(html, /<script|<img|href="javascript:|onerror="/);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('\uE0000\uE001'));
  const image = renderStudioMarkdown('![A "quote"](gallery:one)', { imageUrl: id => id === 'one' ? '/api/gallery/images/one/file' : null });
  assert.ok(image.includes('alt="A &quot;quote&quot;"'));
  assert.equal((image.match(/<img /g) || []).length, 1);
});

test('ProseMirror serialization keeps nested lists, headings, marks, hard breaks and local images in shared HTML', () => {
  const schema = new Schema({ nodes: markdownSchema.spec.nodes, marks: markdownSchema.spec.marks.append({ strike: {} }) });
  const serialize = new MarkdownSerializer(defaultMarkdownSerializer.nodes, {
    ...defaultMarkdownSerializer.marks,
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true }
  });
  const text = (value, marks = []) => schema.text(value, marks);
  const paragraph = (...children) => schema.node('paragraph', null, children);
  const item = (...children) => schema.node('list_item', null, children);
  const doc = schema.node('doc', null, [
    ...[1, 2, 3].map(level => schema.node('heading', { level }, text('Heading ' + level))),
    paragraph(text('bold', [schema.mark('strong')]), text(' '), text('italic', [schema.mark('em')]), text(' '),
      text('old', [schema.mark('strike')]), text(' '), text('a ` b', [schema.mark('code')]),
      schema.node('hard_break'), text('next line')),
    schema.node('bullet_list', { tight: true }, [
      item(paragraph(text('Outer')), schema.node('ordered_list', { order: 1, tight: true }, [
        item(paragraph(text('Third')), schema.node('bullet_list', { tight: true }, [item(paragraph(text('Deep')))])),
        item(paragraph(text('Fourth')))
      ])),
      item(paragraph(text('Sibling')))
    ]),
    schema.node('ordered_list', { order: 3, tight: true }, [item(paragraph(text('Start at three')))]),
    schema.node('blockquote', null, [paragraph(text('Quote')), schema.node('blockquote', null, paragraph(text('Nested quote')))]),
    paragraph(text('guide', [schema.mark('link', { href: 'https://example.com/a_(b)?one=1&two=2', title: 'Read "me"' })])),
    schema.node('code_block', { params: 'js' }, text('```\n<script>\n![fake](gallery:code_only)')),
    schema.node('horizontal_rule'),
    paragraph(schema.node('image', { src: 'gallery:image_one', alt: 'A [bracket] "quote"', title: 'Image title' }))
  ]);
  const value = serialize.serialize(doc), html = renderStudioMarkdown(value, { imageUrl: id => '/api/gallery/images/' + id + '/file' });
  for (const level of [1, 2, 3]) assert.ok(html.includes(`<h${level}>Heading ${level}</h${level}>`));
  for (const fragment of ['<strong>bold</strong>', '<em>italic</em>', '<s>old</s>', '<code>a ` b</code>', '<br />\nnext line']) assert.ok(html.includes(fragment), fragment);
  assert.match(html, /<ul>\s*<li>Outer\s*<ol>\s*<li>Third\s*<ul>\s*<li>Deep<\/li>/);
  assert.match(html, /<ol start="3">\s*<li>Start at three<\/li>/);
  assert.match(html, /<blockquote>\s*<p>Quote<\/p>\s*<blockquote>\s*<p>Nested quote<\/p>/);
  assert.ok(html.includes('href="https://example.com/a_(b)?one=1&amp;two=2"'));
  assert.ok(html.includes('title="Read &quot;me&quot;"'));
  assert.ok(html.includes('<pre><code class="language-js">```\n&lt;script&gt;\n![fake](gallery:code_only)\n</code></pre>'));
  assert.ok(html.includes('<hr />'));
  assert.ok(html.includes('alt="A [bracket] &quot;quote&quot;" title="Image title"'));
  assert.deepEqual(studioMarkdownImageIds(value), ['image_one']);
});

test('shared image discovery matches rendered images and ignores Markdown examples and image alt contents', () => {
  const value = [
    '![A \\[bracket\\]](gallery:image_one "Title")',
    '![same][resource]',
    '[resource]: gallery:image_one "Same image"',
    '![Second][next]',
    '[next]: gallery:image_two',
    '`![inline](gallery:not_attached)`',
    '```md\n![fenced](gallery:not_attached)\n```',
    '    ![indented](gallery:not_attached)',
    '\\![escaped](gallery:not_attached)',
    '![![alt only](gallery:alt_only)](gallery:image_three)',
    '![remote](https://example.com/image.png)',
    '[plain link](gallery:not_an_image)'
  ].join('\n\n');
  const resolved = [], html = renderStudioMarkdown(value, { imageUrl: id => { resolved.push(id); return '/api/gallery/images/' + id + '/file'; } });
  assert.deepEqual(studioMarkdownImageIds(value), ['image_one', 'image_two', 'image_three']);
  assert.deepEqual(resolved, ['image_one', 'image_one', 'image_two', 'image_three']);
  assert.equal((html.match(/<img /g) || []).length, 4);
  assert.ok(!html.includes('href="gallery:'));
});

test('shared rendering never turns unsafe or external image sources into active content', () => {
  for (const target of ['javascript:alert(1)', 'data:image/svg+xml,test', 'file:///secret', 'https://u:p@example.com', '//example.com', '/relative']) {
    const html = renderStudioMarkdown(`[link](${target})\n\n![image](${target})`);
    assert.doesNotMatch(html, /<img |href=/, target);
  }
  let resolutions = 0;
  const remote = renderStudioMarkdown('![remote](https://example.com/image.png)', { imageUrl: () => { resolutions++; return '/api/gallery/images/image_one/file'; } });
  assert.equal(resolutions, 0);assert.ok(remote.includes('[Image: remote]'));assert.doesNotMatch(remote, /<img /);
  const unsafeResolved = renderStudioMarkdown('![local](gallery:image_one)', { imageUrl: () => 'javascript:alert(1)' });
  assert.doesNotMatch(unsafeResolved, /<img |javascript:/);
  const entity = renderStudioMarkdown('[entity](javascript&#58;alert(1))\n\n<img src=x onerror=alert(1)>');
  assert.doesNotMatch(entity, /<img |href=/);assert.ok(entity.includes('&lt;img'));
});

test('image display width is shared by stored references, image discovery and provider HTML', () => {
  const markdown = '![Small](gallery:image_one#width=240)\n\n![Large](gallery:image_one#width=720)\n\n![Legacy](gallery:image_two)';
  const resolved = [], html = renderStudioMarkdown(markdown, { imageUrl: id => { resolved.push(id); return `https://image.civitai.com/${id}/original=true/example.png`; } });
  assert.deepEqual(studioMarkdownImageIds(markdown), ['image_one', 'image_two']);
  assert.deepEqual(resolved, ['image_one', 'image_one', 'image_two']);
  assert.ok(html.includes('alt="Small" width="240" style="width:240px;max-width:100%;height:auto"'));
  assert.ok(html.includes('alt="Large" width="720"'));
  assert.ok(html.includes('alt="Legacy" loading="lazy"'));
  assert.deepEqual(parseStudioImageReference('gallery:image_one#width=480'), { id: 'image_one', width: 480 });
  assert.equal(formatStudioImageReference('image_one', 480), 'gallery:image_one#width=480');
  assert.equal(formatStudioImageReference('image_one', null), 'gallery:image_one');
});

test('image widths are bounded integers and cannot inject HTML or alter Gallery identities', () => {
  for (const value of ['-1', '0', '31', '4097', '1.5', '1e3', 'Infinity', '480px', '480;position:fixed', '480" onload="x', '999999999999999999999999']) {
    assert.equal(studioImageWidth(value), null, value);
    assert.equal(parseStudioImageReference(`gallery:image_one#width=${value}`), null, value);
    assert.equal(formatStudioImageReference('image_one', value), null, value);
    const source = `![Image](gallery:image_one#width=${value})`;
    const html = renderStudioMarkdown(source, { imageUrl: () => '/api/gallery/images/image_one/file' });
    assert.doesNotMatch(html, /<img |<[^>]+(?:style|onload)=/, value);
    assert.deepEqual(studioMarkdownImageIds(source), []);
  }
  for (const width of [32, 4096]) assert.equal(studioImageWidth(width), width);
  assert.equal(parseStudioImageReference('gallery:image_one#height=480'), null);
  assert.deepEqual(studioMarkdownImageIds('![Image][ref]\n\n[ref]: gallery:image_one#width=480'), ['image_one']);
});
