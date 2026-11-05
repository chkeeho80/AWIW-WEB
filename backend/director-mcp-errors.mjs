// Public errors for the exact external Director owner, never provider prose.
// Code lists are explicit: a new backend code stays opaque until classified.
export const DIRECTOR_MCP_ERROR_MAX_BYTES = 24 * 1024;
const definitions = new Map();
function group(codes, message, recoveryAction, recovery, retryable = false) {
  for (const code of codes) definitions.set(code, Object.freeze({ message, recoveryAction, recovery, retryable }));
}

group(['director_mcp_schema_invalid'],
  'The authored Director input does not match its current tool schema.', 'correct-known-schema-fields',
  'Read the current tool schema and correct only the reported known fields. Missing fields and invalid structure are distinguished below; unknown property names and original values are intentionally not reflected. Preserve the original request and existing work. A rejected schema does not prove that an earlier request was accepted or executed.');
group(['director_mcp_input_invalid'],
  'The authored Director input cannot be admitted under its current contract.', 'read-exact-schema-and-work',
  'Read the current tool schema and exact saved work. Supply serializable authored fields without server authority, generated receipts or oversized documents. Preserve the original request and recover any earlier accepted request separately.');

group(['director_mcp_domain_invalid'],
  'The authored Director fields do not match the current story or plan contract.', 'correct-known-authored-contract',
  'Read the exact saved story, references and current plan. Correct the reported field and fixed contract reason: identities must be distinct and registered in their current story or work, the first shot starts with cut, selected prompt references must exist, required text must be nonempty within its supported bounds, and continuity must retain its known groups, locations and state. Preserve unrelated fields and the original request. No write was applied by this refused authoring attempt.');
group(['director_mcp_ending_prompt_english_required'],
  'The visible story ending must be described in English.', 'correct-story-ending-prompt',
  'Correct story.endingPrompt to describe the visible outcome in English. Preserve intended names, quoted visible lettering and the story meaning; this requirement does not change the language of the conversation or authored dialogue.');
group(['director_mcp_camera_invalid'],
  'The camera input does not match the supported composition contract.', 'read-exact-schema-and-work',
  'Read the current camera schema and supported choices. Correct the intended camera field without adding generated authority or changing unrelated story content.');

group(['director_mcp_plan_patch_invalid'],
  'The requested shot patch does not match the current saved plan contract.', 'read-current-plan-and-patch-schema',
  'Read project_get and the current plan_save schema. Use planPatch only for existing shot IDs and exact changed authored fields; preserve story, plan text, other shots and all unmentioned fields. Do not replace the whole plan or invent missing IDs to bypass this refusal.');
group(['director_film_audio_investigation_invalid'],
  'The ASR suspicion investigation does not match its current original analysis or required supporting references.',
  'read-current-audio-findings-investigation-context',
  'Read the original audio_analysis_get investigation template and current Film. Preserve exact binding/source/range/intent/findings and actor references. Investigate suspected content without assuming speech existed; an actual defect needs its retained failed review, compared repair and changed-result reassessment. Do not repeat inference, dismiss a defect with an unsupported ASR-error declaration, or ask for mandatory acceptance.');
group(['director_production_previous_choice_required', 'director_production_scene_choice_required', 'director_production_continuity_required',
  'director_production_presentation_missing', 'director_production_cumulative_preview_required'],
  'The current scene needs its exact presentation, actual assessment and production decision before the next generation.', 'follow-current-scene-checkpoint',
  'Read film_get.workflow.production and its current mode. In default automatic mode inspect actual ordered temporal evidence, retain the exact current reviewId and record the AI-director keep/revise decision with observed continuity and transition reason, then continue. Show the actual scene and saved cumulative preview using the existing media tools. Only an explicitly requested user-confirmation mode waits for the user scene choice. Use nextGenerationInput.continuity exactly; saving, issued evidence and tool permission prove neither perception nor user or final artwork acceptance.');
group(['director_production_planning_required'],
  'The current story, split plan and sound direction need their exact planning assessment before generation.', 'check-current-production-plan',
  'Read the saved story, plan, soundPlan and workflow.production.planning. Check storyProgression, continuity, transitions, ending and sound against that exact basis, correct failed/uncertain findings and save productionUpdate kind:plan-check. Do not invent a passing assessment, omit conditions, generate all scenes first or require routine user permission in automatic mode. A planning check is not actual media inspection or final approval.');
group(['director_production_assessment_required'],
  'Keeping this scene requires its exact current assessment with issued temporal evidence.', 'inspect-current-scene-assessment',
  'Read the current presented candidate/placement, source revision, range and latest review. Consume the required ordered temporal material and save the actual assessment; carry its exact reviewId, observed continuity and justified transition into productionUpdate kind:choose. Native success, one representative frame, evidence issuance and metadata are not proof of scene suitability or AI perception. Preserve fail/uncertain observations and choose a bounded correction or stop instead of fabricating a pass. Default AI direction is not user or final artwork acceptance.');
group(['director_production_mode_choice_mismatch'],
  'The requested decision authority does not match this work explicit scene-confirmation mode.', 'read-current-production-mode',
  'Read workflow.production.mode and the retained mode instruction. Default automatic direction uses AI-director decisions; an explicitly requested user-confirmation mode needs the actual client-reported choice or its exact active bounded delegation. Do not invent user words, infer approval from silence or tool permission, or silently change the mode to bypass this refusal. Final artwork approval remains separately protected.');
group(['director_production_transition_invalid'],
  'The scene transition decision does not fit its current place in the saved plan.', 'reconcile-current-scene-transition',
  'Read the actual accepted scene and next planned purpose. Retain a justified cut or continuation for a nonfinal scene, or ending for the final planned scene, with observed continuity and the exact current assessment. A different camera composition can be intentional. Do not force a last-frame connection or invent unsupported continuation behavior.');
group(['director_production_attempt_count_required'],
  'The execution owner attempt count for this scene is unavailable or inconsistent.', 'read-original-scene-operations',
  'Read the exact current-work scene operations and recover any original unknown request. The owner must count actual retained attempts before another admission; do not invent a count, assume an unknown operation never ran or use a new ID to evade the bound. This is required execution evidence, not a normal creative-choice wait.');
group(['director_production_attempt_limit'],
  'This scene reached its bounded native attempt limit.', 'preserve-scene-and-report-unresolved-problem',
  'Preserve every take, failed observation and original request. Report the concrete unresolved defect, what changed and feasible alternatives within the existing authorization. Do not create another work or request identity, silently raise a limit, mark the defect passed or reinterpret user acceptance as permission for unlimited retries.');
group(['director_production_presentation_invalid', 'director_production_presentation_stale', 'director_production_presentation_reused',
  'director_production_selection_stale', 'director_production_selected_operation_stale', 'director_production_selected_source_stale',
  'director_production_state_invalid', 'director_production_shot_missing', 'director_production_source_check_required', 'director_production_input_invalid', 'director_production_media_unavailable'],
  'The production checkpoint does not match the current scene, source or plan.', 'read-current-scene-checkpoint',
  'Recover the original plan_save request, then read the current Film production checkpoint and exact operation/source revision. Preserve the old choice and media; present and choose the changed result explicitly. Do not generate with guessed references or silently reuse an old choice.');
group(['director_production_delegation_required', 'director_production_delegation_stale', 'director_production_delegation_reused', 'director_production_delegation_scope_invalid'],
  'A delegated creative choice requires the exact active user-reported delegation for this scene.', 'read-scene-choice-authority',
  'Read the current mode and retained delegation. Default automatic AI-director decisions need no delegation. If acting under a particular delegated scope, retain its actual reported instruction, exact active identity and planned scenes; otherwise honor an explicit user-confirmation mode and its actual client-reported choice. Do not fabricate delegation, silently switch modes to bypass refusal, infer it from tool permission or treat it as final artwork approval.');
group(['director_production_stopped'], 'The saved production stop instruction remains active.', 'honor-production-stop',
  'Preserve the current checkpoint and media. Do not start another generation or reinterpret remaining quota or a delegation as permission to ignore STOP.');
group(['director_production_resume_invalid'], 'Resuming this STOP requires a new exact retained subsequent user instruction.', 'read-explicit-resume-instruction',
  'Honor STOP unless the user explicitly requests continuation. Record that exact instruction through requirements_save without changing unrelated requirements. Use its latest same-work sourceRequestId and matching entire userInstruction in a resume-only plan_save productionUpdate. It must be recorded after the latest STOP and unused. Reconnects, quota or mode changes cannot authorize resume. Preserve old stop, failure and review receipts; this changes no budget or media judgment.');
group(['director_sound_plan_invalid', 'director_sound_plan_conflict', 'director_sound_plan_incomplete', 'director_sound_plan_native_unavailable'],
  'The saved sound direction and the supported generation or mix settings are incomplete or inconsistent.', 'reconcile-sound-direction',
  'Read the current soundPlan, exact shot and live recipe audio capability. Correct only the reported field using an explicit intended role/route and supported native audio setting. Version 2 requires an elements array describing the actual native/cue bindings; do not insert an empty list to discard intended sound. Version 1 has no elements field. Bind required cues through the existing audioMix with exact source revision and explicit preview trims or full final ranges. A mixed native track has no verified music/ambience stems. Do not silently add music, mute required sound, split stems, lower gain as a substitute for an overlap decision, or bypass a technical error with user acceptance.');

group(['director_sound_prompt_invalid'],
  'The proposed H3 prompt does not match the selected mode format or an explicit planned sound condition.',
  'author-complete-h3-prompt-from-current-sound-plan',
  'Read project_get for the current shot and soundPlan. First call shot_prompt_preview with guidanceOnly:true, the current projectId, expectedRevision and shotId; no executionInput is needed for this read. Use its current soundPromptGuidance and sectionTemplate for the selected mode and planned roles; guidance_get topic:recipe-rules alone is not that current-shot template. When native roles exclude music, retain non_diegetic_music with the exact literal N/A: neither blank content nor descriptive absence prose is supported. Author one complete current-shot executionInput.prompt using English descriptive soundscape and the exact intended dialogue/lyrics in language-tagged d blocks. Keep original visible lettering and declared names. Do not paste planning labels or whole-work direction into every shot, discard intended sound, invent translation or change source ownership. Correct only the reported section while preserving the complete other sections/settings, then retry normal shot_prompt_preview with the current revision; a successful format check does not prove audible content or quality.');
group(['director_film_narration_invalid'],
  'The explicit offscreen narration binding is incomplete, inconsistent or stale.', 'correct-narration-binding',
  'Read the current project/Film, saved shot dialogue and exact audio_source_get revision. Correct the returned field using existing records or explicit authored narrator/text; do not infer words/cast, change dialogue to ambience, repeat an uncertain write with a new request ID or retry a host safety refusal. A stale plan must be reviewed through plan_save first. No partial narration was saved; this is not listening, review or artwork approval.');
group(['director_material_preparation_required', 'director_material_binding_invalid', 'director_material_inspection_invalid', 'director_material_input_unbound', 'director_material_inspection_unavailable'],
  'The common or current-scene material binding and its exact inspected reference are not ready.', 'read-current-material-preparation',
  'Read the current Film workflow materialPreparation, saved story materials, current shot and registered references. Prepare only the missing required common/current images, read their exact issued pixels and save referenceChecks against the same source revision and actor. Correct the reported authored binding explicitly; never invent a material, copy another work source, silently fall back to text or repeat an uncertain write under a new ID. Issuance and a client observation are not proof of perception or generation effectiveness.');

group(['director_material_inventory_invalid', 'director_material_inventory_required'],
  'The current AI-authored story, shot and material-registry comparison is incomplete, inconsistent or stale.', 'read-current-material-inventory-comparison',
  'Read the exact current project story, shot events and materialInventory context. Compare characters, places, objects, props, styles and intended state changes, then save materialInventory through plan_save. Explicitly empty findings are valid when justified. The server checks exact bindings and comparison consistency, not semantic completeness or what the AI perceived. Preserve missing or uncertain findings; do not invent subjects, change user intent or ask for mandatory artwork acceptance.');

group(['director_scene_connection_invalid', 'director_production_connection_required'],
  'The current preceding/current scene connection lacks a valid exact-scope observation.', 'read-current-scene-connection-context',
  'Read the current production connectionReview reference and inspect both exact preceding-end/current-start windows. Compare story, time, place, mood and action, including a justified intentional change. Save the connection judgment and carry its exact reviewId into the current AI-director choice. Preserve failed comparisons and repair their affected basis; a scene approval, issued frames or an intentional cut is not a server-verified connection judgment.');

group(['director_film_audio_analysis_invalid', 'director_film_audio_analysis_missing', 'director_film_audio_analysis_stale', 'director_film_audio_analysis_limit','director_film_audio_analysis_duplicate'],
  'The requested existing-Voice analysis does not match an available exact current source or retained request.', 'recover-current-audio-analysis',
  'Read film_get.workflow.audio.analysis and use its exact source revision, bounded range and ready existing-model option. Recover the original analysis request after an uncertain response; do not invent timing, retry with fresh IDs, install or switch models automatically. Retain historical and failed results. ASR is auxiliary transcript suspicion, never listening, performance, music, AV, review pass or artwork approval.');
group(['director_production_actor_required'],
  'The execution owner cannot validate reference issuance without the existing authenticated connection actor.', 'read-current-connection-and-work',
  'Use the existing MCP gateway connection and current Film read so the owner receives its actual sanitized actor. Do not invent actor JSON, alter authorization, re-register a client or copy another actor evidence. If the current owner port cannot supply actor provenance, report that missing integration before generation.');
group(['director_reference_evidence_invalid'],
  'The registered reference image, exact source revision or issued evidence no longer matches this work.', 'read-current-reference-and-prepare-image-evidence',
  'Read the current same-work reference and its pinned source revision. Prepare image evidence for that reference without a time range, read its exact part and then record the actual reference observation. Preserve old evidence and failed findings. Do not substitute another source, claim pixels were inspected from a file/cache success, change permissions or blindly retry an unknown request.');
group(['director_identity_comparison_invalid'],
  'The claimed subject identity assessment is inconsistent with its current authored criteria or exact comparison evidence.', 'read-current-identity-comparison-context',
  'Read the current evidence comparisonContext, inspect the issued current/reference/preceding result parts, and compare every saved stable trait and intended state change. Preserve mismatch and uncertainty; correct the authored plan or actual material when required. The server checks source, scope and claim consistency, not what an AI actually perceived. Do not turn a missing comparison into pass, copy prior approval or change a subject merely to hide a defect.');
group(['director_corrective_input_unchanged'],
  'This proposed correction repeats the same effective model input as the retained defective result.', 'compare-defect-and-change-supported-input-or-select-edit-reuse-stop',
  'Read the exact retained defect and its current repair alternatives. Change the relevant supported authored prompt, reference, recipe or settings when that addresses the defect, or explicitly choose a justified edit/reuse/stop path. A different request ID, description or judgment text does not change model input. Preserve the failed take and original request; this refusal occurs before another native reservation. Do not raise retry limits or fabricate a pass.');
group(['director_film_evidence_batch_invalid', 'director_film_evidence_batch_too_large'],
  'This bounded evidence-part read does not match the existing manifest or native media response limit.', 'read-exact-evidence-parts',
  'Read the exact evidence manifest and use either one partIndex or one to four distinct ascending partIndices from that same record. Follow returned remainingPartIndices or read an original oversized part individually. This packs complete existing parts; it never lowers frame/sample coverage, performs a judgment, cancels an operation or authorizes another generation.');

group(['director_film_candidate_reference_missing', 'director_film_candidate_owner_mismatch'],
  'The selected candidate reference is not available for this exact Film work.', 'read-current-work-candidates-and-adopt',
  'Read the current Film and its own retained candidates. Use a returned candidateOperationId or succeeded generated operation only when it belongs to this same work and saved shot. To reuse an existing video, read candidate_source_get for its registered asset and exact sourceRevision, then candidate_adopt in this same work and shot. Save edit placements with the returned candidateOperationId before narration_bind. A candidate or generated operation from another work cannot be placed directly in this work; reuse its registered media asset through same-work adoption instead. Keep all originals and the original failed receipt; this rejection saved no edit or narration. Do not change sources, weaken ownership checks or blindly repeat an uncertain write.');

group(['director_film_visual_reuse_unavailable', 'director_film_visual_identity_unavailable', 'director_film_visual_identity_ineligible'],
  'Exact current visual evidence equivalence could not be established.', 'use-current-visual-evidence',
  'Preserve the previous observations and inspect the original request/current Film. Use fresh exact current temporal evidence and submit the current required review. A missing comparison is not a media defect or permission to copy a pass, skip audio/AV judgment, settle feedback or inherit approval. Do not rerender merely to recover this optional comparison.');

group(['director_film_render_preparation_required'],
  'The authored request mapping or current plan is not ready for rendering.', 'finish-render-preparation',
  'Read film_get.renderPreparation.next and its exact requestTrace references. Complete the retained request mapping and review the current plan before rendering. Source-byte, audio and frame/sample checks still run at admission. This refusal creates no render and does not relax revisions or copy older reviews.');

group(['director_film_stage_review_required'],
  'The final assembly has an unresolved current scene or connection judgment.', 'recover-current-stage-review',
  'Read film_get.production and workflow.productionCoverage. Recover only the affected exact scene or connection assessment and its original issued evidence. Preserve earlier failures and unchanged scenes. Partial repair previews remain available; final assembly cannot turn an unresolved judgment into a pass.');

group(['director_film_stage_audio_required'],
  'A supported current stage sound analysis or its investigation is unfinished.', 'finish-current-stage-audio',
  'Read film_get.workflow.audio.analysis and its exact original request references. Wait for an already running analysis, investigate retained suspicions, or use the returned supported stage analysis action. Do not submit duplicates or treat an error as a capability limit. Preserve the current media; partial repair previews remain available, and unsupported listening stays unverified.');

group(['director_film_inspection_unavailable'],
  'The current Film assessment could not be inspected.', 'inspect-current-film',
  'Read the exact original Film operation and current sources. Retain the missing assessment as unknown; do not call it a media defect, skip required checks or submit another render to recover an unknown operation.');

group(['director_film_feedback_duplicate'],
  'This exact pending revision request is already retained for the current presented version.', 'reuse-existing-feedback',
  'Read the returned existingFeedbackId with film_record_get(kind:feedback) and reuse it in edit_save.revisionFeedback.existingFeedbackId. No feedback, task, revision or request journal entry was created for this rejected request. Keep the original accepted request identity after response loss; do not retry the duplicate under fresh identities.');

group(['director_film_feedback_version_stale'],
  'This revision intent does not match the exact currently presented Film version.', 'read-current-feedback-version',
  'Read film_get for the current delivery/render/source and the retained feedback record for its original target. Reuse an existing pending ID only when it belongs to that exact presented version. Preserve older feedback and results; do not silently retarget the request, invent a replacement source or rerender to bypass this refusal.');

group(['director_film_feedback_review_stale'],
  'The submitted judgment cannot resolve feedback against this current whole-result basis.', 'read-current-feedback-review',
  'Read film_get.workflow for the current render, exact basis/source revision and prepared whole-review reference. Submit the actual required evidence and judgment for that current target, then link only the explicit feedback IDs. Preserve the original observation and blocked resolution receipt; a stale or pre-feedback review cannot establish repair or artwork acceptance.');

group(['director_film_feedback_whole_review_required'],
  'Explicit feedback resolution requires an exact current assembly judgment of its affected obligations.', 'read-current-feedback-review',
  'Read the current render target and required assembly profile from film_get.workflow. Reuse valid exact scene and boundary observations of their own scope. Record the affected current assembly/feedback assessment and explicit feedback IDs; do not repeat the whole movie without a current criterion, manufacture a pass or mark the automatic review task done.');

group(['director_film_feedback_not_pending'],
  'This feedback reference is not an eligible retained task for the requested operation.', 'read-pending-feedback',
  'Read film_get.workflow.unresolvedFeedback and the exact returned feedback records. Reuse only a matching retained task and its original version; do not guess IDs, resolve automatic checks, reopen an explicitly withdrawn request or copy another version into the current result. No user artwork approval is implied.');

group(['director_film_feedback_resolution_blocked'],
  'The optional explicit feedback-resolution bundle is not confirmed.', 'recover-feedback-resolution',
  'Recover the original request, judgment and its feedbackResolution receipt, then read the current Film and pending tasks. Keep failed or uncertain observations unchanged and inspect the actual missing evidence, source or task references. Do not infer a completed repair, repeat uncertain work with new IDs, manufacture a judgment or submit final artwork acceptance to bypass the blocked resolution.');

group(['director_film_approval_stale'],
  'This artwork approval targets an older result or source revision.', 'read-current-review-copy',
  'Read film_get and show the current exact delivery/render/source version. Keep previous approval history, but request a new whole-result decision for the new output. Do not substitute a new identity silently.');
group(['director_film_approval_blocked'],
  'Required observations are unresolved or unverified; optional artwork acceptance cannot supply them.', 'read-current-review-copy',
  'Read film_get.reviewSummary, including unverified observations and current unresolved actions. The exact saved result remains available for playback and feedback. Repair actual errors and report the specific supported-observer limitation; do not ask the user to turn an unverified audio/AV item into an AI pass. Separate final artwork acceptance is optional for ordinary production and keeps its original protected execution path.');
group(['director_film_approval_disclosure_required'],
  'The current server-scoped creative uncertainties have not been linked to this exact artwork acceptance.', 'read-current-review-copy',
  'Read film_get.reviewSummary, explain every current user judgment item alongside the presented exact result, and obtain the explicit completion request. Copy that current disclosureDigest into the protected approval_submit arguments with its exact delivery/render/source version. The digest binds the disclosed items; it does not prove chat text, a human click, playback, listening or an AI pass. Keep real defects and required technical checks blocked.');
group(['director_film_user_judgment_required'],
  'A retained legacy profile does not permit this item to be asserted as an AI pass.', 'read-current-review-profile',
  'Read the current required profile and workflow, preserve actual failed observations and finish the exact supported technical/media work. Current unverified audio/AV stays unverified and cannot be supplied by a user acceptance. Present the saved file with its scope and capability limits. A separate optional artwork acceptance is not an AI observation and keeps its original protected path; general tool permission is not artwork acceptance.');
group(['director_film_protected_approval_required'],
  'This optional artwork acceptance submission requires its exact active protected execution receipt.', 'use-protected-artwork-approval',
  'Present the current version and obtain the explicit completion request, then invoke approval_submit through its advertised owner_request path. Actor metadata, copied receipt headers, confirm:true and ordinary read/action calls cannot replace the protected execution. Client confirmation policy is not independent server verification of chat text, clicks or playback. Recover the original operation and current Film after an uncertain reply.');
group(['director_film_feedback_withdrawal_stale'],
  'The revision-request withdrawal does not identify the current exact review copy.', 'read-current-review-copy',
  'Read film_get and show the current delivery/render/source version before submitting this exact withdrawal. Keep the original feedback and previous decisions. A withdrawal does not repair a defect or approve the artwork.');
group(['director_film_protected_withdrawal_required'],
  'This revision-request withdrawal requires its exact active protected execution receipt.', 'use-protected-feedback-withdrawal',
  'Use feedback_withdraw through its advertised owner_request path only after the user explicitly cancels that particular revision request for the presented version. Ordinary read/action calls, general completion intent or model flags cannot replace this separate protected action.');
group(['director_film_feedback_withdrawal_invalid'],
  'Only an existing open user revision request can be explicitly withdrawn.', 'read-current-actions',
  'Read the current nextActions and original feedback. Do not withdraw automatic checks, completed repairs or nonexistent tasks, and do not interpret ordinary final acceptance as cancellation of all feedback.');
group(['director_film_feedback_already_withdrawn'],
  'This exact version already retains the revision-request withdrawal.', 'recover-original-request',
  'Recover the original request and decision and read film_get. Do not declare a new withdrawal under a fresh ID; the prior feedback and withdrawal remain history.');
group(['director_requirement_verification_unavailable'],
  'A retained requirement has no supported or compatible verification method before execution.', 'connect-requirement-verification-before-execution',
  'Inspect verificationIssues and retain every requirement. Connect its actual supported evidence/check owner, or explain the missing method and agree a scope adjustment before starting. User acceptance cannot replace execution, preservation or forbidden-operation checks; unsupported checks must not first appear as a final approval surprise.');

group(['director_film_audio_invalid'],
  'The Film audio cue contract, saved attribution or exact source range is invalid.', 'read-film-audio-sources',
  'Read current Film cast, dialogue and requirements, then inspect each registered audio source with audio_source_get. Preserve original takes and use exact source revisions, decoded sample clock trims and cues fully inside the Film duration.');
group(['director_film_audio_unavailable'],
  'The owned Film audio inspection or measurement adapter is unavailable.', 'read-owner-readiness',
  'Inspect the selected environment and existing source owner. Do not replace unavailable audio with silence or mark audio and AV reviews passed.');

group(['director_film_audio_measure_request_invalid'],
  'The exact audio measurement request was rejected; no signal result was issued.', 'read-exact-film-audio-template',
  'Read film_get.workflow.audio for the current result and use its flat audio_measure arguments unchanged. A rendered video uses sourceKind:video-audio; asset selects an audio asset. Keep numeric start/end within the actual audio owner duration and at most 120 seconds. For a retained historical file, use its exact record and audio_source_get with its pinned revision. Do not guess fields, split a valid short range, repeat the rejected request, invent measurements or infer a bad file or missing stream from this request error.');
group(['director_film_audio_observation_stale'],
  'The declared audio observation no longer matches the exact current review source or range.', 'read-current-film-evidence',
  'Read the current target revision, range, cue identities and evidence before recording observations. Preserve the previous observation as history; measurements and transcription do not establish native listening or creative pass.');
group(['director_film_audio_measurement_invalid'],
  'The cited Film measurement was not issued by this server for the exact source, range and quoted values.', 'read-film-audio-measurement',
  'Read the original retained measurement through film_record_get(kind:audio-measurement), following the current film_get.workflow.audio reference when needed. Copy its server-provided reviewObservation unchanged into audioObservations; do not reconstruct source, range, digests, observer, coverage, timing or quotedValues. If that record is unavailable or stale, read the current exact Film source before requesting a new measurement. Follow measurementIssue for the safe mismatched field category; do not blindly repeat a rejected citation. Server technical measurements do not establish native listening, acting, music, AV or completion.');
group(['director_revision_conflict', 'director_external_policy_conflict'],
  'The saved Director revision or execution policy changed.', 'read-current-work',
  'Read the current project, changes and execution policy before writing again. Preserve manual changes and the original request identity.');
group(['director_mcp_request_mapping_invalid'],
  'The supplied Director request interpretation does not match exact retained text or requirement identities.', 'correct-request-mapping',
  'Read the retained original request, subsequent instruction sources and uncovered text. Prefer an exact quoted passage with a one-based occurrence when repeated; the server resolves its UTF-16 span. Legacy start/end spans remain supported. Preserve punctuation and unresolved conditions; do not mark them passed. Empty conditions alone do not require user confirmation.');
group(['director_film_guidance_required'],
  'Current Film review guidance is missing.', 'read-director-guidance',
  'Read the Film review guidance and submit or inherit its current appliedGuidance receipt. Save failed or uncertain observations without waiting for repair alternatives. Repair-choice guidance and compared decisions belong to later corrective execution, not observation storage.');

group(['director_film_repair_plan_required'],
  'A compared repair plan for the exact targeted defect is missing or inconsistent.', 'read-current-repair-observations',
  'Read repairRequirementSet.judgmentIds for ALL observations required by this execution. requiredRepairs and missingJudgmentIds name only omissions: ADD those plans to the other required entries, do not replace one judgment with another. Submit the complete repairs array together, with exact judgmentId, current repair-choice guidance and at least two considered alternatives and a compatible chosen action for every negative item. If the set is truncated, read the current Film repair summary and retained review records before executing. Follow the next action for this execution kind; the client chooses the creative alternative and inspects the actual result. Preserve original failures; a changed plan, successful generation or preview is not a quality pass or final acceptance. Ordinary unrelated edits remain available; stop is not permission to execute.');

group(['director_film_repair_unresolved'],
  'An applicable Film defect still lacks a completed repair and current review.', 'read-current-repair-observations',
  'Read current observations and unresolvedObservationIds. Preserve failures and previous deliveries. A changed basis or later pass alone cannot resolve the defect: record a compared corrective execution and its subsequent current review. Do not regenerate automatically or override STOP.');
group(['director_external_guidance_required'],
  'Current planning guidance and exact selected recipe rules are required for this native Film generation.', 'read-director-guidance',
  'Read the planning and recipe-rules guidance for the same work. Save the current topic receipts and exact recipeRules in appliedGuidance before admitting a new candidate. Preserve old operation snapshots and recover their exact owner rather than changing request identities.');
group(['director_external_request_conflict', 'director_external_request_replayed', 'director_film_replayed', 'director_external_receipt_conflict'],
  'This request or retained receipt already belongs to an exact Director intent.', 'recover-original-request',
  'Read request_get with the original requestId and its operation before continuing. Never change IDs to repeat an uncertain write.');
group(['director_external_target_active', 'director_external_todo_active', 'director_film_render_active'],
  'An active or unknown operation already owns this Director target.', 'inspect-original-operation',
  'Inspect the returned operationId, or current operations and render history. Do not submit another operation to bypass an active or unknown owner.');
group(['director_external_limit_reached', 'director_external_limit_below_usage', 'director_external_quota_invalid'],
  'The Director execution limit or retained reservation prevents this request.', 'read-execution-usage',
  'Read the current policy, spent usage, reservations and retained operations. Do not reset usage or create another work to bypass its limit.');
group(['director_external_native_ack_unknown', 'director_external_native_unverified', 'director_external_operation_unknown', 'director_film_render_unknown', 'director_film_reference_unknown', 'director_film_reference_not_committed'],
  'The exact Director operation or cache outcome is not confirmed.', 'inspect-original-operation',
  'Preserve the original request and operation IDs. Read their retained owner state and reference attempt; do not resubmit unknown generation, render or cache work under a new ID.');
group(['director_film_review_evidence_missing', 'director_film_delivery_review_required', 'director_film_reference_review_required', 'director_film_action_review_required'],
  'Current required Director judgments lack supported, issued or fully covered evidence.', 'read-current-evidence',
  'Read the missing items and targets, current review profile, evidence manifests and issued parts. Unsupported perception remains uncertain or not evaluated; never replace it with pass.');
group(['director_film_actions_unresolved'],
  'The Film has an unresolved task or an invalid explicit task decision.', 'read-current-actions',
  'Read the retained nextActions and original feedback. Resolve only existing user tasks with a nonempty reason, the current saved render and a current whole-Film pass recorded after that feedback. Automatic edit review is completed only by the delivery gate.');
group(['director_film_action_invalid'],
  'The submitted decision names no existing user task or attempts to change a read-only derived review.', 'read-current-film-workflow',
  'This rejection concerns only that explicit task decision. next_actions_save cannot create a repair plan. A pending review-current-edit or absent render is not a scene-repair prerequisite. Read film_get workflow; use the exact current presentation and choose:revise before plan changes, then supported plan/check and generate/edit repair inputs. Existing final-result review gates still apply.');
group(['director_film_transformed_placement_render_required'],
  'This placed picture has a color transform; its original source evidence is not the transformed output.', 'inspect-transformed-render',
  'Render the current saved edit through the ordinary Film path, then inspect its exact color-transform item and adjacent boundary in the actual saved render. Preserve original candidate/source judgments as source-only evidence. Do not claim raw source pixels, numeric parameters or a successful render prove the resulting color match. No generation or source alteration is needed.');
group(['video_color_transform_invalid'],
  'The explicit picture color transform is outside the supported numeric contract.', 'correct-picture-color-transform',
  'Use schemaVersion:1 with gain:[r,g,b] and offset:[r,g,b], plus optional gamma:[r,g,b]. Gains and gamma must be finite numbers from0.5 to2; offsets must be from-32 to32. Do not supply filter expressions, LUT paths, unknown fields or automatic grading instructions. Omit the transform to preserve the placed picture.');
group(['director_film_source_changed'],
  'The selected Director media source revision changed.', 'read-current-source',
  'Read candidate_source_get for the same registered video asset and work before adoption. Use its opaque media-owner sourceRevision, not media_results_get revision, a preview hash or guessed file hash. For an existing placement, re-read its exact candidate and current evidence without replacing the preserved original.');

group(['director_external_reference_receipt_missing'],
  'A prepared generation image is not pinned as a reference in this exact Director work.', 'bind-current-work-reference',
  'A prepared source cache alone is not a work reference receipt. Read the current work and capabilities, then describe awiw_app_director_references_add. Only if advertised, add this same owned source to this same work and environment; read its bound receipt and explicitly select it in the current plan before generation. If unavailable, stop as unsupported. Recover existing executions first; do not regenerate the image or recreate the work to bypass the missing receipt.');
group(['director_film_evidence_stale', 'director_external_derived_reference_stale', 'director_external_reference_changed', 'director_external_media_reference_changed', 'director_external_plan_stale', 'director_external_snapshot_changed', 'director_external_recipe_changed', 'director_film_render_changed', 'director_film_delivery_not_current'],
  'A Director source, creative basis, plan or retained render no longer matches the current version.', 'read-current-basis',
  'Read the current work, exact source revision, target and retained operation. Preserve good originals and old judgments; explicitly review reuse against the new basis before further execution.');
group(['director_external_native_owner_mismatch', 'director_film_render_owner_mismatch', 'director_external_operation_owner', 'director_external_operation_project', 'director_external_receipt_invalid'],
  'The retained Director execution identity does not match this work or operation.', 'inspect-exact-owner',
  'Inspect the exact work, operation and native owner receipt. Do not adopt another job, change its identity or treat a conflicting receipt as success.');
group(['director_external_unsupported_capability', 'director_external_action_unsupported', 'director_external_connection_unsupported', 'director_film_placement_unsupported', 'director_duration_requires_split'],
  'The requested Director action or media capability is not supported by this exact path.', 'read-capabilities',
  'Read the current Director guidance, media consumption limits and native recipe capabilities. Keep unsupported requirements explicit; do not reduce them to claim completion.');

// Only compiler-authored discriminators select these static explanations. Neither
// the raw exception message nor a caller-provided recovery string is reflected.
const unsupportedCapabilities = new Map([
  ['shot-identity', {
    message: 'The saved shot identity is outside the native Video identity format.', recoveryAction: 'correct-shot-identity',
    recovery: 'Read the current authored plan. Native shot IDs must contain 1 to 128 letters, digits, underscores or hyphens. Explicitly save a supported identity and its intended plan links before generation; do not silently truncate an ID or replace the work or its history.',
  }],
  ['noncut-connection', {
    message: 'This generation path supports independent cuts, not the saved shot connection.', recoveryAction: 'review-shot-connection',
    recovery: 'Read the current shot connection and native capabilities. Keep the unsupported continuation requirement explicit. Only save a cut plan if that is an intentional creative change; never silently convert continuation or retry the unchanged shot.',
  }],
  ['output-format', {
    message: 'The candidate output format is not a video-file format supported by this Film path.', recoveryAction: 'choose-video-output-format',
    recovery: 'Read current execution settings, then explicitly choose mp4, webm or avi in output.format for this candidate. Animated image output is not a Film video. Preserve existing candidates and recover any admitted operation before another generation request.',
  }],
  ['unsupported-mode', {
    message: 'The selected native recipe does not support the requested input mode.', recoveryAction: 'choose-supported-input-mode',
    recovery: 'Read the selected recipe modes and the current shot inputs. Explicitly select a supported mode or compatible recipe while preserving required image inputs. A todo change cannot add a native capability; do not repeat the unchanged request.',
  }],
  ['guide-conflict', {
    message: 'The selected input mode cannot consume the saved guide image.', recoveryAction: 'reconcile-guide-input',
    recovery: 'Read the work execution settings and exact shot inputs. Choose a native mode and recipe that consume the guide, or explicitly revise the authored guide requirement and settings when intended. Do not silently discard the guide or delete its retained source.',
  }],
  ['reference-list-conflict', {
    message: 'The selected input mode cannot consume the explicit reference image list.', recoveryAction: 'reconcile-reference-list',
    recovery: 'Read current videoSettings.referenceSourceIds, execution overrides and shot.referenceIds. A reference list needs a compatible reference mode and recipe. For an intentional single-start-image request, explicitly reconcile the saved settings and shot selection; never silently discard required references or retry by changing only a todo.',
  }],
  ['multiple-start-references', {
    message: 'The image generation profile accepts one starting image but the saved shot selects multiple references.', recoveryAction: 'select-one-start-reference',
    recovery: 'Read the current work references and this shot.referenceIds. If one starting image is intended, use plan_save to save the complete current plan with only that shot.referenceIds explicitly changed to the chosen starting reference. Preserve every other shot and plan field, all work references, original sources and history. Any explicit sourceId must match that chosen reference; sourceId alone does not override multiple selected references. If all images are required, choose a compatible reference profile instead. Do not recreate the work, delete old references, change only a todo or retry the unchanged generation.',
  }],
  ['text-mode-has-image-inputs', {
    message: 'Text mode conflicts with this shot or work having authored image inputs.', recoveryAction: 'reconcile-text-image-inputs',
    recovery: 'Read the shot referenceIds and the work or override sourceId, lastSourceId and guide inputs. Explicitly choose a compatible image or reference mode, or intentionally revise the plan and saved settings before requesting text-only generation. Do not silently drop authored inputs or remove retained source history.',
  }],
]);
group(['director_external_environment_offline'],
  'This work\'s existing Comfy environment is not running or reachable.', 'read-existing-environment-runtime',
  'Read this work\'s saved environment, current Comfy runtime and existing launch presets through the already authorized tools. An AWIW app-server health check is not Comfy readiness. If starting this installed environment is authorized and no other work or process would be interrupted, use its existing saved-preset start path and wait for readiness before continuing the original work. Do not install, download, change connection permissions, switch environments or take over another process. A catalog read does not itself submit GPU work, but a retained operation may already exist: read the original request and operation records after an uncertain response and do not resubmit blindly.');

group(['director_external_execution_unavailable', 'director_external_execution_not_ready', 'director_external_execution_stopping', 'director_external_environment_unavailable', 'director_external_environment_not_found', 'director_film_unavailable', 'director_film_evidence_unavailable', 'director_external_evidence_unavailable', 'director_video_setup_required', 'director_settings_incomplete'],
  'The required Director owner, media adapter or native setup is unavailable or incomplete.', 'read-owner-readiness',
  'Read current owner readiness and capabilities. Recover any already admitted request before retrying; no new model, installation or permission was requested.', true);
group(['director_film_asset_not_saved', 'director_film_asset_save_failed'],
  'The exact rendered Director file is not yet confirmed as a saved asset.', 'recover-exact-render-save',
  'Inspect this same Film render operation and native export, then recover only its save. Do not create another render or label the file completed.');
group(['director_external_native_failed', 'director_film_render_failed', 'director_film_render_not_submitted', 'director_external_video_output_missing'],
  'The exact Director execution did not produce a confirmed usable result.', 'inspect-retained-result',
  'Read the original operation, error state and any partial result. Preserve its media and choose a new action explicitly; failure alone does not authorize an automatic replacement.');
group(['director_external_operation_canceled', 'director_film_render_canceled'],
  'Cancellation was recorded for this exact Director operation.', 'read-cancellation-outcome',
  'Read the same operation until its actual outcome is known. A canceled wait is not execution cancellation, and prior completed files remain preserved.');
group(['director_external_operation_not_found', 'director_external_child_not_found', 'director_external_run_not_found'],
  'The exact retained Director execution record was not found.', 'recover-original-request',
  'Read the original request receipt and current owner history. A missing record is not proof that execution never occurred; do not repeat unknown work automatically.');
group(['director_project_deleted', 'director_project_active', 'director_environment_changed', 'director_external_environment_changed'],
  'The Director work is deleted, active or bound to another execution environment.', 'read-current-work',
  'Read the current saved work and active operations. Preserve the original environment and media; use the existing restore or explicit owner workflow rather than overwriting the record.');
group(['director_external_execution_too_large', 'director_film_response_too_large'],
  'This Director request or result exceeds its bounded page or media limit.', 'read-smaller-page',
  'Read a smaller exact page or supported media range. Follow totals and remaining part references; do not silently omit required coverage.');
group(['director_change_history_input_invalid', 'director_external_execution_input_invalid', 'director_external_execution_invalid', 'director_external_method_invalid',
  'director_external_owner_required', 'director_external_plan_invalid', 'director_external_settings_recipe_invalid', 'director_external_settings_source_invalid',
  'director_external_snapshot_invalid', 'director_external_observation_invalid', 'director_external_candidate_conflict', 'director_external_todo_conflict',
  'director_external_todo_invalid', 'director_external_todo_target_invalid', 'director_film_invalid', 'director_film_media_invalid',
  'director_film_reference_invalid', 'director_film_trim_out_of_range'],
  'The Director request does not match its exact saved schema, target or source range.', 'read-exact-schema-and-work',
  'Read app_describe, the current work and its exact target record. Correct the intended fields without inventing authority, replacing originals or repeating unknown execution.');

// Native Video preflight also validates the effective settings of a Director
// preview. These exact owner codes are classified statically; raw native prose,
// installed filenames and caller-provided diagnostics remain opaque.
const videoInputRecovery = 'Read project_get for current videoSettings, the selected recipe in awiw_video_catalog, and this executionInput.settings override. Compare the effective input; a field may come from saved settings or the override. Correct only the intended supported input through execution_settings_save or the explicit execution override, then run shot_prompt_preview again. Saving videoSettings replaces its complete object: retain every unrelated current setting. Do not silently rewrite saved settings, weaken native validation, regenerate solely to inspect settings, or repeat an earlier unknown generation.';
for (const [codes, field, reason, message, detail = ''] of [
  [['invalid_video_sampling_lora'], 'loras', 'sampling-lora-contract', 'The selected H3 acceleration profile needs its exact dedicated LoRA weights.',
    'The dedicated sampling adapter must occur once at model weight 1, text weight 0 and phase both; keep unrelated scene LoRAs distinct.'],
  [['invalid_video_loras'], 'loras', 'native-lora-contract', 'The effective video LoRA entries do not match the native loader contract.',
    'Check the selected loader, installed choices, supported phase, weights and entry limit. A model-only loader requires text weight 0.'],
  [['invalid_video_sampling_profile', 'director_sampling_profile_invalid'], 'samplingProfileId', 'sampling-profile-contract', 'The effective sampling profile is not supported by the selected video recipe.'],
  [['invalid_video_recipe'], 'recipeId', 'native-recipe-contract', 'The effective video recipe is not supported by the native Video owner.'],
  [['invalid_video_mode'], 'mode', 'native-mode-contract', 'The effective input mode is not supported by the selected video recipe.'],
  [['invalid_video_models', 'video_sampling_model_incompatible'], 'models', 'native-model-contract', 'The effective model selection does not match the selected native video profile.'],
  [['video_lora_incompatible'], 'loras', 'native-lora-profile-conflict', 'An acceleration LoRA does not match the selected native video sampling profile.'],
  [['invalid_video_prompt', 'director_reference_not_selected'], 'prompt', 'native-prompt-contract', 'The effective prompt or its reference tokens do not match the native video input contract.',
    'Compare the current prompt constraints and actual selected image slots; do not invent or silently discard a reference.'],
  [['invalid_video_references'], 'referenceSourceIds', 'native-reference-contract', 'The effective reference list does not match the selected native video mode.'],
  [['invalid_video_source'], 'sourceId', 'native-source-contract', 'The effective starting or ending source does not match the native video input contract.'],
  [['invalid_video_guide'], 'guideSourceId', 'native-guide-contract', 'The effective guide source does not match the selected native video recipe.'],
  [['invalid_video_output'], 'output', 'native-output-contract', 'The effective video output settings do not match the native output contract.'],
  [['invalid_video_settings', 'director_execution_invalid'], 'settings', 'native-settings-contract', 'The effective video settings or their recipe binding do not match the native execution contract.'],
]) {
  group(codes, message, 'correct-native-video-input', [detail, videoInputRecovery].filter(Boolean).join(' '));
  for (const code of codes) definitions.set(code, Object.freeze({ ...definitions.get(code),
    inputScope: 'effective-video-input', inputIssues: Object.freeze([Object.freeze({ field, reason })]), issueCount: 1 }));
}

const identity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const own = (value, key) => { const descriptor = value && Object.getOwnPropertyDescriptor(value, key); return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined; };
// Public input locations contain only schema vocabulary, never caller record
// keys, enum values, descriptions or Zod's potentially value-bearing messages.
const schemaFieldNames = new Set(('action ambience angle appearance appliedGuidance assessment audioVae authority autoRelease beatId beats bible binding brightness camera castId categories category cause cfg changes characterId characterIds characters checks chosenAction connection connectionReviewId contentDigest continuity cueId cues cumulativeRenderId cumulativeSourceRevision defectId delegationId delivery description dialogue dialogueIndex direction discoveries duration effects elements embedWorkflow enabled end endIds endState ending endingPrompt environmentId evidence evidenceId executionChecks expectedRevision fadeIn fadeOut findings focusEntityId folder format fps frameCast frames gainDb generateAudio genre groupId guidanceVersion guideSourceId height id imagePrompt input inputMode instruction intendedStates kind label language lastSourceId locationId locations loras mappings materialId materialIds materialInventory materialStates materials maximum memoryMode modalities mode models mood movement music muted name native negativePrompt nextDirection noRepeatedSubjectsReason objects observed occurrence operationId options original originalRequest output overlapIntent partIndices phase place plan planPatch presentationId primary productionUpdate projectId projection prompt purpose quote random range reason recipeId recipeRules recipeVersion refImageSize referenceChecks referenceId referenceIds referencePolicy referenceReason referenceSourceIds references registryId repairDecisions requestId requestInterpretation required requirementIds requirements result reviewId role roles route rulesDigest samplingProfileId scene schemaVersion scope script secondary seed shotId shotIds shotSize shots sound soundPlan sourceId sourceIds sourceIn sourceRequestId sourceRevision spokenLanguage stableTraits start startIds startState stateId states steps story storyProgression strengthClip strengthModel synopsis targetSeconds text textEncoder timeOfDay timelineStart title topic topics transition transitions unit userInstruction vae verification videoSettings voice weight width').split(' '));
for (const field of ['groups', 'executionInput', 'guidanceOnly', 'settings', 'context', 'fingerprint', 'candidateId', 'todoId', 'expectedPolicyVersion', 'maxNewCandidates', 'toolName', 'registryRevision', 'waitMs']) schemaFieldNames.add(field);
const inputReasons = new Set(['missing-field', 'invalid-type', 'invalid-choice', 'unknown-fields', 'invalid-format', 'invalid-structure', 'branch-selection-required', 'constraint']);
const inputTypes = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null']);
function safeInputField(value) {
  if (typeof value !== 'string' || value.length > 180 || !/^[A-Za-z][A-Za-z0-9]*(?:\[(?:[0-9]{1,4}|\*)\])*(?:\.[A-Za-z][A-Za-z0-9]*(?:\[(?:[0-9]{1,4}|\*)\])*)*$/.test(value)) return undefined;
  return value.replace(/\[(?:[0-9]{1,4}|\*)\]/g, '').split('.').every(part => schemaFieldNames.has(part)) ? value : undefined;
}
function schemaVariants(node, root, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return [];
  const ref = own(node, '$ref');
  if (typeof ref === 'string' && /^#\/\$defs\/[A-Za-z0-9_-]+$/.test(ref))
    return schemaVariants(own(own(root, '$defs'), ref.slice(8)), root, depth + 1);
  return [node, ...['anyOf', 'oneOf', 'allOf'].flatMap(key => {
    const rows = own(node, key); return Array.isArray(rows) ? rows.slice(0, 32).flatMap(value => schemaVariants(value, root, depth + 1)) : [];
  })].slice(0, 64);
}
function knownInputPath(document, path) {
  let nodes = schemaVariants(document, document), field = '';
  for (const segment of (Array.isArray(path) ? path : []).slice(0, 12)) {
    let next = [], part;
    if (Number.isSafeInteger(segment) && segment >= 0 && segment <= 9999) {
      next = nodes.flatMap(node => schemaVariants(own(node, 'items'), document)); part = '[' + segment + ']';
    } else if (typeof segment === 'string' && schemaFieldNames.has(segment)) {
      next = nodes.flatMap(node => schemaVariants(own(own(node, 'properties'), segment), document));
      if (next.length) part = (field ? '.' : '') + segment;
    }
    if (!next.length && typeof segment === 'string') {
      next = nodes.flatMap(node => schemaVariants(own(node, 'additionalProperties'), document));
      if (next.length) part = '[*]';
    }
    if (!next.length || part === undefined) break;
    field += part; nodes = next;
  }
  const expected = nodes.map(node => own(node, 'type')).find(type => inputTypes.has(type));
  return { field: safeInputField(field) || 'input', ...(expected ? { expectedType: expected } : {}) };
}
function schemaNodesAtPath(node, path, root) {
  let nodes = schemaVariants(node, root);
  for (const segment of path.slice(0, 12)) nodes = nodes.flatMap(value => {
    const next = Number.isSafeInteger(segment) ? own(value, 'items')
      : own(own(value, 'properties'), segment) || own(value, 'additionalProperties');
    return schemaVariants(next, root);
  }).slice(0, 64);
  return nodes;
}
function unionInputBranch(node, path, input, branchCount, root) {
  const unions = schemaNodesAtPath(node, path, root).flatMap(value => ['anyOf', 'oneOf'].flatMap(key => {
    const branches = own(value, key); return Array.isArray(branches) && branches.length === branchCount ? [branches] : [];
  }));
  if (unions.length !== 1) return {};
  const branches = unions[0];
  // Only explicit, differing literal properties can select a branch. A missing
  // or malformed discriminator never licenses guessing the caller's intent.
  const properties = branches.map(branch => {
    const candidates = schemaVariants(branch, root).map(value => own(value, 'properties')).filter(value => value && typeof value === 'object');
    return candidates.length === 1 ? candidates[0] : undefined;
  });
  const keys = Object.keys(properties[0] || {}).filter(key => schemaFieldNames.has(key)
    && properties.every(value => Object.hasOwn(own(value, key) || {}, 'const'))
    && new Set(properties.map(value => own(own(value, key), 'const'))).size > 1);
  const supplied = keys.filter(key => own(input, key) !== undefined);
  const matching = branches.map((_branch, index) => index).filter(index => supplied.length > 0
    && supplied.every(key => own(input, key) === own(own(properties[index], key), 'const')));
  return { ...(matching.length === 1 ? { index: matching[0], branch: branches[matching[0]] } : {}),
    ...(keys.length === 1 ? { discriminator: keys[0] } : {}) };
}
/** The schema document and issues originate in the registered parser. This
 * derives bounded locations only; it never reflects input values or messages. */
export function directorMcpSchemaDiagnostics(document, input, issues) {
  const rows = [], seen = new Set(), all = Array.isArray(issues) ? issues : [];
  let visited = 0, issueCount = 0, truncated = all.length > 128;
  const visit = (list, prefix = [], node = document, depth = 0) => {
    if (depth > 12) { truncated = true; return; }
    for (const issue of list.slice(0, 128)) {
      if (++visited > 128) { truncated = true; break; }
      const relativePath = Array.isArray(own(issue, 'path')) ? own(issue, 'path').slice(0, 12) : [];
      const path = [...prefix, ...relativePath];
      const code = own(issue, 'code');
      let value = input;
      for (const key of path.slice(0, 12)) value = own(value, key);
      const alternatives = own(issue, 'errors');
      if (code === 'invalid_union' && Array.isArray(alternatives) && alternatives.length > 32) truncated = true;
      let branchSelection;
      if (code === 'invalid_union' && Array.isArray(alternatives) && alternatives.length > 0 && alternatives.length <= 32) {
        const selected = unionInputBranch(node, relativePath, value, alternatives.length, document);
        if (selected.branch && Array.isArray(alternatives[selected.index])) {
          visit(alternatives[selected.index], path, selected.branch, depth + 1); continue;
        }
        branchSelection = selected.discriminator ? [...path, selected.discriminator] : path;
      }
      const location = knownInputPath(document, branchSelection || path);
      const reason = code === 'invalid_type' ? value === undefined ? 'missing-field' : 'invalid-type'
        : code === 'unrecognized_keys' ? 'unknown-fields' : code === 'invalid_value' ? 'invalid-choice'
          : code === 'invalid_format' ? 'invalid-format' : branchSelection ? 'branch-selection-required'
            : code === 'invalid_union' ? 'invalid-structure' : 'constraint';
      const expected = own(issue, 'expected');
      const row = { ...location, reason, ...(inputTypes.has(expected) ? { expectedType: expected } : {}) };
      const keys = own(issue, 'keys');
      if (reason === 'unknown-fields' && Array.isArray(keys)) row.unknownFieldCount = Math.min(keys.length, 1000);
      const key = JSON.stringify(row); if (!seen.has(key)) { seen.add(key); rows.push(row); }
      issueCount++;
    }
    if (list.length > 128) truncated = true;
  };
  visit(all);
  return { inputIssues: rows.slice(0, 24), issueCount: Math.min(Math.max(all.length, issueCount), 10000),
    ...(rows.length > 24 || truncated ? { detailsTruncated: true } : {}) };
}
// Only exact application-owned normalizer messages map to public diagnostics.
// No exception prose, caller value, arbitrary key or ID is reflected.
const authoredDomainIssues = new Map([
  ['Each characters entry needs a unique identity.', ['story.characters[*].id', 'distinct-identities-required']],
  ['Each locations entry needs a unique identity.', ['story.locations[*].id', 'distinct-identities-required']],
  ['Each story beats entry needs a unique identity.', ['story.beats[*].id', 'distinct-identities-required']],
  ['Use known story characters in each beat.', ['story.beats[*].characterIds', 'known-story-character-required']],
  ['Use a valid story beat weight and known location.', ['story.beats', 'story-beat-contract']],
  ['Assign story dialogue to a known character or an empty narration identity.', ['story.beats[*].dialogue[*].characterId', 'known-story-dialogue-character-required']],
  ['Use an existing causal story beat for each shot.', ['@shot.beatId', 'known-story-beat-required']],
  ['Use a known story location.', ['@shot.locationId', 'known-story-location-required']],
  ['Use known distinct story characters in each shot.', ['@shot.characterIds', 'known-story-character-required']],
  ['Assign dialogue to a known character or an empty narration identity.', ['@shot.dialogue[*].characterId', 'known-story-dialogue-character-required']],
  ['Each shot must have a unique saved identity.', ['plan.shots[*].id', 'distinct-identities-required']],
  ['The first shot starts with a cut; following shots use cut or continue.', ['plan.shots[0].connection', 'first-shot-cut-required']],
  ['Each <Picture n> token must correspond to a selected reference image.', ['@shot.prompt', 'selected-reference-required']],
  ['The prompt names a reference that is not selected for this shot.', ['@shot.prompt', 'selected-reference-required']],
  ['Assign every beat to its known continuity group and the same location.', ['story.continuity', 'continuity-contract']],
  ['Use at most 32 distinct known continuity groups identities.', ['story.continuity.groups', 'complete-continuity-groups-required']],
  ['Assign each continuity group to a known story location.', ['story.continuity', 'continuity-contract']],
  ['Use the current causal beat’s continuity group and its location.', ['@shot.continuity', 'continuity-contract']],
  ['Keep only the current group’s known props in every state.', ['@shot.continuity', 'continuity-contract']],
  ['Track every shared prop in both states, including offscreen or nonexistent props.', ['@shot.continuity', 'continuity-contract']],
  ['Use a known story actor in the continuity state.', ['@shot.continuity', 'continuity-contract']],
  ['Keep explicit prop existence, the known actor physically holding or wearing it or empty identity, and visible/hidden/offscreen visibility.', ['@continuity', 'prop-state-contract']],
  ['A nonexistent prop cannot be visible or held by an actor.', ['@continuity', 'prop-state-contract']],
]);
for (const [field, label, limit] of [
  ['story.title', 'story title', 180], ['story.synopsis', 'story synopsis', 2000], ['story.bible', 'story bible', 5000],
  ['story.script', 'story script', 12000], ['story.endingPrompt', 'story endingPrompt', 900],
  ['@shot.beatId', 'beatId', 200], ['@shot.startState', 'startState', 1200], ['@shot.action', 'action', 1600], ['@shot.endState', 'endState', 1200],
]) authoredDomainIssues.set('Enter a valid ' + label + ' (' + limit + ' characters maximum).', [field, 'text-contract']);
const authoredDomainReasons = new Set([...authoredDomainIssues.values()].map(([, reason]) => reason).concat('registered-reference-required'));
export function directorMcpAuthoringDomainDiagnostics(message, scope) {
  if (typeof message !== 'string' || typeof scope !== 'string' || !/^(?:story|plan(?:\.shots\[(?:[0-9]|[1-8][0-9]|9[0-5])\])?)$/.test(scope)) return undefined;
  const row = message === 'Select only references saved in this Director project, without duplicates.'
    ? [scope === 'story' ? 'story' : '@shot.referenceIds', 'registered-reference-required'] : authoredDomainIssues.get(message);
  if (!row) return undefined;
  const shot = scope.startsWith('plan.shots[') ? scope : 'plan.shots[*]';
  const field = safeInputField(row[0].replace('@shot', shot).replace('@continuity', scope === 'story' ? 'story.continuity' : shot + '.continuity'));
  return field ? { inputIssues: [{ field, reason: row[1] }], issueCount: 1 } : undefined;
}
const approvalBlockerKinds = new Set(['actual-defect', 'technical-evidence', 'ai-review', 'revision-request', 'unclassified', 'unverified-observation']);
const approvalBlockerReasons = new Set(['actual-defect', 'technical-check-missing', 'review-missing', 'review-evidence-missing',
  'requirement-evidence-missing', 'revision-request-open', 'unknown-requirement', 'current-file-invalid', 'current-version-mismatch', 'required-observation-unverified']);
const approvalBlockerActions = new Set(['repair-recorded-defect', 'collect-technical-evidence', 'review-current-version',
  'link-requirement-evidence', 'resolve-or-explicitly-withdraw-feedback', 'classify-requirement-before-execution', 'read-current-review-copy', 'inspect-supported-observation-and-repair-path']);
const itemIdentity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,239}$/.test(value);
const requirementVerificationReasons = new Set(['missing-evidence-modalities', 'missing-server-execution-check', 'unsupported-execution-check', 'execution-cannot-be-creative']);
const requirementVerificationActions = new Set(['connect_supported_evidence_or_explain_limit_and_adjust_scope_before_execution', 'explain_missing_authoritative_meter_and_adjust_scope_before_execution']);
const measurementIssueFields = new Set(['receipt', 'source', 'range', 'quotedValues', 'observer', 'coverage', 'timing']);
const measurementIssueReasons = new Set(['invalid-shape', 'not-found-or-out-of-scope', 'integrity-error', 'digest-mismatch',
  'identity-mismatch', 'revision-mismatch', 'target-mismatch', 'range-mismatch', 'path-mismatch', 'value-mismatch',
  'observer-mismatch', 'coverage-mismatch', 'timing-mismatch']);
const candidateReferenceCodes = new Set(['director_film_candidate_reference_missing', 'director_film_candidate_owner_mismatch']);
export function isDirectorMcpErrorPath(path) {
  return typeof path === 'string' && path.length <= 1800 && /^\/api\/director\/mcp(?:\/[A-Za-z0-9_-]{1,200})*$/.test(path);
}
function target(value) {
  const kind = own(value, 'kind');
  const types = { candidate: ['operationId'], render: ['operationId'], placement: ['placementId'],
    boundary: ['renderOperationId', 'leftPlacementId', 'rightPlacementId'],'scene-connection':['operationId'] };
  const fields = Object.hasOwn(types, kind) ? types[kind] : null;
  if (!fields || !fields.every(key => (key.endsWith('OperationId') || key === 'operationId' ? uuid : identity)(own(value, key)))) return null;
  return { kind, ...Object.fromEntries(fields.map(key => [key, own(value, key)])) };
}

const reviewEvidenceIssues = new Map([
  ['current-basis-mismatch', ['director_film_evidence_stale', 'basisFingerprint', 'read-current-film-evidence']],
  ['current-profile-mismatch', ['director_film_evidence_stale', 'profileVersion', 'read-current-film-evidence']],
  ['current-target-source-or-basis-mismatch', ['director_film_evidence_stale', 'evidenceIds', 'read-current-film-evidence']],
  ['not-in-declared-evidence', ['director_film_review_evidence_missing', 'consumption.parts.evidenceId', 'read-current-evidence-issuance']],
  ...['duplicate-index', 'unknown-part-index', 'not-issued-to-current-actor'].map(reason =>
    [reason, ['director_film_review_evidence_missing', 'consumption.parts.partIndices', 'read-current-evidence-issuance']]),
]);

const selectionRepairRecovery = 'Keeping a scene is not corrective execution. plan_save does not accept repairs. For an actual defect, use awiw_app_director_shot_generate or awiw_app_director_edit_save with exact applicable repairs, inspect the changed result and affected connection, then present and keep the current reviewed use. For uncertainty without an actual failure, obtain needed current evidence and use the supported awiw_app_director_review_save reassessment path; do not regenerate solely to clear uncertainty. A keep does not resolve an outgoing boundary failure.';
const selectionRepairAction = 'repair-and-reassess-selected-use-before-keep';
const repairIssues = new Map([
  ['missing-required-observations', ['repairs', 'read-current-repair-requirements', 'Some applicable observations have no repair entry.',
    'Read the complete current repairRequirementSet and add the missing entries alongside the other required plans. Preserve the observations and choose the creative corrections yourself.']],
  ['unknown-or-inapplicable-observation', ['repairs.judgmentId', 'read-current-repair-requirements', 'A repair entry is not applicable to this execution.',
    'Read the current required set and exact retained observations. Correct this execution\'s repair references; an empty missing list does not authorize deleting a failure or inventing a new judgment.']],
  ['generation-shot-mismatch', ['repairs.judgmentId', 'correct-generation-shot', 'The corrective generation and linked observation concern different shots.',
    'Compare the current shot with the exact retained observation and correct the execution target or its applicable repair entry. Preserve unrelated normal shots and failures.']],
  ['reassessment-target-mismatch', ['repairs.judgmentId', 'correct-reassessment-target', 'The reassessment target does not cover its linked defect.',
    'Read the exact candidate, placement, boundary or whole-result scope and reassess the affected result. An unrelated positive review cannot resolve this defect.']],
  ['defect-decisions-mismatch', ['repairs.decisions', 'complete-exact-defect-decisions', 'The repair decisions do not cover each exact negative item once.',
    'Read the linked original review and provide one decision for each failed or uncertain defect in that observation. Keep existing failures and do not replace their criteria.']],
  ['insufficient-alternatives', ['repairs.decisions.options', 'compare-at-least-two-alternatives', 'A repair decision does not compare at least two alternatives.',
    'Compare at least two supported alternatives for each exact defect, then record the chosen creative action and reason. The server does not supply or verify that judgment.']],
  ['execution-action-mismatch', ['repairs.decisions.chosenAction', 'choose-compatible-execution-action', 'A chosen repair action is incompatible with this execution kind.',
    'Use an action allowed for the reported execution kind after comparing the actual defect and current plan. Stop is not permission to execute, and execution is not a quality pass.']],
  ['edit-effect-missing', ['repairs.decisions.chosenAction', 'apply-declared-edit-change', 'The proposed edit does not perform its declared corrective change.',
    'Check the exact affected range, placement or audio change. Execute the declared physical correction, or use the existing explicit reassessment path for reuse. No particular trim length or transition is prescribed.']],
  ['current-guidance-required', ['repairs.appliedGuidance', 'read-current-repair-choice-guidance', 'The corrective execution needs the current repair-choice guidance.',
    'Read the current repair-choice topic and applicable recipe rules and retain their exact current references in each repair entry. Do not regenerate media or change requirements to bypass a stale guidance check.']],
]);

const planPatchIssues = new Map([
  ['invalid-shape', ['planPatch', 'read-current-plan-and-patch-schema']],
  ['reason-required', ['planPatch.reason', 'read-current-plan-and-patch-schema']],
  ['plan-conflict', ['planPatch', 'choose-full-plan-or-existing-shot-patch']],
  ['story-conflict', ['planPatch', 'save-story-and-full-plan-explicitly']],
  ['existing-plan-required', ['planPatch', 'read-current-plan']],
  ['current-plan-stale', ['planPatch', 'save-story-and-full-plan-explicitly']],
  ['duplicate-shot', ['planPatch.shots', 'select-distinct-existing-shots']],
  ['unknown-shot', ['planPatch.shots.shotId', 'read-current-plan']],
  ['empty-change', ['planPatch.shots.changes', 'read-current-plan-and-patch-schema']],
  ['invalid-shot-change', ['planPatch.shots.changes', 'read-current-plan-and-patch-schema']],
]);
const planPatchRecovery = new Map([
  ['read-current-plan-and-patch-schema', 'Read the current plan_save input schema and saved project. Supply a nonempty reason and only supported changed authored fields for each exact existing shot. Omitted fields are preserved; supplied arrays and nested field objects replace that field. Do not supply generated authority or blank unrelated placeholders.'],
  ['choose-full-plan-or-existing-shot-patch', 'Use either a full replacement plan or a narrow existing-shot planPatch in one intended write. A full plan replaces all shots and resets omitted optional fields; a patch preserves every unmentioned shot and field. Read the current state before choosing the intended scope.'],
  ['save-story-and-full-plan-explicitly', 'Read the current story and complete plan. A patch cannot silently rebind old directions to a changed story. Reconcile the actual story change through the existing explicit full authoring contract, preserving user conditions, media and failed observations.'],
  ['read-current-plan', 'Read project_get for the same work and its current revision. A shot patch needs an existing saved plan and exact current shot IDs; it cannot add, remove, reorder or guess shots.'],
  ['select-distinct-existing-shots', 'Read the current plan and submit each changed existing shot at most once. Combine its intended authored field changes without replacing unrelated scenes or creating another work.'],
]);

const requestMappingIssues = new Map([
  ['invalid-shape', ['requestInterpretation', 'read-current-request-trace']],
  ['source-not-owned', ['mappings.sourceRequestId', 'read-current-request-trace']],
  ['quote-not-found', ['mappings.quote', 'copy-exact-retained-quote']],
  ['quote-occurrence-required', ['mappings.occurrence', 'specify-exact-quote-occurrence']],
  ['quote-occurrence-out-of-range', ['mappings.occurrence', 'specify-exact-quote-occurrence']],
  ['quote-span-mismatch', ['mappings.quote', 'use-exact-consistent-quote-or-span']],
  ['invalid-span-order', ['mappings.end', 'correct-exact-retained-span']],
  ['span-out-of-range', ['mappings.end', 'correct-exact-retained-span']],
  ['duplicate-requirement-id', ['mappings.requirementIds', 'link-existing-requirements']],
  ['unknown-requirement-id', ['mappings.requirementIds', 'link-existing-requirements']],
  ['required-link-missing', ['mappings.requirementIds', 'preserve-required-requirement-links']],
  ['required-kind-mismatch', ['mappings.kind', 'preserve-required-requirement-links']],
  ['required-condition-downgrade', ['mappings.kind', 'preserve-required-requirement-links']],
]);
const requestMappingRecovery = new Map([
  ['read-current-request-trace', 'Read the current project requestTrace and advertised requestInterpretation schema. Use retained source references and exact fields; do not guess a source or invent a mapping shape.'],
  ['copy-exact-retained-quote', 'Copy an exact quote from the current retained source or use its owner-returned span. Do not paraphrase the request, alter its intent or replace the work to make a match.'],
  ['specify-exact-quote-occurrence', 'Use the one-based exact quote occurrence in the retained source, including overlapping matches. Read the returned bounded match information; do not choose an occurrence by guessing.'],
  ['use-exact-consistent-quote-or-span', 'Read the current retained source. Use an exact quote and matching span, or one supported exact representation. Preserve the original request and requirement links.'],
  ['correct-exact-retained-span', 'Use the current requestTrace span with start before end and within that exact retained source. Do not shorten, delete or reinterpret requirements to repair an invalid span.'],
  ['link-existing-requirements', 'Read the current project requirements and link their exact existing identities once per mapping. Unknown IDs do not create requirements and repeated IDs do not add coverage.'],
  ['preserve-required-requirement-links', 'Keep every existing required condition linked to a compatible required mapping kind. Read the current requirements and requestTrace; do not downgrade a required condition to context, optional text or a test-operation classification.'],
]);

/** Only bounded identifiers/integers cross; messages and recovery are ours. */
export function directorMcpPublicError(value, { path, status } = {}) {
  try {
    if (!isDirectorMcpErrorPath(path) || !Number.isInteger(status) || status < 400 || status > 599) return undefined;
    const code = own(value, 'code'), baseDefinition = definitions.get(code);
    if (!baseDefinition) return undefined;
    const capabilityReason = code === 'director_external_unsupported_capability' ? own(value, 'capabilityReason') : undefined;
    const capability = unsupportedCapabilities.get(capabilityReason);
    const definition = capability ? { ...baseDefinition, ...capability } : baseDefinition;
    const result = { code, ...definition, ...(capability ? { capabilityReason } : {}) };
    if (code === 'director_mcp_schema_invalid' || code === 'director_mcp_domain_invalid') {
      const issues = own(value, 'inputIssues');
      if (Array.isArray(issues)) result.inputIssues = issues.slice(0, 24).flatMap(issue => {
        const field = safeInputField(own(issue, 'field')), reason = own(issue, 'reason'), expectedType = own(issue, 'expectedType');
        if (!field || !(code === 'director_mcp_schema_invalid' ? inputReasons : authoredDomainReasons).has(reason)) return [];
        const unknownFieldCount = own(issue, 'unknownFieldCount');
        return [{ field, reason, ...(inputTypes.has(expectedType) ? { expectedType } : {}),
          ...(reason === 'unknown-fields' && Number.isSafeInteger(unknownFieldCount) && unknownFieldCount >= 0 && unknownFieldCount <= 1000 ? { unknownFieldCount } : {}) }];
      });
      const count = own(value, 'issueCount');
      if (Number.isSafeInteger(count) && count >= (result.inputIssues?.length || 0) && count <= 10000) result.issueCount = count;
      if (own(value, 'detailsTruncated') === true || Array.isArray(issues) && issues.length > (result.inputIssues?.length || 0)) result.detailsTruncated = true;
      if (code === 'director_mcp_schema_invalid' && result.inputIssues?.some(issue => issue.reason === 'branch-selection-required'))
        result.recovery = 'Read awiw_app_describe for this exact registered tool and choose one supported input alternative, including its explicit discriminator when present. Then supply the required fields for that alternative only. The server has not inferred which operation you intended; do not add fields from a different alternative or repeat an unknown write.';
      if (code === 'director_mcp_domain_invalid' && result.inputIssues?.some(issue => issue.field === 'story.continuity.groups' && issue.reason === 'complete-continuity-groups-required'))
        result.recovery = 'Supply story.continuity.groups as an array of 1 to 32 distinct groups. Each group needs id, locationId, layout, axis, cameraSide and props (0 to 8). Each prop needs id, description and initialState:{exists,location,ownerId,visibility}; ownerId is empty or a known story character. Match every beat groupId with its known group and the same locationId. Preserve the authored objective and story; do not invent generated scene content or a passing review.';
    }
    const reviewIssue = own(value, 'reviewEvidenceIssue'), reviewReason = own(reviewIssue, 'reason');
    const reviewDefinition = reviewEvidenceIssues.get(reviewReason);
    if (reviewDefinition && reviewDefinition[0] === code && own(reviewIssue, 'field') === reviewDefinition[1]) {
      const issue = { field: reviewDefinition[1], reason: reviewReason, nextAction: reviewDefinition[2] };
      const declarationIndex = own(reviewIssue, 'declarationIndex');
      if (Number.isSafeInteger(declarationIndex) && declarationIndex >= 0 && declarationIndex <= 127) issue.declarationIndex = declarationIndex;
      const indices = own(reviewIssue, 'partIndices');
      if (Array.isArray(indices) && reviewReason !== 'not-in-declared-evidence' && code === 'director_film_review_evidence_missing') {
        issue.partIndices = [...new Set(indices.slice(0, 64).filter(index => Number.isSafeInteger(index) && index >= 0 && index <= 16383))];
        if (issue.partIndices.length !== indices.length || own(reviewIssue, 'partIndicesTruncated') === true) issue.partIndicesTruncated = true;
      }
      result.reviewEvidenceIssue = issue;
    }
    if(code==='director_film_action_invalid'){
      const issue=own(value,'actionIssue'),field=own(issue,'field'),reason=own(issue,'reason'),projectId=own(issue,'projectId')||own(own(own(issue,'workflowRead'),'arguments'),'projectId');
      if(field==='items.id'&&['unknown-existing-action','derived-read-only'].includes(reason))result.actionIssue={field,reason,
        scope:'rejected-explicit-task-decision-only',nextAction:'read-current-film-workflow-and-use-supported-scene-repair-inputs',
        ...(identity(projectId)?{workflowRead:{toolName:'awiw_app_director_film_get',arguments:{projectId}}}:{})};
    }
    const prepared=own(value,'audioAnalysisPreparedSource');
    if(prepared&&identity(own(prepared,'projectId'))&&uuid(own(prepared,'requestId'))&&uuid(own(prepared,'voiceSourceId'))
      &&hash(own(prepared,'sourceRevision'))&&Number.isSafeInteger(own(prepared,'bytes'))&&own(prepared,'bytes')>0&&own(prepared,'bytes')<=1400000
      &&own(prepared,'preserve')===true){
      result.audioAnalysisPreparedSource=Object.fromEntries(['projectId','requestId','voiceSourceId','sourceRevision','bytes','preserve'].map(key=>[key,own(prepared,key)]));
      result.audioAnalysisPreparedSource.nextAction='preserve-and-read-exact-prepared-voice-source-do-not-import-again';
    }
    if (code.startsWith('director_sound_plan_')) {
      const issue = own(value, 'soundIssue'), field = own(issue, 'field'), reason = own(issue, 'reason');
      const fields = ['soundPlan', 'schemaVersion', 'elements', 'shots', 'shotId', 'cues', 'overlapIntent', 'generateAudio', 'audioMix', 'original',
        'shots.native', 'shots.native.enabled', 'shots.native.roles', 'shots.native.direction'];
      const reasons = ['schema', 'saved-plan-required', 'exact-shot-coverage-required', 'duration', 'range-exceeds-plan', 'unknown-shot', 'unknown-cast',
        'saved-dialogue-binding-required', 'saved-native-dialogue-required', 'authored-sound-without-route', 'mixed-track-intent-required',
        'explicit-setting-conflicts-with-native-route', 'native-audio-unavailable', 'output-duration-mismatch', 'planned-mix-not-bound',
        'whole-track-control-mismatch', 'cue-identities-invalid', 'unplanned-cue', 'role-or-route-mismatch', 'timing-or-mix-mismatch',
        'dialogue-or-shot-mismatch', 'required-cue-not-bound', 'explicit-sound-elements-required', 'unknown-or-repeated-shot',
        'scope-shot-coverage-mismatch', 'explicit-vocal-language-and-text-required', 'unknown-voice-cast', 'whole-work-track-requires-one-cue',
        'independent-native-tracks-are-not-one-continuous-source', 'required-native-track-not-retained', 'native-role-binding-mismatch',
        'saved-voice-line-mismatch', 'cue-role-or-required-binding-mismatch', 'whole-work-cue-coverage-required', 'cue-does-not-cover-declared-shots',
        'cue-extends-outside-declared-shots', 'speech-take-is-not-a-song-generation-route', 'native-role-without-planned-element', 'cue-without-planned-element',
        'native-setting-invalid', 'enabled-native-direction-required', 'disabled-native-direction-must-be-empty',
        'disabled-native-roles-must-be-empty', 'duplicate-native-roles', 'enabled-native-roles-invalid',
        'elements-not-allowed-in-version-1', 'sound-elements-invalid', 'mixed-native-role-binding-mismatch',
        'mixed-native-role-without-planned-element', 'mixed-native-roles-mismatch'];
      const dynamic = !fields.includes(field) && typeof field === 'string' && /^(elements|shots|cues)\.([A-Za-z0-9][A-Za-z0-9_-]{0,199})$/.exec(field);
      const targetId = dynamic ? dynamic[2] : own(issue, 'targetId');
      if ((fields.includes(field) || dynamic) && reasons.includes(reason)) result.soundIssue = {
        field: dynamic ? dynamic[1] : field, ...(identity(targetId) ? { targetId } : {}),
        ...(Number.isInteger(own(issue, 'shotIndex')) && own(issue, 'shotIndex') >= 0 && own(issue, 'shotIndex') < 96 ? { shotIndex: own(issue, 'shotIndex') } : {}),
        reason, nextAction: 'reconcile-sound-direction' };
    }
    if (code.startsWith('director_material_')) {
      const issue = own(value, 'materialIssue'), field = own(issue, 'field');
      const fields = ['story.materials', 'story.materials.referenceIds', 'story.materials.states.referenceIds', 'story.materials.scope',
        'story.materials.stableTraits', 'plan.shots.materialIds', 'plan.shots.materialStates', 'plan.shots.referenceIds', 'referenceReason', 'referenceIds', 'referenceChecks'];
      const reason = ({ director_material_preparation_required: 'preparation-incomplete', director_material_binding_invalid: 'invalid-authored-binding',
        director_material_inspection_invalid: 'invalid-reference-inspection', director_material_input_unbound: 'generation-image-not-bound-to-current-scene' })[code];
      if (fields.includes(field)) result.materialIssue = { field, reason, nextAction: 'read-current-material-preparation' };
    }
    if (['director_material_inventory_invalid', 'director_material_inventory_required'].includes(code)) {
      const issue = own(value, 'inventoryIssue'), field = own(issue, 'field'), reason = own(issue, 'reason');
      const fields = ['materialInventory', 'materialInventory.categories', 'materialInventory.discoveries', 'materialInventory.discoveries.shotIds',
        'materialInventory.discoveries.registryId', 'materialInventory.discoveries.intendedStates', 'materialInventory.noRepeatedSubjectsReason'];
      const reasons = ['invalid-comparison-shape', 'category-not-reconciled', 'empty-inventory-needs-comparison-reason', 'duplicate-discovery',
        'unknown-or-duplicate-shot', 'no-subject-claim-contradicts-discovery', 'unknown-registry-binding', 'discovered-subject-not-registered',
        'discovery-not-bound-to-shot', 'duplicate-state-shot', 'state-outside-discovered-use', 'state-binding-mismatch', 'stateful-use-not-compared',
        'registered-repeated-use-not-compared', 'current-complete-comparison-required', 'story-plan-registry-comparison-required',
        'comparison-basis-changed', 'retained-comparison-invalid', 'comparison-needs-revision'];
      if (fields.includes(field) && reasons.includes(reason)) result.inventoryIssue = { field, reason,
        nextAction: 'read-current-material-inventory-context-and-save-comparison' };
    }
    if (['director_scene_connection_invalid', 'director_production_connection_required'].includes(code)) {
      const issue = own(value, 'connectionIssue'), field = own(issue, 'field'), reason = own(issue, 'reason');
      const fields = ['target', 'kind', 'connectionObservations', 'checks', 'items.edit-continuity','connectionResolutions','connectionResolutions.planChange','connectionObservations.checks.place.environment'];
      const reasons = ['preceding-scene-required', 'wrong-review-target', 'current-pair-observations-required', 'invalid-fields',
        'duplicate-dimension', 'pass-contradicts-comparison-or-missing-dimension', 'unchanged-failed-pair',
        'resolution-requires-current-pass','no-matching-unresolved-failure','failure-list-limit','unresolved-failure-links-required',
        'duplicate-failure-link','failure-reference-mismatch','failed-item-not-reassessed','actual-repair-change-required','unexpected-plan-change',
        'exact-related-plan-change-required','intended-change-comparison-required','original-observation-mismatch','actual-environment-comparison-required','scene-connection-temporal-required',
        'retained-predecessor-unavailable','retained-predecessor-changed'];
      if (fields.includes(field) && reasons.includes(reason)) result.connectionIssue = { field, reason,
        nextAction: ['retained-predecessor-unavailable','retained-predecessor-changed'].includes(reason)?'read-current-film-boundary-or-reestablish-predecessor'
          : reason==='wrong-review-target'?'read-current-target-review-contract-and-omit-scene-connection-fields'
          : reason==='scene-connection-temporal-required'?'use-current-scene-connection-temporal-template'
          : reason==='actual-environment-comparison-required'?'inspect-both-exact-windows-and-record-place-environment'
          : field.startsWith('connectionResolutions') ? 'read-unresolved-connection-failures-and-submit-exact-reassessment-links'
          : reason === 'unchanged-failed-pair' ? 'repair-affected-connection-and-inspect-new-basis'
          : 'read-current-scene-connection-context-and-inspect-both-exact-windows' };
      if(result.connectionIssue&&['retained-predecessor-unavailable','retained-predecessor-changed'].includes(reason)){
        const projectId=own(issue,'projectId');
        if(identity(projectId))result.connectionIssue.fallbackRead={toolName:'awiw_app_director_film_get',arguments:{projectId},
          instruction:'Read the current saved-render boundary review references, if available. Inspecting retained media does not require reaccepting it or repairing production eligibility. Changed media must not be silently substituted.'};
      }
      if(result.connectionIssue&&reason==='scene-connection-temporal-required'){
        const args=own(own(issue,'prepare'),'arguments'),projectId=own(args,'projectId'),expectedRevision=own(args,'expectedRevision'),selected=target(own(args,'target')),
          windowSeconds=own(own(args,'target'),'windowSeconds');
        if(identity(projectId)&&Number.isSafeInteger(expectedRevision)&&expectedRevision>0&&selected?.kind==='scene-connection'
          &&(windowSeconds===undefined||Number.isFinite(windowSeconds)&&windowSeconds>0&&windowSeconds<=5))
          result.connectionIssue.prepare={toolName:'awiw_app_director_evidence_prepare',arguments:{projectId,expectedRevision,
            target:{...selected,...(windowSeconds===undefined?{}:{windowSeconds})},kind:'temporal',purpose:'connection'},stillRequired:['requestId']};
      }
    }
    if(code==='director_film_audio_investigation_invalid'){
      const issue=own(value,'audioInvestigationIssue'),field=own(issue,'field'),reason=own(issue,'reason');
      const fields=['analysis','input','actor','findingCodes','analysisRequestId','bindingDigest','sourceRevision','intentDigest','findingsDigest','range','classification','defectReviewId','support'];
      const reasons=['invalid-retained-pins','current-complete-exact-analysis-required','invalid-investigation-shape','original-analysis-actor-required',
        'no-suspected-findings','current-analysis-pins-mismatch','all-current-suspicions-required','existing-defect-cannot-be-dismissed','existing-defect-state-required',
        'exact-applicable-negative-review-required','independent-analysis-required','exact-owner-verified-reference-required',
        'reuse-current-investigation-record','preserve-bounded-investigation-history','invalid-investigation-route',
        'prompt-spoken-direction-needs-specific-support'];
      if(fields.includes(field)&&reasons.includes(reason))result.audioInvestigationIssue={field,reason,nextAction:'read-current-audio-findings-investigation-context'};
    }
    if(code==='director_sound_prompt_invalid'){
      const issue=own(value,'soundIssue'),field=own(issue,'field'),reason=own(issue,'reason');
      const reasons=['h3-planning-metadata-not-model-input','h3-mode-sections-required','h3-section-content-required','h3-planned-soundscape-required','h3-unplanned-native-score',
        'h3-dialogue-tag-format','h3-planned-voice-count-mismatch','h3-dialogue-language-tag-required',
        'h3-planned-voice-content-mismatch','h3-description-script-not-supported'];
      const fields=['integrated_multimodal_description','subject_definitions','summary','retention_analysis','detailed_description',
        'overall_soundscape','non_diegetic_music'];
      const expected=own(issue,'expectedFields');
      if(field==='executionInput.prompt'&&reasons.includes(reason))result.soundIssue={field,reason,
        nextAction:'author-complete-h3-prompt-from-current-sound-plan',
        ...(Array.isArray(expected)&&expected.length<=6&&new Set(expected).size===expected.length&&expected.every(item=>fields.includes(item))
          ?{expectedFields:[...expected]}:{}),
        ...(own(issue,'promptContractVersion')==='director-h3-native-prompt-v1'?{promptContractVersion:'director-h3-native-prompt-v1'}:{}),
        guidanceRead:{toolName:'awiw_app_director_guidance_get',arguments:{topic:'recipe-rules'}},
        promptPreviewRead:{toolName:'awiw_app_director_shot_prompt_preview',arguments:{guidanceOnly:true},
          requiredArguments:['projectId','expectedRevision','shotId'],
          inputAction:'read-current-shot-format-before-correcting-complete-input'}};
      const requirement=own(issue,'sectionRequirement');
      if(result.soundIssue&&['h3-unplanned-native-score','h3-section-content-required'].includes(reason)
        &&own(requirement,'section')==='non_diegetic_music'&&own(requirement,'expectedValue')==='N/A'
        &&own(requirement,'reason')==='native-music-not-planned'){
        result.soundIssue.sectionRequirement={section:'non_diegetic_music',expectedValue:'N/A',reason:'native-music-not-planned'};
        result.soundIssue.nextAction='set-unplanned-native-score-to-literal-na-and-preview';
      }
    }
    if (code.startsWith('director_film_audio_analysis_')) {
      const issue = own(value, 'audioAnalysisIssue'), field = own(issue, 'field'), reason = own(issue, 'reason');
      const fields = ['input', 'binding', 'adapter', 'modelId', 'voiceSource', 'run', 'revision', 'result'];
      const reasons = ['exact-pcm-extraction-mismatch', 'invalid-pcm-wav', 'pcm-sample-metadata-mismatch', 'retained-binding-integrity',
        'existing-voice-audio-adapter-unavailable', 'exact-owned-target-and-bounded-range-required', 'selected-existing-asr-not-ready-no-install-or-fallback',
        'cached-voice-source-bytes-mismatch', 'voice-run-owner-input-mismatch', 'current-owner-admission-guard-required', 'voice-result-text-or-model-mismatch',
        'original-voice-run-missing','original-request-actor-mismatch','original-journal-input-mismatch'];
      if (fields.includes(field) && reasons.includes(reason)) result.audioAnalysisIssue = { field, reason,
        nextAction: 'read-current-film-audio-analysis-context-and-recover-original-request' };
      if(code==='director_film_audio_analysis_duplicate'&&uuid(own(value,'existingRequestId'))&&identity(own(value,'projectId'))){
        result.existingRequestId=own(value,'existingRequestId');result.projectId=own(value,'projectId');
        result.audioAnalysisIssue={field:'requestId',reason:'same-current-input-already-bound',nextAction:'read-original-audio-analysis'};
        result.reuseReference={toolName:'awiw_app_director_audio_analysis_get',arguments:{projectId:result.projectId,requestId:result.existingRequestId}};
      }
    }
    if (code === 'director_reference_evidence_invalid') {
      const issue = own(value, 'referenceIssue'), field = own(issue, 'field'), reason = own(issue, 'reason');
      const fields = ['referenceId', 'source', 'sourceRevision', 'kind', 'basisFingerprint', 'evidenceId', 'actor'];
      const reasons = ['missing-current-work-reference', 'reference-image-reader-unavailable', 'reference-source-changed',
        'reference-requires-image-without-time-range', 'reference-criteria-changed-during-preparation', 'reference-manifest-integrity',
        'reference-evidence-stale', 'reference-part-too-large', 'reference-changed-during-read', 'reference-check-does-not-match-exact-image', 'reference-manifest-binding-mismatch',
        'exact-image-not-issued-to-current-actor'];
      if (fields.includes(field) && reasons.includes(reason)) result.referenceIssue = { field, reason,
        nextAction: 'read-current-reference-and-prepare-image-evidence' };
    }
    if (code === 'director_identity_comparison_invalid') {
      const issue = own(value, 'identityIssue'), field = own(issue, 'field'), reason = own(issue, 'reason');
      const fields = ['identityComparisons', 'comparisonContext', 'identityComparisons.subjectId', 'story.materials.stableTraits',
        'identityComparisons.expectedStableTraits', 'identityComparisons.references', 'identityComparisons.previous', 'identityComparisons.traits', 'items.identity-and-cast', 'repairs'];
      const reasons = ['no-current-scene-subjects', 'criteria-or-reference-basis-changed', 'complete-structured-comparisons-required',
        'exact-current-subject-coverage-required', 'unknown-current-subject', 'explicit-stable-traits-preparation-required',
        'authored-identity-or-state-mismatch', 'reference-source-or-criteria-mismatch', 'preceding-selection-mismatch',
        'unknown-or-repeated-stable-trait', 'identity-pass-contradicts-comparison-or-missing-basis', 'preceding-owner-validation-required',
        'preceding-source-review-or-issuance-changed', 'scope-correction-link-required', 'scope-correction-not-established'];
      if (fields.includes(field) && reasons.includes(reason)) result.identityIssue = { field, reason,
        nextAction: reason.startsWith('scope-correction-') ? 'correct-shot-scope-then-reassess-current-evidence' : 'read-current-identity-comparison-context' };
    }
    if (code === 'director_corrective_input_unchanged') {
      const issue = own(value, 'correctiveIssue');
      if (own(issue, 'field') === 'executionInput' && own(issue, 'reason') === 'effective-model-input-unchanged') result.correctiveIssue = {
        field: 'executionInput', reason: 'effective-model-input-unchanged', nextAction: 'compare-defect-and-change-supported-input-or-select-edit-reuse-stop' };
    }
    if (code.startsWith('director_film_evidence_batch_')) {
      result.batchIssue = { field: 'partIndices', reason: code.endsWith('too_large') ? 'native-response-limit' : 'invalid-manifest-part-selection',
        nextAction: 'read-exact-evidence-parts', maximumParts: 4, samplingChanged: false };
    }
    if (candidateReferenceCodes.has(code)) {
      const issue = own(value, 'candidateIssue'), field = own(issue, 'field'), reason = own(issue, 'reason');
      if (['operationId', 'candidateOperationId', 'placements.operationId'].includes(field)
        && ['missing-current-work-candidate', 'candidate-work-mismatch'].includes(reason)
        && own(issue, 'nextAction') === 'read-current-work-candidates-and-adopt') {
        result.candidateIssue = { field, reason, nextAction: 'read-current-work-candidates-and-adopt' };
      }
      // No candidate/work identifiers are reflected for an unavailable scope.
      return result;
    }
    if (code === 'director_film_audio_measurement_invalid') {
      const issue = own(value, 'measurementIssue'), field = own(issue, 'field'), reason = own(issue, 'reason');
      if (measurementIssueFields.has(field) && measurementIssueReasons.has(reason)
        && own(issue, 'nextAction') === 'read-issued-measurement-citation') {
        result.measurementIssue = { field, reason, nextAction: 'read-issued-measurement-citation' };
      }
    }
    if (code === 'director_film_narration_invalid') {
      const issue = own(value, 'narrationIssue'), field = own(issue, 'field'), reason = own(issue, 'reason');
      const fields = /^(?:input|plan|placements|requestId|expectedRevision|reason|narrator(?:\.(?:castId|definition|definition\.(?:name|appearance|imagePrompt|referenceIds)))?|dialogue(?:\.(?:mode|shotId|dialogueIndex|text|delivery))?|cue(?:\.(?:cueId|role|source|source\.(?:kind|assetId)|sourceRevision|sourceIn|sourceOut|timelineStart|gainDb|fadeIn|fadeOut|provenance|requirementIds|shotId|castId|dialogueIndex|utteranceId))?)$/;
      const reasons = new Set(['schema', 'saved-story-plan-required', 'other-production-owner', 'stale-plan', 'stale-request-trace', 'saved-edit-required', 'unknown-shot',
        'existing-cast-definition-conflict', 'explicit-new-narrator-required', 'duplicate-dialogue-use-existing', 'dialogue-limit', 'missing-saved-dialogue',
        'speaking-cast-mismatch', 'not-offscreen-voice', 'normalized-dialogue-mismatch', 'binding-mismatch', 'duplicate-cue', 'dialogue-already-bound-use-edit', 'source-changed', 'source-range-exceeded', 'timeline-range-exceeded']);
      if (typeof field === 'string' && field.length <= 100 && fields.test(field) && reasons.has(reason)) result.narrationIssue = { field, reason };
    }
    for (const key of ['projectId', 'targetId', 'shotId', 'candidateId', 'placementId', 'evidenceId', 'operationId', 'requestId', 'renderOperationId', 'deliveryId']) {
      const item = own(value, key); if ((['evidenceId', 'operationId', 'requestId', 'renderOperationId', 'deliveryId'].includes(key) ? uuid : identity)(item)) result[key] = item;
    }
    for (const key of ['currentRevision', 'expectedRevision', 'currentPolicyVersion']) {
      const item = own(value, key); if (Number.isSafeInteger(item) && item >= 0) result[key] = item;
    }
    if (code === 'director_film_feedback_duplicate') {
      const feedbackId = own(value, 'existingFeedbackId'), sourceRevision = own(value, 'sourceRevision');
      if (uuid(feedbackId)) result.existingFeedbackId = feedbackId;
      if (typeof sourceRevision === 'string' && /^[a-f0-9]{64}$/.test(sourceRevision)) result.sourceRevision = sourceRevision;
      if (own(value, 'requestCommitted') === false) result.requestCommitted = false;
      if (identity(result.projectId) && uuid(feedbackId)) result.reuseReference = {
        toolName: 'awiw_app_director_film_record_get', arguments: { projectId: result.projectId, kind: 'feedback', recordId: feedbackId },
      };
    }
    if (code === 'director_film_approval_blocked') {
      const rows = own(value, 'approvalBlockers');
      if (Array.isArray(rows)) {
        let bytes = 0;
        result.approvalBlockers = rows.slice(0, 160).flatMap(row => {
          const id = own(row, 'id'), kind = own(row, 'kind'), reasonCode = own(row, 'reasonCode'), nextAction = own(row, 'nextAction');
          if (!itemIdentity(id) || !approvalBlockerKinds.has(kind) || !approvalBlockerReasons.has(reasonCode) || !approvalBlockerActions.has(nextAction)) return [];
          const projected = { id, kind, reasonCode, nextAction }, size = Buffer.byteLength(JSON.stringify(projected));
          if (bytes + size > 16 * 1024) return [];
          bytes += size; return [projected];
        });
        const retainedCount = own(value, 'approvalBlockerCount');
        result.approvalBlockerCount = Number.isSafeInteger(retainedCount) && retainedCount >= rows.length && retainedCount <= 1_000_000 ? retainedCount : rows.length;
        if (result.approvalBlockers.length !== result.approvalBlockerCount || own(value, 'detailsTruncated') === true) result.detailsTruncated = true;
      }
    }
    if (code === 'director_requirement_verification_unavailable') {
      const rows = own(value, 'verificationIssues') || own(own(value, 'details'), 'issues');
      if (Array.isArray(rows)) {
        result.verificationIssues = rows.slice(0, 32).flatMap(row => {
          const requirementId = own(row, 'requirementId'), category = own(row, 'category'), checkOwner = own(row, 'checkOwner'),
            reasonCodes = own(row, 'reasonCodes'), nextAction = own(row, 'nextAction');
          if (!identity(requirementId) || !['creative', 'execution', 'test-operation', 'unclassified'].includes(category)
            || !['server-execution-history', 'client-workflow', 'client-media-review-and-user-result', 'unassigned'].includes(checkOwner)
            || !Array.isArray(reasonCodes) || !reasonCodes.length || reasonCodes.length > 4 || !reasonCodes.every(reason => requirementVerificationReasons.has(reason))
            || !requirementVerificationActions.has(nextAction)) return [];
          return [{ requirementId, category, checkOwner, reasonCodes: [...reasonCodes], nextAction }];
        });
        const count = own(value, 'verificationIssueCount');
        result.verificationIssueCount = Number.isSafeInteger(count) && count >= rows.length && count <= 1_000_000 ? count : rows.length;
        if (result.verificationIssues.length !== result.verificationIssueCount || own(value, 'detailsTruncated') === true) result.detailsTruncated = true;
      }
    }
    if (code === 'director_mcp_plan_patch_invalid') {
      const issue = own(value, 'planPatchIssue'), reason = own(issue, 'reason'), entry = planPatchIssues.get(reason);
      if (entry && own(issue, 'field') === entry[0]) {
        result.planPatchIssue = { field: entry[0], reason, nextAction: entry[1] };
        const index = own(issue, 'patchIndex');
        if (Number.isSafeInteger(index) && index >= 0 && index <= 95) result.planPatchIssue.patchIndex = index;
        result.recoveryAction = entry[1]; result.recovery = planPatchRecovery.get(entry[1]);
      }
    }
    if (code === 'director_mcp_request_mapping_invalid') {
      const issue = own(value, 'requestMappingIssue'), reason = own(issue, 'reason'), entry = requestMappingIssues.get(reason);
      if (entry && own(issue, 'field') === entry[0]) {
        result.requestMappingIssue = { field: entry[0], reason, nextAction: entry[1] };
        result.message = 'The retained request mapping does not satisfy the reported field contract.';
        result.recoveryAction = entry[1]; result.recovery = requestMappingRecovery.get(entry[1]);
      }
      const details = own(value, 'requestMapping') || own(value, 'details'), mapping = {};
      for (const [key, maximum] of [['mappingIndex', 255], ['matchCount', 12000]]) {
        const item = own(details, key); if (Number.isSafeInteger(item) && item >= 0 && item <= maximum) mapping[key] = item;
      }
      const sourceRequestId = own(details, 'sourceRequestId');
      if (uuid(sourceRequestId) && !['source-not-owned', 'invalid-shape'].includes(result.requestMappingIssue?.reason)) mapping.sourceRequestId = sourceRequestId;
      if (own(details, 'occurrenceBasis') === 'one-based-exact-including-overlaps') mapping.occurrenceBasis = 'one-based-exact-including-overlaps';
      if (Object.keys(mapping).length) result.requestMapping = mapping;
    }
    if (code === 'director_film_repair_plan_required') {
      const issue = own(value, 'repairIssue'), reason = own(issue, 'reason'), entry = repairIssues.get(reason);
      const executionKind = own(issue, 'executionKind');
      if (entry && own(issue, 'field') === entry[0] && ['generation', 'edit', 'render', 'review', 'selection'].includes(executionKind)) {
        result.message = entry[2]; result.recoveryAction = entry[1]; result.recovery = entry[3];
        result.repairIssue = { field: entry[0], reason, executionKind, nextAction: entry[1] };
        if (executionKind === 'selection') {
          result.message = 'An unresolved defect still applies to this selected use. Keeping it is not corrective execution.';
          result.recoveryAction = selectionRepairAction; result.recovery = selectionRepairRecovery;
          result.repairIssue.nextAction = selectionRepairAction;
        }
        const declarationIndex = own(issue, 'declarationIndex'), judgmentId = own(issue, 'ownedJudgmentId');
        if (Number.isSafeInteger(declarationIndex) && declarationIndex >= 0 && declarationIndex <= 63) result.repairIssue.declarationIndex = declarationIndex;
        if (uuid(judgmentId)) result.repairIssue.ownedJudgmentId = judgmentId;
        if (reason === 'execution-action-mismatch' && executionKind !== 'selection') result.repairIssue.allowedActions = executionKind === 'generation'
          ? ['change-seed', 'change-reference', 'change-model', 'permitted-plan-change', 'another-candidate']
          : executionKind === 'review' ? ['reuse', 'request-evidence'] : executionKind === 'render' ? ['reuse'] : ['reuse', 'trim', 'another-candidate', 'permitted-plan-change'];
      }
      const set = own(value, 'repairRequirementSet'), judgmentIds = own(set, 'judgmentIds'), missingJudgmentIds = own(set, 'missingJudgmentIds'), total = own(set, 'total');
      if (own(set, 'scope') === 'all-applicable-observations-for-this-execution' && Array.isArray(judgmentIds) && Array.isArray(missingJudgmentIds)
        && Number.isSafeInteger(total) && total >= 0 && total >= judgmentIds.length) {
        const required = [...new Set(judgmentIds.filter(uuid))].slice(0, 64), missing = [...new Set(missingJudgmentIds.filter(uuid))].filter(id => required.includes(id)).slice(0, 64);
        result.repairRequirementSet = { scope: 'all-applicable-observations-for-this-execution', judgmentIds: required, missingJudgmentIds: missing, total,
          truncated: own(set, 'truncated') === true || required.length !== judgmentIds.length || missing.length !== missingJudgmentIds.length || required.length < total };
      }
      const rows = own(value, 'requiredRepairs');
      if (Array.isArray(rows)) {
        result.requiredRepairs = rows.slice(0, 16).flatMap(row => {
          const judgmentId = own(row, 'judgmentId'), projectedTarget = target(own(row, 'target')), ids = own(row, 'defectIds');
          if (!uuid(judgmentId) || !projectedTarget || !Array.isArray(ids)) return [];
          return [{ judgmentId, target: projectedTarget, defectIds: ids.slice(0, 32).filter(id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,239}$/.test(id)) }];
        });
        if (result.requiredRepairs.length !== rows.length) result.detailsTruncated = true;
      }
      const contexts = own(value, 'requiredRepairContext');
      const routeProjectId = /^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})(?:\/|$)/.exec(path)?.[1];
      // Later MCP/receipt hops use the classified route rather than the original
      // HTTP path. Retain the first projection's bounded work identity so those
      // hops can rebuild static read references without trusting nested prose.
      const projectId = routeProjectId || result.projectId;
      if (projectId) result.projectId = projectId;
      const selectedRange = value => {
        const start = own(value, 'start'), end = own(value, 'end');
        return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start && end <= 14400 ? { start, end } : null;
      };
      if (projectId && Array.isArray(contexts)) {
        result.requiredRepairContext = contexts.slice(0, 12).flatMap(context => {
          const judgmentId = own(context, 'judgmentId'), projectedTarget = target(own(context, 'target')), ids = own(context, 'defectIds');
          if (!uuid(judgmentId) || !projectedTarget || !Array.isArray(ids)) return [];
          const sourceRevision = own(context, 'observedSourceRevision'), range = selectedRange(own(context, 'observedRange'));
          const placements = own(context, 'selectedPlacements');
          const recovery = {
            generation: { nextAction: 'compare-exact-defect-repair-then-generate-current-shot',
              requiredAfterExecution: ['review-new-candidate', 'record-current-scene-decision', 'review-selected-uses-and-output', 'report-current-result-and-unverified-scope'] },
            edit: { nextAction: 'compare-exact-defect-repair-then-save-edit-and-render-verification-preview',
              requiredAfterExecution: ['render-current-edit', 'review-new-used-range', 'review-actual-boundaries', 'review-current-assembly-effects', 'report-current-result-and-unverified-scope'] },
            render: { nextAction: 'compare-exact-defect-repair-then-render-current-edit',
              requiredAfterExecution: ['review-current-assembly-effects', 'review-actual-boundaries', 'report-current-result-and-unverified-scope'] },
            review: { nextAction: 'compare-exact-defect-repair-then-reassess-current-target',
              requiredAfterExecution: ['retain-current-target-judgment', 'review-selected-uses-and-output', 'report-current-result-and-unverified-scope'] },
            selection: { nextAction: selectionRepairAction, selectionRecovery: selectionRepairRecovery,
              requiredAfterExecution: ['preserve-unresolved-boundary-observations', 'review-changed-selected-uses-and-assembly'] },
            'not-selected': { nextAction: 'read-exact-observation-and-select-corrective-execution', requiredAfterExecution: [] },
          };
          const executionKind = ['generation', 'edit', 'render', 'review', 'selection'].includes(own(context, 'executionKind')) ? own(context, 'executionKind') : 'not-selected';
          return [{ judgmentId, target: projectedTarget, defectIds: ids.slice(0, 32).filter(itemIdentity),
            observationStatus: 'retained-applicable-observation',
            ...(hash(sourceRevision) ? { observedSourceRevision: sourceRevision } : {}), ...(range ? { observedRange: range } : {}),
            reviewReadReference: { toolName: 'awiw_app_director_film_record_get', arguments: { projectId, kind: 'review', recordId: judgmentId, offset: 0, limit: 10 } },
            guidanceReadReference: { toolName: 'awiw_app_director_guidance_get', arguments: { topic: 'repair-choice' } },
            sourceVerification: own(context, 'sourceVerification') === 'current-edit-sources-probed-before-repair-validation'
              ? 'current-edit-sources-probed-before-repair-validation' : 'pending-current-owner-source-probe',
            ...(Array.isArray(placements) ? { selectedPlacements: placements.slice(0, 16).flatMap(placement => {
              const placementId = own(placement, 'placementId'), operationId = own(placement, 'operationId'), revision = own(placement, 'sourceRevision'), range = selectedRange(own(placement, 'range'));
              return identity(placementId) && uuid(operationId) && hash(revision) && range ? [{ placementId, operationId, sourceRevision: revision, range }] : [];
            }) } : {}),
            executionKind, ...recovery[executionKind],
            readReferences: ['awiw_app_director_project_get', 'awiw_app_director_film_get'].map(toolName => ({ toolName, arguments: { projectId } })),
            ...(executionKind === 'edit' ? { requiredAfterEdit: ['review-new-used-range', 'review-actual-boundaries', 'review-current-assembly-effects', 'report-current-result-and-unverified-scope'] } : {}),
            originalJudgmentPreserved: true, creativePassInferred: false }];
        });
        if (result.requiredRepairContext.length !== contexts.length) result.detailsTruncated = true;
      }
    }
    if (code === 'director_film_repair_unresolved') {
      const ids = own(value, 'unresolvedObservationIds');
      if (Array.isArray(ids)) {
        result.unresolvedObservationIds = ids.slice(0, 64).filter(uuid);
        if (result.unresolvedObservationIds.length !== ids.length) result.detailsTruncated = true;
      }
    }
    for (const [key, maximum, project] of [['missingItems', 32, item => typeof item === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,239}$/.test(item) ? item : null],
      ['missingTargets', 16, target]]) {
      const items = own(value, key); if (!Array.isArray(items)) continue;
      const projected = items.slice(0, maximum).map(project).filter(Boolean);
      result[key] = projected; result[key === 'missingItems' ? 'missingItemCount' : 'missingTargetCount'] = items.length;
      if (items.length > projected.length) result.detailsTruncated = true;
    }
    return Buffer.byteLength(JSON.stringify(result)) <= DIRECTOR_MCP_ERROR_MAX_BYTES - 64 ? result : { code, ...definition,
      ...(capability ? { capabilityReason } : {}), detailsTruncated: true };
  } catch { return undefined; }
}

export const directorMcpPublicErrorCodes = () => [...definitions.keys()];
