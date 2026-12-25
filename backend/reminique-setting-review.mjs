import { automaticTopics, durationBand, tempoBand } from './reminique-intent.mjs';
import { knownSettings, settingText } from './reminique-combinations.mjs';
import { parseLine } from './reminique-voice.mjs';
import { voiceCues, voiceFit } from '../shared/reminique-voice-line.js';

// Compare each remembered field independently. An explicit match belongs
// to the user too: don't display it again or learn it as our intervention.
export function settingReview(kind,idea,fixed={}){
  const text=settingText(idea);
  const known=knownSettings(kind,idea,fixed);
  const topics=automaticTopics(['imageShape','direction','duration','sound','tempo'],text);
  const direction=kind==='voice'?parseLine(idea).direction:'';
  function open(field,topic){
    if(Object.hasOwn(fixed,field)||Object.hasOwn(known,field))return false;
    if(field==='voice'||field==='instruction')return true;
    return topics.has(field==='seconds'?'duration':topic);
  }
  function offers(field,value,topic,prior,model){
    if(value==null||!open(field,topic))return false;
    if(field==='instruction'||field==='voice'){
      if(/기계음|무감정|감정.{0,6}없|무미건조|고함|소리치|소리\s*질|성난|격앙|\b(?:robotic|monotone|emotionless|shout\w*)\b/i.test(direction))return false;
      const cues=voiceCues(direction);
      if(cues.length&&(field!=='instruction'||!voiceFit(cues,'',value)))return false;
    }
    if(kind==='video'&&field==='seconds'&&value<5&&(model==='minimax-h3'||/minimax|\bh3\b|미니맥스/i.test(text)))return false;
    if(prior==null)return true;
    if(topic==='duration')return prior===durationBand(value);
    if(topic==='tempo')return prior===tempoBand(value);
    return false;
  }
  return {known,open,offers,text};
}
