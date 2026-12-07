import * as z from 'zod/v4';
import {createHttpTool,readonlyHints} from './tool-support.mjs';

// Create › Voice › Find a character voice: the video model (FastH3) makes a character say one line in three voices, and one is kept
// as the character's own voice (the same voice the Director canvas keeps). The same owner and routes as the manual screen.
const characterId=z.string().regex(/^[A-Za-z0-9_-]{1,120}$/),auditionId=z.string().regex(/^voice_audition_[a-f0-9-]{36}$/);
const line=z.string().min(1).max(160).describe('The Korean line the character says, short: one or two sentences.');
const direction=z.strictObject({label:z.string().min(1).max(60).describe('Short name of the voice in the person\'s language, e.g. 밝고 가볍고 빠른 젊은 목소리.'),how:z.string().min(1).max(200).describe('In English, how the line is said: manner, pace, feeling, starting with an adverb.'),voice:z.string().min(1).max(200).describe('In English, the voice itself: pitch, texture, age.')});
export function createAppVoiceCharacterTools(http){
  const tools=[],enc=encodeURIComponent,base='/api/voice-character';
  const add=(suffix,title,description,shape,request,{read=false,idempotent=false}={})=>tools.push(createHttpTool(http,{name:'app_voice_character_'+suffix,title,description,inputSchema:z.strictObject(shape),request,
    annotations:read?readonlyHints:{readOnlyHint:false,destructiveHint:false,idempotentHint:idempotent,openWorldHint:false},appEffect:{domain:'voice',action:'character-voice-'+suffix,confirmation:'none',summary:title}}));
  add('list','List characters for a voice','List Character Studio characters with approved pictures, with whether each already has a voice of their own (ownVoice, with the line it was kept from).',{},()=>({path:base+'/characters'}),{read:true});
  add('directions','Propose three voices for a character','Ask the local AI writer for three clearly different voices that fit the character, for one line. Falls back to three default voices when the local AI is not ready (by: default). Show them to the person, change them if asked, then start an audition with them.',{characterId,line,wish:z.string().max(300).optional().describe('What the person wants from the voice, in their words.')},x=>({method:'POST',path:base+'/directions',body:x}));
  add('audition_start','Make three voice candidates','Start an audition: FastH3 makes three short videos of the character saying the line, one per voice (about 3 minutes each, one after another). Read audition_get until it is complete; then let the person listen (awiw_show_media on each candidate video) and keep one.',{characterId,line,directions:z.array(direction).length(3)},x=>({method:'POST',path:base+'/auditions',body:x}));
  add('auditions_list','List voice auditions','Read recent voice auditions, newest first; optionally only those of one character.',{characterId:characterId.optional()},x=>({path:base+'/auditions'+(x.characterId?'?characterId='+enc(x.characterId):'')}),{read:true});
  add('audition_get','Read a voice audition','Read one audition: its status and each candidate (voice, status, error). A finished candidate is at /api/voice-character/auditions/<id>/candidates/<index>/video (and /voice for the sound alone). Listen before judging: a finished take is not proof the voice is right.',{auditionId},x=>({path:base+'/auditions/'+enc(x.auditionId)}),{read:true});
  add('audition_stop','Stop a voice audition','Stop this audition. Candidates already made are kept.',{auditionId},x=>({method:'POST',path:base+'/auditions/'+enc(x.auditionId)+'/cancel',body:{}}),{idempotent:true});
  add('dismiss','Set voice candidates aside','The person does not want any of these candidates: delete the three videos and the audition (a voice already kept stays the character\'s). Only after the person said so. Stop a running audition first.',{auditionId},x=>({method:'POST',path:base+'/auditions/'+enc(x.auditionId)+'/dismiss',body:{}}),{idempotent:true});
  add('keep','Keep a candidate as the character\'s voice','Keep one finished candidate (index 0–2) as the character\'s own voice. It replaces any voice they had; every later video of the character (Director canvas included) speaks with it. Only after the person chose it.',{auditionId,index:z.number().int().min(0).max(2)},x=>({method:'POST',path:base+'/auditions/'+enc(x.auditionId)+'/keep',body:{index:x.index}}));
  return tools;
}
