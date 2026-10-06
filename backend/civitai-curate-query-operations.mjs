import { curateQuerySummary } from './civitai-curate-mcp-projections.mjs';
import { curateBackgroundQuerySummary } from './civitai-curate-query-projections.mjs';
import { curateConditionsQueryInput, curateBackgroundQueryInput, curateQueryReadInput,
  curateQueryCancelInput } from './civitai-curate-query-input.mjs';

export function createCurateQueryOperations({ queries, operation, requireFeedCacheReady }) {
  return Object.freeze({
    rulesQuery: operation(async (input, options) => {
      requireFeedCacheReady();
      const { includePrompts, ...body } = input;
      return curateQuerySummary(await queries.query(body, options), { limit: body.limit, includePrompts });
    }, { validate: curateConditionsQueryInput }),
    queryStart: operation(async input => {
      requireFeedCacheReady();
      return curateBackgroundQuerySummary(await queries.startSummary(input), { limit: input.limit });
    }, { validate: curateBackgroundQueryInput }),
    queryGet: operation(async input => {
      requireFeedCacheReady();
      return curateBackgroundQuerySummary(await queries.getSummary(input.jobId), input);
    }, { validate: curateQueryReadInput }),
    queryCancel: operation(async input => {
      requireFeedCacheReady();
      return curateBackgroundQuerySummary(await queries.cancelSummary(input.jobId));
    }, { validate: curateQueryCancelInput }),
  });
}
