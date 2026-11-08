import {t} from './i18n.js';
import './locales/ai-influencer-create.js';
import {createAiInfluencerChat} from './ai-influencer-chat.js';
import {createDirectorFilmCanvas} from './director-film-canvas.js';
import {readableTakeLabel} from './director-take-label.js';

const tr=(key,values)=>{const name='aiInfluencerCreate.'+key,value=t(name,values);return value===name?t('directorFilmChat.'+key,values):value;};
const roles=new Set(['portrait','front','back','fullbody','fullbodyBack','profileLeft','profileRight','bodyFront','bodyBack']);
const approvals=new Set(['approved','unreviewed','stale','rejected']);

/** Chat and retained materials are views of the same short. The scene
 * controller remains the sole draft and native video production owner. */
export function createInfluencerAssistant({fetcher,aiMode=false,readOnly=false,chatOptions={},ensureWork,beforeWrite,onChanged=()=>{},onProjection=()=>{},onStatus=()=>{},onSelect=()=>{},pollMs=3000,idleRefreshMs=15000}={}){
  let host,work=null,projection=null,timer,selectionWriting=false,selecting=false,needsRead=false,epoch=0,mapHost;
  const chat=aiMode?createAiInfluencerChat({...chatOptions,fetcher,readOnly,ensureWork,beforeWrite,onChanged,onClearTarget:()=>canvas.clearSelection()}):null;
  const canvas=createDirectorFilmCanvas({fetcher,translate:tr,columnKinds:['request','material','candidate','selected-character','reference','scene','video-take','result'],rowAlignments:[{sourceKind:'video-take',targetKind:'result'}],showInspectionRecords:false,
    readCanvas:async(workId,{signal})=>{
      const response=await fetcher('/api/ai-influencer/works/'+encodeURIComponent(workId)+'/canvas',{signal,headers:{'X-AWIW-Request':'1'}}),value=await response.json();
      if(!response.ok)throw new Error(value?.error?.message||tr('error'));
      let number=0;
      return !Array.isArray(value.graph?.nodes)?value:{...value,graph:{...value.graph,nodes:value.graph.nodes.map(node=>node.kind==='video-take'?{...node,title:readableTakeLabel(node.title,tr('takeName',{number:++number}))}:node.kind==='reference'?{...node,...(roles.has(node.provenance?.role)?{title:tr('role_'+node.provenance.role)}:{}),...(node.status==='planned'?{summary:tr('referencePlanned')}:approvals.has(node.approval)?{summary:tr('referenceApproval_'+node.approval)}:{})}:node)}};
    },
    onSelect:selection=>{chat?.setTarget(selection);onSelect(selection);},
    getNodeActions:node=>node.actions?.select?[{id:'select',label:tr('selectCandidate'),primary:true,disabled:readOnly||selecting||needsRead}]:[],
    onNodeAction:async(action,node)=>{if(action==='select')await selectCandidate(node);},
    onData:value=>{
      if(!host||work?.id!==value.workId)return;
      projection=value;needsRead=false;chat?.update({id:value.workId,revision:value.work.revision,name:value.work.title});onProjection(value);canvas.refreshActions();
      clearTimeout(timer);timer=setTimeout(()=>void refresh(),value.activeRequests?.length?pollMs:idleRefreshMs);
    },
  });
  async function selectCandidate(node){
    const id=work?.id,own=epoch,target=node.chatTarget;
    if(readOnly||selecting||needsRead||!node.actions?.select||!target||projection?.workId!==id)return;
    selecting=true;onStatus(tr('selecting'));canvas.refreshActions();
    try{
      await beforeWrite({workId:id,kind:'selection'});if(!host||own!==epoch||work?.id!==id)return;
      selectionWriting=true;
      const response=await fetcher('/api/ai-influencer/works/'+encodeURIComponent(id)+'/canvas/select',{method:'POST',headers:{'X-AWIW-Request':'1','Content-Type':'application/json'},body:JSON.stringify({nodeId:target.nodeId,bindingDigest:target.bindingDigest,expectedRevision:work.revision})}),value=await response.json();
      selectionWriting=false;if(!response.ok)throw new Error(value?.error?.message||tr('selectionUncertain'));
      if(host&&own===epoch&&work?.id===id)await onChanged(id);
    }catch(error){if(host&&own===epoch&&work?.id===id){needsRead=true;onStatus(error.message||tr('selectionUncertain'));await canvas.refresh();}}
    finally{if(host&&own===epoch){selecting=false;selectionWriting=false;canvas.refreshActions();}}
  }
  function mount({root,chatHost,map,details}){unmount();host=root;mapHost=map;chat?.mount(chatHost);canvas.mount(map,{details});}
  function update(value){
    if(!host)return;const next=value?.id?value:null;
    if(next?.id!==work?.id){epoch++;clearTimeout(timer);projection=null;needsRead=false;onProjection(null);}
    work=next;chat?.update(next);canvas.update(next&&!next.draft?next:null);
  }
  async function refresh(){if(!host||!work||work.draft||host.ownerDocument.visibilityState==='hidden')return;await canvas.refresh();}
  function unmount(){epoch++;clearTimeout(timer);chat?.unmount();canvas.unmount();host=null;work=null;projection=null;mapHost=null;selecting=false;selectionWriting=false;needsRead=false;}
  return {mount,update,refresh,unmount,isBusy:()=>selectionWriting,selectNode:id=>canvas.selectNode(id),clearSelection:()=>canvas.clearSelection(),showMaterials(){void refresh();mapHost?.querySelector('[data-fm-action=fit]')?.click();}};
}
