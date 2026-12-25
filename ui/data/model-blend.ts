// The ratios of a blend as small pictures (backend/comfy-image-blend.mjs): asks for them, and says which are there while they are
// drawn. They belong to what was written when they were drawn, so another wish empties them.
import {appRequest} from '../../shared/app-request.js';
import {composerExecutionRequest} from '../../shared/composer-execution-environment.js';
import {blendCells,blendOrder,cellKey} from '../../shared/model-blend.js';
import type {ImageSession} from './create-image.ts';

export type BlendRow={name:string;share:number};
type Filling={done:number;all:number;waiting:boolean};
type Reply={status:string;cells:string[];drawn:number;error?:string};

export class BlendCells{
  /** The address of each picture by its ratio ("5-3-2"), the last one drawn last. */
  readonly pictures=new Map<string,string>();
  filling?:Filling;
  private basis='';
  private job?:{path:string;id?:string};
  private changed:()=>void;
  constructor(changed:()=>void){this.changed=changed}
  /** Everything that changes a cell besides its ratio. */
  private static basisOf(s:ImageSession){
    const {generation,output:_output,refiner:_refiner,upscale:_upscale,includeRefiner:_r,includeUpscale:_u,fromCell:_from,blend,...rest}=s.settings();
    return JSON.stringify([s.work.environmentId,rest,{...generation,seed:s.work.random?0:generation.seed},blend?.map(row=>row.name)]);
  }
  /** Pictures of another wish are let go. */
  keep(s:ImageSession){
    if(!this.basis||this.basis===BlendCells.basisOf(s))return;
    this.clear();
  }
  clear(){this.stop();this.pictures.clear();this.basis=''}
  left(count:number){return blendOrder(blendCells(count)).map(cellKey).filter(key=>!this.pictures.has(key))}
  stop(){
    const {job}=this;
    this.job=this.filling=undefined;
    if(job?.id)void this.halt(job.path,job.id);
  }
  // Whoever moved on does not wait for it, and one that has just ended cannot be stopped.
  private halt(path:string,promptId:string){return appRequest(path+'/cancel',{body:{promptId},keepalive:true}).catch(()=>{})}
  async fill(s:ImageSession){
    const {work,signal}=s,path='/api/comfy/environments/'+encodeURIComponent(work.environmentId),job:BlendCells['job']={path};
    const ask=(url:string,body?:unknown):Promise<any>=>appRequest(path+'/image/blend'+url,{body,signal,fetcher:s.fetcher});
    await s.wordMaterials();
    const cells=this.left(work.draft.blend!.length);
    this.job=job;this.basis=BlendCells.basisOf(s);this.filling={done:0,all:cells.length,waiting:false};this.changed();
    try{
      const {promptId}=await ask('',composerExecutionRequest(work,{settings:s.settings(),cells}));
      job.id=promptId;
      if(this.job!==job){void this.halt(path,promptId);return}
      while(this.job===job){
        await new Promise(done=>setTimeout(done,600));
        if(this.job!==job)return;
        const now:Reply=await ask('/'+promptId);
        if(this.job!==job)return;
        for(const key of now.cells.slice(this.filling!.done,now.drawn))this.pictures.set(key,path+'/image/blend/'+promptId+'/'+key);
        this.filling={done:now.drawn,all:cells.length,waiting:now.status==='queued'};
        if(!['queued','running','pending','preparing'].includes(now.status)){
          this.job=this.filling=undefined;
          if(now.error)throw new Error(now.error);
        }
        this.changed();
      }
    }finally{
      if(this.job===job)this.job=this.filling=undefined;
      this.changed();
    }
  }
}
