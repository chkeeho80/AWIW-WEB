import { activityText as text } from './activity-store.mjs';

const ACTIVE = new Set(['queued', 'running', 'paused']);
const bilingual = (field, en, ko) => ({ [field]:text(en,4000), [field+'En']:text(en,4000), [field+'Ko']:text(ko,4000) });
const comfyFact = (labelEn,labelKo,en,ko=en) => ({labelEn,labelKo,...bilingual('value',en,ko)});
const COMFY_STAGES = {
  'backing-up-environment':['Creating a Python recovery copy','Python 환경 복구본 만드는 중'],
  'checking-dependencies-before':['Checking dependencies before changes','변경 전 의존성 확인 중'],
  'checking-dependencies-after':['Comparing dependencies after changes','변경 후 의존성 비교 중'],
  'installing-package':['Installing the package','패키지 설치 중'],
  restoring:['Restoring the previous environment','이전 환경으로 복구 중'],
  'restoring-version':['Putting the kept version back','보관한 버전을 꺼내 놓는 중'],
};
const COMFY_DEPENDENCY_TITLES = {
  baseline:['Dependency baseline recorded','변경 전 의존성을 기록했어요'],
  passed:['Dependency check passed','의존성 검사 통과'],
  warning:['Existing dependency conflicts remain','기존 의존성 충돌이 남아 있어요'],
  failed:['New or changed dependency conflicts','새로 생기거나 달라진 의존성 충돌'],
  unverified:['Dependency verification incomplete','의존성 검증을 완료하지 못했어요'],
};
const COMFY_RECOVERY = {
  restored:['Restored the previous source and Python environment within this operation’s recovery scope.','이번 작업의 복구 범위에 있는 소스와 Python 환경을 이전 상태로 복원했어요.'],
  blocked:['Recovery needs attention. Inspect the failure reason and command output before trying again.','복구에 확인이 필요해요. 다시 시도하기 전에 실패 원인과 명령 실행 기록을 확인하세요.'],
  retained:['Recovery files have been kept for this operation.','이번 작업의 복구 파일을 보관하고 있어요.'],
  preparing:['Preparing recovery files.','복구 파일을 준비하고 있어요.'],
  copying:COMFY_STAGES['backing-up-environment'],
  ready:['The recovery copy is ready.','복구본을 준비했어요.'],
  'not-needed':['No package or source changes were applied. No environment restoration was needed.','패키지와 소스 변경을 적용하지 않아 환경을 복구할 필요가 없었어요.'],
  unconfirmed:['The operation ended before its recovery status was confirmed. Inspect the command output before trying again.','복구 상태를 확인하기 전에 작업이 끝났어요. 다시 시도하기 전에 명령 실행 기록을 확인하세요.'],
};

export function comfyOperationDetail(job, state) {
  const facts=[], problems=[], messages=[], active=ACTIVE.has(state);
  const check=job.dependencyCheck&&typeof job.dependencyCheck==='object'?job.dependencyCheck:null;
  if(active&&job.stage){
    const update=/^updating-(\d+)-of-(\d+)$/.exec(job.stage);
    const stage=update?[`Updating package ${update[1]} of ${update[2]}`,`패키지 업데이트 중 · ${update[1]}/${update[2]}`]:COMFY_STAGES[job.stage]||[job.stage,job.stage];
    facts.push(comfyFact('Stage','단계',...stage));
  }
  if(check){
    // A pre-change check is only a baseline, never a successful final comparison.
    const known=check.status==='checking'&&!active?'unverified':['checking','passed','warning','failed','unverified'].includes(check.status)?check.status:'unverified';
    const baseline=check.phase==='before'&&['passed','warning'].includes(known);
    const title=baseline?COMFY_DEPENDENCY_TITLES.baseline:known==='checking'?COMFY_STAGES[check.phase==='before'?'checking-dependencies-before':'checking-dependencies-after']:COMFY_DEPENDENCY_TITLES[known];
    facts.push(comfyFact('Dependency result','의존성 검사 결과',...title));
    if(baseline)messages.push(['This records the environment before changes. A comparison with the updated environment has not completed.','변경 전 환경을 기록한 결과예요. 변경 후 환경과의 비교는 완료되지 않았어요.']);
    else if(known==='warning')messages.push(['These conflicts were present before this operation and are unchanged. They do not fail the update. Workflow execution has not been tested.','작업 전부터 있었고 달라지지 않은 충돌이에요. 이 문제만으로 업데이트를 실패 처리하지 않아요. 실제 워크플로 실행까지 검사한 것은 아니에요.']);
    else if(known==='passed')messages.push(['No new dependency conflicts were found. Workflow execution has not been tested.','새로운 의존성 충돌은 없어요. 실제 워크플로 실행까지 검사한 것은 아니에요.']);
    else if(known==='failed')messages.push(['The comparison found conflicts that were not identical before this operation. These changes were not accepted; check the recovery result.','작업 전과 같지 않은 충돌을 발견했어요. 변경을 정상 완료로 처리하지 않았으며, 복구 결과를 확인할 수 있어요.']);
    else if(known==='unverified')messages.push(check.phase==='before'
      ? ['The dependency check could not establish a reliable baseline. Package installation and source updates did not proceed.','의존성 검사가 제대로 끝나지 않아 비교 기준을 확보하지 못했어요. 패키지 설치와 소스 업데이트는 진행하지 않았어요.']
      : ['The dependency check could not verify the changed environment. It was not accepted as successful; check the recovery result.','변경된 환경의 의존성을 검증하지 못해 정상 완료로 처리하지 않았어요. 복구 결과를 확인하세요.']);
    const groups=baseline||known==='unverified'?[['before','Conflicts recorded before changes','변경 전에 기록한 충돌']]:[];
    if(!baseline)groups.unshift(['introduced','New or changed conflicts','새로 생기거나 달라진 충돌'],['unchanged','Unchanged existing conflicts','변경 없이 남아 있는 기존 충돌'],['resolved','Resolved during this attempt','이번 시도에서 해결된 충돌']);
    for(const [key,en,ko]of groups){
      const entries=Array.isArray(check[key])?check[key]:[];
      if(!entries.length)continue;
      // Bound detail size separately from the command log; disclose truncation.
      const shown=[];let length=0;
      for(const entry of entries){const line=text(entry,2000);if(shown.length===50||length+line.length>3200)break;shown.push(line);length+=line.length+1;}
      const omitted=entries.length-shown.length,value=shown.join('\n');
      facts.push(comfyFact(`${en} (${entries.length})`,`${ko} (${entries.length})`,value+(omitted?`\n${omitted} more; see command output.`:''),value+(omitted?`\n그 외 ${omitted}개는 명령 실행 기록에서 확인하세요.`:'')));
    }
    if(check.error)problems.push(bilingual('message',`Dependency check: ${text(check.error,3500)}`,`의존성 검사: ${text(check.error,3500)}`));
  }else if(state==='failed'&&['core-update','core-restore','nodes-update','git-update','node-version','node-registry-install','node-dependencies'].includes(job.kind)){
    messages.push(['This operation has no dependency comparison record. Its output is available below, but it cannot tell us whether a conflict existed before the operation.','이 작업에는 의존성 비교 기록이 없어요. 아래 실행 기록은 확인할 수 있지만, 충돌이 작업 전부터 있었는지는 이 기록만으로 판단할 수 없어요.']);
  }
  if(job.recovery){
    const recovery=!active&&['preparing','copying','ready'].includes(job.recovery)?'unconfirmed':job.recovery;
    facts.push(comfyFact('Recovery result','복구 결과',...(COMFY_RECOVERY[recovery]||[recovery,recovery])));
  }
  const classified=check&&['dependency_conflicts','dependency_check_unverified'].includes(job.errorCode);
  // Recovery failures can append a distinct reason to an otherwise duplicate dependency error.
  if(job.error&&(!classified||job.recovery==='blocked'))problems.push(bilingual('message',`Operation: ${text(job.error,3500)}`,`작업: ${text(job.error,3500)}`));
  return {facts,errors:problems,...bilingual('message',messages.map(row=>row[0]).join('\n\n'),messages.map(row=>row[1]).join('\n\n'))};
}
