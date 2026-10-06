import test from 'node:test';
import assert from 'node:assert/strict';
import { imageEditInstruction } from '../backend/comfy-image-edit-prompts.mjs';

test('native removal describes a cleared background rather than leaving an unconstrained generative hole', () => {
  const prompt = imageEditInstruction({ engine: 'native-inpaint', operation: 'remove',
    replacementPrompt: 'A colorful toy truck left from the previous modification' });
  assert.match(prompt, /empty, unoccupied area/);
  assert.match(prompt, /only the continuation of the surrounding background/);
  assert.match(prompt, /removed subject and its shadow are absent/);
  assert.match(prompt, /No replacement subject, object or decoration/);
  assert.match(prompt, /Consistent perspective, materials and lighting/);
  assert.doesNotMatch(prompt, /toy truck|<image\d+>|table|wood|teapot/i,
    'removal must neither reuse inactive replacement text nor prescribe one regression scene');
});

test('native removal keeps the user scene as context without allowing it to replace the clearing objective', () => {
  const scenePrompt = 'A softly lit stone wall with continuous grout lines.';
  const prompt = imageEditInstruction({ engine: 'native-inpaint', operation: 'remove', scenePrompt });
  assert.ok(prompt.startsWith(scenePrompt), 'Union receives the completed target scene before local clearing constraints');
  assert.match(prompt, /No replacement subject, object or decoration occupies the cleared area/);
  assert.equal(prompt.split(scenePrompt).length - 1, 1, 'explicit scene context is retained exactly once');
});

test('native removal retains other subjects in the supplied completed scene', () => {
  const scenePrompt = 'A blue chair beside a continuous stone wall, with warm evening light.';
  const prompt = imageEditInstruction({ engine: 'native-inpaint', operation: 'remove', scenePrompt });
  assert.ok(prompt.startsWith(`${scenePrompt}\n`));
  assert.match(prompt, /No replacement subject, object or decoration occupies the cleared area/);
  assert.doesNotMatch(prompt, /no subjects anywhere|empty scene|<image\d+>/i);
});

for (const operation of ['modify', 'add', 'replace']) {
  test(`native ${operation} still describes requested content instead of forcing an empty result`, () => {
    const prompt = imageEditInstruction({ engine: 'native-inpaint', operation,
      replacementPrompt: 'A blue ceramic vase', scenePrompt: 'Warm window light' });
    assert.match(prompt, /Warm window light\nA blue ceramic vase/);
    assert.doesNotMatch(prompt, /empty, unoccupied|removed subject|No replacement/);
  });
}

test('reference removal retains its source-and-mask edit instructions', () => {
  const prompt = imageEditInstruction({ engine: 'reference-edit', operation: 'remove',
    scenePrompt: 'A softly lit stone wall.', replacementPrompt: 'Inactive replacement description' });
  assert.match(prompt, /Remove the masked object and its shadow from <image1>/);
  assert.match(prompt, /<image2> marks what to remove/);
  assert.match(prompt, /Reconstruct the empty background naturally/);
  assert.match(prompt, /Scene and background context: A softly lit stone wall\./);
  assert.doesNotMatch(prompt, /Inactive replacement description/);
});
