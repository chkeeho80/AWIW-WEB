// How the captions of a film look and how their words come in. The screen draws them from this and the export writes them
// from this (backend/edit-video-captions.mjs), so what is seen while editing is what is burned in.
// size: of the shorter side of the picture. high: the words stand this far below the top edge instead of above the bottom.
// narrow: how wide its letters are beside usual ones.
export const CAPTION_LOOKS=Object.freeze({
  plain:{font:'default',color:'#FFFFFF',size:.047},
  film:{font:'maruburi',color:'#F8EEDC',size:.059},
  hand:{font:'kimjungchul',color:'#F3F8FF',size:.076,high:.032,narrow:.78},
  light:{font:'maruburi',color:'#FFE0A8',size:.059},
});
/** What the looks are called: [Korean, English]. */
export const CAPTION_LOOK_NAMES=Object.freeze({plain:['기본','Plain'],film:['필름','Film'],hand:['손글씨','Handwriting'],light:['불빛','Lamplight']});
/** How long a word (film, light) or a letter (hand) takes to come in, in seconds. */
const RISE={film:.65,hand:.22,light:.45};
/** For a line that is spoken: a short answer was gone before its slow words had come. */
export const captionRise=(look,spoken)=>RISE[look]*(spoken?.35:1);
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
  const fontSize=Math.max(8,Math.min(256,Math.round(Math.min(width,height)*size)));
  return {color,fontSize,position:high?{x:.5,y:Math.round((high+2*1.3*fontSize/height)*1000)/1000}:null};
}
/** The captions in another look. What the person set by hand (colour, size, place) stays; what came with the look before goes. */
export function withCaptionLook(subs,look,size){
  return {...taken(untouched(subs,size),captionLookOwn(captionLook(subs),size),captionLookOwn(look,size)),look};
}
/** The captions when the picture becomes another size: what came with the look goes along, what was set by hand stays. */
export const captionsAtSize=(subs,was,size)=>taken(subs,captionLookOwn(captionLook(subs),was),captionLookOwn(captionLook(subs),size));
/** The first captions of a film: as large as belongs to its picture. */
export const firstCaptions=(subs,size)=>captionLook(subs)==='plain'?untouched(subs,size):subs;
const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b);
const taken=(subs,was,next)=>({...subs,...Object.fromEntries(Object.keys(next).filter(key=>same(subs[key],was[key])).map(key=>[key,next[key]]))});
/** 36 is what settings begin with, before there is a picture to measure by. */
const untouched=(subs,size)=>captionLook(subs)==='plain'&&subs.fontSize===36?{...subs,fontSize:captionLookOwn('plain',size).fontSize}:subs;

/**
 * The captions as they stand in the picture, where two are said at once: plain ones stand under each other for as long as both
 * are said; in the looks, whose words come in one by one, the next one takes the place of the one before. `at`: which caption it is.
 */
export function standingCaptions(cues,plain){
  const rows=cues.map((cue,at)=>({...cue,at})).sort((a,b)=>a.start-b.start);
  if(!rows.some((row,i)=>i&&row.start<rows[i-1].end))return rows;
  if(!plain)return rows.reduce((all,row)=>{
    const last=all.at(-1);
    if(last&&row.start-last.start<.05)all[all.length-1]={...last,end:Math.max(last.end,row.end),text:last.text+'\n'+row.text};
    else{if(last)last.end=Math.min(last.end,row.start);all.push(row)}
    return all;
  },[]);
  const times=[...new Set(rows.flatMap(row=>[row.start,row.end]))].sort((a,b)=>a-b),out=[];
  for(const [i,start] of times.slice(0,-1).entries()){
    const on=rows.filter(row=>row.start<=start&&row.end>start);
    if(on.length)out.push({start,end:times[i+1],text:on.map(row=>row.text).join('\n'),at:on.at(-1).at});
  }
  return out;
}

/** The lines of a caption, each word with when it begins (`at`, from the beginning of the caption) and how long it is said. Words that are sung go
 * with the song over the whole caption; those of a line that is `spoken` stand almost at once, to be read. */
export function captionWords(text,seconds,spoken=false){
  const lines=text.split('\n').map(line=>line.split(/\s+/u).filter(Boolean).map(word=>({text:word,letters:captionLetters(word)})));
  const all=lines.flat().reduce((sum,word)=>sum+word.letters.length+1,0);
  let at=0;
  for(const word of lines.flat()){
    const share=(spoken?Math.min(seconds,.35):seconds)*SUNG*(word.letters.length+1)/all;
    word.at=at;word.long=share;at+=share;
  }
  return lines;
}
/** How long a caption lingers after its end: not into the next one. */
export const captionLinger=(cues,i)=>Math.max(0,Math.min(LINGER,(cues[i+1]?.start??Infinity)-cues[i].end));
export const captionFade=linger=>linger+FADE;

const wide=/[\u1100-\u11ff\u2e80-\ud7ff\uf900-\ufaff\uff00-\uff60]/u;
/** How wide a line is, in heights of its letters. */
export const captionAcross=text=>[...text].reduce((sum,letter)=>sum+(wide.test(letter)?.95:.47),0);
/** How much fits on one line of a picture this wide, in heights of its letters. */
export const captionRoom=(subs,width)=>.92*width/subs.fontSize/(CAPTION_LOOKS[captionLook(subs)].narrow||1);
/** A line broken so that it fits `room`: near the middle, at a comma where there is one. */
export function captionBreak(text,room){
  const all=captionAcross(text);
  if(all<=room)return text;
  let best=-1,cost=Infinity;
  for(let i=0;i<text.length;i++)if(text[i]===' '){
    const off=Math.abs(captionAcross(text.slice(0,i))-all/2)/all-(/[,.!?，。、]/u.test(text[i-1])?.2:0);
    if(off<cost){cost=off;best=i}
  }
  return best<0?text:captionBreak(text.slice(0,best),room)+'\n'+captionBreak(text.slice(best+1),room);
}
/** The lines a person wrote: no empty ones, and no [Verse] marks, which nobody sings. */
export const lyricRows=text=>String(text||'').split(/\r?\n/u).map(row=>row.trim()).filter(row=>row&&!/^\[[^\]]{1,40}\]$/u.test(row));
