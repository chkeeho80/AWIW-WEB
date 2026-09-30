import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanupPrompt } from '../src/prompt-cleanup.js';

test('default cleanup removes pasted spacing and empty separators while retaining paragraph layout', () => {
  const input = '\ufeff  soft\u200b  light , , portrait,,\r\n\r\n \t\r\n  warm\t colors ,  ';
  assert.equal(cleanupPrompt(input), 'soft light, portrait\n\nwarm colors');
  assert.equal(cleanupPrompt('   , ,\n . ,  '), '');
});

test('comma and space newline modes preserve numeric commas and decimals', () => {
  const input = '  1,000 stars\r\n\n1024,1024 canvas\u2028  1.25 mm, .5 strength  ';
  assert.equal(cleanupPrompt(input, { newlineMode: 'comma' }), '1,000 stars, 1024,1024 canvas, 1.25 mm, .5 strength');
  assert.equal(cleanupPrompt(input, { newlineMode: 'space' }), '1,000 stars 1024,1024 canvas 1.25 mm, .5 strength');
});

test('prompt weights, schedules, dynamic choices, LoRA markup and embedding references remain intact', () => {
  const expressions = ['(beautiful  light:1.25)', '((soft, light):.8)', '[day:night:0.5]', '{red|blue}', '<lora:styles/paint.v2:0.75>', 'embedding:EasyNegative.v2.pt', 'embedding:"my  name, v2.pt"', String.raw`\(literal\)`, String.raw`escaped\,comma`];
  assert.equal(cleanupPrompt(' , ' + expressions.join(' , , ') + ', ,'), expressions.join(', '));
});

test('standalone period items are removed without deleting prose stops, abbreviations, decimals or ellipses', () => {
  const input = ' ., cat, . , dog,  .\nDr. Lee watches. A dog waits...\n.\nAt .5 strength, v1.2 stays.\nU.S.A. signs.';
  assert.equal(cleanupPrompt(input), 'cat, dog\nDr. Lee watches. A dog waits...\n\nAt .5 strength, v1.2 stays.\nU.S.A. signs.');
  assert.equal(cleanupPrompt('cat . dog .'), 'cat. dog.');
  assert.equal(cleanupPrompt('..., ., …'), '..., …');
});

test('mixed period-comma separators retain the prose stop without touching decimals or protected syntax', () => {
  assert.equal(cleanupPrompt('A scene., trigger'), 'A scene. trigger');
  assert.equal(cleanupPrompt('deep dread. , , ta86_realityfracture'), 'deep dread. ta86_realityfracture');
  assert.equal(cleanupPrompt('Wait...,, another scene'), 'Wait..., another scene');
  assert.equal(cleanupPrompt('A scene . , trigger'), 'A scene. trigger');
  assert.equal(cleanupPrompt('A scene.,\nNext line.'), 'A scene.\nNext line.');
  assert.equal(cleanupPrompt('A scene.\nNext line.', { newlineMode: 'comma' }), 'A scene. Next line.');
  assert.equal(cleanupPrompt('1.2, .5, embedding:portrait.v2.pt, <lora:paint.v2:0.5>'), '1.2, .5, embedding:portrait.v2.pt, <lora:paint.v2:0.5>');
  const protectedPrompt = String.raw`(dark., blue:1.2), "text., exactly", <lora:a.,b:0.5>, https://example.com/a.,b, escaped\., next`;
  assert.equal(cleanupPrompt(protectedPrompt), protectedPrompt);
  assert.equal(cleanupPrompt('A scene., trigger', { cleanCommas: false }), 'A scene., trigger');
});

test('quoted text, escaped punctuation and URLs keep meaningful punctuation and spacing', () => {
  const input = '  "a  sign, . , text" , , \'a . phrase\', `literal,,`, https://example.com/a,b?q=1,2 , ';
  assert.equal(cleanupPrompt(input), '"a  sign, . , text", \'a . phrase\', `literal,,`, https://example.com/a,b?q=1,2');
  assert.equal(cleanupPrompt(String.raw`cat, \., dog, \,`), String.raw`cat, \., dog, \,`);
  assert.equal(cleanupPrompt("don't  change the person's expression."), "don't change the person's expression.");
});

test('Unicode cleanup preserves language shaping, emoji joiners, variation selectors and private-use characters', () => {
  const input = '\ufeff\u202eCafe\u0301\u200b\u0000\ufffd \ud800\ufdd0👩‍🎨 한글 می\u200cروم ✈️ \ue000';
  assert.equal(cleanupPrompt(input), 'Café 👩‍🎨 한글 می\u200cروم ✈️ \ue000');
  assert.equal(cleanupPrompt('ＡＢＣ'), 'ＡＢＣ');
  assert.equal(cleanupPrompt('ＡＢＣ', { unicodeForm: 'NFKC' }), 'ABC');
  assert.equal(cleanupPrompt('e\u0301', { unicodeForm: 'off' }), 'e\u0301');
});

test('cleanup options can preserve punctuation and spacing instead of silently forcing edits', () => {
  assert.equal(cleanupPrompt('cat, ., dog', { cleanStrayPeriods: false }), 'cat, ., dog');
  assert.equal(cleanupPrompt('cat,, dog', { cleanCommas: false }), 'cat,, dog');
  assert.equal(cleanupPrompt('  soft\t  light  ', { normalizeSpaces: false, trimEdges: false }), '  soft\t  light  ');
  assert.equal(cleanupPrompt('a\u200bb', { removeInvisible: false }), 'a\u200bb');
  assert.throws(() => cleanupPrompt('cat', { newlineMode: 'unknown' }), RangeError);
  assert.throws(() => cleanupPrompt('cat', { unicodeForm: 'NFD' }), RangeError);
  assert.throws(() => cleanupPrompt(null), TypeError);
});

test('repeating cleanup leaves its result unchanged, including syntax and marker-like user text', () => {
  const prompts = ['cat,,\n . , dog', '1,000, (cat:1.2), <lora:a:0.5>', 'Dr. Lee, . , in the U.S.A.', '\ue000AWIW_PROMPT_0\ue001, a ,, b'];
  for (const newlineMode of ['keep', 'comma', 'space']) for (const prompt of prompts) {
    const cleaned = cleanupPrompt(prompt, { newlineMode });
    assert.equal(cleanupPrompt(cleaned, { newlineMode }), cleaned);
  }
});

test('unfinished prompt expressions are preserved rather than guessing their punctuation', () => {
  const unfinished = '('.repeat(2000) + 'cat,, dog:1.2';
  assert.equal(cleanupPrompt('soft  light,, ' + unfinished), 'soft light, ' + unfinished);
});
