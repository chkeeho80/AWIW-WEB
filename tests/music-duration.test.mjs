import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateMusicDuration } from '../src/music-duration.js';

const line = '오늘의 작은 기억을 품고 내일의 길로 걸어가';
const stanza = `[Verse]\n${Array(4).fill(line).join('\n')}`;
const song = Array(6).fill(stanza).join('\n\n');

test('lyric duration excludes section labels and needs actual sung text', () => {
  for (const lyrics of ['', '   ', '[Verse]\n[Chorus]\n[Outro]', '♪ --- …', null]) assert.equal(estimateMusicDuration({lyrics}), null);
  const bare = estimateMusicDuration({lyrics:line,style:'100 BPM'});
  const tagged = estimateMusicDuration({lyrics:`[Verse 2]\n${line}\n[Outro]`,style:'100 BPM'});
  assert.deepEqual(tagged,bare);
  assert.equal(tagged.lineCount,1);
});

test('full Korean songs get more room than the original two-minute prototype limit', () => {
  const result = estimateMusicDuration({lyrics:song,style:'Pop rock, 128 BPM'});
  assert.equal(result.lineCount,24); assert.equal(result.bpm,128); assert.equal(result.explicitTempo,true);
  assert.ok(result.minSeconds < result.maxSeconds);
  assert.ok(result.recommendedSeconds > result.maxSeconds);
  assert.ok(result.recommendedSeconds > 120);
  assert.equal(result.capped,false);
});

test('slower tempos and written repeats increase estimates without expanding labels', () => {
  const fast = estimateMusicDuration({lyrics:stanza,style:'128 BPM'}), slow = estimateMusicDuration({lyrics:stanza,style:'BPM: 72'});
  const repeated = estimateMusicDuration({lyrics:`${stanza}\n[Chorus]\n${Array(4).fill(line).join('\n')}`,style:'128 BPM'});
  assert.ok(slow.maxSeconds > fast.maxSeconds); assert.ok(repeated.maxSeconds > fast.maxSeconds);
  assert.equal(repeated.lineCount,8);
});

test('long single lines and mixed writing count, so whitespace cannot hide lyric volume', () => {
  const short = estimateMusicDuration({lyrics:'We find a way home tonight',style:'108 BPM'});
  const long = estimateMusicDuration({lyrics:Array(70).fill('We find a way home tonight').join(' '),style:'108 BPM'});
  assert.ok(long.recommendedSeconds > short.recommendedSeconds);
  assert.ok(estimateMusicDuration({lyrics:'우리의 music 기억 속 melody가 살아나',style:'108 BPM'}));
  assert.ok(estimateMusicDuration({lyrics:'Тихая ночь и новые мечты',style:'108 BPM'}));
});

test('missing or conflicting tempo remains an explicit assumption and instrumentals get room', () => {
  for (const style of ['', 'Dance, 8 BPM', '80 BPM then 160 BPM']) {
    const result = estimateMusicDuration({lyrics:stanza,style}); assert.equal(result.explicitTempo,false); assert.equal(result.bpm,100);
  }
  const instrumental = estimateMusicDuration({lyrics:`${stanza}\n[Instrumental]\n${stanza}`,style:'90 BPM'});
  const vocalOnly = estimateMusicDuration({lyrics:`${stanza}\n${stanza}`,style:'90 BPM'});
  assert.ok(instrumental.maxSeconds > vocalOnly.maxSeconds);
});

test('recommendations respect supported duration ceilings and expose clamping', () => {
  const limited = estimateMusicDuration({lyrics:song,limits:{min:.04,max:75}});
  assert.equal(limited.recommendedSeconds,75); assert.equal(limited.capped,true); assert.ok(limited.requestedSeconds > 75);
  const huge = estimateMusicDuration({lyrics:Array(200).fill(stanza).join('\n'),limits:{min:.04,max:1000}});
  assert.equal(huge.recommendedSeconds,900); assert.equal(huge.capped,true);
  const fractional = estimateMusicDuration({lyrics:stanza,limits:{min:.04,max:15.5}}); assert.equal(fractional.recommendedSeconds,15.5);
});

test('native tempo controls lyric estimates even when an earlier style has a different or ambiguous BPM', () => {
  const slow = estimateMusicDuration({lyrics:stanza,style:'Piano ballad, 120 BPM',bpm:30});
  const fast = estimateMusicDuration({lyrics:stanza,style:'Piano ballad, 120 BPM',bpm:270});
  assert.equal(slow.bpm,30); assert.equal(fast.bpm,270);
  assert.equal(slow.explicitTempo,true); assert.equal(fast.explicitTempo,true);
  assert.ok(slow.maxSeconds > fast.maxSeconds);
  assert.deepEqual(estimateMusicDuration({lyrics:stanza,style:'80 BPM then 160 BPM',bpm:72}),
    estimateMusicDuration({lyrics:stanza,style:'72 BPM'}));
  for (const bpm of [10,300]) {
    const result = estimateMusicDuration({lyrics:stanza,bpm});
    assert.equal(result.bpm,bpm); assert.equal(result.explicitTempo,true);
  }
});

test('invalid native tempo cannot silently become a style or default tempo', () => {
  for (const bpm of [0,9,301,-1,NaN,Infinity,30.5,'72',null]) {
    assert.equal(estimateMusicDuration({lyrics:stanza,style:'120 BPM',bpm}),null);
  }
  assert.deepEqual(estimateMusicDuration({lyrics:stanza,style:'80 BPM then 160 BPM',bpm:undefined}),
    estimateMusicDuration({lyrics:stanza,style:'80 BPM then 160 BPM'}));
});

test('ACE recommends a short lyric target while YuE2 and legacy callers retain a generous ceiling', () => {
  const input = {lyrics:'[Verse]\nStay here\nCome home',style:'Acoustic pop, 120 BPM',bpm:120};
  const legacy = estimateMusicDuration(input);
  const yue = estimateMusicDuration({...input,recipeId:'yue2'});
  assert.deepEqual(yue,legacy);
  assert.deepEqual(estimateMusicDuration({...input,recipeId:'unknown'}),legacy);
  assert.equal(yue.requestedSeconds,120);
  assert.equal(yue.recommendedSeconds,120);
  const ace = estimateMusicDuration({...input,recipeId:'ace-step-1.5'});
  // Two eight-beat lyric phrases plus the existing 48-beat instrumental/ending
  // allowance total 32 seconds at 120 BPM, rounded to a usable 35-second target.
  assert.equal(ace.requestedSeconds,35);
  assert.equal(ace.recommendedSeconds,35);
  assert.equal(ace.minSeconds,30);
  assert.equal(ace.maxSeconds,45);
  assert.ok(ace.minSeconds <= ace.recommendedSeconds && ace.recommendedSeconds <= ace.maxSeconds);
  assert.equal(ace.lineCount,yue.lineCount);
  assert.equal(ace.bpm,yue.bpm);
});

test('ACE target recommendations still account for tempo, written repeats and instrumental sections', () => {
  const input = {recipeId:'ace-step-1.5',lyrics:stanza,style:'Pop'};
  const fast = estimateMusicDuration({...input,bpm:128});
  const slow = estimateMusicDuration({...input,bpm:72});
  const repeated = estimateMusicDuration({...input,bpm:128,lyrics:`${stanza}\n[Chorus]\n${stanza}`});
  const instrumental = estimateMusicDuration({...input,bpm:128,lyrics:`${stanza}\n[Instrumental]\n${stanza}`});
  assert.ok(slow.recommendedSeconds > fast.recommendedSeconds);
  assert.ok(repeated.recommendedSeconds > fast.recommendedSeconds);
  assert.ok(instrumental.recommendedSeconds > repeated.recommendedSeconds);
  assert.equal(repeated.lineCount,8);
  for (const result of [fast,slow,repeated,instrumental]) {
    assert.ok(result.minSeconds <= result.requestedSeconds && result.requestedSeconds <= result.maxSeconds);
    assert.equal(result.requestedSeconds % 5,0);
  }
});

test('ACE targets obey native minimums and ceilings without changing YuE2 limits', () => {
  const short = {recipeId:'ace-step-1.5',lyrics:'Stay here\nCome home',bpm:120};
  const raised = estimateMusicDuration({...short,limits:{min:60,max:600}});
  assert.equal(raised.recommendedSeconds,60);
  assert.equal(raised.requestedSeconds,35);
  assert.equal(raised.capped,false, 'capped continues to describe an upper-limit constraint');
  for (const maximum of [20,20.5]) {
    const limited = estimateMusicDuration({...short,limits:{min:1,max:maximum}});
    assert.equal(limited.recommendedSeconds,maximum);
    assert.equal(limited.capped,true);
    assert.equal(limited.requestedSeconds,35);
  }
  const long = {recipeId:'ace-step-1.5',lyrics:Array(200).fill(stanza).join('\n'),bpm:120,limits:{min:1,max:1000}};
  assert.equal(estimateMusicDuration(long).recommendedSeconds,1000);
  assert.equal(estimateMusicDuration({...long,limits:{min:1,max:600}}).recommendedSeconds,600);
  assert.equal(estimateMusicDuration({...long,recipeId:'yue2'}).recommendedSeconds,900);
});

test('engine-specific estimates do not invent instrumental lengths or overwrite a manual caller draft', () => {
  for (const recipeId of ['yue2','ace-step-1.5']) {
    for (const lyrics of ['', '  ', '[Instrumental]\n[Outro]', '♪ --- …']) {
      assert.equal(estimateMusicDuration({recipeId,lyrics,bpm:120}),null);
    }
    const manual = Object.freeze({recipeId,lyrics:stanza,style:'Ballad, 72 BPM',bpm:72,
      maxDuration:17,durationAuto:false,limits:Object.freeze({min:1,max:600})});
    const snapshot = structuredClone(manual);
    const result = estimateMusicDuration(manual);
    assert.ok(result.recommendedSeconds > manual.maxDuration);
    assert.deepEqual(manual,snapshot);
    assert.equal(manual.maxDuration,17);
    assert.equal(manual.durationAuto,false);
  }
});
