import path from 'node:path';
import {fail} from './civitai-studio-validation.mjs';

const array = value => Array.isArray(value) ? value : [];
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const positive = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const bounded = (value, max) => {
  if (typeof value !== 'string') return {value: '', truncated: false};
  let output = '', bytes = 0;
  for (const character of value) {const cost = Buffer.byteLength(JSON.stringify(character)) - 2; if (bytes + cost > max) return {value: output, truncated: true}; output += character; bytes += cost;}
  return {value: output, truncated: false};
};
const text = (value, max) => bounded(value, max).value;
const filename = value => typeof value === 'string' ? path.win32.basename(path.posix.basename(value)) : '';
const galleryId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(value);
/** What Civitai last said of a sent draft (civitai-studio-published.mjs). */
export const isPublished = there => typeof there?.publishedAt === 'string' && Date.parse(there.publishedAt) <= Date.now();
const standing = there => there ? {publishedAt: there.publishedAt, gone: there.gone, rating: there.rating, reactions: there.reactions, comments: there.comments, checkedAt: there.checkedAt} : {};
const states = ['local', 'uploading', 'creating', 'partial', 'uncertain', 'submitted'];
export function studioDraftHeader(draft) {
  const remoteId = positive(draft.remote?.id);
  return {id: draft.id, kind: ['article', 'images'].includes(draft.kind) ? draft.kind : null, title: text(draft.title, 1200), revision: positive(draft.revision),
    state: states.includes(draft.state) ? draft.state : null, createdAt: text(draft.createdAt, 40) || null, updatedAt: text(draft.updatedAt, 40) || null,
    imageCount: Array.isArray(draft.images) ? draft.images.length : count(draft.imageCount), attachmentCount: Array.isArray(draft.attachments) ? draft.attachments.length : count(draft.attachmentCount), hasError: Boolean(draft.error),
    remote: remoteId ? {id: remoteId, pageUrl: 'https://civitai.com/' + (draft.kind === 'article' ? 'articles/' : 'posts/') + remoteId,
      unpublished: isPublished(draft.there) ? false : draft.remote.status === 'Draft' || draft.remote.published === false ? true : null, ...standing(draft.there)} : null};
}
function attachmentHeader(item) {
  return {id: item.id, name: text(filename(item.name), 1530), mime: text(item.mime, 80), size: count(item.size), digest: typeof item.digest === 'string' && /^[a-f0-9]{64}$/.test(item.digest) ? item.digest : null};
}
export function studioDraftDetail(draft) {
  const tags = array(draft.tags), attachments = array(draft.attachments);
  return {...studioDraftHeader(draft), tags: tags.slice(0, 100).map(value => text(value, 768)), tagsTruncated: tags.length > 100 || tags.slice(0, 100).some(value => bounded(value, 768).truncated),
    rating: ['PG', 'PG13', 'R', 'X', 'XXX'].includes(draft.rating) ? draft.rating : null, category: positive(draft.category?.id) ? {id: draft.category.id, name: text(draft.category.name, 600)} : null,
    coverId: galleryId(draft.coverId) ? draft.coverId : '', modelVersionId: positive(draft.modelVersionId), sendJpg: draft.sendJpg !== false, sendWorkflow: draft.sendWorkflow === true, contentLength: typeof draft.content === 'string' ? draft.content.length : 0, detailLength: typeof draft.detail === 'string' ? draft.detail.length : 0,
    attachments: attachments.slice(0, 10).map(attachmentHeader), attachmentsTruncated: attachments.length > 10};
}
export function studioDraftPage(result, {offset = 0, limit = 30, q = '', kind, state} = {}) {
  const items = array(result.items).filter(item => (!q || String(item.title || '').toLocaleLowerCase().includes(q.toLocaleLowerCase())) && (kind === undefined || item.kind === kind) && (state === undefined || item.state === state));
  return {items: items.slice(offset, offset + limit).map(studioDraftHeader), offset, limit, total: items.length, hasMore: offset + limit < items.length};
}
function imageSummary(image) {
  if (!galleryId(image.galleryId)) throw fail(502, 'The saved Studio image identity is invalid.');
  const resources = array(image.resources), budgets = {type: 64, name: 128, versionName: 128};
  return {galleryId: image.galleryId, name: text(filename(image.name), 1530), width: count(image.width), height: count(image.height), size: count(image.size), ...(image.mediaType === 'video' ? {mediaType: 'video', duration: typeof image.duration === 'number' && Number.isFinite(image.duration) ? image.duration : null, audio: image.audio === true} : {}), hideMeta: image.hideMeta === true,
    positiveLength: typeof image.positive === 'string' ? image.positive.length : 0, negativeLength: typeof image.negative === 'string' ? image.negative.length : 0,
    resources: resources.slice(0, 20).map(value => ({versionId: positive(value.versionId), ...Object.fromEntries(Object.entries(budgets).map(([key, max]) => [key, text(value[key], max)])),
      weight: typeof value.weight === 'number' && Number.isFinite(value.weight) && Math.abs(value.weight) <= 100 ? value.weight : null, included: value.included !== false})),
    resourcesTruncated: resources.length > 20 || image.resourcesTruncated === true || resources.slice(0, 20).some(value => Object.entries(budgets).some(([key, max]) => bounded(value[key], max).truncated))};
}
export function studioImagePage(draft, {offset = 0, limit = 20} = {}) {
  const images = array(draft.images);
  return {draftId: draft.id, revision: positive(draft.revision), items: images.slice(offset, offset + limit).map(imageSummary), offset, limit, total: images.length, hasMore: offset + limit < images.length};
}
export function studioTextPage(source, {offset = 0, limit = 16000, maximum = 1048576} = {}) {
  if (typeof source !== 'string' || source.length > maximum) throw fail(502, 'The saved Studio text exceeds the supported text boundary.');
  const high = code => code >= 0xd800 && code <= 0xdbff, low = code => code >= 0xdc00 && code <= 0xdfff;
  if (offset > source.length || offset > 0 && high(source.charCodeAt(offset - 1)) && low(source.charCodeAt(offset))) throw fail(400, 'Choose a text offset at a complete character boundary.');
  let nextOffset = Math.min(source.length, offset + limit);
  if (nextOffset < source.length && high(source.charCodeAt(nextOffset - 1)) && low(source.charCodeAt(nextOffset))) nextOffset++;
  return {text: source.slice(offset, nextOffset), offset, nextOffset, total: source.length, hasMore: nextOffset < source.length};
}
export function studioCategoriesSummary(result) {
  return {items: array(result.items).slice(0, 100).map(item => ({id: positive(item.id), name: text(item.name, 600)})), total: array(result.items).length, hasMore: array(result.items).length > 100};
}
export function studioTemplateHeader(template) {
  return {id: template.id, name: text(template.name, 600), builtin: ['guide', 'release', 'workflow', 'formatting'].includes(template.id), contentLength: typeof template.content === 'string' ? template.content.length : 0};
}
export function studioTemplatePage(result, {offset = 0, limit = 30, q = ''} = {}) {
  const items = array(result.items).filter(item => !q || String(item.name || '').toLocaleLowerCase().includes(q.toLocaleLowerCase()));
  return {items: items.slice(offset, offset + limit).map(studioTemplateHeader), offset, limit, total: items.length, hasMore: offset + limit < items.length};
}
