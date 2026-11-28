import * as z from 'zod/v4';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const finite=z.number().finite();
export const actorProfile=z.strictObject({
  height:finite.min(1.5).max(2.12).default(1.85),
  build:finite.min(-1).max(1).default(.55),
  faceWidth:finite.min(-1).max(1).default(.05),
  jawWidth:finite.min(-1).max(1).default(.27),
  wardrobe:z.enum(['original','slate','umber']).default('original'),
  // mannequin: a plain gray stand-in (default). performer: the detailed CG athlete.
  look:z.enum(['mannequin','performer']).default('mannequin'),
  // Body type of the stand-in: re-mixes the body's muscle and weight targets.
  physique:z.enum(['slim','regular','athletic','big']).default('athletic')
});
const arkit=[
  'browDownLeft','browDownRight','browInnerUp','browOuterUpLeft','browOuterUpRight','cheekPuff','cheekSquintLeft','cheekSquintRight',
  ...['Blink','LookDown','LookIn','LookOut','LookUp','Squint','Wide'].flatMap(x=>['eye'+x+'Left','eye'+x+'Right']),
  'jawForward','jawLeft','jawOpen','jawRight','mouthClose','mouthFunnel','mouthLeft','mouthPucker','mouthRight',
  ...['Dimple','Frown','LowerDown','Press','Smile','Stretch','UpperUp'].flatMap(x=>['mouth'+x+'Left','mouth'+x+'Right']),
  'mouthRollLower','mouthRollUpper','mouthShrugLower','mouthShrugUpper','noseSneerLeft','noseSneerRight','tongueOut'
];
const visemes='sil_00 aa_ah_ax_01 aa_02 ao_03 ey_eh_uh_04 er_05 y_iy_ih_ix_06 w_uw_07 ow_08 aw_09 oy_10 ay_11 h_12 r_13 l_14 s_z_15 sh_ch_jh_zh_16 th_dh_17 f_v_18 d_t_n_19 k_g_ng_20 p_b_m_21'.split(' ');
export const faceChannels=[...arkit,...visemes];
const frame=z.strictObject({frame:z.number().int().min(0).max(960),weights:z.record(z.string(),finite.min(0).max(1)).refine(w=>Object.keys(w).length>0 && Object.keys(w).every(k=>faceChannels.includes(k)),{message:'Unknown or empty face channels.'})});
export const faceClip=z.strictObject({fps:finite.min(1).max(120),frames:z.array(frame).min(1).max(961)}).refine(c=>c.frames.every((f,i)=>f.frame<=8*c.fps && (!i||f.frame>c.frames[i-1].frame)),{message:'Face frames must increase and fall inside the eight-second take.'});
const metres=finite.min(-500).max(500);
export const stageProfile=z.strictObject({
  actorId:z.uuid(),setId:z.uuid(),
  start:z.tuple([metres,metres]),seat:z.tuple([metres,metres,finite.min(.2).max(.85)]),via:z.tuple([metres,metres]).optional(),
  heading:finite.min(-360).max(360).default(0),sitAt:finite.min(3.5).max(6.1).default(5.45),smile:finite.min(0).max(1).optional(),gaze:finite.min(-1).max(1).optional(),speech:z.enum(['quiet','murmur']).optional(),face:faceClip.optional(),
  look:z.enum(['mannequin','performer']).default('mannequin'),
  // Optional per-shoot height in metres; the saved stand-in is rescaled for this take only.
  height:finite.min(1.5).max(2.12).optional(),
  // The wide shot filmed from one of the set's own cameras (its name, from the set's plan cameras); otherwise placed by the walk.
  camera:z.string().trim().min(1).max(120).optional(),
  // The character the realization should dress the mannequin as (a Character Studio id).
  characterId:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/).optional(),
  // The scene outfit the character wears in this shoot (one of its kept outfits, Character Studio).
  outfitId:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/).optional(),
  // Full 1080p wide and close films of the stand-in (about ten minutes); the default is key-moment stills.
  films:z.boolean().optional(),
  // A second person who is already there for the whole shot (seated or standing still): marked by a
  // still gray pillar in the blocking guide and drawn as that character by the realization. Two people
  // moving at once is not supported yet (not tested with the video model).
  partner:z.strictObject({
    characterId:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/).optional(),
    outfitId:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/).optional(),
    at:z.tuple([metres,metres]),
    pose:z.enum(['sit','stand']).default('sit'),
    height:finite.min(1.5).max(2.12).default(1.8)
  }).optional()
}).refine(v=>{const d=Math.hypot(v.start[0]-v.seat[0],v.start[1]-v.seat[1]);return d>=.8&&d<=4.2;},{message:'Place the start between 0.8 and 4.2 metres from the seat.'})
  .refine(v=>!v.partner||Math.hypot(v.partner.at[0]-v.seat[0],v.partner.at[1]-v.seat[1])>=.45,{message:'Keep the second person at least 0.45 m from the seat.'});
export function validateActorInput(schema,input){
  const parsed=schema.safeParse(input);
  if(!parsed.success)throw Object.assign(Error(parsed.error.issues.map(i=>i.path.join('.')+' '+i.message).join(' / ')),{statusCode:400});
  return parsed.data;
}
export async function actorJob(row,directory){
  const take=row.interior==='actor-take';
  const spec=take?row.author:{...row.author,actorId:row.id,name:row.plan.name};
  const performer=take?join(directory,spec.actorId,'model','house.blend'):fileURLToPath(new URL('../resources/blender-sets/performer.blend',import.meta.url));
  const scripts=take?['common','take','film']:['common','create'];
  const pieces=await Promise.all(scripts.map(name=>readFile(new URL('./blender-actor-'+name+'.py',import.meta.url),'utf8')));
  const capture=take?await readFile(new URL('../resources/blender-sets/walk-cycle.json',import.meta.url),'utf8'):'{}';
  const walkScript=take?'walk_capture=json.loads('+JSON.stringify(capture)+')\n':'';
  const script='import json\nspec=json.loads('+JSON.stringify(JSON.stringify(spec))+')\n'+walkScript+pieces.join('\n');
  return {performer,request:{script,preview:true}};
}
