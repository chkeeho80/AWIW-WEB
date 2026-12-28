import { hubReviewSummary } from './comfy-model-hub-projections.mjs';

// These descriptions come from owners, not model-supplied prose. They are
// pinned into the approval digest and re-read immediately before execution.
export function attachOperationReviews(tools, { modelHub, civitai, studio }) {
  return tools.map(tool => {
    let prepareApproval = tool.prepareApproval;
    if (tool.name === 'awiw_model_hub_download_start') prepareApproval = async input => hubReviewSummary(await modelHub.operations.readDownloadReview(input));
    if (tool.name === 'awiw_civitai_download_start') prepareApproval = input => civitai.operations.readDownloadReview(input);
    if (tool.name === 'awiw_civitai_studio_draft_submit') prepareApproval = async input => {
      const draft = await studio.operations.getDraft({ draftId: input.draftId, view: 'submission' });
      if (draft.revision !== input.revision) throw Object.assign(new Error(), { statusCode: 409 });
      return { destination: 'Civitai unpublished draft', publicPublication: false, id: draft.id, kind: draft.kind,
        revision: draft.revision, title: draft.title, detail: draft.detail, content: draft.content, tags: draft.tags,
        images: draft.images?.map(value => ({ galleryId: value.galleryId, name: value.name, positive: value.positive,
          negative: value.negative, hideMeta: value.hideMeta, meta: value.meta, resources: value.resources })),
        attachments: draft.attachments?.map(value => ({ id: value.id, name: value.name, size: value.size, mime: value.mime })) };
    };
    if (tool.name === 'awiw_comfy_management_apply') prepareApproval = input => {
      const read = tools.find(value => value.name === 'awiw_comfy_management_review_get');
      return read.execute({ environmentId: input.environmentId, planId: input.planId });
    };
    if (tool.name === 'awiw_comfy_core_change') prepareApproval = input => tools.find(value => value.name === 'awiw_comfy_core_read').execute({ environmentId: input.environmentId });
    return prepareApproval ? { ...tool, prepareApproval } : tool;
  });
}
