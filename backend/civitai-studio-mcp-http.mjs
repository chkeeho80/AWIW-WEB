import {fail, ATTACHMENT_MIME, MiB} from './civitai-studio-validation.mjs';
import {studioDraftPage, studioDraftDetail, studioImagePage, studioTextPage, studioCategoriesSummary, studioTemplateHeader, studioTemplatePage} from './civitai-studio-mcp-projections.mjs';
import {createStudioRemoteMcpHttpHandler} from './civitai-studio-remote-mcp-http.mjs';
import {createStudioResourceMcpHttpHandler} from './civitai-studio-resource-mcp-http.mjs';
import {createStudioEditingHttpHandler} from './civitai-studio-editing-http.mjs';

const ROOT = '/api/civitai/studio';
const uuid = prefix => new RegExp('^' + prefix + '_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$');
const galleryId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(value);
const positive = value => Number.isSafeInteger(value) && value > 0;
const templateId = value => ['guide', 'release', 'workflow', 'formatting'].includes(value) || typeof value === 'string' && uuid('template').test(value);
const states = ['local', 'uploading', 'creating', 'partial', 'uncertain', 'submitted'];
function bodyFields(value, fields) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Reflect.ownKeys(value).some(key => !fields.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(item => !item.enumerable || !Object.hasOwn(item, 'value'))) throw fail(400, 'Use supported Studio summary fields.');
}
function queryFields(query, fields) {
  const values = {}, seen = new Set();
  for (const [key, value] of query) {if (seen.has(key) || !fields.includes(key)) throw fail(400, 'Use supported Studio summary query fields once.'); seen.add(key); values[key] = value;}
  if (values.view !== 'summary') throw fail(400, 'Use the Studio summary view.'); return values;
}
function plainText(value, max) {if (typeof value !== 'string' || !value.isWellFormed() || value.length > max || /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(value)) throw fail(400, 'Use bounded Studio text without control characters.'); return value;}
function bodyText(value, max) {if (typeof value !== 'string' || value.length > max || value.includes('\0')) throw fail(400, 'Use bounded Studio body text without NUL characters.'); return value;}
function revision(value) {if (!positive(value)) throw fail(400, 'Use a positive Studio draft revision.'); return value;}
function page(values, {maxOffset = 100000, maxLimit = 100, defaultLimit = 30} = {}) {
  for (const [key, max] of [['offset', maxOffset], ['limit', maxLimit], ['revision', Number.MAX_SAFE_INTEGER]]) if (values[key] !== undefined && (!/^(0|[1-9][0-9]*)$/.test(values[key]) || !Number.isSafeInteger(Number(values[key])) || Number(values[key]) > max || key !== 'offset' && Number(values[key]) < 1)) throw fail(400, 'Use a valid Studio summary page and revision.');
  return {offset: values.offset === undefined ? 0 : Number(values.offset), limit: values.limit === undefined ? defaultLimit : Number(values.limit)};
}
function imageIds(value, {nonempty = false} = {}) {
  if (!Array.isArray(value) || value.length > 100 || nonempty && !value.length || value.some(item => !galleryId(item)) || new Set(value).size !== value.length) throw fail(400, 'Choose distinct existing Gallery image IDs.');
}
function resources(value) {
  if (!Array.isArray(value) || value.length > 20) throw fail(400, 'Choose at most twenty image resources.');
  for (const item of value) {
    bodyFields(item, ['versionId', 'type', 'weight', 'included', 'name', 'versionName']); if (!positive(item.versionId)) throw fail(400, 'Use positive model version IDs.');
    for (const [key, max] of [['type', 64], ['name', 512], ['versionName', 512]]) if (item[key] !== undefined) plainText(item[key], max);
    if (item.weight !== undefined && item.weight !== null && (typeof item.weight !== 'number' || !Number.isFinite(item.weight) || Math.abs(item.weight) > 100) || item.included !== undefined && typeof item.included !== 'boolean') throw fail(400, 'Use typed resource weight and inclusion fields.');
  }
  if (new Set(value.map(item => item.versionId)).size !== value.length) throw fail(400, 'Choose distinct image resource versions.');
}
function attachment(body) {
  plainText(body.name, 255); const match = body.name.match(/\.([A-Za-z]+)$/), extension = match ? '.' + match[1].toLowerCase() : '';
  if (!body.name || /[\\/]/.test(body.name) || !Object.hasOwn(ATTACHMENT_MIME, extension)) throw fail(400, 'Use a supported attachment basename.');
  if (typeof body.base64 !== 'string' || !body.base64.length || body.base64.length > 1398104 || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.base64)) throw fail(400, 'Use canonical attachment base64 up to one MiB.');
  const bytes = Buffer.from(body.base64, 'base64'); if (!bytes.length || bytes.length > MiB || bytes.toString('base64') !== body.base64) throw fail(400, 'Use canonical attachment base64 up to one MiB.');
}
function message(status) {return ({400: 'The Studio summary request is invalid.', 404: 'The selected local draft, image, attachment or template was not found.',
  405: 'Use a supported local Studio summary method and route.', 409: 'The draft changed or is busy. Reload it before continuing.', 499: 'The Studio request was cancelled.',
  502: 'The saved Studio data exceeds the supported summary boundary.', 503: 'The local Studio service is unavailable.'})[status] || 'The local Studio request could not be completed.';}

export function createStudioMcpHttpHandler(operations) {
  const remote = createStudioRemoteMcpHttpHandler(operations);
  const resourceSummary = createStudioResourceMcpHttpHandler(operations);
  const editing = createStudioEditingHttpHandler(operations);
  return async function handle({method, path, body = {}, query, signal}) {
    const edited = await editing({method, path, body, query, signal}); if (edited) return edited;
    const submission = await remote({method, path, body, query, signal}); if (submission) return submission;
    const resource = await resourceSummary({method, path, body, query, signal}); if (resource) return resource;
    try {
      const draft = /^\/api\/civitai\/studio\/drafts\/(studio_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?:\/(images|text|image|cover|attachments|duplicate))?$/.exec(path);
      const template = /^\/api\/civitai\/studio\/templates\/([^/]+)\/text$/.exec(path), asset = /^\/api\/civitai\/studio\/assets\/(attachment_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.exec(path);
      const extra = method === 'GET' ? path === ROOT + '/drafts' ? ['offset', 'limit', 'q', 'kind', 'state'] : path === ROOT + '/templates' ? ['offset', 'limit', 'q'] : draft?.[2] === 'images' ? ['offset', 'limit', 'revision'] : draft?.[2] === 'text' ? ['field', 'galleryId', 'offset', 'limit', 'revision'] : template ? ['offset', 'limit'] : [] : [];
      const values = queryFields(query, ['view', ...extra]), options = {signal}, getDraft = async () => {
        const value = await operations.getDraft({draftId: draft[1], view: 'summary'}, options);
        if (values.revision !== undefined && Number(values.revision) !== value.revision) throw fail(409, message(409)); return value;
      };
      if (method === 'GET') bodyFields(body, []);
      if (method === 'GET' && path === ROOT + '/drafts') {
        const paging = page(values), q = values.q === undefined ? '' : plainText(values.q, 200);
        if (values.kind !== undefined && !['article', 'images'].includes(values.kind) || values.state !== undefined && !states.includes(values.state)) throw fail(400, message(400));
        return {data: studioDraftPage(await operations.listDrafts({view: 'summary'}, options), {...paging, q, kind: values.kind, state: values.state})};
      }
      if (method === 'GET' && draft && !draft[2]) return {data: {draft: studioDraftDetail(await getDraft())}};
      if (method === 'GET' && draft?.[2] === 'images') {
        const paging = page(values, {maxLimit: 20, defaultLimit: 20}); return {data: studioImagePage(await getDraft(), paging)};
      }
      if (method === 'GET' && draft?.[2] === 'text') {
        const paging = page(values, {maxOffset: MiB, maxLimit: 32000, defaultLimit: 16000}), field = values.field;
        if (!['content', 'detail', 'positive', 'negative'].includes(field) || (['positive', 'negative'].includes(field) ? !galleryId(values.galleryId) : values.galleryId !== undefined)) throw fail(400, message(400));
        const current = await getDraft(), imageField = ['positive', 'negative'].includes(field), image = imageField ? current.images.find(item => item.galleryId === values.galleryId) : null;
        if (imageField && !image) throw fail(404, message(404));
        return {data: {draftId: current.id, revision: current.revision, field, ...(imageField ? {galleryId: values.galleryId} : {}), ...studioTextPage(imageField ? image[field] : current[field], {...paging, maximum: field === 'content' ? MiB : 32768})}};
      }
      if (method === 'GET' && path === ROOT + '/categories') return {data: studioCategoriesSummary(await operations.listCategories({}, options))};
      if (method === 'GET' && path === ROOT + '/templates') {
        const paging = page(values), q = values.q === undefined ? '' : plainText(values.q, 200); return {data: studioTemplatePage(await operations.listTemplates({}, options), {...paging, q})};
      }
      if (method === 'GET' && template) {
        if (!templateId(template[1])) throw fail(400, message(400)); const paging = page(values, {maxOffset: MiB, maxLimit: 32000, defaultLimit: 16000});
        const found = (await operations.listTemplates({}, options)).items.find(item => item.id === template[1]); if (!found) throw fail(404, message(404));
        return {data: {templateId: found.id, ...studioTextPage(found.content, paging)}};
      }
      if (method === 'POST' && path === ROOT + '/drafts') {
        bodyFields(body, ['kind', 'title', 'content', 'imageIds', 'template']); if (!['article', 'images'].includes(body.kind)) throw fail(400, message(400));
        if (body.title !== undefined) plainText(body.title, body.kind === 'article' ? 100 : 200); if (body.content !== undefined) bodyText(body.content, MiB); if (body.imageIds !== undefined) imageIds(body.imageIds);
        if (body.template !== undefined) {if (!templateId(body.template)) throw fail(400, message(400)); if (!(await operations.listTemplates({}, options)).items.some(item => item.id === body.template)) throw fail(404, message(404));}
        return {status: 201, data: {draft: studioDraftDetail(await operations.createDraft(body, options))}};
      }
      if (method === 'POST' && draft && !draft[2]) {
        const fields = ['title', 'detail', 'content', 'tags', 'rating', 'category', 'coverId', 'modelVersionId', 'sendJpg', 'sendWorkflow']; bodyFields(body, ['revision', ...fields]); revision(body.revision);
        if (!fields.some(key => Object.hasOwn(body, key))) throw fail(400, message(400));
        if (body.title !== undefined) plainText(body.title, 200); if (body.detail !== undefined) bodyText(body.detail, 32768); if (body.content !== undefined) bodyText(body.content, MiB);
        if (body.tags !== undefined) {if (!Array.isArray(body.tags) || body.tags.length > 100) throw fail(400, message(400)); for (const tag of body.tags) plainText(tag, 128);}
        if (body.rating !== undefined && !['PG', 'PG13', 'R', 'X', 'XXX'].includes(body.rating) || body.coverId !== undefined && body.coverId !== '' && !galleryId(body.coverId) || body.modelVersionId !== undefined && body.modelVersionId !== null && !positive(body.modelVersionId)) throw fail(400, message(400));
        if (['sendJpg', 'sendWorkflow'].some(key => body[key] !== undefined && typeof body[key] !== 'boolean')) throw fail(400, message(400));
        if (body.category !== undefined && body.category !== null) {bodyFields(body.category, ['id', 'name']); if (!positive(body.category.id)) throw fail(400, message(400)); plainText(body.category.name, 100);}
        return {data: {draft: studioDraftDetail(await operations.saveDraft({...body, draftId: draft[1]}, options))}};
      }
      if (method === 'POST' && draft?.[2] === 'image') {
        bodyFields(body, ['revision', 'galleryId', 'positive', 'negative', 'hideMeta', 'resources']); revision(body.revision);
        if (!galleryId(body.galleryId) || !['positive', 'negative', 'hideMeta', 'resources'].some(key => Object.hasOwn(body, key))) throw fail(400, message(400));
        for (const key of ['positive', 'negative']) if (body[key] !== undefined) bodyText(body[key], 32768);
        if (body.hideMeta !== undefined && typeof body.hideMeta !== 'boolean') throw fail(400, message(400)); if (body.resources !== undefined) resources(body.resources);
        const {revision: currentRevision, ...imageUpdate} = body;
        return {data: {draft: studioDraftDetail(await operations.saveDraft({draftId: draft[1], revision: currentRevision, imageUpdate}, options))}};
      }
      if (method === 'POST' && draft?.[2] === 'images') {
        bodyFields(body, ['revision', 'imageIds']); revision(body.revision); imageIds(body.imageIds, {nonempty: true}); return {data: {draft: studioDraftDetail(await operations.addDraftImages({...body, draftId: draft[1]}, options))}};
      }
      if (method === 'POST' && draft?.[2] === 'cover') {
        bodyFields(body, ['revision', 'imageId']); revision(body.revision); if (body.imageId !== '' && !galleryId(body.imageId)) throw fail(400, message(400)); return {data: {draft: studioDraftDetail(await operations.setArticleCover({...body, draftId: draft[1]}, options))}};
      }
      if (method === 'POST' && draft?.[2] === 'attachments') {
        bodyFields(body, ['revision', 'name', 'base64']); revision(body.revision); attachment(body); return {status: 201, data: {draft: studioDraftDetail(await operations.addDraftAttachment({...body, draftId: draft[1]}, options))}};
      }
      if (method === 'DELETE' && asset) {
        bodyFields(body, ['draftId', 'revision']); revision(body.revision); if (typeof body.draftId !== 'string' || !uuid('studio').test(body.draftId)) throw fail(400, message(400));
        return {data: {draft: studioDraftDetail(await operations.removeAttachment({...body, assetId: asset[1]}, options))}};
      }
      if (method === 'POST' && draft?.[2] === 'duplicate') {
        bodyFields(body, ['revision']); revision(body.revision); return {status: 201, data: {draft: studioDraftDetail(await operations.duplicateDraft({...body, draftId: draft[1]}, options))}};
      }
      if (method === 'DELETE' && draft && !draft[2]) {
        bodyFields(body, ['revision']); revision(body.revision); const result = await operations.removeDraft({...body, draftId: draft[1]}, options); return {data: {removed: result.removed === true, draftId: draft[1]}};
      }
      if (method === 'POST' && path === ROOT + '/templates') {
        bodyFields(body, ['name', 'content']); if (!plainText(body.name, 100).trim()) throw fail(400, message(400)); bodyText(body.content, MiB); if (!body.content.isWellFormed()) throw fail(400, message(400));
        return {status: 201, data: {template: studioTemplateHeader(await operations.saveTemplate(body, options))}};
      }
      throw fail(405, message(405));
    } catch (error) {throw fail(error.statusCode || 500, message(error.statusCode || 500));}
  };
}
