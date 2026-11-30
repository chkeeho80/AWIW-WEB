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
// How long the take is, as the cut asks (it was always eight seconds, the length of the first test). The video model takes
// 5+17k frames at 24 fps and no fewer than 124 (5.2 s; comfy-video-workflow.mjs), so the take is the shortest such length
// that holds the asked seconds; a shorter cut is that take, trimmed in the edit. The most is MAX_SHOOT_SECONDS, measured with
// a reference video and the pictures on a 32 GB card (see the ledger, CHG-20261130-011).
export const MIN_TAKE_FRAMES=124,MAX_SHOOT_SECONDS=8;   // 8 s ≈ 4 min; 12 s filled the 32 GB card and was still running after 22 min (2026-11-30)
export function takeFrames(seconds){const most=Math.floor((MAX_SHOOT_SECONDS*24-5)/17)*17+5,want=Math.round(Math.max(2,Number(seconds)||8)*24);let f=MIN_TAKE_FRAMES;while(f<want&&f+17<=most)f+=17;return f;}
const metres=finite.min(-500).max(500);
export const stageProfile=z.strictObject({
  actorId:z.uuid(),setId:z.uuid(),
  // How the person moves is the direction's, not a fixed test: they begin standing (at start) or seated (on startSeat, facing
  // startHeading, getting up at riseAt), walk, and end seated (on seat, facing heading) or standing still (at stop, facing heading),
  // arriving at sitAt. (The shoot once knew only "walk to a seat and sit": the motion it was tested with, 2026-11-25 to 11-30.)
  begin:z.enum(['stand','sit']).default('stand'),end:z.enum(['sit','stand']).default('sit'),
  start:z.tuple([metres,metres]),seat:z.tuple([metres,metres,finite.min(0).max(.95)]).optional(),stop:z.tuple([metres,metres]).optional(),via:z.tuple([metres,metres]).optional(),
  startSeat:z.tuple([metres,metres,finite.min(0).max(.95)]).optional(),startHeading:finite.min(-360).max(360).optional(),riseAt:finite.min(0).max(4).default(.4),
  heading:finite.min(-360).max(360).default(0),sitAt:finite.min(1).max(7.6).default(5.45),seconds:finite.min(2).max(MAX_SHOOT_SECONDS).default(8),smile:finite.min(0).max(1).optional(),gaze:finite.min(-1).max(1).optional(),speech:z.enum(['quiet','murmur']).optional(),face:faceClip.optional(),
  look:z.enum(['mannequin','performer']).default('mannequin'),
  // Optional per-shoot height in metres; the saved stand-in is rescaled for this take only.
  height:finite.min(1.5).max(2.12).optional(),
  // The wide shot filmed from one of the set's own cameras (its name, from the set's plan cameras); otherwise placed by the walk.
  camera:z.string().trim().min(1).max(120).optional(),
  // Where the follow (tracking) camera stands is the cut's: angle round the person from the way he faces at the end
  // (0 his face, 90 his left, -90 his right, 180 his back), distance from his chest in metres, height low, chest or high.
  // Without angle a side that no wall or other person blocks is chosen. (It was always in front, a little to the side.)
  // The cut's own cameras: each a name and keys in time; a key is where the camera is (round a person: who, angle from
  // the way he faces then, distance, height above the floor — or a point in the room), what it looks at and how much it
  // shows. One camera of keys covers following beside or behind, overhead, over a shoulder, a fixed view, a push in or a
  // pull out, a move round them. (blender-actor-take.py place_shots.)
  shots:z.array(z.strictObject({
    name:z.string().trim().regex(/^[A-Za-z0-9가-힣 _·-]{1,40}$/),
    // The cut's direction in words (what happens, the acting, the camera's move): it leads the realization's words.
    direction:z.string().trim().max(2000).optional(),
    keys:z.array(z.strictObject({
      t:finite.min(0).max(8),
      from:z.union([
        z.strictObject({who:z.enum(['walker','partner']).default('walker'),angle:finite.min(-360).max(360).default(0),distance:finite.min(.4).max(8).default(2),height:z.union([z.enum(['floor','low','waist','chest','eye','high','overhead']),finite.min(.1).max(4)]).default('chest')}),
        z.strictObject({at:z.union([z.tuple([metres,metres]),z.tuple([metres,metres,finite.min(.1).max(4)])])})]),
      look:z.union([z.enum(['walker','partner','both']),z.tuple([metres,metres]),z.tuple([metres,metres,finite.min(0).max(4)])]).default('walker'),
      part:z.enum(['head','chest','waist','feet']).default('head'),
      // How much it shows: a room (wide), a whole figure (full) … a face; the words a director uses are taken too.
      size:z.preprocess(v=>typeof v==='string'?({establishing:'wide',room:'wide',long:'wide',ws:'wide',medium:'waist',mid:'waist',ms:'waist',cowboy:'knee',close:'chest',mcu:'chest',closeup:'face','close-up':'face',cu:'face',insert:'feet'}[v.trim().toLowerCase()]||v.trim().toLowerCase()):v,
        z.union([z.enum(['wide','full','knee','waist','chest','face','feet']),finite.min(12).max(135)])).default('waist')
    })).min(1).max(8)
  })).max(4).optional(),
  follow:z.strictObject({angle:finite.min(-180).max(180).optional(),distance:finite.min(.9).max(4).optional(),height:z.enum(['low','chest','high']).optional()}).optional(),
  // The character the realization should dress the mannequin as (a Character Studio id).
  characterId:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/).optional(),
  // The scene outfit the character wears in this shoot (one of its kept outfits, Character Studio).
  outfitId:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/).optional(),
  // Full 1080p wide and close films of the stand-in (about ten minutes); the default is key-moment stills.
  films:z.boolean().optional(),
  // A second person who is there from the start (seated or standing): marked by a gray pillar in the blocking
  // guide (a head oval in the two-shot) and drawn as that character by the realization. Standing, he may move too
  // (walk): the video model followed two moving pillars in the 2026-11-28 M1 test.
  partner:z.strictObject({
    characterId:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/).optional(),
    outfitId:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/).optional(),
    at:z.tuple([metres,metres]),
    pose:z.enum(['sit','stand']).default('sit'),
    height:finite.min(1.5).max(2.12).default(1.8),
    // The second person may move too (standing): from at to walk.to between walk.from and walk.until seconds, facing the
    // way he goes, or backwards (still facing the one who walks) as when he backs away. Until 2026-11-30 he stood still.
    walk:z.strictObject({to:z.tuple([metres,metres]),from:finite.min(0).max(7.5).default(.5),until:finite.min(.5).max(8),backward:z.boolean().optional()}).optional()
  }).optional()
}).refine(v=>v.end==='sit'?Boolean(v.seat):Boolean(v.stop),{message:'Give the seat to end on (end sit) or the spot to stop at (end stand).'})
  .refine(v=>v.sitAt<=takeFrames(v.seconds)/24-.4,{message:'The walk must be done (sitAt) at least 0.4 s before the take ends: make seconds longer or sitAt earlier.'})
  .refine(v=>v.begin!=='sit'||Boolean(v.startSeat),{message:'Give the seat the person gets up from (startSeat) when they begin seated.'})
  // Only what is physical: the walk stays within a room's length, and there is time to walk it (about 1.2 m a second).
  .refine(v=>{const end=shootEnd(v),from=v.begin==='sit'?v.startSeat:v.start;const d=end&&from?Math.hypot(from[0]-end[0],from[1]-end[1]):0;return d<=9;},{message:'Keep the walk within 9 metres.'})
  .refine(v=>!v.partner||!shootEnd(v)||Math.hypot((v.partner.walk?.to||v.partner.at)[0]-shootEnd(v)[0],(v.partner.walk?.to||v.partner.at)[1]-shootEnd(v)[1])>=.45,{message:'Keep the second person at least 0.45 m from where the walk ends.'})
  .refine(v=>!v.partner?.walk||v.partner.pose==='stand',{message:'The second person walks from standing (pose stand).'})
  .refine(v=>!v.partner?.walk||v.partner.walk.until>v.partner.walk.from+.4&&v.partner.walk.until<=takeFrames(v.seconds)/24-.2,{message:'The second person walks between from and until, inside the take.'})
  .refine(v=>!v.partner?.walk||Math.hypot(v.partner.walk.to[0]-v.partner.at[0],v.partner.walk.to[1]-v.partner.at[1])<=6,{message:'Keep the second person within 6 m of where he starts.'});
// Where the walk ends: the seat for a sit, the spot for a stop.
export const shootEnd=v=>v.end==='stand'?v.stop:v.seat;
export function validateActorInput(schema,input){
  const parsed=schema.safeParse(input);
  if(!parsed.success)throw Object.assign(Error(parsed.error.issues.map(i=>i.path.join('.')+' '+i.message).join(' / ')),{statusCode:400});
  return parsed.data;
}
export async function actorJob(row,directory){
  const take=row.interior==='actor-take';
  const spec=take?{...row.author,frames:takeFrames(row.author.seconds)}:{...row.author,actorId:row.id,name:row.plan.name};
  const performer=take?join(directory,spec.actorId,'model','house.blend'):fileURLToPath(new URL('../resources/blender-sets/performer.blend',import.meta.url));
  const scripts=take?['common','take','film']:['common','create'];
  const pieces=await Promise.all(scripts.map(name=>readFile(new URL('./blender-actor-'+name+'.py',import.meta.url),'utf8')));
  const capture=take?await readFile(new URL('../resources/blender-sets/walk-cycle.json',import.meta.url),'utf8'):'{}';
  const walkScript=take?'walk_capture=json.loads('+JSON.stringify(capture)+')\n':'';
  const script='import json\nspec=json.loads('+JSON.stringify(JSON.stringify(spec))+')\n'+walkScript+pieces.join('\n');
  return {performer,request:{script,preview:true}};
}
