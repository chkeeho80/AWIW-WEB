import {CAPTION_TINTS,captionFade,captionRise,captionWords} from '../../shared/caption-looks.js';

const ease=n=>{const x=Math.min(1,Math.max(0,n));return x*x*(3-2*x)};
const span=text=>Object.assign(document.createElement('span'),{textContent:text});

/** The words of one caption in the picture, as the export will write them (backend/edit-video-captions.mjs). */
export class CaptionWords {
  key='';
  /** t: seconds since the caption began; long: how long it is said; linger: how long it stays after that; none: it stays; spoken: not sung. */
  draw(el,look,text,t,long,linger=/** @type {number|null} */(null),spoken=false){
    const key=look+'\n'+long+'\n'+spoken+'\n'+text,rise=captionRise(look,spoken);
    if(this.key!==key||this.el!==el||!el.firstElementChild){
      this.key=key;this.el=el;this.parts=[];
      el.replaceChildren(...captionWords(text,long,spoken).flatMap((line,row)=>[...row?['\n']:[],...line.flatMap((word,i)=>{
        const box=span(look==='hand'?'':word.text);
        if(look==='hand')word.letters.forEach((letter,n)=>{const one=span(letter);box.append(one);this.parts.push([one,word.at+word.long*n/(word.letters.length+1)])});
        else this.parts.push([box,word.at]);
        return i?[' ',box]:[box];
      })]));
    }
    for(const [part,at] of this.parts){
      const p=ease((t-at)/rise),{style}=part;
      if(look==='light'){
        const glow=p*(1-ease((t-at-.6)/1.4)*.55),rays=(size,alpha)=>`0 0 ${size*glow}em color-mix(in srgb,${CAPTION_TINTS.light} ${alpha*glow}%,transparent)`;
        style.color=`color-mix(in srgb,currentColor ${p*100}%,${CAPTION_TINTS.unlit})`;style.opacity=.5+.5*p;style.textShadow=rays(.35,95)+','+rays(.8,60);
      }else{style.opacity=p;if(look==='film')style.filter=p<1?`blur(${(1-p)*.14}em)`:''}
    }
    el.style.opacity=(look==='light'?ease(t/.3):1)*(linger===null?1:1-ease((t-long-linger+captionFade(linger))/captionFade(linger)));
  }
  clear(el){if(this.el){this.el=null;this.key='';el.style.opacity=''}}
}
