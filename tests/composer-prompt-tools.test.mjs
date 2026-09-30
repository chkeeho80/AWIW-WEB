import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPromptTrigger, insertPromptTriggers, relativeOutputFolder } from '../src/composer-prompt-tools.js';

test('insertion respects phrase boundaries, weight syntax, case and prompt punctuation',()=>{
  assert.equal(hasPromptTrigger('a cathedral','cat'),false);
  assert.equal(hasPromptTrigger('(Paper Art:1.2), a fox','paper art'),true);
  assert.equal(hasPromptTrigger('paper\n  art','paper art'),true);
  assert.equal(hasPromptTrigger('artist(foo)+','artist(foo)+'),true);
  assert.equal(insertPromptTriggers('A fox.',['paper art','PAPER ART','ink']),'A fox. paper art, ink');
  assert.equal(insertPromptTriggers('cathedral,',['cat','ink']),'cathedral, cat, ink');
  assert.equal(insertPromptTriggers('A fox, (paper art:1.2)',['paper art']),'A fox, (paper art:1.2)');
  assert.equal(insertPromptTriggers('',[undefined,'','fox']),'fox');
  assert.equal(insertPromptTriggers('red,blue',['red, blue']),'red,blue');
});

test('folder picker converts only descendants of the exact output root',()=>{
  assert.equal(relativeOutputFolder('D:\\Output','D:\\Output\\Portraits\\Day 1'),'Portraits/Day 1');
  assert.equal(relativeOutputFolder('D:/Output/','d:/output'),'.');
  assert.equal(relativeOutputFolder('D:/Output','D:/OutputBackup'),null);
  assert.equal(relativeOutputFolder('D:/Output','E:/Output/Photos'),null);
  assert.equal(relativeOutputFolder('D:/Output','D:/Output/../Other'),null);
  assert.equal(relativeOutputFolder('/output','/Output/Photos'),null);
  assert.equal(relativeOutputFolder('/','/Photos'),'Photos');
  assert.equal(relativeOutputFolder('\\\\host\\output','\\\\HOST\\output\\Photos'),'Photos');
});
