import { t, getLocale, registerMessages } from "./i18n.js";
import { serverMessage } from "./api-messages.js";
import { modelsMessages } from "./locales/models.js";
import { FAMILY_DESCRIPTIONS } from "./model-families.js";
registerMessages("models", modelsMessages);

// Identity, status and preview rules are shared by the list and full detail views.
export const MODEL_CLASSIFICATION_PURPOSES = Object.freeze(['image', 'video', 'music', 'voice', 'local-ai']);

export function createModelsPresentation({ state, icon, escapeHtml }) {
  const esc = (value) => escapeHtml ? escapeHtml(String(value ?? "")) : String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const tr = (key, values) => t(`models.${Number(values?.count) === 1 && modelsMessages.en[`${key}One`] ? `${key}One` : key}`, values);
  const text = (key, values) => esc(tr(key, values));
  const locale = () => getLocale() === "ko" ? "ko-KR" : "en-US";
  const ct = (en, ko) => getLocale() === "ko" ? ko : en;
  const button = (label, action, value = "", cls = "", disabled = false, accessibleLabel = "") => `<button type="button" class="button ${cls}" data-m-action="${esc(action)}" data-value="${esc(value)}" ${accessibleLabel ? `aria-label="${esc(accessibleLabel)}" title="${esc(accessibleLabel)}"` : ""} ${disabled ? "disabled" : ""}>${label}</button>`;
  const option = (value, label, selected) => `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label)}</option>`;
  const alert = (message) => message ? `<div class="model-notice error" role="alert">${esc(serverMessage(message))}</div>` : "";
  const formatBytes = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return "—";
    if (n < 1024) return `${n} B`;
    const units = ["KB", "MB", "GB", "TB"];
    const i = Math.min(3, Math.floor(Math.log(n) / Math.log(1024)) - 1);
    return `${(n / 1024 ** (i + 1)).toLocaleString(locale(), { maximumFractionDigits: 1 })} ${units[i]}`;
  };
  const formatDate = (value) => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(locale());
  };
  const facts = (entries) => `<dl class="facts model-facts">${entries.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value || "—")}</dd></div>`).join("")}</dl>`;
  const idPath = (id) => encodeURIComponent(String(id));
  function sourceFor(item) {
    return state.sources.find((s) => s.id === item.sourceId);
  }
  function folderFor(item) {
    return item.folder || sourceFor(item)?.name || String(item.path || "").replace(/[\\/][^\\/]+$/, "");
  }
  function itemStatus(item) {
    const source = sourceFor(item);
    if (item.refreshState === "refreshing") return tr("refreshingCache");
    if (item.refreshState === "stale") return tr("staleCache");
    if (source?.status === "error" || item.sourceStatus === "error") return tr("staleItem");
    if (source?.status === "scanning" || item.sourceStatus === "scanning") return tr("scanningItem");
    return tr(["available", "missing", "unverified"].includes(item.availability) ? item.availability : "unverified");
  }
  const previewKey = (item) => item.id + ":" + (item.previewRevision || item.remotePreview || "");
  const remotePreviewLabel = (item) => ({ civarchive: "CivArchive", huggingface: "Hugging Face", civitai: "Civitai" })[item.remotePreviewSource] || "Civitai";
  const isVideo = (media) => media?.type === "video" && typeof media.videoUrl === "string" && media.videoUrl.startsWith("/api/civitai/media/");
  const coverMedia = (item) => !item.hasPreview && isVideo(item.remoteMedia) ? item.remoteMedia : null;
  function videoPreview(media, detail = false) {
    const poster = media.posterUrl || media.previewUrl || "";
    const key = [detail ? "detail" : "hover", media.videoUrl, poster, getLocale()].join("|");
    const dimensions = [Number(media.width), Number(media.height)];
    const ratio = detail && dimensions.every((value) => Number.isFinite(value) && value > 0) ? ` style="aspect-ratio:${dimensions[0]}/${dimensions[1]}"` : "";
    return `<span class="asset-video ${detail ? "asset-video-detail" : "asset-video-card"}" data-asset-video-holder data-asset-media-key="${esc(key)}" data-video-state="poster"${ratio}><span class="asset-video-placeholder">${icon("image")}<span>${text("video")}</span></span>${poster ? `<img class="${detail ? "model-detail-preview" : "asset-image"} asset-video-poster" src="${esc(poster)}" alt="" loading="${detail ? "eager" : "lazy"}">` : ""}<video data-asset-video="${detail ? "detail" : "hover"}" data-video-src="${esc(media.videoUrl)}" ${poster ? `poster="${esc(poster)}"` : ""} preload="none" muted playsinline ${detail ? `controls aria-label="${text("videoPreview")}"` : 'loop tabindex="-1" aria-hidden="true"'}></video>${detail ? `<button type="button" class="button asset-video-play" data-video-play>${icon("play")} ${text("playVideo")}</button><span class="asset-video-error" role="status">${text("videoUnavailable")}</span>` : `<span class="model-video-badge" title="${text("videoHoverHint")}">▶ ${text("video")}</span>`}</span>`;
  }
  function preview(item, detail = false) {
    if (coverMedia(item)) return videoPreview(coverMedia(item), detail);
    if (!item.hasPreview && !item.remotePreview || state.brokenPreviews.has(previewKey(item))) return `<div class="no-preview ${detail ? "detail-no-preview" : ""}">${icon("box")}<small>${text("noPreview")}</small></div>`;
    return `<img class="${detail ? "model-detail-preview" : "asset-image"}" data-m-preview="${esc(item.id)}" data-m-preview-key="${esc(previewKey(item))}" src="${item.hasPreview ? `/api/models/${idPath(item.id)}/preview${item.previewRevision ? "?v=" + idPath(item.previewRevision) : ""}` : esc(item.remotePreview)}" alt="${detail ? esc(item.name) : ""}" loading="${detail ? "eager" : "lazy"}">`;
  }
  function modelTitle(item) {
    return item.displayName || item.name || item.label || item.file;
  }
  function purposeLabel(id, fallback) {
    const labels = { image: ['Image', '이미지'], video: ['Video', '영상'], music: ['Music', '음악'], voice: ['Voice', '음성'], 'local-ai': ['Local AI', '로컬 AI'], unknown: ['Unclassified', '미분류'], shared: ['Shared components', '공통 구성 요소'] };
    const value = typeof id === 'object' ? id.id : id;
    const descriptor = typeof id === 'object' ? id : state.facets?.purposes?.find(item => item.id === value);
    return labels[value] ? ct(...labels[value]) : descriptor?.translations?.[getLocale()] || fallback || descriptor?.label || value;
  }
  function familyLabel(item) {
    return item.family || "OTHER";
  }
  function familyName(code) {
    return code === "OTHER" ? tr("other") : FAMILY_DESCRIPTIONS[code] || code;
  }
  const browseGroup = item => ['checkpoints', 'diffusion', 'loras', 'auxiliary', 'other'].includes(item?.browseGroup) ? item.browseGroup : 'other';
  const modelRole = item => ['creative', 'auxiliary', 'unknown'].includes(item?.modelRole?.role)
    ? item.modelRole : { role: 'unknown', source: 'none', reason: 'insufficient-evidence', evidence: [] };
  const roleLabel = item => tr({ creative: 'roleCreative', auxiliary: 'roleAuxiliary', unknown: 'roleFunctionalUnknown' }[modelRole(item).role]);
  const familyBadgeLabel = item => !item?.family || /^(?:other|unknown)$/i.test(item.family) ? tr('familyUnconfirmed') : familyLabel(item);
  function roleSourceLabel(item) {
    return tr(({ 'catalog-sha256': 'roleSourceCatalog', 'model-structure': 'roleSourceStructure', 'model-family': 'roleSourceFamily',
      'managed-package': 'roleSourcePackage', 'component-kind': 'roleSourceComponent', 'verified-download': 'roleSourceDownload',
      'role-history': 'roleSourceHistory', 'linked-source': 'roleSourcePublisher', conflict: 'roleSourceConflict', user: 'roleSourceUser' })[modelRole(item).source] || 'roleSourceNone');
  }
  function roleReason(item) {
    return tr(({ 'catalog-generation': 'roleReasonCatalogCreative', 'catalog-shared-generation': 'roleReasonCatalogShared',
      'catalog-support': 'roleReasonCatalogAuxiliary', 'catalog-role-unresolved': 'roleReasonCatalogUnknown',
      'validated-processing-role': 'roleReasonStructure', 'trusted-creative-family': 'roleReasonFamily',
      'managed-creative-package': 'roleReasonPackage', 'declared-support-component': 'roleReasonComponent',
      'persisted-role': 'roleReasonDownload', 'verified-role-history': 'roleReasonHistory',
      'publisher-role-tags': 'roleReasonPublisher', 'role-evidence-conflict': 'roleReasonConflict',
      'user-choice': 'roleReasonUser' })[modelRole(item).reason] || 'roleReasonUnknown');
  }
  function roleEvidence(item) {
    const usages = { 'text-encoder': ct('Text encoder', '텍스트 인코더'), vae: 'VAE', 'clip-vision': 'CLIP Vision', controlnet: 'ControlNet',
      'model-patch': ct('Model patch', '모델 패치'), upscaler: ct('Upscaler', '업스케일러'), embedding: ct('Embedding', '임베딩'),
      adapter: ct('Adapter', '어댑터'), 'edit-adapter': ct('Editing adapter', '편집 어댑터'), 'sampling-adapter': ct('Sampling adapter', '샘플링 어댑터'),
      'sampling-acceleration': ct('Sampling acceleration', '샘플링 가속'), 'creative-modifier': ct('Style or content modifier', '스타일·소재 변경'),
      'runtime-component': ct('Runtime component', '실행 구성 요소'),
      selection: ct('Region selection', '영역 선택'), upscale: ct('Upscale', '확대'), 'image-processing': ct('Image processing', '이미지 처리'),
      'generation-model': tr('roleCreative') };
    const bounded = value => typeof value === 'string' ? value.slice(0, 160) : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
    const sourceLabel = value => { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? (url.hostname + url.pathname).slice(0, 160) : ''; } catch { return ''; } };
    return (Array.isArray(modelRole(item).evidence) ? modelRole(item).evidence : []).slice(0, 24).flatMap(proof => {
      if (!proof || typeof proof !== 'object' || Array.isArray(proof)) return [];
      if (proof.bundleId) return [[bounded(proof.bundleId), bounded(proof.componentId), bounded(proof.variantId), usages[proof.usage] || usages[proof.componentRole]].filter(Boolean).join(' · ')];
      if (proof.architecture) return [[bounded(proof.architecture), usages[proof.usage], Number.isSafeInteger(proof.tensorCount) ? tr('roleTensorEvidence', { count: proof.tensorCount }) : ''].filter(Boolean).join(' · ')];
      if (proof.componentKind) return [usages[proof.componentKind] || ct('Support component', '보조 구성 요소')];
      if (proof.family) return [[bounded(groupLabel(proof.group)), bounded(familyName(proof.family)), bounded(proof.kind)].filter(Boolean).join(' · ')];
      if (proof.owner && proof.modelId) return [[purposeLabel(proof.owner), bounded(proof.modelId)].filter(Boolean).join(' · ')];
      const role = { creative: tr('roleCreative'), auxiliary: tr('roleAuxiliary'), unknown: tr('roleUnknown') }[proof.role];
      const details = [bounded(proof.provider), role, usages[proof.usage], proof.type ? tr('roleDeclaredType', { type: bounded(proof.type) }) : ''];
      if (proof.modelId) details.push(tr('roleModelEvidence', { id: bounded(proof.modelId) }));
      if (proof.versionId) details.push(tr('roleVersionEvidence', { id: bounded(proof.versionId) }));
      const tags = (Array.isArray(proof.tags) ? proof.tags : []).filter(value => typeof value === 'string').slice(0, 8).map(value => value.slice(0, 40));
      if (tags.length) details.push(tr('roleDeclaredTags', { tags: tags.join(', ') }));
      if (typeof proof.sha256 === 'string' && /^[a-f\d]{64}$/i.test(proof.sha256)) details.push(tr('roleHashEvidence', { hash: proof.sha256.slice(0, 12) }));
      details.push(sourceLabel(proof.url || proof.sourceUrl), sourceLabel(proof.documentationUrl));
      return details.some(Boolean) ? [details.filter(Boolean).join(' · ')] : [];
    });
  }
  function cardSubtitle(item) {
    return item.metadataSummary?.version || (item.base && !/^(?:other|unknown)$/i.test(item.base) ? item.base : familyBadgeLabel(item));
  }
  function itemWarning(item) {
    return item.availability !== "available" || sourceFor(item)?.status === "error" || ["refreshing", "stale"].includes(item.refreshState);
  }
  function compactFacts(entries) {
    const present = entries.filter(([, value]) => value !== void 0 && value !== null && String(value).trim() !== "");
    return present.length ? `<dl class="model-compact-facts">${present.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>` : "";
  }
  function baseLabel(item) {
    return !item.base || /^unknown$/i.test(item.base) ? tr("unknownBase") : item.base;
  }
  function baseHint(item) {
    if (!item.baseSource || item.baseSource === "unknown") return tr("unknownBase");
    const source = tr(item.baseSource || "unknown");
    return item.baseConfidence === "inferred" ? tr("inferredBase", { source, evidence: item.baseEvidence || item.base }) : tr("declaredBase", { source });
  }
  function groupLabel(id, fallback) {
    return ["all", "checkpoints", "diffusion", "loras", "auxiliary", "other"].includes(id) ? tr(id === "all" ? "allModels" : id) : fallback || id;
  }
  return { esc, tr, text, locale, ct, button, option, alert, formatBytes, formatDate, facts, idPath, sourceFor, folderFor, itemStatus, previewKey, remotePreviewLabel, isVideo, coverMedia, videoPreview, preview, modelTitle, familyLabel, familyName, familyBadgeLabel, browseGroup, modelRole, roleLabel, roleSourceLabel, roleReason, roleEvidence, cardSubtitle, itemWarning, compactFacts, baseLabel, baseHint, groupLabel, purposeLabel };
}
