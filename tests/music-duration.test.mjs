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
