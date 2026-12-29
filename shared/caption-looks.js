// How the captions of a film look and how their words come in. The screen draws them from this and the export writes them
// from this (backend/edit-video-captions.mjs), so what is seen while editing is what is burned in.
// size: of the shorter side of the picture. high: the words stand this far below the top edge instead of above the bottom.
// narrow: how wide its letters are beside usual ones.
export const CAPTION_LOOKS=Object.freeze({
  plain:{font:'default',color:'#FFFFFF'},
  film:{font:'maruburi',color:'#F8EEDC',size:.059},
  hand:{font:'kimjungchul',color:'#F3F8FF',size:.076,high:.032,narrow:.78},
  light:{font:'maruburi',color:'#FFE0A8',size:.059},
});
/** What the looks are called: [Korean, English]. */
export const CAPTION_LOOK_NAMES=Object.freeze({plain:['기본','Plain'],film:['필름','Film'],hand:['손글씨','Handwriting'],light:['불빛','Lamplight']});
/** How long a word (film, light) or a letter (hand) takes to come in, in seconds. */
export const CAPTION_RISE={film:.65,hand:.22,light:.45};
/** Colours that belong to a look and not to the person's own colour. */
export const CAPTION_TINTS={hand:'#A9C6EE',unlit:'#C8CDD8',light:'#FF9C40'};
// The last word is there a little before the caption ends; after its end the caption lingers and fades, unless the next one begins.
const SUNG=.86,LINGER=.5,FADE=.1;
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
export const captionLetters=word=>[...graphemes.segment(word)].map(part=>part.segment);
export const captionLook=subs=>CAPTION_LOOKS[subs.look]?subs.look:'plain';

/** What a look brings along for a picture of this size. */
export function captionLookOwn(look,{width,height}){
  const {color,size,high}=CAPTION_LOOKS[look];
  if(!size)return {color,fontSize:36,position:null};
  const fontSize=Math.max(8,Math.min(256,Math.round(Math.min(width,height)*size)));
  return {color,fontSize,position:high?{x:.5,y:Math.round((high+2*1.3*fontSize/height)*1000)/1000}:null};
}
/** The captions in another look. What the person set by hand (colour, size, place) stays; what came with the look before goes. */
export function withCaptionLook(subs,look,size){
  const was=captionLookOwn(captionLook(subs),size),next=captionLookOwn(look,size),same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b);
  return {...subs,look,...Object.fromEntries(Object.keys(next).filter(key=>same(subs[key],was[key])).map(key=>[key,next[key]]))};
}

/** The lines of a caption, each word with when it begins (`at`, from the beginning of the caption) and how long it is said. */
export function captionWords(text,seconds){
  const lines=text.split('\n').map(line=>line.split(/\s+/u).filter(Boolean).map(word=>({text:word,letters:captionLetters(word)})));
  const all=lines.flat().reduce((sum,word)=>sum+word.letters.length+1,0);
  let at=0;
  for(const word of lines.flat()){
    const share=seconds*SUNG*(word.letters.length+1)/all;
    word.at=at;word.long=share;at+=share;
  }
  return lines;
}
/** How long a caption lingers after its end: not into the next one. */
export const captionLinger=(cues,i)=>Math.max(0,Math.min(LINGER,(cues[i+1]?.start??Infinity)-cues[i].end));
export const captionFade=linger=>linger+FADE;

const wide=/[\u1100-\u11ff\u2e80-\ud7ff\uf900-\ufaff\uff00-\uff60]/u;
const across=text=>[...text].reduce((sum,letter)=>sum+(wide.test(letter)?.95:.47),0);
/** How much fits on one line of a picture this wide, in heights of its letters. */
export const captionRoom=(subs,width)=>.92*width/subs.fontSize/(CAPTION_LOOKS[captionLook(subs)].narrow||1);
/** A line broken so that it fits `room`: near the middle, at a comma where there is one. */
export function captionBreak(text,room){
  const all=across(text);
  if(all<=room)return text;
  let best=-1,cost=Infinity;
  for(let i=0;i<text.length;i++)if(text[i]===' '){
    const off=Math.abs(across(text.slice(0,i))-all/2)/all-(/[,.!?，。、]/u.test(text[i-1])?.2:0);
    if(off<cost){cost=off;best=i}
  }
  return best<0?text:captionBreak(text.slice(0,best),room)+'\n'+captionBreak(text.slice(best+1),room);
}
/** The lines a person wrote: no empty ones, and no [Verse] marks, which nobody sings. */
export const lyricRows=text=>String(text||'').split(/\r?\n/u).map(row=>row.trim()).filter(row=>row&&!/^\[[^\]]{1,40}\]$/u.test(row));
