import { styleValues } from './reminique-style-fields.js';

const grades=(kind,prefix)=>({
  [prefix+'Brightness']:{kinds:[kind],title:['노출과 밝기','Exposure and brightness'],values:{
    brighter:[...styleValues.brighter,'brighter overall exposure'],dimmer:[...styleValues.dimmer,'darker overall exposure'],
  }},
  ...(kind==='image'?{photoTemperature:{kinds:[kind],title:['색온도','Temperature'],values:{
    warmer:[...styleValues.warmer,'warmer color tones'],cooler:[...styleValues.cooler,'cooler color tones'],
  }}}:{}),
  [prefix+'Contrast']:{kinds:[kind],title:['대비','Contrast'],values:{
    strongerContrast:[...styleValues.strongerContrast,'stronger contrast'],softerContrast:[...styleValues.softerContrast,'softer contrast'],
  }},
  [prefix+'Saturation']:{kinds:[kind],title:['채도','Saturation'],values:{
    richerColor:[...styleValues.richerColor,'higher saturation'],mutedColor:[...styleValues.mutedColor,'lower saturation'],
  }},
});

// Coded phrases only. No saved prompt, voice line or file name becomes
// part of another work. The UI and receipt verifier use the same suffix.
export const expressionFields={
  palette:{kinds:['image','video'],title:['색감','Palette'],values:{
    warmPalette:['따뜻한 색감','Warm palette','warm color palette'],
    coolPalette:['차가운 색감','Cool palette','cool color palette'],
  }},
  ...grades('image','photo'),
  ...grades('video','video'),
  atmosphere:{kinds:['image','video','music'],title:['분위기','Mood'],values:{
    serene:['차분한 분위기','Serene mood','a serene mood'],
    dreamlike:['몽환적인 분위기','Dreamlike mood','a dreamlike atmosphere'],
    wistful:['아련한 분위기','Wistful mood','a wistful mood'],
    tense:['긴장감','Tension','a tense atmosphere'],
    joyful:['경쾌한 분위기','Cheerful mood','a cheerful mood'],
  }},
  light:{kinds:['image','video'],title:['조명','Light'],values:{
    diffuse:['부드러운 빛','Soft light','soft diffused lighting'],
    backlight:['역광','Backlighting','backlighting'],
    hardLight:['강한 직사광','Hard light','hard directional light'],
  }},
  shot:{kinds:['image','video'],title:['구도','Shot'],values:{
    closeUp:['클로즈업','Close-up','a close-up shot'],
    wideShot:['와이드 숏','Wide shot','a wide shot'],
    fullBody:['전신 구도','Full body','a full-body shot'],
  }},
  camera:{kinds:['video'],title:['카메라','Camera'],values:{
    staticCamera:['고정 카메라','Static camera','a locked-off camera'],
    slowCamera:['느린 카메라 이동','Slow camera','slow camera movement'],
    fastCamera:['빠른 카메라 이동','Fast camera','fast camera movement'],
  }},
  instrument:{kinds:['music'],title:['악기','Instrument'],values:{
    piano:['피아노','Piano','piano'],guitar:['기타','Guitar','guitar'],
    violin:['바이올린','Violin','violin'],cello:['첼로','Cello','cello'],
    saxophone:['색소폰','Saxophone','saxophone'],flute:['플루트','Flute','flute'],
  }},
  dynamics:{kinds:['music'],title:['강약','Dynamics'],values:{
    build:['점차 고조','Gradual build','gradual crescendo'],
    fade:['점차 잦아듦','Gradual fade','gradual decrescendo'],
    even:['일정한 강약','Steady dynamics','steady dynamics'],
  }},
  delivery:{kinds:['voice'],title:['낭독 지시','Delivery'],values:{
    gentle:['다정하게','Gently','Speak in a gentle, caring tone.'],
    trembling:['떨리는 말투','Trembling','Speak with a trembling voice.'],
    cheerful:['밝고 경쾌하게','Cheerfully','Speak in a cheerful tone.'],
    solemn:['진중하게','Solemnly','Speak in a solemn tone.'],
    whisper:['속삭이듯','Whisper','Speak in a whisper.'],
  }},
  distance:{kinds:['sfx'],title:['소리의 거리','Sound distance'],values:{
    near:['가까이에서','Close up','close to the listener'],
    distant:['멀리서','Distant','far from the listener'],
  }},
};
export const isExpression=field=>Object.hasOwn(expressionFields,field);
export function expressionLabel({field,value},english=false){
  if(!isExpression(field)||!Object.hasOwn(expressionFields[field].values,value))return '';
  return expressionFields[field].values[value][english?1:0];
}
export function expressionSuffix(kind,items){
  const parts=[];
  for(const {field,value} of items){
    if(!expressionLabel({field,value})||!expressionFields[field].kinds.includes(kind))return '';
    parts.push(expressionFields[field].values[value][2]);
  }
  return parts.join(', ');
}
export function withExpression(kind,original,items){
  const suffix=expressionSuffix(kind,items);
  if(!suffix)return original;
  return original?original+(kind==='voice'||/[.!?。]$/.test(original)?' ':', ')+suffix:suffix;
}

// Only one direction may differ. The server chooses an alternative for
// each open field. The UI submits the field, never free-form replacement text.
export function varyExpression(items,field){
  if(!field)return items;
  const source=items.find(c=>c.field===field);
  if(!source||source.automatic||source.value===source.alternative||
     !expressionLabel({field,value:source.alternative}))return [];
  return items.map(c=>c===source?{...c,value:c.alternative,varied:true}:c);
}
