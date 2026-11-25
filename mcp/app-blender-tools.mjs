import * as z from 'zod/v4';
import {designer,roomDesign} from '../backend/blender-room-design.mjs';
import {createHttpTool,readonlyHints,IMAGE_CONTENT_GUIDANCE} from './tool-support.mjs';

const base='/api/blender-houses';
const id=z.uuid(), name=z.string().trim().min(1).max(80), requestId=id.describe('Stable ID for this exact project. Poll this ID after an uncertain response.');
const provider=z.enum(['polyhaven','ambientcg']);
const surface=z.strictObject({provider,id:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,74}$/),meters:z.number().min(.1).max(20).optional()});
const materials=z.strictObject(Object.fromEntries(['floor','joinery','cladding','walls','stone','fabric','ground','environment'].map(k=>[k,surface.optional()]))).optional();
const room=z.strictObject({name,kind:z.enum(['living','kitchen','dining','bedroom','bath','study']),weight:z.number().min(.5).max(2).optional()});
const plan=z.strictObject({name,width:z.number().min(11).max(21),depth:z.number().min(9).max(18),style:z.enum(['cedar','limestone','charcoal']),roof:z.enum(['flat','gable','shed']).optional(),floors:z.array(z.array(room).min(2).max(6)).min(1).max(3)});
const house=x=>base+'/'+x.id;
export function createAppBlenderTools(http){
  const tools=[];
  function add(action,title,description,shape,request,write=false,protectedAction=false){
    tools.push(createHttpTool(http,{name:'blender_house_'+action,title,description,inputSchema:z.strictObject(shape),request,
      annotations:write?{readOnlyHint:false,destructiveHint:false,idempotentHint:action!=='design',openWorldHint:protectedAction}:readonlyHints,
      appEffect:{domain:'blender',action,confirmation:protectedAction?'required':'none',summary:title}}));
  }
  add('list','List Blender houses','Director Blender 주택 목록, engine readiness and current job.',{},()=>({path:base}));
  add('engine','Prepare the Blender engine','Install the managed local Blender runtime if missing.',{},()=>({method:'POST',path:base+'/engine',body:{}}),true,true);
  add('design','Draft a Blender house plan','Ask a connected AI for a structured floor plan. Review it or pass it to create.',{provider:z.enum(['codex','claude','grok','gemini']),brief:z.string().min(1).max(3000)},body=>({method:'POST',path:base+'/design',body}),true);
  add('create','Build a native Blender house','Create a new .blend, 3D tour model, floor cutaways and per-room day/night renders from a plan. Rooms alternate along the hall. Poll get.',{requestId,plan,brief:z.string().min(1).max(3000).optional().describe('Interior direction for all rooms; set provider when supplied.'),provider:designer.optional()},body=>({method:'POST',path:base,body}),true);
  const point=z.tuple([z.number(),z.number(),z.number()]);
  add('study','Render an independent Blender interior','Create a new project from the furnished West Atelier master. Render six stills and two spherical views in Cycles. Set overcast or afternoon sun, and optionally direct an additional camera. Coordinates in metres: +X east, +Y toward sofa, +Z up. Sofa centre [-0.94,1.92,0.6], desk [2.4,-1.38,0.75]. Poll get, then inspect the listed shot IDs with preview.',{requestId,name,lighting:z.enum(['sun','overcast']).optional(),camera:z.strictObject({eye:point,target:point,lens:z.number().min(18).max(100).optional()}).optional()},body=>({method:'POST',path:base+'/study',body}),true);
  add('get','Read a Blender house','Read job status, floor plan, room IDs, textured surfaces, parent and rendered movies. Open url in AWIW. Stills use exterior-day.jpg, floor-01.jpg or a listed room ID followed by -day.jpg or -night.jpg. Completed files are served under /api/blender-houses/{id}/ (house.blend, house.glb, tour-day.mp4, tour-night.mp4 or tour-crossing.mp4).',{id},x=>({path:house(x)}));
  add('interior','Design and furnish a Blender interior','Create a separate editable set. A connected provider can design every room or one room from a brief and inspect the source room render. Alternatively author structured geometry directly for one room. Use a stable objectId to replace exactly one authored object. get returns room bounds, cameras and saved object designs. Preview room-ID-clay.jpg or day/night then revise.',{id,requestId,name:name.optional(),openKitchen:z.boolean().optional().describe('Open a living room and the facing kitchen onto their shared hall. Adds three camera setups.'),roomId:z.string().regex(/^room-\d{2}-\d{2}$/).optional(),objectId:z.string().max(48).optional(),provider:designer.optional(),brief:z.string().min(1).max(3000).optional(),design:roomDesign.optional()},({id,...body})=>({method:'POST',path:house({id})+'/interior',body}),true,true);
  add('palette','Read the PBR material palette','Read exact default Poly Haven and ambientCG catalog IDs, surface slots and repeat sizes. Omit a slot in a custom selection to keep its built-in material.',{},()=>({path:base+'/materials'}));
  add('search','Search Poly Haven or ambientCG materials','Search public PBR textures or Poly Haven lighting HDRIs by keyword before choosing IDs. Use English search terms.',{provider,q:z.string().max(90).default(''),kind:z.enum(['texture','environment']).default('texture'),offset:z.number().int().min(0).max(10000).default(0)},query=>({path:base+'/materials/search',query}));
  add('finish','Render a Blender house using catalog materials','Create a new textured version of the original native set. Use interior=studio to refurnish rooms with modelled seating, cabinetry and fixtures. Studio keeps the selected house palette unless you pass materials. Use original for the original furnishings. Downloads 1K maps, packs them into the .blend and produces day/night stills and a textured GLB. Pass a complete desired selection when revising a variant. Poll get with requestId.',{id,requestId,name:name.optional(),materials,interior:z.enum(['original','studio','authored']).optional()},({id,...body})=>({method:'POST',path:house({id})+'/materials',body}),true,true);
  add('resume','Resume an unfinished Blender build','Resume the same project after an interrupted build or material download.',{id},x=>({method:'POST',path:house(x)+'/resume',body:{}}),true,true);
  add('movie','Render the Blender walkthrough','Render the full day/night tour or the living room to kitchen crossing in an open-plan set. Poll get until movies includes the requested mode.',{id,mode:z.enum(['day','night','crossing'])},x=>({method:'POST',path:house(x)+'/movie',body:{mode:x.mode}}),true);
  add('preview','Look at a Blender house still','Inspect pixels from one exact saved render.'+IMAGE_CONTENT_GUIDANCE,{id,shot:z.string().regex(/^(?:(?:exterior|room-\d{2}-\d{2}|shot-\d{2}-\d{2}-(?:seat|kitchen|reverse|window|fabric|table|curtain|directed))-(?:day|night)|room-\d{2}-\d{2}-clay|floor-\d{2})\.jpg$/)},x=>({path:house(x)+'/preview',query:{shot:x.shot}}));
  return tools;
}
