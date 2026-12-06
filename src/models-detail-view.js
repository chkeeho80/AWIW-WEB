import { serverMessage } from "./api-messages.js";
import { readModelMetadata } from "./model-metadata.js";
import { renderAssetDetail } from "./asset-detail.js";
import { isModelPackage, canManageModelFile, renderModelPackageDetail } from './model-package-view.js';
import { relatedPreviewUrl } from "./related-assets.js";
import { MODEL_CLASSIFICATION_PURPOSES } from './models-presentation.js';

// Full metadata, file evidence, examples and related assets belong to this view.
export function createModelsDetailView({ state, presentation, icon, provenance, openGallery, isStaged = () => false }) {
  const { esc, tr, text, locale, ct, button, alert, formatBytes, formatDate, facts, idPath, folderFor, itemStatus, previewKey, isVideo, coverMedia, videoPreview, preview, modelTitle, familyLabel, familyName, modelRole, roleLabel, roleSourceLabel, roleReason, roleEvidence, itemWarning, compactFacts, baseLabel, baseHint, purposeLabel } = presentation;
  function structureFacts(item) {
    const structure = item.modelStructure;
    if (!structure || typeof structure !== 'object' || Array.isArray(structure)
      || typeof structure.architecture !== 'string' || !structure.architecture.trim()
      || !Array.isArray(structure.evidence) || !structure.evidence.length
      || structure.evidence.some(entry => !entry || typeof entry.key !== 'string'
        || !entry.key.trim() || !Array.isArray(entry.shape)
        || entry.shape.some(value => !Number.isSafeInteger(value) || value < 0))) return [];
    const roles = {
      'image-processing': ct('Image processing', '이미지 처리'),
      upscale: ct('Upscale', '확대'),
      selection: ct('Region selection', '영역 선택'),
    };
    const role = roles[item.modelUsage || structure.role];
    if (!role || !['tensor', 'metadata+tensor'].includes(structure.source)
      || structure.source === 'metadata+tensor' && (!structure.configuration
        || typeof structure.configuration !== 'object' || Array.isArray(structure.configuration))) return [];
    const purposes = (Array.isArray(structure.purposes) ? structure.purposes : [])
      .filter(value => typeof value === 'string' && value.trim());
    if (!purposes.length) return [];
    const count = structure.evidence.length.toLocaleString(locale());
    const tensors = `${count} ${structure.evidence.length === 1 ? 'tensor' : 'tensors'}`;
    const evidence = structure.source === 'metadata+tensor'
      ? ct(`configuration + ${tensors}`, `구성 정보 + 텐서 ${count}개`)
      : ct(tensors, `텐서 ${count}개`);
    return [[ct('Purpose', '용도'), purposes.map(value => purposeLabel(value)).join(' · ')],
      [ct('Model role', '모델 역할'), role],
      [ct('Structure evidence', '내부 구성 근거'), `${structure.architecture} · ${evidence}`]];
  }
  function metadataEntries() {
    const metadata = state.detail?.metadata;
    return metadata && typeof metadata === "object" && !Array.isArray(metadata) ? Object.entries(metadata) : [];
  }
  function metadataText(value) {
    try {
      const parsed = typeof value === "string" ? JSON.parse(value) : value;
      return parsed && typeof parsed === "object" ? JSON.stringify(parsed, null, 2) : String(value);
    } catch {
      return String(value ?? "");
    }
  }
  function computedHashes(item) {
    return item.hashes?.length ? item.hashes : item.hash ? [{ algorithm: "SHA-256", digest: item.hash, status: "ready", source: "computed" }] : [];
  }
  function missingRecordNotice(item) {
    if (item.remoteOnly || item.availability !== "missing" || state.detailLoading || state.detail?.id !== item.id) return "";
    const confirming = state.removeRecord === item.id;
    return `<section class="model-missing-record" aria-label="${text("missingRecordTitle")}"><h3>${text(confirming ? "removeRecordQuestion" : "missingRecordTitle")}</h3><p>${text(confirming ? "removeRecordHint" : "missingRecordHint")}</p>${confirming ? `<p class="model-path folder-source-path">${esc(item.path || item.file)}</p><p class="small muted">${text("removeRecordReturnHint")}</p>` : ""}${alert(state.recordError)}<div class="toolbar">${confirming ? button(text("cancel"), "cancel-remove-record", item.id, "subtle", state.recordBusy) + button(text(state.recordBusy ? "removingRecord" : "confirmRemoveRecord"), "confirm-remove-record", item.id, "", state.recordBusy) : button(text("removeLibraryRecord"), "request-remove-record", item.id)}</div></section>`;
  }
  function classificationDetails(item) {
    if (item.remoteOnly || isModelPackage(item)) return '';
    const current = state.classification?.id === item.id ? state.classification : null;
    const mode = state.classificationDraft || current?.mode || (modelRole(item).source === 'user' ? modelRole(item).role : 'auto');
    const busy = state.classificationLoading || state.classificationSaving;
    const purposes = MODEL_CLASSIFICATION_PURPOSES.filter(value => (state.classificationPurposeDraft || []).includes(value));
    const unchanged = mode === current?.mode && (mode !== 'creative' || JSON.stringify(purposes) === JSON.stringify(MODEL_CLASSIFICATION_PURPOSES.filter(value => current?.selectedPurposes?.includes(value))));
    const disabled = busy || !current || current.editable === false;
    const evidence = roleEvidence(item);
    const options = [['auto', 'roleAuto'], ['creative', 'roleCreative'], ['auxiliary', 'roleAuxiliary'], ['unknown', 'roleUnknown']]
      .map(([value, label]) => `<option value="${value}"${value === mode ? ' selected' : ''}>${text(label)}</option>`).join('');
    return `<div class="model-role-summary" data-model-role="${esc(modelRole(item).role)}"><strong>${esc(roleLabel(item))}</strong><span>${esc(roleSourceLabel(item))}</span></div>`
      + `<p class="model-section-note">${esc(roleReason(item))}</p>`
      + (['auxiliary', 'other'].includes(item.browseGroup) ? button(text('classificationUseGeneration'), 'use-generation-model', item.id, 'small-button model-role-shortcut', busy || current?.editable === false) : '')
      + (modelRole(item).role === 'creative' && item.browseGroup === 'other' ? `<p class="model-section-note">${text('rolePrimaryUnconfirmed')}</p>` : '')
      + (evidence.length ? `<details class="model-metadata-item model-role-evidence"><summary>${text('classificationEvidence')}</summary><ul>${evidence.map(value => `<li>${esc(value)}</li>`).join('')}</ul></details>` : '')
      + `<details class="model-metadata-item model-role-editor" data-m-classification="${esc(item.id)}"><summary>${text('classificationChange')}</summary>`
      + `<p class="model-section-note">${text('classificationHelp')}</p><div class="model-role-controls"><label><span>${text('classificationMode')}</span><select data-m-field="classificationMode" data-m-classification-mode${disabled ? ' disabled' : ''}>${options}</select></label>`
      + (mode === 'creative' ? `<fieldset class="model-role-purposes"${disabled ? ' disabled' : ''}><legend>${text('classificationPurposes')}</legend><div>${MODEL_CLASSIFICATION_PURPOSES.map(value => `<label><input type="checkbox" data-m-classification-purpose="${value}"${purposes.includes(value) ? ' checked' : ''}><span>${esc(purposeLabel(value))}</span></label>`).join('')}</div><p class="model-section-note">${text(purposes.length ? 'classificationPurposesHelp' : 'classificationPurposeRequired')}</p></fieldset>` : '')
      + button(text(state.classificationSaving ? 'classificationSaving' : 'classificationSave'), 'save-classification', item.id, 'small-button', busy || !current?.revision || current.editable === false || state.classificationStale || unchanged || mode === 'creative' && !purposes.length)
      + '</div>' + (state.classificationLoading ? `<p class="model-section-note" role="status">${text('classificationLoading')}</p>` : '')
      + alert(state.classificationError) + (state.classificationError ? button(text('classificationReload'), 'reload-classification', item.id, 'small-button', busy) : '') + '</details>';
  }
  function overview(item) {
    const summary = item.metadataSummary || {};
    const remote = item.civitai || {}, version = remote.version, provisional = remote.provisional === true && remote.status === 'matched';
    const words = Array.isArray(item.triggerWords)
      ? item.triggerWords.filter(word => typeof word === 'string' && word.trim()).slice(0, 80) : [];
    const statuses = {
      matched: ct('Matched', '일치 확인'), 'not-checked': ct('Not checked', '조회 전'),
      checking: ct('Checking', '조회 중'), 'no-match': ct('No public match', '공개 결과 없음'),
      unavailable: ct('Last known match', '마지막 확인 정보'), stale: ct('File changed', '파일 변경'),
      error: ct('Sync failed', '동기화 실패'), cached: tr('cachedModel'),
    };
    const sourceShortcut = item.remoteOnly ? '' : '<div class="model-provenance-shortcut">'
      + button(ct('Manage model sources', '모델 출처 관리'), 'detail-tab', 'sources', 'small-button')
      + '<small>Civitai · Hugging Face · CivArchive</small></div>';
    const remoteFacts = version ? compactFacts([
      ['Model ID', version.modelId], ['Version ID', version.id], ['File ID', remote.fileId],
      ['AIR', version.air], [ct('Checked', '조회 시각'), formatDate(remote.checkedAt)],
    ]) : '';
    const synchronize = item.remoteOnly ? '' : button(
      ct('Sync Civitai metadata', 'Civitai 메타데이터 동기화'), 'sync', item.id, '',
      !!state.syncJob || item.availability !== 'available',
    );
    const synchronizationNote = state.syncJob && !item.remoteOnly
      ? `<p class="small muted">${ct('Synchronization is running. Progress is available in Tasks.',
        '동기화 중입니다. Tasks에서 진행 상태를 확인할 수 있습니다.')}</p>` : '';
    const archiveNote = item.provenancePrimary?.provider === 'civarchive'
      ? `<p class="model-section-note">${ct(
        'CivArchive · Shared model/version listing; not a snapshot from this file’s upload date.',
        'CivArchive · 모델·버전 공통 페이지 정보이며, 이 파일의 업로드 시점에 고정된 설명은 아닙니다.',
      )}</p>` : '';
    const localFile = item.remoteOnly
      ? `<p class="model-section-note">${text('remoteOnlyHelp')}</p>`
      : `<section class="model-info-section"><h3>${text('localFile')}</h3>`
        + facts([[tr('filenameLabel'), item.file], [tr('folder'), folderFor(item)]])
        + compactFacts([[tr('size'), formatBytes(item.sizeBytes)], [tr('modified'), formatDate(item.modifiedAt)]])
        + '</section>';
    return [
      sourceShortcut,
      `<section class="model-info-section"><div class="panel-title"><h3>Civitai</h3>`,
      provisional
        ? `<span class="status-pill" data-studio-state="provisional">${esc(ct('Quick match · SHA-256 pending', '빠른 확인 · SHA-256 확인 전'))}</span></div>`
        : `<span class="status-pill" data-studio-state="${esc(remote.status || 'not-checked')}">${esc(statuses[remote.status] || remote.status || ct('Not checked', '조회 전'))}</span></div>`,
      provisional ? `<p class="model-section-note">${ct(
        'Found from a 64 KB sample of this file (AutoV1). The full-file SHA-256 check will confirm or correct it.',
        '이 파일의 64KB 일부(AutoV1)로 찾은 결과예요. 파일 전체 SHA-256 확인에서 확정하거나 바로잡아요.',
      )}</p>` : '',
      remoteFacts, remote.error ? `<p class="small muted">${esc(remote.error)}</p>` : '',
      synchronize, synchronizationNote, '</section>',
      `<section class="model-info-section"><h3>${text('modelIdentity')}</h3>`,
      compactFacts([[tr('type'), item.kind], [tr('baseModel'), version?.baseModel || baseLabel(item)],
        [tr('format'), item.format], [tr('version'), summary.version], [tr('creator'), summary.creator],
        ...structureFacts(item)]),
      classificationDetails(item), '</section>',
      words.length ? `<section class="model-info-section"><div class="panel-title"><h3>${text('triggerWords')}</h3>`
        + button(icon('feather') + text('usePrompt'), 'triggers', '', 'small-button')
        + `</div><div class="model-word-list">${words.map(word => `<span>${esc(word)}</span>`).join('')}</div></section>` : '',
      summary.description ? `<section class="model-info-section"><h3>${text('description')}</h3>${archiveNote}`
        + `<p class="model-description">${esc(summary.description)}</p></section>` : '',
      summary.tags?.length ? `<section class="model-info-section"><h3>${text('tags')}</h3>`
        + `<div class="model-word-list">${summary.tags.slice(0, 40).map(tag => `<span>${esc(tag)}</span>`).join('')}</div></section>` : '',
      localFile,
    ].join('');
  }
  function fileDetails(item) {
    const hashes = computedHashes(item);
    const running = state.hashPending.has(item.id) || item.hashStatus === "hashing";
    const label = running ? "computing" : item.hash && Number(item.hashProfileVersion || 0) < 2 ? "completeHashes" : item.hash ? "recheckHashes" : "computeHashes";
    return `${facts([[tr("filenameLabel"), item.file], [tr("folder"), folderFor(item)], [tr("filePath"), item.path], [tr("size"), formatBytes(item.sizeBytes)], [tr("modified"), formatDate(item.modifiedAt)], [tr("format"), item.format || item.extension]])}<div class="toolbar">${button(tr("copyPath"), "copy-path", "", "small-button")}${button(tr("copyFilename"), "copy-file", "", "small-button")}${button(ct("Manage file", "파일 관리"), "file-actions", "", "small-button", item.availability !== "available")}</div><section class="detail-section"><div class="panel-title"><h3>${text("hashes")}</h3><span class="model-provenance">${text("computed")}</span></div>${hashes.length ? `<div class="model-hash-list">${hashes.map((hash, index) => `<div class="model-hash-row"><strong>${esc(hash.algorithm)}</strong><code>${esc(hash.digest || serverMessage(hash.error) || tr(hash.status === "unavailable" ? "unavailableHash" : "notComputed"))}</code>${hash.digest ? button(icon("copy") + `<span class="model-sr-only">${text("copy")} ${esc(hash.algorithm)}</span>`, "copy-computed-hash", index, "small-button", false, tr("copyAlgorithm", { algorithm: hash.algorithm })) : ""}</div>`).join("")}</div>` : `<p class="muted small">${text(running ? "computing" : "notComputed")}</p>`}${item.hashError ? alert(item.hashError) : ""}${running ? "" : hashEnrichmentHint(item)}${button(tr(label), "hash", item.id, "", running || item.availability !== "available")}<p class="muted small">${text("hashHint")}</p></section>${item.declaredHashes?.length ? `<section class="detail-section"><h3>${text("recordedHashes")}</h3><p class="model-provenance">${text("recordedHashHint")}</p>${item.declaredHashes.map((hash) => `<div class="model-declared-hash"><strong>${esc(hash.algorithm)}</strong><code>${esc(hash.digest)}</code><small>${esc(hash.file || hash.source)}</small></div>`).join("")}</section>` : ""}`;
  }
  function metadataDetails(item) {
    if (item.remoteOnly) {
      const version = item.civitai.version;
      return '<section class="model-info-section"><h3>' + text("cachedModel") + "</h3>" + compactFacts([["Model ID", version.modelId], ["Version ID", version.id], ["AIR", version.air], [tr("type"), version.type], [tr("baseModel"), version.baseModel], [tr("creator"), version.creator], [tr("version"), version.name], [tr("modified"), formatDate(version.updatedAt)]]) + "</section>" + (version.files?.length ? '<section class="model-info-section"><h3>' + text("civitaiFiles") + "</h3>" + version.files.map((file) => '<div class="model-provider-file"><strong>' + esc(file.name) + "</strong>" + compactFacts([[tr("format"), file.format], [tr("precision"), file.precision], [tr("size"), formatBytes(file.sizeKB * 1024)], ["File ID", file.id]]) + "</div>").join("") + "</section>" : "");
    }
    const entries = metadataEntries();
    const sources = item.metadataSources || [];
    const readable = readModelMetadata(item, locale());
    if (item.metadataSummary?.title && item.metadataSummary.title !== modelTitle(item)) {
      let model = readable.sections.find((section) => section.id === "model");
      if (!model) {
        model = { id: "model", titleKey: "metadataModel", rows: [] };
        readable.sections.unshift(model);
      }
      model.rows.unshift({ labelKey: "recordedTitle", value: item.metadataSummary.title });
    }
    const groups = readable.sections.map((section) => {
      const content = compactFacts(section.rows.map((row) => [tr(row.labelKey), row.value]));
      return section.id === "optimization" ? `<details class="model-metadata-item model-info-disclosure"><summary>${text(section.titleKey)}</summary>${content}</details>` : `<section class="model-info-section"><h3>${text(section.titleKey)}</h3>${content}</section>`;
    }).join("");
    const datasets = readable.datasets.length ? `<section class="model-info-section"><h3>${text("trainingDatasets")}</h3><div class="model-table-scroll"><table class="model-metadata-table"><thead><tr><th>${text("dataset")}</th><th>${text("images")}</th><th>${text("repeats")}</th></tr></thead><tbody>${readable.datasets.map((d) => `<tr><td>${esc(d.name)}</td><td>${esc(d.images ?? "—")}</td><td>${esc(d.repeats ?? "—")}</td></tr>`).join("")}</tbody></table></div></section>` : "";
    const buckets = readable.buckets.length ? `<details class="model-metadata-item"><summary>${text("resolutionBuckets")} <small>${readable.buckets.length}</small></summary><div class="model-table-scroll"><table class="model-metadata-table"><thead><tr><th>${text("resolution")}</th><th>${text("samples")}</th></tr></thead><tbody>${readable.buckets.map((b) => `<tr><td>${esc(b.resolution)}</td><td>${esc(b.count ?? "—")}</td></tr>`).join("")}</tbody></table></div></details>` : "";
    const tags = readable.tags.length ? `<details class="model-metadata-item model-info-disclosure"><summary>${text("trainingTags")} <small>${readable.tags.length}</small></summary><p class="model-section-note">${text("trainingTagsHint")}</p><div class="model-word-list model-training-tags">${readable.tags.map((tag) => `<span>${esc(tag.name)} <b>${esc(tag.count)}</b></span>`).join("")}</div></details>` : "";
    const notes = readable.notes.length ? `<section class="model-info-section"><h3>${text("notes")}</h3>${readable.notes.map((note) => `<p class="model-description">${esc(note)}</p>`).join("")}</section>` : "";
    const raw = entries.map(([key, value], index) => {
      const valueText = metadataText(value) ?? "";
      const usable = typeof value === "string" && /prompt|description|caption|trigger|trained/i.test(key) && valueText.trim() && valueText.length <= 20000;
      return `<details class="model-metadata-item"><summary>${esc(key)}</summary><pre>${esc(valueText.slice(0, 8000))}${valueText.length > 8000 ? "\n" + text("textLimit") : ""}</pre>${usable ? button(tr("useText"), "metadata-prompt", index, "small-button") : ""}</details>`;
    }).join("");
    return `${item.metadataError ? alert(item.metadataError) : ""}${groups}${datasets}${buckets}${tags}${notes}
      ${!entries.length && !groups && !datasets && !buckets && !tags && !notes ? `<p class="muted small">${text("noMetadata")}</p>` : ""}
      <details class="model-metadata-item model-source-disclosure"><summary>${text("metadataSources")}</summary>
        ${facts([[tr("family"), `${familyLabel(item)} · ${familyName(familyLabel(item))}`], [tr("familyEvidence"), item.familyEvidence], [tr("baseEvidenceLabel"), baseHint(item)], [tr("recordedBase"), item.metadataSummary?.baseModel]])}
        ${sources.map((source) => `<div class="model-metadata-source"><strong>${esc(tr(source.kind || "unknown"))}</strong><small>${esc(source.file)}</small>${source.error ? alert(source.error) : ""}</div>`).join("")}<p class="model-section-note">${text("metadataHint")}</p></details>
      <details class="model-raw-metadata model-metadata-item"><summary>${text("rawMetadata")} <small>${text("rawFields", { count: entries.length })}</small></summary>${raw || `<p class="muted small">${text("noMetadata")}</p>`}</details>`;
  }
  function exampleImages(item) {
    return (item?.civitai?.version?.images || []).filter((image) => isVideo(image) || image.type === "image" && typeof image.previewUrl === "string" && image.previewUrl.startsWith("/api/civitai/media/"));
  }
  function exampleStrip(item) {
    const examples = exampleImages(item), choice = state.previewChoice;
    return '<section class="model-example-section" aria-label="' + text("civitaiExamples") + '"><div class="model-example-heading"><h3>' + text("civitaiExamples") + (examples.length ? " <small>" + examples.length + "</small>" : "") + "</h3>" + (examples.length ? '<div class="model-example-navigation">' + button('<span aria-hidden="true">‹</span>', "scroll-examples", "-1", "icon-button", false, tr("previousExamples")) + button('<span aria-hidden="true">›</span>', "scroll-examples", "1", "icon-button", false, tr("nextExamples")) + "</div>" : "") + "</div>" + (examples.length ? '<div id="model-example-strip" class="model-example-strip" data-m-example-strip tabindex="0" role="group" aria-label="' + text("civitaiExamples") + '">' + examples.map((image, index) => {
      const selected = !!choice && (choice.videoUrl || choice.previewUrl) === (image.videoUrl || image.previewUrl), poster = image.posterUrl || image.previewUrl;
      return '<button type="button" class="model-example-thumbnail' + (selected ? " is-current" : "") + '" data-m-action="example-image" data-value="' + index + '" aria-pressed="' + selected + '" aria-label="' + text("viewExample", { count: index + 1 }) + (isVideo(image) ? " · " + text("video") : "") + '" title="' + text("viewExample", { count: index + 1 }) + '">' + (poster ? '<img src="' + esc(poster) + '" alt="" loading="lazy" decoding="async" data-related-preview>' : "") + '<span class="asset-related-placeholder" ' + (poster ? "hidden" : "") + ">" + icon("image") + "</span>" + (isVideo(image) ? '<span class="model-example-video" aria-hidden="true">▶</span>' : "") + "</button>";
    }).join("") + "</div>" : '<p class="model-section-note">' + text("noCivitaiExamples") + "</p>") + "</section>";
  }
  const canSendLora = (item) => canManageModelFile(item) && item.group === "loras" && item.availability === "available";
  function detailPreview(item) {
    return state.previewChoice ? isVideo(state.previewChoice) ? videoPreview(state.previewChoice, true) : '<img class="model-detail-preview" src="' + esc(state.previewChoice.previewUrl) + '" alt="' + text("civitaiExample") + '" data-m-example-preview loading="eager">' : preview(item, true);
  }
  function fullPreview(item) {
    if (state.previewChoice || item.remoteOnly || !item.hasPreview) return detailPreview(item);
    if (state.originalPreviewFailed.has(item.id)) return '<p class="model-section-note">' + text("originalPreviewUnavailable") + "</p>" + detailPreview(item);
    return '<img class="model-detail-preview" data-m-original-preview="' + esc(item.id) + '" src="/api/models/' + idPath(item.id) + "/preview?original=1" + (item.previewRevision ? "&amp;v=" + idPath(item.previewRevision) : "") + '" alt="' + esc(item.name) + '" loading="eager">';
  }
  function hashEnrichmentHint(item) {
    const enrichment = item.hashEnrichment;
    if (!item.hash || Number(item.hashProfileVersion || 0) >= 2 || !enrichment) return "";
    const key = { pending: "extraHashesPending", running: "extraHashesRunning", error: "extraHashesError", unavailable: "extraHashesUnavailable" }[enrichment.status];
    if (!key) return "";
    return `<p class="muted small model-section-note" data-m-hash-enrichment="${esc(enrichment.status)}">${text(key)}${enrichment.error && ["error", "unavailable"].includes(enrichment.status) ? ` <span>${esc(serverMessage(enrichment.error))}</span>` : ""}</p>`;
  }
  function relatedReadiness(related) {
    const index = related?.relationIndex;
    if (!index) return "";
    const amount = (value) => Math.max(0, Number(value) || 0), pending = amount(index.pending), failed = amount(index.failed), total = amount(index.total), done = amount(index.completed) + failed;
    const cached = related.items?.some((image) => image.stale);
    if (!pending && !failed && !cached) return "";
    return '<div class="model-related-preparation" role="status">' + (pending ? '<div class="asset-progress-stage"><div><span>' + text("relatedPreparing") + "</span><span>" + text("relatedPreparedCount", { done: done.toLocaleString(locale()), total: total.toLocaleString(locale()) }) + '</span></div><progress max="' + Math.max(1, total) + '" value="' + Math.min(done, total) + '" aria-label="' + text("relatedPreparing") + '"></progress></div>' : "") + '<p class="model-section-note">' + text(pending ? "relatedPreparingHelp" : cached ? "relatedCachedHelp" : "relatedFailed", { count: failed.toLocaleString(locale()) }) + (pending && failed ? " " + text("relatedFailed", { count: failed.toLocaleString(locale()) }) : "") + "</p></div>";
  }
  function relatedGalleryImage(image, evidence) {
    const name = image.file || ct('Gallery image', '갤러리 이미지'), source = relatedPreviewUrl(image.thumbnailUrl || (image.mediaType === 'video' ? '' : image.previewUrl));
    const hint = name + (image.confidence === 'candidate' ? ' · ' + evidence(image.confidence) : '');
    const media = `<span class="asset-related-cover">${source ? `<img src="${esc(source)}" alt="" loading="lazy" decoding="async" data-related-preview>` : ''}<span class="asset-related-placeholder" ${source ? 'hidden' : ''}>${icon('box')}</span></span>`;
    const attributes = `class="asset-related-link" aria-label="${esc(name)}" title="${esc(hint)}"`;
    return `<article class="asset-related-card model-related-gallery-image" data-related-state="image">${openGallery ? `<button type="button" ${attributes} data-m-action="related-image" data-value="${esc(image.id)}">${media}</button>` : `<div ${attributes} role="img">${media}</div>`}</article>`;
  }
  function relatedContent(item) {
    const related = state.related;
    const evidence = (confidence) => tr(confidence === "exact" ? "relatedExact" : confidence === "resource" ? "relatedResource" : "relatedCandidate");
    const local = item?.remoteOnly || String(state.selected).startsWith("civitai:") ? '<p class="model-section-note">' + text("remoteOnlyHelp") + "</p>" : (state.relatedLoading ? '<p class="model-section-note" role="status">' + text("loadingRelated") + "</p>" : "") + alert(state.relatedError) + relatedReadiness(related) + (related?.items?.length ? '<div class="asset-related-list model-related-grid">' + related.items.map((image) => relatedGalleryImage(image, evidence)).join("") + "</div>" : !state.relatedLoading && !state.relatedError && !related?.relationIndex?.pending ? '<p class="model-section-note">' + text("noRelatedImages") + "</p>" : "") + (related?.coverage ? '<p class="model-section-note model-related-coverage">' + text("relatedCoverage", { read: related.coverage.metadataReadImages, total: related.coverage.indexedImages }) + (related.total > related.items.length ? " " + text("relatedShowing", { count: related.items.length, total: related.total }) : "") + "</p>" : "") + (state.relatedError ? button(tr("retry"), "retry-related", "", "small-button") : "");
    return '<section class="model-related-section"><h3>' + text("localGalleryImages") + "</h3>" + local + "</section>";
  }
  // Wide screens: the detail is a stage above the list's film strip. No tabs:
  // what a model is, its trigger words, description and tags read first; its
  // Civitai link and role follow; file, metadata and sources are folds; the
  // images made with it fill the right column.
  const stageRows = (entries) => {
    const present = entries.filter(([, value]) => value !== void 0 && value !== null && String(value).trim() !== '');
    return present.length ? `<dl class="stage-rows">${present.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>` : '';
  };
  const stageSection = (title, body, actions = '', extra = '') => body ? `<section class="gallery-prompt model-stage-section${extra ? ' ' + extra : ''}"><div class="gallery-section-title"><h3>${esc(title)}</h3>${actions ? `<div class="gallery-section-actions">${actions}</div>` : ''}</div>${body}</section>` : '';
  const stageFold = (key, label, hint, body, open = false) => `<section class="gallery-dock-tile"><details class="gallery-dock-fold model-metadata-item" data-m-stage-fold="${key}"${open ? ' open' : ''}><summary><span>${esc(label)}</span>${hint ? `<small>${esc(hint)}</small>` : ''}</summary><div class="gallery-dock-fold-body">${body}</div></details></section>`;
  function stageContent(item) {
    const summary = item.metadataSummary || {}, remote = item.civitai || {}, version = remote.version;
    const words = (Array.isArray(item.triggerWords) ? item.triggerWords : []).filter(word => typeof word === 'string' && word.trim()).slice(0, 80);
    const statuses = {
      matched: ct('Matched', '일치 확인'), 'not-checked': ct('Not checked', '조회 전'), checking: ct('Checking', '조회 중'),
      'no-match': ct('No public match', '공개 결과 없음'), unavailable: ct('Last known match', '마지막 확인 정보'),
      stale: ct('File changed', '파일 변경'), error: ct('Sync failed', '동기화 실패'), cached: tr('cachedModel'),
    };
    const provisional = remote.provisional === true && remote.status === 'matched';
    const identity = `<section class="gallery-generation-settings model-stage-identity"><dl class="gallery-facts">${[
      [tr('type'), item.kind], [tr('baseModel'), version?.baseModel || baseLabel(item)], [tr('format'), item.format],
      [tr('version'), summary.version], [tr('creator'), summary.creator],
    ].filter(([, value]) => value !== void 0 && value !== null && String(value).trim() !== '').map(([label, value]) => `<div><dt>${esc(label)}</dt><dd title="${esc(value)}">${esc(value)}</dd></div>`).join('')}</dl></section>`;
    const description = summary.description ? (() => {
      const long = summary.description.length > 360;
      const note = item.provenancePrimary?.provider === 'civarchive' ? `<p class="gallery-generation-note model-stage-note">${ct('CivArchive · shared model/version listing', 'CivArchive · 모델·버전 공통 페이지 정보')}</p>` : '';
      return stageSection(text('description'), (long ? `<div class="gallery-prompt-body${state.descriptionOpen ? ' is-open' : ''}"><p>${esc(summary.description)}</p></div><button type="button" class="gallery-prompt-more" data-m-action="stage-more" aria-expanded="${!!state.descriptionOpen}">${state.descriptionOpen ? ct('Show less', '접기') : ct('Show all', '전체 보기')}</button>` : `<p>${esc(summary.description)}</p>`) + note);
    })() : '';
    const chips = values => `<div class="model-stage-chips">${values.map(value => `<span>${esc(value)}</span>`).join('')}</div>`;
    const civitai = item.remoteOnly ? `<p class="gallery-generation-note model-stage-note">${text('remoteOnlyHelp')}</p>` : stageSection('Civitai',
      `<p class="model-stage-status" data-studio-state="${esc(provisional ? 'provisional' : remote.status || 'not-checked')}"><span>${esc(provisional ? ct('Quick match · SHA-256 pending', '빠른 확인 · SHA-256 확인 전') : statuses[remote.status] || remote.status || ct('Not checked', '조회 전'))}</span>${version ? `<small>${esc(['Model ' + version.modelId, 'Version ' + version.id].join(' · '))}</small>` : ''}</p>`
      + (version ? stageRows([['File ID', remote.fileId], ['AIR', version.air], [ct('Checked', '조회 시각'), formatDate(remote.checkedAt)]]) : '')
      + (remote.error ? `<p class="gallery-generation-note model-stage-note">${esc(remote.error)}</p>` : '')
      + (state.syncJob ? `<p class="gallery-generation-note model-stage-note">${ct('Synchronization is running. Progress is available in Tasks.', '동기화 중입니다. Tasks에서 진행 상태를 확인할 수 있습니다.')}</p>` : ''),
      button(ct('Sync', '동기화'), 'sync', item.id, '', !!state.syncJob || item.availability !== 'available', ct('Sync Civitai metadata', 'Civitai 메타데이터 동기화'))
      + button(ct('Sources', '출처'), 'detail-tab', 'sources', '', false, ct('Manage model sources', '모델 출처 관리')));
    const role = item.remoteOnly ? '' : stageSection(ct('Model role', '모델 역할'), classificationDetails(item) + stageRows(structureFacts(item)));
    const main = [identity,
      words.length ? stageSection(text('triggerWords'), chips(words), button(text('usePrompt'), 'triggers')) : '',
      description,
      summary.tags?.length ? stageSection(text('tags'), chips(summary.tags.slice(0, 40))) : '',
      civitai, role].join('');
    const entries = metadataEntries();
    const folds = item.remoteOnly
      ? stageFold('metadata', text('metadataTab'), '', metadataDetails(item))
      : stageFold('file', ct('File · hashes', '파일 · 해시'), item.file, fileDetails(item), state.detailTab === 'file')
        + stageFold('metadata', text('metadataTab'), entries.length ? text('rawFields', { count: entries.length }) : '', metadataDetails(item), state.detailTab === 'metadata')
        + stageFold('sources', ct('Sources', '출처'), 'Civitai · Hugging Face · CivArchive', provenance.render(item), state.detailTab === 'sources');
    return missingRecordNotice(item) + `<div class="gallery-inspector-content"><div class="gallery-detail-tab-panel"><section data-gallery-detail-tab="generation"><div class="gallery-generation">${main}</div></section>${folds}</div></div>`;
  }
  function stageDetail(item) {
    const canPreview = state.previewChoice || (item.hasPreview || item.remotePreview) && !state.brokenPreviews.has(previewKey(item));
    const detailVideo = isVideo(state.previewChoice || coverMedia(item));
    const media = canPreview && !detailVideo
      ? `<button type="button" data-m-action="open-preview" aria-label="${text('openPreview')}">${detailPreview(item)}</button>` : detailPreview(item);
    const glow = canPreview && !detailVideo ? (detailPreview(item).match(/src="([^"]+)"/) || [])[1] || '' : '';
    const restore = state.previewChoice ? button(tr('restorePreview'), 'reset-preview', '', 'small-button') : '';
    const visual = `<div class="gallery-visual model-stage-visual">${glow ? `<div class="gallery-stage-glow" aria-hidden="true" style="background-image:url(&quot;${glow}&quot;)"></div>` : ''}<div class="gallery-hero">${media}</div>${restore ? `<div class="model-stage-restore">${restore}</div>` : ''}${exampleStrip(item)}</div>`;
    let tools = canSendLora(item) ? button(ct('Send to ComfyUI', 'ComfyUI로 보내기'), 'send-lora', '', 'primary', state.detailLoading)
      : item.remoteOnly ? button(ct('Download model', '모델 다운로드'), 'download-model', '', 'primary', state.detailLoading)
        : itemWarning(item) ? `<span class="status-pill warning">${esc(itemStatus(item))}</span>` : '';
    if (canManageModelFile(item) && item.availability === 'available') {
      tools += button(ct('Move…', '이동…'), 'move-asset', '', '', state.detailLoading) + button(ct('Delete…', '삭제…'), 'delete-asset', '', 'asset-delete-danger', state.detailLoading);
    }
    const related = `<section class="gallery-relations model-stage-related">${relatedContent(item).replace(`<h3>${text("localGalleryImages")}</h3>`, `<h3>${ct("Made with this model", "이 모델로 만든 이미지")}${state.related?.total ? ` <span>${Number(state.related.total).toLocaleString(locale())}</span>` : ""}</h3>`).replace('<section class="model-related-section"><h3>', `<div class="gallery-section-title"><h3>`).replace('</h3>', '</h3></div><div class="model-stage-related-body">').replace(/<\/section>$/, '</div>')}</section>`;
    return renderAssetDetail({
      type: 'model', id: state.selected, title: modelTitle(item),
      subtitle: [item.kind, familyLabel(item), item.metadataSummary?.version, item.sizeBytes ? formatBytes(item.sizeBytes) : ''].filter(Boolean).join(' · '),
      visual, content: stageContent(item), related,
      toolbar: tools ? `<div class="gallery-actions gallery-detail-tools"><div class="asset-detail-tool-group">${tools}</div></div>` : '',
      loading: false, error: state.detailError ? serverMessage(state.detailError) : '',
    });
  }
  function detailContent() {
    const item = state.detail || state.items.find(candidate => candidate.id === state.selected);
    if (item && isStaged() && !isModelPackage(item)) return stageDetail(item);
    if (isModelPackage(item)) return renderModelPackageDetail({item, id:state.selected, presentation, icon, loading:state.detailLoading, error:state.detailError ? serverMessage(state.detailError) : ''});
    const remote = String(state.selected).startsWith('civitai:');
    const canPreview = item && (state.previewChoice
      || (item.hasPreview || item.remotePreview) && !state.brokenPreviews.has(previewKey(item)));
    const detailVideo = item && isVideo(state.previewChoice || coverMedia(item));
    const opening = state.detailLoading && state.openingPreview;
    let visual = opening
      ? '<div class="model-detail-media"><img class="model-detail-preview model-transition-preview" data-m-transition-preview'
        + ` src="${esc(opening.src)}" width="${opening.width}" height="${opening.height}" alt="" loading="eager"></div>`
      : '<div class="no-preview detail-no-preview">' + icon('box') + '</div>';
    if (item) {
      const media = canPreview && !detailVideo
        ? `<button type="button" class="model-hero-preview" data-m-action="open-preview" aria-label="${text('openPreview')}">`
          + detailPreview(item) + '</button>' : detailPreview(item);
      const archived = !state.previewChoice && !item.hasPreview && item.remotePreview && item.remotePreviewSource === 'civarchive';
      const examplePreview = state.previewChoice || item.remoteOnly || !item.hasPreview && item.remotePreview;
      const caption = archived ? esc(ct('CivArchive · archived listing example', 'CivArchive · 보관된 페이지 예제'))
        : examplePreview ? '' : text('localPreview');
      const restore = state.previewChoice ? button(tr('restorePreview'), 'reset-preview', '', 'small-button') : '';
      visual = `<div class="model-detail-media">${media}</div>`
        + (caption || restore ? `<div class="model-hero-caption">${caption ? `<span>${caption}</span>` : ''}${restore}</div>` : '') + exampleStrip(item);
    }
    const tabs = remote ? [['overview', 'overview'], ['metadata', 'metadataTab']]
      : [['overview', 'overview'], ['metadata', 'metadataTab'], ['sources', 'sources'], ['file', 'fileTab']];
    const tab = tabs.some(([id]) => id === state.detailTab) ? state.detailTab : 'overview';
    let content = state.detailError ? button(tr('retry'), 'retry-detail') : '';
    if (item) {
      const tabButtons = tabs.map(([id, key]) => '<button type="button" role="tab" id="model-detail-tab-' + id
        + '" aria-controls="model-detail-panel" tabindex="' + (tab === id ? 0 : -1)
        + '" data-m-action="detail-tab" data-value="' + id + '" aria-selected="' + (tab === id)
        + '">' + (id === 'sources' ? ct('Sources', '출처') : text(key)) + '</button>').join('');
      const panel = tab === 'sources' ? provenance.render(item) : tab === 'file' ? fileDetails(item)
        : tab === 'metadata' ? metadataDetails(item) : overview(item);
      content = missingRecordNotice(item) + '<div class="model-detail-tabs" role="tablist">' + tabButtons
        + '</div><div class="model-detail-tab-content" role="tabpanel" id="model-detail-panel"'
        + ` aria-labelledby="model-detail-tab-${tab}">${panel}</div>`;
    }
    let actions = canSendLora(item)
      ? button(ct('Send to ComfyUI', 'ComfyUI로 보내기'), 'send-lora', '', 'primary', state.detailLoading)
      : item?.remoteOnly
        ? button(ct('Download model', '모델 다운로드'), 'download-model', '', 'primary', state.detailLoading)
        : item && itemWarning(item) ? `<span class="status-pill warning">${esc(itemStatus(item))}</span>` : '';
    if (canManageModelFile(item) && item.availability === 'available') {
      actions += button(ct('Move…', '이동…'), 'move-asset', '', '', state.detailLoading)
        + button(ct('Delete…', '삭제…'), 'delete-asset', '', 'asset-delete-danger', state.detailLoading);
    }
    return renderAssetDetail({
      type: 'model', id: state.selected, title: item ? modelTitle(item) : tr('detailTitle'),
      subtitle: item ? [item.kind, familyLabel(item), item.metadataSummary?.version].filter(Boolean).join(' · ') : '',
      visual, content, related: relatedContent(item), actions, loading: state.detailLoading,
      error: state.detailError ? serverMessage(state.detailError) : '',
    });
  }
  return { detailContent, fullPreview, metadataEntries, computedHashes, exampleImages, canSendLora };
}
