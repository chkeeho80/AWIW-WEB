import { MODEL_HUB_CATALOG } from './comfy-model-hub-catalog.mjs';
import { COMPONENT_KINDS } from './component-kinds.mjs';
import { validModelStructure } from './model-structure.mjs';
import { modelBundlePurposes } from './model-purpose-catalog.mjs';
import { validModelRoleDeclaration, validModelRoleEvidence } from './model-role-evidence.mjs';
import { modelRoleSourceClaims } from './model-role-source-signals.mjs';
import roleHistory from '../resources/model-hub/role-history.json' with {type:'json'};

const text = value => typeof value === 'string' ? value.slice(0,160) : '';
const sha = value => typeof value === 'string' && /^[a-f\d]{64}$/i.test(value) ? value.toLowerCase() : '';
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const auxiliaryKinds = new Set(COMPONENT_KINDS.map(([id])=>id));
const result = (role,source,reason,evidence=[]) => ({role,source,reason,evidence:structuredClone(evidence.slice(0,24))});
const paired = claims => {
  const first=[claims.find(x=>x.role==='creative'),claims.find(x=>x.role==='auxiliary')].filter(Boolean);
  return [...first,...claims.filter(claim=>!first.includes(claim))];
};

function managedPackage(item) {
  if(item.entryType!=='package'||!record(item.package)||!text(item.package.modelId)||!Array.isArray(item.purposeEvidence))return null;
  const modelId=text(item.package.modelId);
  for(const[owner,source,purpose]of[['voice','package-layout','voice'],['local-ai','runtime-receipt','local-ai']]){
    if(item.id!==`package:${owner}:${modelId}`||!Array.isArray(item.purposes)||!item.purposes.includes(purpose))continue;
    if(item.purposeEvidence.some(proof=>record(proof)&&proof.source===source&&proof.modelId===item.package.modelId))return{owner,modelId,source};
  }
  return null;
}

// Identity and functional purpose are separate facts. Nothing here scans a
// file, fetches a provider, executes a workflow, or treats family as purpose.
export function createModelRoleClassifier({catalog=MODEL_HUB_CATALOG,history=roleHistory}={}){
  const bundles=Array.isArray(catalog)?catalog:Array.isArray(catalog?.bundles)?catalog.bundles:[],byHash=new Map();
  for(const bundle of bundles)for(const component of bundle.components||[])for(const variant of component.variants||[]){
    const digest=sha(variant.sha256);if(!digest)continue;
    const declaration={role:component.modelRole,usage:component.modelUsage};
    const use={bundleId:text(bundle.id),componentId:text(component.id),variantId:text(variant.id),bundleRole:text(bundle.role),componentRole:text(component.role),
      role:validModelRoleDeclaration(declaration)?declaration.role:'unknown',usage:validModelRoleDeclaration(declaration)?declaration.usage:'',sha256:digest,purposes:modelBundlePurposes(bundle)};
    const rows=byHash.get(digest)||[];rows.push(use);byHash.set(digest,rows);
  }
  const archived=new Map();
  for(const file of Array.isArray(history?.files)?history.files:[]){
    const digest=sha(file.sha256);if(!digest||!validModelRoleDeclaration(file)||file.ruleVersion!==1)continue;
    const rows=archived.get(digest)||[];rows.push({role:file.role,usage:file.usage,sha256:digest,sourceUrl:typeof file.sourceUrl==='string'?file.sourceUrl.slice(0,1000):'',documentationUrl:typeof file.documentationUrl==='string'?file.documentationUrl.slice(0,1000):'',ruleVersion:1});archived.set(digest,rows);
  }
  function classify(value={}){
    const item=record(value)?value:{},owner=managedPackage(item);
    if(owner)return result('creative','managed-package','managed-creative-package',[owner]);
    if(item.entryType==='package')return result('unknown','none','insufficient-evidence');
    const digest=item.hashStatus==='ready'?sha(item.hash):'',uses=digest?(byHash.get(digest)||[]):[];
    const receipts=digest?validModelRoleEvidence(item.roleEvidence,{sha256:digest}):[],historical=digest?(archived.get(digest)||[]):[];
    const structure=validModelStructure(item.modelStructure),structural=structure?[{role:'auxiliary',architecture:text(structure.architecture),usage:structure.role,source:structure.source,tensorCount:structure.evidence.length}]:[];
    const components=auxiliaryKinds.has(item.componentKind)?[{role:'auxiliary',componentKind:item.componentKind}]:[];
    const known=[...uses.filter(use=>use.role!=='unknown'),...receipts,...historical,...structural,...components];
    const roles=new Set(known.map(use=>use.role));
    if(roles.size>1)return result('unknown','conflict','role-evidence-conflict',paired(known));
    if(known.length){
      const role=known[0].role;
      if(uses.some(use=>use.role!=='unknown'))return result(role,'catalog-sha256',role==='creative'?'catalog-generation':'catalog-support',known);
      if(receipts.length)return result(role,'verified-download','persisted-role',known);
      if(historical.length)return result(role,'role-history','verified-role-history',known);
      if(structure)return result(role,'model-structure','validated-processing-role',structural);
      return result(role,'component-kind','declared-support-component',components);
    }
    const claims=modelRoleSourceClaims(item),claimRoles=new Set(claims.map(claim=>claim.role));
    if(claimRoles.has('unknown')||claimRoles.size>1)return result('unknown','linked-source','role-evidence-conflict',paired(claims));
    if(claims.length)return result(claims[0].role,'linked-source','publisher-role-tags',claims);
    if(uses.length)return result('unknown','catalog-sha256','catalog-role-unresolved',uses);
    return result('unknown','none','insufficient-evidence');
  }
  return{classify};
}
