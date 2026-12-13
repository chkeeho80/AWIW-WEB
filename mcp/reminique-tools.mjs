import * as z from 'zod/v4';
import { readonlyHints } from './tool-support.mjs';
import { openTopics } from '../backend/reminique-intent.mjs';

export const REMINIQUE_CONTEXT='awiw_reminique_context';
export const REMINIQUE_GUIDANCE='For AWIW creative work with unspecified choices or a request about usual preferences, discover and read awiw_reminique_context for the relevant domain before planning. List fixed fields in specified, never their values. Skip lookup for unrelated tasks, opt-outs, fresh or experimental requests, or continuing a specific previous work. Never submit conversation text or reuse old observations instead of a current read. ';

// Only a closed set of observations may leave via this tool, even if the
// running app is a different version. No free-form input or output fields.
const shapes=['landscape','portrait','square'];
const domains={
  image:{imageShape:shapes,pickedImage:shapes},
  video:{direction:shapes,pickedVideo:shapes,duration:['short','mediumLength','long'],sound:['silent','withAudio']},
  music:{tempo:['slow','moderate','fast']},
  character:{hair:['black','darkBrown','brown','blonde','red','gray','silver']},
  medium:{medium:['image','video','audio','voice']},
};
const guidance={
  image:'imageShape describes outputs. pickedImage describes explicit picks among candidates.',
  video:'direction describes outputs. pickedVideo describes explicit picks. Rounded durations in seconds are short up to 6, mediumLength 7 to 10, long 11+. Sound is the audio generation setting.',
  music:'Tempo in BPM is slow below 90, moderate 90 to 129, fast 130+.',
  character:'Hair records changes to character hair color.',
  medium:'Medium describes types of work produced.',
};
function project(data,{domain}) {
  if (data?.status==='empty') return {status:'empty'};
  const unavailable={status:'unavailable'};
  if (data?.status!=='ready' || !['quiet','suggest'].includes(data.style) || !Array.isArray(data.patterns) ||
      !data.patterns.length || data.patterns.length>Object.keys(domains[domain]).length) return unavailable;
  const patterns=[];
  for (const row of data.patterns) {
    const topic=row?.topic;
    if (typeof topic!=='string' || !Object.hasOwn(domains[domain],topic) || patterns.some(p=>p.topic===topic)) return unavailable;
    const period=z.object({value:z.enum(domains[domain][topic]),count:z.int().min(3).max(7),days:z.int().min(3).max(7)})
      .refine(p=>p.count<=p.days && p.count>p.days/2);
    const parsed=z.object({current:period,previous:period.optional()}).safeParse(row);
    if (!parsed.success) return unavailable;
    patterns.push({topic,...parsed.data});
  }
  return {status:'ready',domain,patterns,style:data.style,
    interpretation:guidance[domain]+' Count is the number of active days with this majority value out of days observed. Compare current with previous when present. These are observations for this request only. Follow explicit instructions first. Never infer motives or dislikes, constrain experimentation, or treat observations as permission to act.',
    usage:data.style==='suggest'?'You may add one relevant optional idea.':'Quietly fill relevant gaps. Explain only if asked.'};
}

export function createReminiqueTool(http) {
  const inputSchema=z.strictObject({
    domain:z.enum(Object.keys(domains)).describe('Use video for film, image for pictures, music for tempo, character for hair color. Use medium only for questions about types of work.'),
    intent:z.enum(['standard','fresh','experiment','continue','ignore']).optional()
      .describe('Only standard allows usual patterns. Skip lookup for other intents. No conversation text.'),
    specified:z.array(z.enum(['framing','duration','sound','tempo','hair','medium'])).max(6).optional()
      .describe('Fields already set by the user or work. Framing covers orientation and aspect ratio. Omit actual values.'),
  });
  return {
    name:REMINIQUE_CONTEXT,title:'Read Reminique creative patterns · 레미니크 창작 흐름',
    description:REMINIQUE_GUIDANCE+'Read only shared aggregate patterns for one domain. Empty or unavailable means continue without personalization. This never reads chat text, project names, media or paths, saves a preference or changes sharing.',
    appEffect:{domain:'reminique',action:'read',confirmation:'none',summary:'Read shared creative patterns for one domain.'},
    inputSchema,annotations:{...readonlyHints},
    async execute(input,{signal,actor,operationExecution}={}){
      const {domain,intent='standard',specified=[]}=inputSchema.parse(input);
      const allowed=openTopics(Object.keys(domains[domain]),intent,specified);
      if(!allowed.size)return {status:'empty'};
      // The local API still receives only the domain. Never forward request text or field values.
      const data=await http.request({path:'/api/reminique/external',query:{domain}},
        {signal,...(actor?{actor}:{}),...(operationExecution?{operationExecution}:{})});
      const result=project(data,{domain});
      if(result.status!=='ready')return result;
      const patterns=result.patterns.filter(row=>allowed.has(row.topic));
      return patterns.length?{...result,patterns}:{status:'empty'};
    },
  };
}
