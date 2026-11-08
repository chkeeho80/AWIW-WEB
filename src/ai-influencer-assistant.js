import {t} from './i18n.js';
import './locales/ai-influencer-create.js';
import {createAiInfluencerChat} from './ai-influencer-chat.js';
import {createDirectorFilmCanvas} from './director-film-canvas.js';
import {createInfluencerAiCanvas} from './ai-influencer-ai-canvas.js';
import {createInfluencerChatMaterials} from './ai-influencer-ai-chat-materials.js';
import {readableTakeLabel} from './director-take-label.js';

const tr=(key,values)=>{const name='aiInfluencerCreate.'+key,value=t(name,values);return value===name?t('directorFilmChat.'+key,values):value;};
const roles=new Set(['portrait','front','back','fullbody','fullbodyBack','profileLeft','profileRight','bodyFront','bodyBack']);
const approvals=new Set(['approved','unreviewed','stale','rejected']);

/** Chat and retained materials are views of the same short. The scene
 * controller remains the sole draft and native video production owner. */
export function createInfluencerAssistant({fetcher,aiMode=false,readOnly=false,chatOptions={},ensureWork,beforeWrite,onChanged=()=>{},onProjection=()=>{},onStatus=()=>{},onSelect=()=>{},getResultActions=()=>[],onResultSelected=()=>{},onStop=()=>{},pollMs=3000,idleRefreshMs=15000}={}){
  let host,work=null,projection=null,timer,selectionWriting=false,selecting=false,needsRead=false,epoch=0,mapHost,selection=null,productionState={};
  const chat=aiMode?createAiInfluencerChat({...chatOptions,fetcher,readOnly,ensureWork,beforeWrite,onChanged,filmLayout:true,onClearTarget:()=>canvas.clearSelection()}):null;
  const materials=aiMode?createInfluencerChatMaterials({translate:tr,readOnly,onSelect:node=>canvas.selectNode(node.id),onChooseCandidate:node=>selectCandidate(node),onStop,onPrompt:value=>chat.prefillMessage(value)}):null;
  const canvas=(aiMode?createInfluencerAiCanvas:createDirectorFilmCanvas)({fetcher,translate:tr,columnKinds:['request','material','candidate','selected-character','reference','scene','video-take','result'],rowAlignments:[{sourceKind:'video-take',targetKind:'result'}],showInspectionRecords:false,
    readCanvas:async(workId,{signal})=>{
      const response=await fetcher('/api/ai-influencer/works/'+encodeURIComponent(workId)+'/canvas',{signal,headers:{'X-AWIW-Request':'1'}}),value=await response.json();
      if(!response.ok)throw new Error(value?.error?.message||tr('error'));
      let number=0;const requestNumbers=new Map(),cutNumbers=new Map();
      if(aiMode)for(const node of value.graph?.nodes||[])if(node.kind==='video-take'){const cut=node.provenance?.cutId||'legacy',index=(cutNumbers.get(cut)||0)+1;cutNumbers.set(cut,index);requestNumbers.set(node.provenance?.requestId,index);}
      number=0;
      return !Array.isArray(value.graph?.nodes)?value:{...value,graph:{...value.graph,nodes:value.graph.nodes.map(node=>{
        if(aiMode&&node.kind==='scene'){const targets=new Set(value.graph.edges.filter(edge=>edge.source===node.id).map(edge=>edge.target)),takes=value.graph.nodes.filter(other=>targets.has(other.id)&&other.kind==='video-take'),active=takes.find(other=>['queued','preparing','prepared','submitting','running','stopping'].includes(other.status));return {...node,status:active?.status||(takes.some(other=>other.status==='complete')?'complete':node.status)};}
        if(node.kind==='video-take'){const fallback=node.provenance?.cutNumber?tr('cutTake',{cut:node.provenance.cutNumber,take:requestNumbers.get(node.provenance.requestId)||1}):tr('takeName',{number:++number});return {...node,title:aiMode&&['Video request','Video take'].includes(node.title)?fallback:readableTakeLabel(node.title,fallback)};}
        if(aiMode&&node.kind==='result'&&['Video result','Selected video result'].includes(node.title))return {...node,title:node.provenance?.cutNumber?tr('cutTake',{cut:node.provenance.cutNumber,take:requestNumbers.get(node.provenance.requestId)||1}):tr('resultName',{number:requestNumbers.get(node.provenance?.requestId)||''})};
        return node.kind==='reference'?{...node,...(roles.has(node.provenance?.role)?{title:tr('role_'+node.provenance.role)}:{}),...(node.status==='planned'?{summary:tr('referencePlanned')}:approvals.has(node.approval)?{summary:tr('referenceApproval_'+node.approval)}:{})}:node;
      })}};
    },
    onSelect:value=>{selection=value;chat?.setTarget(value);paintMaterials();onSelect(value);},
    getNodeActions:node=>node.actions?.select?[{id:'select',label:tr('selectCandidate'),primary:true,disabled:readOnly||selecting||needsRead}]:aiMode?getResultActions(node):[],
    onNodeAction:async(action,node)=>{if(action==='select')await selectCandidate(node);else if(action==='adopt'&&!readOnly&&!needsRead)await onResultSelected(node);},
    onData:value=>{
      if(!host||work?.id!==value.workId)return;
      projection=value;needsRead=false;chat?.update({id:value.workId,revision:value.work.revision,name:value.work.title});onProjection(value);paintMaterials();canvas.refreshActions();
      clearTimeout(timer);timer=setTimeout(()=>void refresh(),value.activeRequests?.length?pollMs:idleRefreshMs);
    },
  });
  function paintMaterials(){materials?.update({projection,...productionState,selection,busy:Boolean(productionState.busy||selecting||needsRead)});}
  async function selectCandidate(node){
    const id=work?.id,own=epoch,target=node.chatTarget;
    if(readOnly||selecting||needsRead||!node.actions?.select||!target||projection?.workId!==id)return;
    selecting=true;onStatus(tr('selecting'));paintMaterials();canvas.refreshActions();
    try{
      await beforeWrite({workId:id,kind:'selection'});if(!host||own!==epoch||work?.id!==id)return;
      selectionWriting=true;
      const response=await fetcher('/api/ai-influencer/works/'+encodeURIComponent(id)+'/canvas/select',{method:'POST',headers:{'X-AWIW-Request':'1','Content-Type':'application/json'},body:JSON.stringify({nodeId:target.nodeId,bindingDigest:target.bindingDigest,expectedRevision:work.revision})}),value=await response.json();
      selectionWriting=false;if(!response.ok)throw new Error(value?.error?.message||tr('selectionUncertain'));
      if(host&&own===epoch&&work?.id===id)await onChanged(id);
    }catch(error){if(host&&own===epoch&&work?.id===id){needsRead=true;onStatus(error.message||tr('selectionUncertain'));await canvas.refresh();}}
    finally{if(host&&own===epoch){selecting=false;selectionWriting=false;paintMaterials();canvas.refreshActions();}}
  }
  function mount({root,chatHost,map,details}){unmount();host=root;mapHost=map;chat?.mount(chatHost);materials?.mount(chatHost);canvas.mount(map,{details});}
  function update(value){
    if(!host)return;const next=value?.id?value:null;
    if(next?.id!==work?.id){epoch++;clearTimeout(timer);projection=null;selection=null;productionState={};needsRead=false;onProjection(null);paintMaterials();}
    work=next;chat?.update(next);canvas.update(next&&!next.draft?next:null);
  }
  async function refresh(){if(!host||!work||work.draft||host.ownerDocument.visibilityState==='hidden')return;await canvas.refresh();}
  function unmount(){epoch++;clearTimeout(timer);materials?.unmount();chat?.unmount();canvas.unmount();host=null;work=null;projection=null;selection=null;productionState={};mapHost=null;selecting=false;selectionWriting=false;needsRead=false;}
  return {mount,update,refresh,unmount,isBusy:()=>selectionWriting,setProduction:value=>{productionState=value||{};paintMaterials();},refreshActions:()=>canvas.refreshActions(),selectNode:id=>canvas.selectNode(id),clearSelection:()=>canvas.clearSelection(),showMaterials(){void refresh();mapHost?.querySelector(aiMode?'[data-aiic-action=fit]':'[data-fm-action=fit]')?.click();}};
}
