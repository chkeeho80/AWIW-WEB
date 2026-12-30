const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const validId = (value, prefix) => typeof value === 'string' && new RegExp(`^${prefix}_${uuid}$`).test(value);
const templateId = value => ['guide', 'release', 'workflow', 'formatting'].includes(value) || validId(value, 'template');
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const positive = value => count(value) > 0 ? value : undefined;
const array = value => Array.isArray(value) ? value : [];
const basename = value => typeof value === 'string' ? value.split(/[\\/]/).at(-1) : undefined;
const text = (value, max) => {
  if (typeof value !== 'string') return undefined;
  let output = '', bytes = 0;
  for (const character of value) { const cost = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + cost > max) break; output += character; bytes += cost; }
  return output;
};
const fields = (value, strings = {}, numbers = [], booleans = []) => Object.fromEntries([
  ...Object.entries(strings).map(([key, max]) => [key, text(value?.[key], max)]), ...numbers.map(key => [key, count(value?.[key])]),
  ...booleans.map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : undefined]),
].filter(([, value]) => value !== undefined));
const overflow = (values, limit) => { if (Array.isArray(values) && values.length > limit)
  throw Object.assign(new Error('The Studio response exceeds its requested page.'), { statusCode: 502 }); };
const category = value => positive(value?.id) ? { id: value.id, name: text(value.name, 600) ?? '' } : null;
// What Civitai last said of a sent draft: published or set to a day, its rating, what people pressed, or that it is gone.
const standing = value => typeof value?.checkedAt === 'string' ? { publishedAt: text(value.publishedAt, 40) ?? null, gone: value.gone === true,
  rating: ['PG', 'PG13', 'R', 'X', 'XXX'].includes(value.rating) ? value.rating : null, ...fields(value, { checkedAt: 40 }, ['reactions', 'comments']) } : {};
const remote = (value, kind) => positive(value?.id) ? { id: value.id, pageUrl: `https://civitai.com/${kind === 'article' ? 'articles' : 'posts'}/${value.id}`,
  unpublished: value.unpublished === false ? false : value.unpublished === true || value.status === 'Draft' || value.published === false ? true : null, ...standing(value) } : null;
const header = value => ({ ...(validId(value?.id, 'studio') ? { id: value.id } : {}),
  ...fields(value, { title: 1200, createdAt: 40, updatedAt: 40 }, ['revision', 'imageCount', 'attachmentCount']),
  ...(['article', 'images'].includes(value?.kind) ? { kind: value.kind } : {}),
  ...(['local', 'uploading', 'creating', 'partial', 'uncertain', 'submitted'].includes(value?.state) ? { state: value.state } : {}),
  hasError: value?.hasError === true || typeof value?.error === 'string' && Boolean(value.error), remote: remote(value?.remote, value?.kind) });
const attachment = value => ({ ...(validId(value?.id, 'attachment') ? { id: value.id } : {}),
  ...fields({ ...value, name: basename(value?.name) }, { name: 1530, mime: 80 }, ['size']), ...(typeof value?.digest === 'string' && /^[a-fA-F0-9]{64}$/.test(value.digest) ? { digest: value.digest.toLowerCase() } : {}) });
const template = value => ({ ...(templateId(value?.id) ? { id: value.id } : {}), ...fields(value, { name: 600 }, ['contentLength']),
  builtin: ['guide', 'release', 'workflow', 'formatting'].includes(value?.id) });
export const studioPublished = value => { overflow(value?.items, 200);
  return { complete: value?.complete === true, items: array(value?.items).filter(item => validId(item?.id, 'studio') && positive(item?.remoteId)).map(item => ({ id: item.id, remoteId: item.remoteId, ...standing(item) })) }; };
export const studioDraftPage = (value, input = {}) => { overflow(value?.items, input.limit ?? 100);
  return { ...fields(value, {}, ['offset', 'limit', 'total'], ['hasMore']), items: array(value?.items).map(header) }; };
export const studioDraftDetail = value => {
  const row = value?.draft, tags = array(row?.tags), attachments = array(row?.attachments);
  return { draft: { ...header(row), ...fields(row, { rating: 8, coverId: 180 }, ['contentLength', 'detailLength'], ['sendJpg', 'sendWorkflow']),
    tags: tags.slice(0, 100).filter(value => typeof value === 'string').map(value => text(value, 768)),
    tagsTruncated: row?.tagsTruncated === true || tags.length > 100 || tags.some(value => typeof value === 'string' && text(value, 768) !== value),
    category: category(row?.category), modelVersionId: positive(row?.modelVersionId) ?? null,
    attachments: attachments.slice(0, 10).map(attachment), attachmentsTruncated: row?.attachmentsTruncated === true || attachments.length > 10 } };
};
export const studioTextPage = (value, input = {}) => {
  // A clipped chunk with the original nextOffset would silently lose content.
  if (typeof value?.text !== 'string' || value.text.length > (input.limit ?? 32000) + 1
    || Buffer.byteLength(JSON.stringify(value.text)) - 2 > 192006
    || count(value.offset) !== (input.offset ?? 0) || count(value.nextOffset) !== value.offset + value.text.length
    || count(value.total) === undefined || value.total < value.nextOffset || value.hasMore !== (value.nextOffset < value.total)
    || value.hasMore && !value.text.length
    || input.draftId !== undefined && (value.draftId !== input.draftId || !positive(value.revision)
      || input.revision !== undefined && value.revision !== input.revision || value.field !== input.field
      || value.galleryId !== input.galleryId)
    || input.templateId !== undefined && value.templateId !== input.templateId)
    throw Object.assign(new Error('The Studio text chunk is unsupported or too large.'), { statusCode: 502 });
  return { ...fields(value, {}, ['revision', 'offset', 'nextOffset', 'total'], ['hasMore']), text: value.text,
    ...(validId(value?.draftId, 'studio') ? { draftId: value.draftId } : {}),
    ...(templateId(value?.templateId) ? { templateId: value.templateId } : {}),
    ...(['content', 'detail', 'positive', 'negative'].includes(value?.field) ? { field: value.field } : {}),
    ...(typeof value?.galleryId === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(value.galleryId) ? { galleryId: value.galleryId } : {}) };
};
const resource = value => ({ ...(positive(value?.versionId) ? { versionId: value.versionId } : {}),
  ...fields(value, { type: 64, name: 128, versionName: 128 }, [], ['included']),
  weight: Number.isFinite(value?.weight) && Math.abs(value.weight) <= 100 ? value.weight : null });
const image = value => {
  const resources = array(value?.resources);
  return { ...(typeof value?.galleryId === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(value.galleryId) ? { galleryId: value.galleryId } : {}),
    ...fields({ ...value, name: basename(value?.name) }, { name: 1530 }, ['width', 'height', 'size', 'positiveLength', 'negativeLength'], ['hideMeta']),
    resources: resources.slice(0, 20).map(resource), resourcesTruncated: value?.resourcesTruncated === true || resources.length > 20
      || resources.some(row => Object.entries({ type: 64, name: 128, versionName: 128 }).some(([key, max]) => typeof row?.[key] === 'string' && text(row[key], max) !== row[key])) };
};
export const studioImagePage = (value, input = {}) => { overflow(value?.items, input.limit ?? 20);
  return { ...fields(value, {}, ['revision', 'offset', 'limit', 'total'], ['hasMore']),
    ...(validId(value?.draftId, 'studio') ? { draftId: value.draftId } : {}), items: array(value?.items).map(image) }; };
export const studioCategories = value => ({ items: array(value?.items).slice(0, 100).map(category).filter(Boolean),
  ...fields(value, {}, ['total']), categoriesTruncated: value?.categoriesTruncated === true || value?.hasMore === true
    || array(value?.items).length > 100 || count(value?.total) > array(value?.items).length });
export const studioTemplatePage = (value, input = {}) => { overflow(value?.items, input.limit ?? 100);
  return { ...fields(value, {}, ['offset', 'limit', 'total'], ['hasMore']), items: array(value?.items).map(template) }; };
export const studioTemplateDetail = value => ({ template: template(value?.template) });
export const studioRemoved = value => ({ ...fields(value, {}, [], ['removed']), ...(validId(value?.draftId, 'studio') ? { draftId: value.draftId } : {}) });
