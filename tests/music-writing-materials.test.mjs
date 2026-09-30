import test from 'node:test';
import assert from 'node:assert/strict';
import {
  musicThemeIdeas, musicThemeIdeaValues, musicMaterialChoices,
  musicStyles, randomMusicStyle, randomMusicMaterials,
  musicSoundChoices, musicSoundDefaults, restoreMusicSound,
  buildMusicStyle, randomMusicSound, mergeMusicSoundStyle, MUSIC_SOUND_VERSION,
} from '../src/music-writing-materials.js';

test('authored song ideas expose unique bilingual titles and coherent theme-hook pairs',()=>{
  assert.ok(musicThemeIdeas.length >= 18);
  assert.equal(new Set(musicThemeIdeas.map(item=>item.id)).size,musicThemeIdeas.length);
  for (const language of ['ko','en']) {
    assert.equal(new Set(musicThemeIdeas.map(item=>item.theme[language])).size,musicThemeIdeas.length);
    for (const item of musicThemeIdeas) {
      assert.ok(item[language].trim());
      assert.ok(item.theme[language].trim());
      assert.ok(item.keyphrase[language].trim());
      assert.deepEqual(musicThemeIdeaValues(item.id,language),{theme:item.theme[language],keyphrase:item.keyphrase[language],themeIdea:item.id});
    }
  }
  assert.deepEqual(musicThemeIdeaValues('missing'),{theme:'',keyphrase:'',themeIdea:''});
  assert.deepEqual(musicThemeIdeaValues({id:musicThemeIdeas[0].id},'ko'),musicThemeIdeaValues(musicThemeIdeas[0].id,'ko'));
});

test('repeat shuffles change an unlocked story and its paired hook without touching lyrics',()=>{
  const first=randomMusicMaterials({lyrics:'These authored words stay'},()=>0,'ko');
  const next=randomMusicMaterials(first,()=>0,'ko');
  assert.notEqual(next.theme,first.theme);
  assert.notEqual(next.keyphrase,first.keyphrase);
  assert.notEqual(next.themeIdea,first.themeIdea);
  assert.equal(next.lyrics,'These authored words stay');
  assert.deepEqual({theme:next.theme,keyphrase:next.keyphrase,themeIdea:next.themeIdea},musicThemeIdeaValues(next.themeIdea,'ko'));
});

test('all unlocked writing choices prefer a different choice and language stays predictable',()=>{
  const current={theme:'Manual but unlocked',keyphrase:'Manual but unlocked',mood:'tender',viewpoint:'first',progression:'scene',repetition:'none',language:'mixed'};
  const next=randomMusicMaterials(current,()=>0,'ko');
  for (const key of ['mood','viewpoint','progression','repetition']) {
    assert.notEqual(next[key],current[key]);
    assert.ok(musicMaterialChoices[key].includes(next[key]));
  }
  assert.notEqual(next.theme,current.theme);
  assert.notEqual(next.keyphrase,current.keyphrase);
  assert.equal(next.language,'mixed');
  assert.equal(randomMusicMaterials({},()=>.5,'ko').language,'ko');
  assert.equal(randomMusicMaterials({},()=>.5,'en').language,'en');
});

test('locked manual stories do not acquire an unrelated example hook',()=>{
  const blankHook=randomMusicMaterials({theme:'A rescue dog learning to trust',keyphrase:'',locks:{theme:true}},()=>.9,'en');
  assert.equal(blankHook.theme,'A rescue dog learning to trust');
  assert.equal(blankHook.keyphrase,'');
  assert.equal(blankHook.themeIdea,'');
  const authoredHook=randomMusicMaterials({...blankHook,keyphrase:'Your footsteps mean home'},()=>.1,'en');
  assert.equal(authoredHook.keyphrase,'Your footsteps mean home');
  assert.equal(authoredHook.theme,'A rescue dog learning to trust');
});

test('a locked catalogue theme receives only its own paired hook',()=>{
  const source=musicThemeIdeaValues('family-kitchen','ko');
  const next=randomMusicMaterials({...source,keyphrase:'',locks:{theme:true},language:'ko'},()=>.99,'ko');
  assert.equal(next.theme,source.theme);
  assert.equal(next.keyphrase,source.keyphrase);
  assert.equal(next.themeIdea,'family-kitchen');
});

test('a locked hook keeps its matching story and a manual hook is not paired with a random story',()=>{
  const source=musicThemeIdeaValues('night-drive','en');
  const next=randomMusicMaterials({...source,theme:'',locks:{keyphrase:true},language:'en'},()=>.5,'en');
  assert.equal(next.theme,source.theme);
  assert.equal(next.keyphrase,source.keyphrase);
  const manual=randomMusicMaterials({theme:'',keyphrase:'A dragon at my door',locks:{keyphrase:true}},()=>0,'en');
  assert.equal(manual.theme,'');
  assert.equal(manual.keyphrase,'A dragon at my door');
});

test('writing locks preserve exactly what the user chose and never mutate the saved object',()=>{
  const current={theme:'My own story',keyphrase:'My own chorus',mood:'calm',viewpoint:'second',progression:'open',repetition:'hook',language:'ko',locks:{theme:true,keyphrase:true,mood:true,viewpoint:true,progression:true,repetition:true,language:true}};
  const before=structuredClone(current);
  const next=randomMusicMaterials(current,()=>1,'en');
  for (const key of ['theme','keyphrase',...Object.keys(musicMaterialChoices)]) assert.equal(next[key],current[key]);
  assert.deepEqual(current,before);
  assert.notEqual(next.locks,current.locks);
});

test('incompatible locked catalogue theme and hook are preserved without claiming a paired idea',()=>{
  const first=musicThemeIdeaValues('last-train','en'),second=musicThemeIdeaValues('reunion','en');
  const next=randomMusicMaterials({...first,keyphrase:second.keyphrase,locks:{theme:true,keyphrase:true}},()=>0,'en');
  assert.equal(next.theme,first.theme);
  assert.equal(next.keyphrase,second.keyphrase);
  assert.equal(next.themeIdea,'');
});

test('random edge values stay inside authored catalogues',()=>{
  for (const sample of [-2,0,.5,1,NaN,Infinity]) {
    assert.ok(musicStyles.includes(randomMusicStyle(()=>sample)));
    assert.ok(musicThemeIdeas.some(item=>item.id===randomMusicMaterials({},()=>sample,'en').themeIdea));
  }
  assert.equal(randomMusicStyle(()=>1).id,'country');
});

test('sound restoration preserves a legacy manual style and does not invent a default song',()=>{
  const custom='My own genre, 137 BPM, whispered spoken words';
  const restored=restoreMusicSound(null,custom);
  assert.equal(restored.preset,'custom');
  assert.equal(buildMusicStyle(restored),custom);
  assert.equal(buildMusicStyle(restoreMusicSound()),'');
  assert.deepEqual(restoreMusicSound(),musicSoundDefaults);
  for (const preset of musicStyles) {
    const sound=restoreMusicSound(undefined,preset.text);
    assert.equal(sound.preset,preset.id);
    assert.equal(buildMusicStyle(sound),preset.text);
  }
});

test('sound restoration keeps supported saved settings and drops invalid choices or locks',()=>{
  const restored=restoreMusicSound({preset:'dance',vocals:'female',instruments:'bad',tempo:'fast',customStyle:'Keep my text',locks:{preset:true,vocals:true,tempo:1,unsafe:true}});
  assert.equal(restored.preset,'dance');
  assert.equal(restored.vocalist,'female');
  assert.equal(restored.vocals,'preset');
  assert.equal(restored.version,MUSIC_SOUND_VERSION);
  assert.equal(restored.instruments,'preset');
  assert.equal(restored.tempo,'fast');
  assert.deepEqual(restored.locks,{preset:true,vocalist:true});
  assert.equal(restored.customStyle,'Keep my text');
  assert.equal(restoreMusicSound({preset:'not-a-preset'},musicStyles[0].text).preset,musicStyles[0].id);
});

test('guided overrides replace the preset categories rather than accumulating conflicts',()=>{
  const style=buildMusicStyle({preset:'dance',vocalist:'male',vocals:'powerful',instruments:'piano',tempo:'slow'});
  assert.match(style,/Dance pop/);
  assert.match(style,/male powerful expressive lead vocals/);
  assert.match(style,/acoustic piano/);
  assert.match(style,/72 BPM/);
  assert.equal((style.match(/\bBPM\b/g)||[]).length,1);
  assert.doesNotMatch(style,/124 BPM|confident melodic vocals|four-on-the-floor|bright synth hooks/);
  assert.match(style,/soaring chorus/);
});

test('a voice-only override retains the preset instruments and tempo without duplicating voices',()=>{
  const style=buildMusicStyle({preset:'ballad',vocals:'duet'});
  assert.match(style,/Piano ballad/);
  assert.match(style,/a duet with two contrasting voices/);
  assert.match(style,/delicate piano, warm strings/);
  assert.match(style,/72 BPM/);
  assert.doesNotMatch(style,/expressive lead vocal/);
});

test('custom style remains verbatim even when guided ingredients were saved before switching modes',()=>{
  const custom='A sparse piano, breathy voice; let the tempo drift naturally.';
  assert.equal(buildMusicStyle({preset:'custom',customStyle:custom,vocals:'powerful',instruments:'electric',tempo:'fast'}),custom);
});

test('sound shuffle varies unlocked choices within a coherent genre arrangement',()=>{
  const first=randomMusicSound({preset:'ballad',locks:{preset:true}},()=>0);
  const second=randomMusicSound(first,()=>0);
  assert.equal(first.preset,'ballad');
  assert.equal(second.preset,'ballad');
  assert.notEqual(first.vocals,second.vocals);
  assert.notEqual(first.vocalist,second.vocalist);
  assert.notEqual(first.instruments,second.instruments);
  assert.notEqual(first.tempo,second.tempo);
  assert.ok(['preset','piano','strings'].includes(first.instruments));
  assert.ok(['preset','piano','strings'].includes(second.instruments));
  assert.ok(['preset','slow','relaxed'].includes(first.tempo));
  assert.ok(['preset','slow','relaxed'].includes(second.tempo));
  for (const result of [first,second]) for (const [key,choices] of Object.entries(musicSoundChoices)) assert.ok(choices.includes(result[key]));
});

test('sound shuffle respects manual locks and leaves the caller state intact',()=>{
  const current=restoreMusicSound({version:2,preset:'rock',vocalist:'mixedDuet',vocals:'airy',instruments:'jazz',tempo:'slow',customStyle:'My preserved sound',locks:{preset:true,vocalist:true,vocals:true,instruments:true,tempo:true}});
  const before=structuredClone(current);
  const next=randomMusicSound(current,()=>.75);
  assert.deepEqual(next,current);
  assert.deepEqual(current,before);
  assert.notEqual(next.locks,current.locks);
  const manual=randomMusicSound({preset:'custom',customStyle:'A deliberate personal style',locks:{preset:true}},()=>.5);
  assert.equal(buildMusicStyle(manual),'A deliberate personal style');
});

test('voice type and timbre are independent saved choices with only legacy voice-type locks migrated',()=>{
  assert.deepEqual(musicSoundChoices.vocalist,['preset','female','male','duet','mixedDuet']);
  assert.deepEqual(musicSoundChoices.vocals,['preset','warm','clear','airy','powerful','soulful','rhythmic']);
  for(const legacy of ['female','male','duet']){
    const input={preset:'ballad',vocals:legacy,locks:{vocals:true,instruments:true}};
    const before=structuredClone(input), restored=restoreMusicSound(input);
    assert.equal(restored.version,2);assert.equal(restored.vocalist,legacy);assert.equal(restored.vocals,'preset');
    assert.deepEqual(restored.locks,{vocalist:true,instruments:true});assert.deepEqual(input,before);
    assert.equal(buildMusicStyle(input),buildMusicStyle({version:2,preset:'ballad',vocalist:legacy}));
  }
  const timbre=restoreMusicSound({preset:'ballad',vocals:'warm',locks:{vocals:true}});
  assert.equal(timbre.vocalist,'preset');assert.equal(timbre.vocals,'warm');assert.deepEqual(timbre.locks,{vocals:true});
  const explicit=restoreMusicSound({version:2,preset:'rnb',vocalist:'female',vocals:'soulful',locks:{vocalist:true,vocals:true}});
  assert.equal(explicit.vocalist,'female');assert.equal(explicit.vocals,'soulful');
  assert.deepEqual(explicit.locks,{vocalist:true,vocals:true});
});

test('named styles combine each singer type with its selected tone without conflicting lead directives',()=>{
  for(const vocalist of ['female','male','duet','mixedDuet'])for(const vocals of ['warm','clear','airy','powerful','soulful','rhythmic']){
    const style=buildMusicStyle({version:2,preset:'ballad',vocalist,vocals});
    assert.match(style,/Piano ballad/);assert.match(style,/delicate piano, warm strings/);assert.match(style,/72 BPM/);
    assert.doesNotMatch(style,/expressive lead vocal,.*lead vocal/);
    if(vocalist==='female')assert.match(style,/female/);
    if(vocalist==='male')assert.match(style,/\bmale\b/);
    if(vocalist==='duet')assert.match(style,/two contrasting voices/);
    if(vocalist==='mixedDuet')assert.match(style,/male and female vocal duet/);
    if(vocals==='rhythmic')assert.match(style,/rhythmic verses and melodic sung hooks/);
    else assert.match(style,new RegExp(vocals));
  }
});

test('legacy custom dormant voice controls never become new edits during restoration',()=>{
  const text='A female soulful singer over electric piano, deep bass, 82 BPM.';
  const saved={preset:'custom',customStyle:text,vocals:'male',locks:{vocals:true,preset:true}};
  const restored=restoreMusicSound(saved);
  assert.equal(restored.vocalist,'preset');assert.equal(restored.vocals,'preset');assert.equal(buildMusicStyle(restored),text);
  assert.equal(restored.locks.preset,true);assert.equal(restored.locks.vocalist,undefined);assert.equal(restored.locks.vocals,undefined);
  assert.equal(buildMusicStyle({preset:'custom',customStyle:text,vocals:'powerful',locks:{vocals:true}}),text);
});

test('custom voice overrides preserve the authored musical prose and change only known conflicting voice directions',()=>{
  const text='Contemporary soul and R&B, female airy lead vocals, warm electric piano and deep bass, laid-back pocket drums, 82 BPM.';
  const sound={version:2,preset:'custom',customStyle:text,vocalist:'male',vocals:'warm'};
  const actual=buildMusicStyle(sound);
  assert.match(actual,/Contemporary soul and R&B/);assert.match(actual,/warm electric piano and deep bass/);
  assert.match(actual,/laid-back pocket drums, 82 BPM/);assert.doesNotMatch(actual,/\bfemale\b|\bairy\b/);
  assert.match(actual,/Vocal direction: male lead vocals; warm intimate vocal tone\.$/);
  assert.equal(sound.customStyle,text);
  assert.equal(buildMusicStyle({...sound,customStyle:actual}),actual,'Recompiling an already managed style is idempotent');
});

test('custom singer type and timbre overrides retain whichever part of the incoming voice remains unlocked',()=>{
  const onlySinger=mergeMusicSoundStyle({version:2,preset:'custom',vocalist:'female',vocals:'warm',locks:{vocalist:true}},'Jazz lounge, male raspy lead vocals, upright bass, brushed drums, 96 BPM.');
  assert.equal(onlySinger.sound.vocalist,'female');assert.equal(onlySinger.sound.vocals,'preset');
  assert.deepEqual(onlySinger.sound.locks,{vocalist:true});
  assert.doesNotMatch(onlySinger.style,/\bmale\b|warm intimate/);assert.match(onlySinger.style,/raspy lead vocals/);
  assert.match(onlySinger.style,/female lead vocals/);assert.match(onlySinger.style,/upright bass, brushed drums, 96 BPM/);
  const onlyTone=mergeMusicSoundStyle({version:2,preset:'custom',vocalist:'male',vocals:'warm',locks:{vocals:true}},'Jazz lounge, female airy lead vocals, upright bass, brushed drums, 96 BPM.');
  assert.equal(onlyTone.sound.vocalist,'preset');assert.equal(onlyTone.sound.vocals,'warm');
  assert.deepEqual(onlyTone.sound.locks,{vocals:true});
  assert.match(onlyTone.style,/female lead vocals/);assert.doesNotMatch(onlyTone.style,/\bmale\b|\bairy\b/);
  assert.match(onlyTone.style,/warm intimate vocal tone/);
});

test('merging a new AI style keeps explicit voice locks while accepting new genre instruments and tempo',()=>{
  const old={version:2,preset:'rock',vocalist:'female',vocals:'clear',locks:{vocalist:true,vocals:true}};
  const before=structuredClone(old), input='Dream pop, male soulful vocals, reverb guitars and synth pads, unhurried percussion, 88 BPM.';
  const merged=mergeMusicSoundStyle(old,input);
  assert.equal(merged.sound.preset,'custom');assert.equal(merged.sound.customStyle,input);assert.deepEqual(old,before);
  assert.match(merged.style,/Dream pop/);assert.match(merged.style,/reverb guitars and synth pads/);assert.match(merged.style,/88 BPM/);
  assert.doesNotMatch(merged.style,/Pop rock|128 BPM|\bmale\b|\bsoulful\b/);
  assert.match(merged.style,/female lead vocals; clear conversational vocal tone/);
  assert.equal(mergeMusicSoundStyle(merged.sound,merged.style).style,merged.style);
});

test('managed voice directives preserve incoming unlocked gender or timbre without accumulating repeated directions',()=>{
  const maleWarm='Jazz lounge, upright bass, 96 BPM.\nVocal direction: male lead vocals; warm intimate vocal tone.';
  const femaleOnly=mergeMusicSoundStyle({version:2,preset:'custom',vocalist:'female',locks:{vocalist:true}},maleWarm);
  assert.match(femaleOnly.style,/warm intimate vocal tone/);assert.match(femaleOnly.style,/female lead vocals/);assert.doesNotMatch(femaleOnly.style,/\bmale\b/);
  assert.equal((femaleOnly.style.match(/Vocal direction:/g)||[]).length,1);
  assert.equal(mergeMusicSoundStyle(femaleOnly.sound,femaleOnly.style).style,femaleOnly.style);
  const toneOnly=mergeMusicSoundStyle({version:2,preset:'custom',vocals:'airy',locks:{vocals:true}},maleWarm);
  assert.match(toneOnly.style,/male lead vocals/);assert.match(toneOnly.style,/airy gentle vocal tone/);assert.doesNotMatch(toneOnly.style,/warm intimate/);
  assert.equal(mergeMusicSoundStyle(toneOnly.sound,toneOnly.style).style,toneOnly.style);
  const unknownTone=mergeMusicSoundStyle({version:2,preset:'custom',vocalist:'female',locks:{vocalist:true}},'Folk, mandolin, 84 BPM.\nVocal direction: male raspy lead vocals.');
  assert.match(unknownTone.style,/raspy lead vocals/);assert.doesNotMatch(unknownTone.style,/\bmale\b/);
  assert.equal(mergeMusicSoundStyle(unknownTone.sound,unknownTone.style).style,unknownTone.style);
});

test('restoring media recipes and incoming styles without explicit overrides remains exactly lossless',()=>{
  const style='  Dream pop; reverb guitar, 88 BPM.\nVocal direction: female lead vocals; airy gentle vocal tone.  ';
  assert.equal(buildMusicStyle(restoreMusicSound(undefined,style)),style);
  const old=restoreMusicSound({version:2,preset:'rock',vocalist:'male',vocals:'powerful'});
  assert.equal(mergeMusicSoundStyle(old,style).style,style);
  assert.equal(buildMusicStyle({version:2,preset:'custom',customStyle:style}),style);
});

test('custom overlays handle standard solos and duets while preserving instrumental duets and narrative words',()=>{
  for(const voice of ['female melodic lead vocals','male and female duet vocals','a duet with two contrasting voices and gentle vocal harmonies','a male and female vocal duet']){
    const style=buildMusicStyle({version:2,preset:'custom',customStyle:`Acoustic pop, ${voice}, a duet of piano and flute, a female protagonist waits at the station, 90 BPM.`,vocalist:'male'});
    assert.match(style,/a duet of piano and flute/);assert.match(style,/a female protagonist waits at the station/);
    assert.doesNotMatch(style,/female melodic lead vocals|male and female duet|two contrasting voices|female vocal duet/);
    assert.match(style,/Vocal direction: male lead vocals/);
  }
  const duet=buildMusicStyle({version:2,preset:'custom',customStyle:'Piano ballad, solo female expressive lead vocals, warm strings, 72 BPM.',vocalist:'mixedDuet'});
  assert.doesNotMatch(duet,/\bsolo\b|solo female/);assert.match(duet,/male and female vocal duet/);assert.match(duet,/expressive lead vocals/);
});

test('compatible negative voice instructions and voice samples remain prose while direct contradictory negatives are replaced safely',()=>{
  const text='Jazz, no male vocals, female vocal samples, warm strings, no saxophone, 96 BPM.';
  const female=buildMusicStyle({version:2,preset:'custom',customStyle:text,vocalist:'female',vocals:'airy'});
  assert.match(female,/no male vocals/);assert.match(female,/female vocal samples/);assert.match(female,/warm strings, no saxophone, 96 BPM/);
  assert.doesNotMatch(female,/no vocals/);
  const male=buildMusicStyle({version:2,preset:'custom',customStyle:text,vocalist:'male'});
  assert.doesNotMatch(male,/no male vocals|no vocals/);assert.match(male,/female vocal samples/);assert.match(male,/no saxophone/);
  const samples=buildMusicStyle({version:2,preset:'custom',customStyle:'Soul, no male vocal/female vocal samples, electric piano, 82 BPM.',vocalist:'female'});
  assert.match(samples,/no male vocal\/female vocal samples/);assert.match(samples,/electric piano, 82 BPM/);
  const arrangement=buildMusicStyle({version:2,preset:'custom',customStyle:'Dance pop, female airy vocal chops, a cello with dark timbre, male powerful vocals, 124 BPM.',vocalist:'female',vocals:'warm'});
  assert.match(arrangement,/female airy vocal chops/);assert.match(arrangement,/a cello with dark timbre/);
  assert.doesNotMatch(arrangement,/male powerful vocals/);assert.match(arrangement,/female lead vocals; warm intimate vocal tone/);
  const alternateTail=buildMusicStyle({version:2,preset:'custom',customStyle:'Jazz, upright bass, 96 BPM.\nVocal direction: female lead vocals; airy gentle timbre.  ',vocals:'warm'});
  assert.match(alternateTail,/female lead vocals/);assert.doesNotMatch(alternateTail,/airy gentle/);
  assert.equal((alternateTail.match(/Vocal direction:/g)||[]).length,1);
  const positiveVoice=buildMusicStyle({version:2,preset:'custom',customStyle:'Jazz, no vocals, no female singing, no vocal samples, piano, 96 BPM.',vocalist:'male',vocals:'warm'});
  assert.doesNotMatch(positiveVoice,/no vocals/);assert.match(positiveVoice,/no female singing/);assert.match(positiveVoice,/no vocal samples/);
  assert.match(positiveVoice,/piano, 96 BPM/);assert.match(positiveVoice,/male lead vocals; warm intimate vocal tone/);
});

test('voice controls alone never fill an empty style or enable an empty incoming draft',()=>{
  for(const vocalist of musicSoundChoices.vocalist)for(const vocals of musicSoundChoices.vocals){
    assert.equal(buildMusicStyle({version:2,preset:'custom',customStyle:'',vocalist,vocals}),'');
  }
  const previous={version:2,preset:'ballad',vocalist:'female',vocals:'warm',locks:{vocalist:true,vocals:true}};
  const empty=mergeMusicSoundStyle(previous,'');assert.equal(empty.style,'');assert.equal(empty.sound.customStyle,'');
  assert.equal(empty.sound.vocalist,'female');assert.equal(empty.sound.vocals,'warm');
});

test('random presets vary voice type and timbre independently and keep their own locks',()=>{
  const vocalistLocked=randomMusicSound({version:2,preset:'rnb',vocalist:'female',vocals:'soulful',locks:{preset:true,vocalist:true}},()=>0);
  assert.equal(vocalistLocked.vocalist,'female');assert.notEqual(vocalistLocked.vocals,'soulful');
  const timbreLocked=randomMusicSound({version:2,preset:'rnb',vocalist:'female',vocals:'soulful',locks:{preset:true,vocals:true}},()=>0);
  assert.notEqual(timbreLocked.vocalist,'female');assert.equal(timbreLocked.vocals,'soulful');
  for(const sample of [-2,0,.5,1,NaN,Infinity]){
    const sound=randomMusicSound({version:2,preset:'rnb'},()=>sample);
    for(const [key,choices]of Object.entries(musicSoundChoices))assert.ok(choices.includes(sound[key]));
  }
});
