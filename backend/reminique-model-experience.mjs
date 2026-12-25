import { useContext } from './reminique-use-context.mjs';
import { reviewCreation } from './reminique-choice-advisor.mjs';
import { settingReview } from './reminique-setting-review.mjs';
import { reviewText, audioMeaningPlan, meaningPlan, judgeCreationMemory, decisionKey } from './reminique-creation-meaning.mjs';
import { setupVoiceDirections, createVoiceDirections, fitsVoiceDial } from './reminique-voice-directions.mjs';
import { setupCanvasForecasts, canvasScores, canvasAdoptions } from './reminique-canvas-forecast.mjs';
import { receiptKey } from './reminique-keys.mjs';
import { localDay } from '../shared/local-day.js';
import { createRenderMemory, imageIntent, setupRenderMemory } from './reminique-render-memory.mjs';
import { inputWithdrawn } from './reminique-references.mjs';
import { forgetPairUses } from './reminique-pair-outcomes.mjs';
import { choiceDomains } from './reminique-choice-domains.mjs';
import { setupVideoChoices } from './reminique-video-choices.mjs';
import { setupMusicChoices } from './reminique-music-choices.mjs';
import { setupVoiceChoices } from './reminique-voice-choices.mjs';
import { setupSfxChoices } from './reminique-sfx-choices.mjs';
import { setupImageChoices } from './reminique-image-choices.mjs';
import { beforeExpressions, deliveredExpressions, expressionAllowed, expressionIntent, openGradeEdits } from './reminique-expression.mjs';
import { randomUUID } from 'node:crypto';
import { LOCAL_AI_CATALOG } from './local-ai-catalog.mjs';
import { BRAIN_ORDER } from './ai-brain.mjs';
import { FIRST_PICTURE_MODELS } from './first-picture.mjs';
import { HOME_MEDIA_MODELS } from './home-media.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { createWorkResults } from './reminique-work-results.mjs';
import { createWorkControls, feedbackKey } from './reminique-work-controls.mjs';
import { preferenceContext } from './reminique-preference-scope.mjs';
import { recommendationMode, requestIntent, requestWords, skipsMemory } from './reminique-intent.mjs';
import { pictureTargets } from './reminique-picture.mjs';
import { referenceControls } from './reminique-context.mjs';
import { patternControls } from './reminique-patterns.mjs';
import { setupDraftPairs, draftAttribution, extraDraftPairs, storeDraftPairs } from './reminique-draft-attribution.mjs';
import { cueReminders, planDraftReminder } from './reminique-draft-reminders.mjs';
import { createResultFeedback, linkedRunSql } from './reminique-result-feedback.mjs';
import { allowed, setupManualEdits, editHistory, preferManualEdits, composerChoices, manualPlan, verifiedEdits, storeManualEdits, storeEditOutcomes } from './reminique-manual-edits.mjs';
import { measureDraftCues } from './reminique-draft-meaning.mjs';
import { createAssessment, setupAssessment } from './reminique-assessment.mjs';
import { createCorrectionChoices, setupCorrectionChoices } from './reminique-correction-choices.mjs';
import { createWriterRouting, setupWriter, writerModes, writerActor, writerBase, identifiedWriter } from './reminique-writer.mjs';

const grades = ['photoTemperature', 'photoContrast', 'photoSaturation'];
const names = { claude:'Claude', codex:'Codex', grok:'Grok', gemini:'Gemini' };
const writerNames = new Map([
  ...LOCAL_AI_CATALOG.models.map(({id,name}) => [id,name]),
  ...BRAIN_ORDER.map(id => [id,names[id]]),
]);
// Keep versions distinct in reports while retaining readable legacy entries.
const writers={has:key=>writerNames.has(writerBase(key)),get:key=>writerNames.get(writerBase(key))};
const painters = new Map(FIRST_PICTURE_MODELS.map(({id,name}) => [id,name]));
const videoModels=new Map(HOME_MEDIA_MODELS.video.map(({id,name})=>[id,name]));
const musicModels=new Map(HOME_MEDIA_MODELS.music.map(({id,name})=>[id,name]));
const voiceModels=new Map(HOME_MEDIA_MODELS.voice.map(({id,name})=>[id,name]));
const sfxModels=new Map(HOME_MEDIA_MODELS.sfx.map(({id,name})=>[id,name]));
const actors={draft:writers,render:painters,video:videoModels,music:musicModels,voice:voiceModels,sfx:sfxModels};
const medium=kind=>['music','video','voice','sfx'].includes(kind)?kind:'render';
const fingerprint = ({kind,prompt,shape,seconds,generateAudio,bpm,lyrics,model,voice,language,instruction}) => receiptKey(
  kind==='sfx'?[prompt.trim(),seconds,model]:
  kind==='voice'?[prompt.trim(),voice,language,instruction||'',model]:
  kind==='music'?[prompt.trim(),lyrics||'',seconds,bpm,model]:
    kind==='video'?[prompt.trim(),shape,seconds,generateAudio]:[prompt.trim(),shape]);
const day = 86400000;
const failure = statusCode => Object.assign(new Error('Invalid model history request.'),{statusCode});

// Older versions used two topic switches as broader manual-setting vetoes.
// Preserve each existing veto until that specific switch is turned back on.
// Keep only flags, never a copy of the settings or the underlying memories.
function setupEditLimits(db) {
  referenceControls(db);
  patternControls(db);
  db.exec(`CREATE TABLE IF NOT EXISTS memory_edit_limits(
      topic TEXT PRIMARY KEY, hidden INTEGER NOT NULL, excluded INTEGER NOT NULL);
    INSERT OR IGNORE INTO memory_edit_limits
      SELECT t.value,
        EXISTS(SELECT 1 FROM memory_hidden_patterns WHERE topic=t.value),
        EXISTS(SELECT 1 FROM synavique_reference r,json_each(r.omitted) e WHERE e.value=t.value)
      FROM json_each('["medium","duration"]') t;
    CREATE TRIGGER IF NOT EXISTS memory_edit_visible AFTER DELETE ON memory_hidden_patterns BEGIN
      UPDATE memory_edit_limits SET hidden=0 WHERE topic=OLD.topic;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_edit_included AFTER UPDATE OF omitted ON synavique_reference BEGIN
      UPDATE memory_edit_limits SET excluded=0
        WHERE NOT EXISTS(SELECT 1 FROM json_each(NEW.omitted) WHERE value=memory_edit_limits.topic);
    END;`);
}

export function setupModelExperience(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_model_control(
      id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL, epoch INTEGER NOT NULL, revision INTEGER NOT NULL);
    INSERT OR IGNORE INTO memory_model_control VALUES(1,1,0,0);
    CREATE TABLE IF NOT EXISTS memory_model_checks(
      asset TEXT NOT NULL, stage TEXT NOT NULL, actor TEXT NOT NULL, topic TEXT NOT NULL,
      outcome TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(asset,stage,topic)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_model_age ON memory_model_checks(at);
    CREATE TRIGGER IF NOT EXISTS memory_model_pause AFTER UPDATE OF recording ON memory_control
      WHEN OLD.recording<>NEW.recording BEGIN
        UPDATE memory_model_control SET epoch=epoch+1;
      END;
    CREATE TRIGGER IF NOT EXISTS memory_model_exclude AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_model_checks WHERE asset=NEW.asset;
    END;`);
  setupAssessment(db);
  setupDraftPairs(db);
  setupManualEdits(db);
  setupCanvasForecasts(db);
  setupEditLimits(db);
  setupCorrectionChoices(db);
  setupWriter(db);
  setupRenderMemory(db);
  setupImageChoices(db);
  setupVideoChoices(db);
  setupMusicChoices(db);
  setupVoiceChoices(db);
  setupVoiceDirections(db);
  setupSfxChoices(db);
  db.exec(`CREATE TRIGGER IF NOT EXISTS memory_use_epoch AFTER UPDATE OF epoch ON memory_model_control
      WHEN NEW.epoch<>OLD.epoch BEGIN DELETE FROM memory_use_pending; END;
    CREATE TRIGGER IF NOT EXISTS memory_use_permission AFTER UPDATE OF revision ON synavique_reference
      WHEN NEW.revision<>OLD.revision BEGIN DELETE FROM memory_use_pending; END;
    CREATE TRIGGER IF NOT EXISTS memory_pair_recorded AFTER INSERT ON memory_pair_outcomes BEGIN
      UPDATE memory_model_control SET revision=revision+1;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_pair_reacted AFTER UPDATE OF vote ON memory_pair_outcomes BEGIN
      UPDATE memory_model_control SET revision=revision+1;
    END;`);
}

const selection = `SELECT c.stage,c.actor,c.topic,c.outcome,c.at,a.action,a.verified,a.other
  FROM memory_model_checks c LEFT JOIN memory_model_actions a USING(asset,stage,topic)`;

// One busy afternoon must not establish a lasting pattern. Count all checks,
// but only compare like tasks over the last seven days with usable evidence.
function summarize(rows, blocked, now) {
  const groups = new Map();
  const assessment = createAssessment(now,writers,painters);
  for (const check of rows) {
    const {stage,actor,topic,outcome,at} = check;
    const name = actors[stage]?.get(actor);
    if (!name || blocked.has(topic)) continue;
    if (stage==='render'||stage==='draft') assessment.observe(check);
    const key = stage + '/' + actor + '/' + topic;
    if (!groups.has(key)) groups.set(key, {stage,actor,name,topic,match:0,different:0,missing:0,uncertain:0,days:new Map()});
    const row = groups.get(key);
    row[outcome]++;
    if (outcome === 'uncertain') continue;
    const date = localDay(at);
    row.days.set(date, (row.days.get(date) || 0) + (outcome === 'match' ? 1 : -1));
  }
  const items = [...groups.values()].map(({days,...row}) => {
    const recent = [...days.values()].slice(0,7);
    const agrees = recent.filter(n => n > 0).length;
    const misses = recent.filter(n => n < 0).length;
    const trend = recent.length < 3 ? 'learning' : agrees >= recent.length * .75 ? 'consistent'
      : misses >= recent.length * .75 ? 'check' : 'mixed';
    return {...row,days:recent.length,trend};
  });
  return {items,assessment:assessment.results()};
}

function writerId(brain,task) {
  const id=brain.kind === 'local' && !BRAIN_ORDER.includes(brain.modelId) ? brain.modelId :
    brain.kind === 'paid' && BRAIN_ORDER.includes(brain.provider) ? brain.provider : null;
  return writerActor(id,task);
}

export function createModelExperience({open,status,now=Date.now,allowPictureSuggestion,resultAsset,resultAssets,workMedia}) {
  const pending = new Map();
  const results=createResultFeedback({open,settings,now,allowed,resultAsset,resultAssets,imageChoiceScope,voiceAllowed});
  const readUses=results.uses.read;
  const contextualUses=(idea,fixed)=>(db,blocked,time,kind,scene)=>
    readUses(db,blocked,time,kind,scene,undefined,useContext(kind,idea,blocked,fixed));
  const renders=createRenderMemory({open,scope:imageChoiceScope,workMedia,resultAsset,resultAssets,now});
  const directions=createVoiceDirections({open,now,scope:voiceChoiceScope,workMedia,uses:results.uses,settings});
  const works=createWorkResults({open,settings,now,results,resultAsset,workMedia,directions});
  const controls=createWorkControls({open,settings,now});
  const corrections = createCorrectionChoices({open,settings,now,painters,allowPictureSuggestion});
  const routing = createWriterRouting({open,settings,now,allowPictureSuggestion,writers,selection});
  let reference, patterns, limits;
  function settings(passive=false) {
    const db = open();
    reference ??= referenceControls(db);
    patterns ??= patternControls(db);
    const prefs = reference.read();
    const {recording,incomplete} = status(false,passive);
    const {enabled,epoch,revision} = db.prepare('SELECT * FROM memory_model_control').get();
    const blocked = new Set([...patterns.hidden(), ...prefs.excluded]);
    limits ??= db.prepare('SELECT topic FROM memory_edit_limits WHERE hidden OR excluded');
    for(const {topic} of limits.all())blocked.add(topic==='medium'?'legacyEdits':'legacySeconds');
    const active = !!enabled && recording && !incomplete && prefs.enabled;
    return {active,enabled:!!enabled,recording,revision,blocked,style:prefs.style,scope:active ? epoch + '/' + prefs.revision : null};
  }
  const timedTables=['memory_voice_reviews','memory_voice_applied','memory_voice_trials','memory_voice_directions','memory_render_samples','memory_model_checks','memory_draft_pairs','memory_manual_edits','memory_edit_outcomes','memory_canvas_trials','memory_canvas_forecasts','memory_canvas_exposures',
    'memory_use_settings','memory_use_exports',...choiceDomains.map(domain=>'memory_'+domain+'_choices')];
  const allTables=[...timedTables,'memory_pair_outcomes','memory_result_runs'];
  function prune(db) {
    results.uses.prunePending(db,now());
    const cutoff=now()-90*day;
    // Expire the original comparison even if a newer workspace revision
    // keeps the editable outcome alive. A per-asset exclusion is narrower.
    db.prepare(`DELETE FROM memory_result_links WHERE (run,slot,owner,field) IN
      (SELECT run,slot,owner,field FROM memory_result_runs WHERE accepted<=?)`).run(cutoff);
    db.prepare('DELETE FROM memory_result_runs WHERE accepted<=?').run(cutoff);
    for(const table of timedTables)db.prepare(`DELETE FROM ${table} WHERE at<=?`).run(cutoff);
  }
  function videoOriginals(scene,conditions,{scope,blocked},time) {
    const roots=new Map();
    if (conditions==='!' || blocked.has('legacyEdits')) return roots;
    const db=open();
    const rows=db.prepare(`SELECT l.asset,r.accepted FROM memory_result_links l ${linkedRunSql}
      JOIN memory_result_feedback f ON f.asset=l.asset AND f.field=l.field
      WHERE r.kind='video' AND r.source='composer' AND r.scope=? AND r.scene=? AND r.conditions=?
        AND r.outcome='direct' AND l.field='shape' AND l.parent='' AND f.delivery='match'
        AND r.accepted>? AND r.accepted<=?`).all(scope,scene,conditions,time-90*day,time);
    if (rows.length>=3) for (const {asset,accepted} of rows) {
      if (results.observations(db,asset,blocked,time).some(r=>r.field==='shape'&&r.choice!=='ask'))
        roots.set(asset,accepted);
    }
    return roots;
  }
  const choiceScopes={image:imageChoiceScope,video:videoChoiceScope,music:musicChoiceScope,voice:voiceChoiceScope,sfx:sfxChoiceScope};
  function memoryActive(kind,scope,paceRevision){
    if(!scope||!isWorkspaceRequest()||choiceScopes[kind]?.()!==scope)return false;
    const pace=reference.readPace();
    return pace.pace!=='manual'&&pace.paceRevision===paceRevision;
  }
  function recentCandidates(kind,scope,plan){
    const recent=results.uses.recentScenes(open(),scope,kind,now());
    if(kind!=='voice')return recent;
    return new Set(plan.scenes.filter(s=>s&&recent.has(directions.contextKey([s]))));
  }
  function meaningBlocked(kind,blocked){
    return blocked.has('legacyEdits')||kind==='music'&&blocked.has('musicGenre');
  }
  function previewChoices({surface,work,fixed},idea,scene,prefs,blocked){
    return composerChoices(open(),blocked,now(),surface,idea,prefs,'suggest',
      controls.project({surface,work}),fixed,contextualUses(idea,fixed),false,[],scene);
  }
  async function recall(body,readStated,readGrades,choiceSource,signal,readVideoGrades){
    if(!isWorkspaceRequest())throw failure(403);
    const {surface,idea}=body;
    if(!['image','video','music','voice'].includes(surface)||typeof idea!=='string'||idea.length>4000||
        (surface==='voice'&&idea!=='')||!controls.validRecall(body))throw failure(400);
    const empty={choices:[]};
    const mode=recommendationMode(idea);
    if(mode==='off'||requestIntent(requestWords(idea))!=='standard')return empty;
    const initial=settings();
    if(!initial.active)return empty;
    const {pace,paceRevision}=reference.readPace();
    if(pace==='manual')return empty;
    const project=controls.project(body);
    // Re-read at confirmation: withdrawal, changed settings and expired
    // evidence must invalidate an outstanding offer before a receipt is issued.
    const scoped=contextualUses(idea,body.fixed);
    const uses=body.canvas?(db,blocked,time,kind,scene)=>[
      ...scoped(db,blocked,time,kind,scene),
      ...canvasAdoptions(db,blocked,time,kind,scene,project,work=>feedbackKey(work,undefined,initial.scope),results.permitted)
    ]:scoped;
    const choices=composerChoices(open(),initial.blocked,now(),surface,idea,{},mode??initial.style,project,body.fixed,uses,!!body.work);
    const scene=(surface==='image'?readGrades:surface==='video'&&readVideoGrades)&&body.work&&!body.canvas&&
      openGradeEdits(surface,idea,initial.blocked)&&preferenceContext(surface,idea);
    let edits=[];
    if(scene&&scene!=='general'){
      try{
        const conditions=useContext(surface,idea,initial.blocked,body.fixed);
        if (surface==='video') {
          const time=now(),roots=videoOriginals(scene,conditions,initial,time);
          if (roots.size>=3) edits=await readVideoGrades(roots,initial.blocked,time);
        } else edits=await readGrades(scene,now(),(memory,id)=>works.selectedEdit(memory,id,scene,conditions));
      }
      catch(error){
        if(error.name==='AbortError')throw error;
        // Optional media may be offline. Keep independently recorded controls available.
      }
    }
    const checkVoice=surface==='voice'&&body.work&&!body.canvas;
    if(!checkVoice&&!choices.length&&!edits.length){
      const plan=choiceSource&&meaningPlan(body);
      if(!plan||meaningBlocked(surface,initial.blocked))return empty;
      const active=()=>memoryActive(surface,initial.scope,paceRevision);
      const decision=await judgeCreationMemory({kind:surface,plan,active,signal,paceRevision,source:choiceSource,
        candidates:()=>recentCandidates(surface,initial.scope,plan),
        async filter(scenes){
          const stated=await readStated();
          if(stated===null||!active())return [];
          return scenes.filter(scene=>previewChoices(body,idea,scene,stated,initial.blocked).length);
        },
        async read(scene){
          const latest=await readStated();
          if(latest===null||!active())return;
          const blocked=new Set([...initial.blocked,...settings().blocked]);
          const items=previewChoices(body,idea,scene,latest,blocked);
          if(items.length)return items;
        }});
      if(!decision||signal?.aborted||!active())return empty;
      return controls.propose(body,decision.value,initial.scope,decision);
    }
    const stated=await readStated();
    if(stated===null||signal?.aborted||reference.readPace().paceRevision!==paceRevision)return empty;
    const written=checkVoice?await directions.recall(body.work,body.voiceCues,useContext('voice',idea,initial.blocked)):undefined;
    if(checkVoice&&reference.readPace().paceRevision!==paceRevision)return empty;
    const current=settings();
    if(!isWorkspaceRequest()||initial.scope!==current.scope||!current.active)return empty;
    const blocked=new Set([...initial.blocked,...current.blocked]);
    if(written){
      const proposal=controls.propose(body,[written],current.scope);
      if(proposal.choices[0]?.confirmed)directions.applied(body,written);
      return proposal;
    }
    const eligible=composerChoices(open(),blocked,now(),surface,idea,stated,mode??current.style,project,body.fixed,uses,!!body.work,edits);
    if(checkVoice&&body.voiceCues)return controls.propose(body,eligible.filter(c=>fitsVoiceDial(body.voiceCues,c)),current.scope);
    return controls.propose(body,eligible,current.scope);
  }
  // Look up the server-issued preview. Store no prompt in the receipt.
  async function review({idea,...body},advisor,modelFor,choiceSource,signal,readStated,policy){
    const preview=body.shown?.[0];
    if(!isWorkspaceRequest()||!advisor||typeof preview!=='string'||typeof idea!=='string'||idea.length>4000||
       !Array.isArray(body.shown)||body.shown.length!==1)return;
    const audio=preview.startsWith('meaning:');
    const lookup=()=>audio?pending.get(preview):controls.offer(preview);
    const record=lookup(),batch=record?.review;
    if(!batch?.question||record.request!==receiptKey([idea]))return;
    const {kind,scene,paceRevision,key}=batch;
    if(policy&&!policy.domains.includes(kind))return;
    if(body.action==='start')return {status:'manual'};
    const current=reviewText(kind,idea);
    if(receiptKey([current])!==batch.question)return;
    batch.until=record.until;
    let source;
    const active=()=>record===lookup()&&record.until>now()&&memoryActive(kind,record.scope,paceRevision)&&
      (!source||source.current()&&key===decisionKey(kind,scene,source,paceRevision));
    async function refresh(){
      source=audio?await workMedia().audioSource():choiceSource();
      if(!source||!active()||!recentCandidates(kind,record.scope,{scenes:[scene]}).has(scene))return false;
      if(audio)return audioAllowed(kind,record)&&receiptKey([await audioValue(kind,scene,record.conditions)])===record.value;
      const prefs=await readStated();
      const {blocked}=settings();
      if(prefs===null||meaningBlocked(kind,blocked))return false;
      const items=previewChoices(record,idea,scene,prefs,blocked);
      return record.items.every(old=>items.some(item=>item.field===old.field&&item.value===old.value));
    }
    return reviewCreation({advisor,modelFor,signal,batch,body,active,refresh,now,policy},current);
  }
  function report(body,signal,readEdits) {
    if (!isWorkspaceRequest()) throw failure(403);
    if(body?.action==='works'||body?.action==='inspect')return works.request(body,signal,readEdits);
    if(body?.action==='result')return results.respond(body);
    if(body?.action==='control')return controls.issue(body);
    const db = open();
    if (body?.action !== 'read') {
      const clear = body?.action === 'clear';
      const writer = body?.action==='writer' && writerModes.includes(body.mode) && Object.keys(body).length===3;
      if ((!clear && !writer && !(body?.action === 'record' && typeof body.enabled === 'boolean')) ||
          !Number.isSafeInteger(body?.revision)) throw failure(400);
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = db.prepare('UPDATE memory_model_control SET enabled=coalesce(?,enabled),epoch=epoch+1,revision=revision+1 WHERE revision=?')
          .run(clear || writer ? null : Number(body.enabled), body.revision);
        if (!result.changes) throw failure(409);
        if (writer) db.prepare('UPDATE memory_writer_setting SET mode=? WHERE id=1').run(body.mode);
        if (clear) db.exec(allTables.map(table=>'DELETE FROM '+table).join('; '));
        db.exec('COMMIT');
        pending.clear();
        controls.clear();
        results.clear();
        works.clear();
        directions.automatic.cancel();
        routing.clear();
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    prune(db);
    const {active,enabled,recording,revision,blocked,scope} = settings();
    const rows = db.prepare(selection+' ORDER BY c.at DESC').iterate();
    const summary = summarize(rows,blocked,now());
    const draftPairs=draftAttribution(db,blocked,writers);
    const hasRecords = !!summary.items.length || !!db.prepare(allTables.map(table=>'SELECT 1 FROM '+table)
      .join(' UNION ALL ')+' LIMIT 1').get();
    const writerMode=db.prepare('SELECT mode FROM memory_writer_setting WHERE id=1').get().mode;
    const useForecasts=results.uses.scores(db,scope,blocked,now());
    const forecasts=canvasScores(db,{scope,blocked},now());
    return {active,enabled,recording,revision,hasRecords,writerMode,...(useForecasts.length?{useForecasts}:{}),...(forecasts.length?{canvasForecasts:forecasts}:{}),...summary,draftPairs,...editHistory(db,blocked,now(),undefined,undefined,undefined,{},readUses),
      cueReminders:cueReminders(db,blocked,writers,now()),corrections:corrections.report(blocked)};
  }

  function audioAllowed(kind,record){
    return record.until>now()&&memoryActive(kind,record.scope,record.paceRevision)&&
      (kind==='voice'||allowed(kind,'seconds',settings().blocked));
  }
  async function audioValue(kind,scene,conditions){
    if(kind==='voice')return (await directions.repeated([scene],conditions))?.english;
    const history=editHistory(open(),settings().blocked,now(),kind,scene,undefined,{},
      (db,blocked,time,k,s)=>readUses(db,blocked,time,k,s,undefined,conditions));
    return history.manualEdits.find(r=>r.field==='seconds'&&r.state==='observed')?.value;
  }
  const audioField=kind=>kind==='voice'?'instruction':'seconds';
  async function validateAudio(receipt,idea,draft,picks){
    const field=audioField(draft.kind);
    if(typeof receipt!=='string'||!receipt.startsWith('meaning:')||!Array.isArray(picks)||!picks.includes(field))return true;
    const record=pending.get(receipt);
    if(!record||record.stage!==draft.kind)return false;
    // A hand-edited replacement belongs to the user.
    if(receiptKey([draft[field]])!==record.value)return true;
    try{
      if(!audioAllowed(draft.kind,record)||record.request!==receiptKey([idea])||record.accepted!==fingerprint(draft))return false;
      const source=await workMedia().audioSource();
      if(!source?.current()||record.decision!==decisionKey(draft.kind,record.scene,source,record.paceRevision))return false;
      const value=await audioValue(draft.kind,record.scene,record.conditions);
      return value===draft[field]&&source.current()&&audioAllowed(draft.kind,record)&&pending.get(receipt)===record;
    }catch{return false;}
  }

  // Only a server-issued, one-use receipt can join these two requests.
  // Nothing about an abandoned suggestion is persisted, even on shutdown.
  function begin(idea) {
    if (!isWorkspaceRequest() || skipsMemory(idea)) return;
    try {
      const initial=settings();
      const {scope,blocked} = initial;
      const style=recommendationMode(idea)??initial.style;
      if (!scope) return;
      let guidance,offer,compare,reminder,creativeTask;
      const finish = (proposal,brain,checks=[],verified=[]) => {
        const writer = writerId(brain,creativeTask);
        const receipt=randomUUID(), stage=medium(proposal.kind);
        const pairs=writers.has(writer)&&compare?compare(proposal):[];
        let manual,patch,direction,hints;
        const original=brain?.kind==='none'||brain?.writerReason==='original';
        if(creativeTask && (writers.has(writer)||original) && isWorkspaceRequest()){
          try{
            const current=settings();
            if(current.scope===scope){
              const omitted=new Set([...blocked,...current.blocked]);
              const info=manualPlan(open(),omitted,now(),idea,proposal,checks,creativeTask,style,contextualUses(idea),original);
              if(info){
                patch=info.patch;
                hints=info.hints;
                if(hints.length)patch.expressionSuggestions=hints.map(h=>({...h}));
                const {kind,scene,shown,validationOnly,applied,suggested}=info;
                manual={kind,scene,shown,validationOnly,applied,suggested,original};
              }
              if(!original)direction=expressionIntent(proposal.kind||'image',idea,{...proposal,...patch},omitted);
            }
          }catch{ /* Optional suggestions cannot prevent creating the original draft. */ }
        }
        if(reminder?.actor===writer && reminder.kind===(proposal.kind||'image')){
          for(const pair of pairs)pair.reminded=reminder.exposure.get(pair.topic);
        }
        for (const [key,item] of pending) if (item.until <= now()) pending.delete(key);
        if (pending.size >= 64) pending.delete(pending.keys().next().value);
        // Bind interventions on the server. The client can edit the proposal
        // or pick a different model, but cannot declare what was advised.
        pending.set(receipt, {scope,blocked,writer,checks,verified,pairs,offer,stage,
          conditions:useContext(proposal.kind||'image',idea,blocked),
          intention:stage==='render'&&imageScope(initial)&&imageChoiceScope()===scope?imageIntent(idea):undefined,
          focus:guidance?.actor===writer ? guidance.topics : null,
          learnVoice:stage==='voice'&&style!=='off'&&voiceAllowed(blocked)&&requestIntent(requestWords(idea))==='standard',
          manual,direction,hints,hash:fingerprint({...proposal,...patch}),until:now()+30*60000});
        return {...patch,[stage==='render'?'pictureReceipt':stage+'Receipt']:receipt};
      };
      // This closure exists only during suggestion. Pending receipts contain
      // coded comparisons and a fingerprint, never source or draft text.
      finish.compare=(intent,{prompt,instruction})=>{
        compare=proposal=>measureDraftCues(proposal.kind||'image',idea,intent,{prompt,instruction},proposal);
      };
      if (style==='off'||requestIntent(requestWords(idea)) !== 'standard') return finish;
      finish.voiceSuggestion=async (draft,task=creativeTask)=>{
        if(draft.model!=='voxcpm2'||task?.task!=='home-voice'||task.directed||!isWorkspaceRequest()||scope!==voiceChoiceScope())return;
        const pace=reference.readPace();
        if(pace.pace==='manual')return;
        try{
          const choice=await directions.home(draft.prompt,useContext('voice',idea,blocked));
          if(choice&&settingReview('voice',idea).offers('instruction',choice.english)&&scope===voiceChoiceScope()&&pace.paceRevision===reference.readPace().paceRevision&&choice.english!==draft.instruction){
            const plan=pending.get(draft.voiceReceipt);
            if(plan)plan.voiceOffered=true;
            return choice.english;
          }
        }catch{ /* Keep the original draft if voice evidence is offline. */ }
      };
      finish.audioSuggestion=async (draft,task)=>{
        const {kind}=draft,field=audioField(kind),key=kind+'Receipt',id=draft[key];
        const record=pending.get(id);
        if(!record||!workMedia||draft.editSuggestions?.[field]!=null)return;
        try{
          const plan=audioMeaningPlan(idea,draft,task);
          if(!plan)return;
          record.paceRevision=reference.readPace().paceRevision;
          const active=()=>pending.get(id)===record&&audioAllowed(kind,record);
          const decision=await judgeCreationMemory({kind,plan,active,paceRevision:record.paceRevision,
            candidates:()=>recentCandidates(kind,scope,plan),source:()=>workMedia().audioSource?.(),
            read:scene=>audioValue(kind,scene,record.conditions)});
          if(!decision||!active()||decision.value===draft[field]||!settingReview(kind,idea).offers(field,decision.value))return;
          const {scene,value}=decision;
          pending.delete(id);
          draft[key]='meaning:'+id;
          pending.set(draft[key],{...record,scene,review:decision.review,decision:decision.key,request:receiptKey([idea]),value:receiptKey([value]),
            accepted:fingerprint({...draft,[field]:value})});
          draft.editSuggestions={...draft.editSuggestions,[field]:value};
        }catch{ /* Optional local comparison leaves the original draft available. */ }
      };
      finish.guide=(task,medium)=>{
        creativeTask=task;
        task.selectObservations=(items,topics)=>{
          if(!isWorkspaceRequest())return [];
          const current=settings();
          if(current.scope!==scope)return [];
          return preferManualEdits(open(),new Set([...blocked,...current.blocked]),now(),idea,medium,items,topics,contextualUses(idea));
        };
        const prepare=task.prepareDraft;
        task.prepareDraft=(brain,system,schema)=>{
          reminder=undefined;
          const base=prepare?.(brain,system,schema);
          try {
            if(!isWorkspaceRequest())return base;
            const current=settings();
            if(current.scope!==scope)return base;
            const actor=writerId(brain,creativeTask);
            if(!identifiedWriter(actor))return base;
            reminder=planDraftReminder(open(),new Set([...blocked,...current.blocked]),writers,now(),actor,medium,idea);
            if(reminder?.note)return {system:(base?.system??system)+'\n\n'+reminder.note,schema:base?.schema??schema};
          } catch { /* Optional guidance cannot block drafting. */ }
          return base;
        };
      };
      function trends(stage,actor) {
        if (!isWorkspaceRequest()) return {items:[],assessment:[]};
        const current = settings();
        if (current.scope !== scope) return {items:[],assessment:[]};
        const query = selection + ' WHERE c.at>? AND c.stage=?' +
          (actor ? ' AND c.actor=?' : '') + ' ORDER BY c.at DESC';
        const rows = open().prepare(query).iterate(now()-90*day,stage,...(actor ? [actor] : []));
        return summarize(rows,new Set([...blocked,...current.blocked]),now());
      }
      finish.focus = brain => {
        const actor = writerId(brain,creativeTask);
        try {
          if (writers.has(actor) && identifiedWriter(actor)) {
            const {items,assessment} = trends('draft',actor);
            const skip = new Set(assessment.filter(row=>row.resting).map(row=>row.topic));
            const topics = new Set(items.filter(row=>row.trend==='check' && !skip.has(row.topic)).map(row=>row.topic));
            guidance = {actor,topics};
            return topics;
          }
        } catch { /* An unreadable history must not block the original request. */ }
        return new Set();
      };
      // A comparison is advisory. Never replace a named choice, initiate a
      // download, or recommend a gain on one target at the cost of another.
      if (style === 'suggest' && allowPictureSuggestion && !/\b(?:z[- ]?image|zit|krea|moss)[- ]?\d*\b|크레아|모스|지이미지/i.test(idea)) {
        finish.alternative = async (proposal,checks,models) => {
          try {
            const owned = models.filter(item=>item.owned===true && painters.has(item.id)).map(item=>item.id);
            if (owned.length<2 || !owned.includes(proposal.model)) return;
            const topics = checks.map(row=>row.topic).filter(topic=>grades.includes(topic));
            if (!topics.length) return;
            const targets = pictureTargets(proposal.prompt);
            if (!topics.every(topic=>targets[topic])) return;
            function compare() {
              const {items:rows,assessment} = trends('render');
              const has = (id,topic,trend) => rows.some(row=>row.actor===id && row.topic===topic && row.trend===trend);
              const improve = topics.filter(topic=>has(proposal.model,topic,'check'));
              if (!improve.length) return;
              const options = owned.filter(id=>id!==proposal.model && topics.every(topic=>has(id,topic,'consistent')));
              if (options.length!==1 || assessment.some(row=>row.resting && row.actor===proposal.model &&
                  row.option===options[0] && topics.includes(row.topic))) return;
              return {model:options[0],topics:improve};
            }
            if (compare() && await allowPictureSuggestion()) {
              const option = compare();
              // Check all requested color goals, including ones the initial
              // choice already handled. A switch can lose an existing match.
              if (option) offer = {original:proposal.model,model:option.model,topics:new Set(topics)};
              return option;
            }
          } catch { /* No suggestion when consent or evidence is unavailable. */ }
        };
      }
      return finish;
    } catch { return; }
  }

  function claim(receipt, final, editedFields, reviewedPicks) {
    if (!isWorkspaceRequest()) return;
    const plan = pending.get(receipt);
    if (!plan || plan.stage!==medium(final.kind)) return;
    pending.delete(receipt);
    if (plan.until <= now() || skipsMemory(final.prompt) || !actors[plan.stage].has(final.model)) return;
    const unchanged = plan.hash === fingerprint(final);
    const {original,fields,appended=[]}=beforeExpressions(final,editedFields,plan.hints);
    const {edits,outcomes,observed=[],verified}=verifiedEdits(plan,original,fields,fingerprint,reviewedPicks);
    const direction=unchanged||verified||plan.hash===fingerprint(original)?plan.direction:null;
    // Do not reinforce a trial through a side effect, such as a mood
    // experiment changing the palette of the resulting image.
    if(direction&&appended.some(h=>h.varied||h.field==='palette'))direction.palette=false;
    const chosen=now();
    let recorded=false;
    const record=(asset,review) => {
      if(recorded||!asset)return;
      recorded=true;
      try {
        const {scope,blocked} = settings();
        if (scope !== plan.scope) return;
        if(plan.intention&&final.requestId){
          const recipe=FIRST_PICTURE_MODELS.find(m=>m.id===final.model)?.recipeId;
          void renders.home(asset,review,final,scope,{recipe,intent:plan.intention,edited:!unchanged})
            .catch(()=>{}); // A missing gallery receipt cannot invalidate the picture.
        }
        const records = [];
        function add(stage,actor,{topic,state}) {
          if (blocked.has(topic) || plan.blocked.has(topic)) return;
          let action;
          if (stage==='draft' && plan.focus) {
            const after = plan.verified.find(check=>check.topic===topic);
            if (after) action = [plan.focus.has(topic)?'remind':'plain',after.state,''];
          }
          if (stage==='render' && unchanged && plan.offer?.topics.has(topic)) {
            if (actor===plan.offer.model) action = ['switch','',plan.offer.original];
            if (actor===plan.offer.original) action = ['keep','',plan.offer.model];
          }
          records.push({values:[asset,stage,actor,topic,state,now()],action});
        }
        const attributed=unchanged && writers.has(plan.writer);
        const pairs=attributed ? extraDraftPairs(plan,blocked) : [];
        if (attributed) {
          for (const check of plan.checks) add('draft',plan.writer,check);
        }
        // Keep clip and audio delivery checks separate from image color measurements
        // and from the writer. Neither is evidence of a user's satisfaction.
        for (const check of review.checks) {
          if (plan.stage==='video' && review.kind==='video' && ['direction','duration','sound'].includes(check.topic)) add('video',final.model,check);
          if (plan.stage==='music' && review.kind==='music' && ['tempo','musicLength','musicLimit'].includes(check.topic)) add('music',final.model,check);
          if (plan.stage==='voice' && review.kind==='voice' && ['voiceRequest','voiceLength','voiceSignal'].includes(check.topic)) add('voice',final.model,check);
          if (plan.stage==='sfx' && review.kind==='sfx' && ['sfxLength','sfxSignal'].includes(check.topic)) add('sfx',final.model,check);
          if (plan.stage==='render' && grades.includes(check.topic)) add('render',final.model,check);
        }
        const cues=deliveredExpressions(direction,review);
        if (!records.length && !pairs.length && !edits.length && !outcomes.length && !observed.length && !cues.length) return;
        const db = open();
        const measured = new Set();
        const spoken=plan.learnVoice&&(!plan.accepted||plan.accepted!==fingerprint(final))&&directions.observation(final);
        const revision=(spoken||outcomes.length||observed.length||cues.length)&&results.revision(asset);
        let canReview=false;
        db.exec('BEGIN IMMEDIATE');
        try {
          prune(db);
          const insert = db.prepare(`INSERT OR IGNORE INTO memory_model_checks
            SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE asset=?)`);
          const mark = db.prepare('INSERT INTO memory_model_actions VALUES(?,?,?,?,?,?)');
          let added = storeDraftPairs(db,asset,plan.writer,pairs,now());
          if(revision&&spoken)added+=results.bind(db,{...spoken,chosen,independent:!plan.voiceOffered&&!plan.accepted,conditions:plan.conditions,asset,stamp:revision,at:now(),scope},review,blocked);
          added+=storeManualEdits(db,asset,edits,blocked,now());
          added+=storeEditOutcomes(db,asset,outcomes,blocked,now(),row=>{
            if(revision&&results.store(db,asset,row,review,revision))canReview=true;
          });
          if(revision&&observed.length){
            const omitted=new Set([...plan.blocked,...blocked]);
            for(const r of observed)added+=results.bind(db,{...r,
              chosen,independent:!plan.accepted&&!!plan.manual&&!plan.manual.applied.includes(r.field)&&!Object.hasOwn(plan.manual.suggested,r.field),
              conditions:plan.conditions,asset,stamp:revision,at:now(),scope},review,omitted);
          }
          if(revision)for(const {field,value} of cues){
            const {kind,scene}=direction;
            if(expressionAllowed(kind,field,blocked)){
              added+=results.uses.bind(db,{conditions:plan.conditions,asset,stamp:revision,at:now(),scope,kind,scene,field,value});
            }
          }
          for (const {values,action} of records) {
            if (!insert.run(...values,asset).changes) continue;
            added++;
            if (values[1]==='render') measured.add(values[3]);
            if (action) mark.run(asset,values[1],values[3],...action);
          }
          if (added) db.exec('UPDATE memory_model_control SET revision=revision+1');
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        if(canReview)review.resultTicket=results.issue(asset,scope);
        if (review.canCorrect && measured.size) return corrections.bind(asset,final.model,review,scope,measured);
      } catch { /* Experience is optional. Never invalidate the review or retry a render. */ }
    };
    record.palette=()=>{
      if(!direction?.palette)return false;
      const current=settings();
      return current.scope===plan.scope&&expressionAllowed(direction.kind,'palette',current.blocked);
    };
    return record;
  }
  function exportAudio(asset,output,work) {
    if (!isWorkspaceRequest()) return;
    const current=settings();
    if (!current.active || current.blocked.has('medium') || current.blocked.has('sound')) return;
    results.uses.exportAudio(open(),asset,output,work,current);
  }
  function reuse(...args){
    const [kind,action,asset,was,added,owner,seq]=args;
    if(inputWithdrawn(kind,action,was,added)){
      if(!asset||!/^w:[a-f0-9]{64}$/.test(owner))return;
      const db=open();
      // An exported edit is still evidence of using its source, even
      // after the editor switches to another input.
      if(seq&&(kind==='edit'||!kind)&&db.prepare(`SELECT 1 FROM memory_events
        WHERE action='refined' AND owner=? AND asset=? AND seq<? LIMIT 1`).get(owner,asset,seq))return;
      const removed=results.uses.withdraw(db,asset,owner);
      if(forgetPairUses(db,owner,asset)||removed)db.exec('UPDATE memory_model_control SET revision=revision+1');
      return;
    }
    corrections.reuse(...args);
    results.observe(...args);
  }
  function commitControls(...args){
    controls.commit(...args);
    works.capture(...args);
    if(args[0]==='voice')directions.capture(args[1],args[2]);
  }
  function forgetTarget(target){
    const db=open();
    const removed=forgetPairUses(db,target);
    let forgotten=0;
    for(const table of ['memory_voice_applied','memory_voice_trials','memory_voice_directions']){
      forgotten+=db.prepare('DELETE FROM '+table+' WHERE owner=?').run(target).changes;
    }
    if(results.uses.forgetTarget(db,target)||removed||forgotten)db.exec('UPDATE memory_model_control SET revision=revision+1');
  }
  function combinationScope(){
    const {active,scope,blocked}=settings();
    return active && !['medium','pickedImage','imageShape'].some(topic=>blocked.has(topic)) ? scope : null;
  }
  function imageChoiceScope(){return imageScope(settings());}
  function imageScope({active,scope,blocked}){
    return active && !['medium','pickedImage','imageShape','pickedImagePalette','photoTemperature','photoContrast','photoSaturation']
      .some(topic=>blocked.has(topic)) ? scope : null;
  }
  function videoChoiceScope(){
    const {active,scope,blocked}=settings();
    return active && !['medium','pickedVideo','direction','duration','sound','pickedVideoPalette']
      .some(topic=>blocked.has(topic)) ? scope : null;
  }
  function musicChoiceScope(){
    const {active,scope,blocked}=settings();
    return active && !['medium','sound','tempo','pickedMusicArc','musicLength','musicLimit']
      .some(topic=>blocked.has(topic)) ? scope : null;
  }
  function voiceChoiceScope(){
    const {active,scope,blocked}=settings();
    return active&&voiceAllowed(blocked)?scope:null;
  }
  function voiceAllowed(blocked){
    return allowed('voice','voice',blocked)&&!['medium','sound','voiceRequest','voiceSignal','voiceLength','voiceText','voiceLanguage',
      'voiceSpeaker','voicePace','voiceTone'].some(topic=>blocked.has(topic));
  }
  function sfxChoiceScope(){
    const {active,scope,blocked}=settings();
    return active && !['medium','sound','sfxSignal','sfxLength','sfxSource','sfxDistance','sfxIntensity','sfxIsolation']
      .some(topic=>blocked.has(topic)) ? scope : null;
  }
  return {exportAudio,validateAudio,voiceReviews:directions.automatic,keepVoiceDirection:directions.keep,renders,imageExperience:works.imageExperience,resultReviews:works.automatic,discardControls:controls.clear,begin,claim,report,review,recall,combinationScope,imageChoiceScope,videoChoiceScope,musicChoiceScope,voiceChoiceScope,sfxChoiceScope,commitControls,reuse,forgetTarget,writer:routing.prepare};
}
