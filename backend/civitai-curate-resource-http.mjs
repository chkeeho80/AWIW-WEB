import {fail} from './civitai-client.mjs';

const ROOT = '/api/civitai/curate/resources';
const message = status => ({400: 'The image resource summary request is invalid.', 404: 'The selected image is unavailable for the current content ratings.',
  405: 'Use POST for the image resource summary.', 409: 'Civitai settings changed. Reopen the selected image.',
  428: 'Choose Civitai content ratings before browsing.', 429: 'Civitai is rate limiting requests. Retry later.',
  499: 'The image resource lookup was cancelled.', 502: 'Civitai returned invalid image resource data.',
  503: 'The image resource service is unavailable.'})[status] || 'The image resource lookup could not be completed.';

export function createCurateResourceSummaryHttpHandler(operations) {
  return async function handle({method, path, body = {}, query = new URLSearchParams(), signal}) {
    if (path !== ROOT) return null;
    try {
      if (method !== 'POST') throw fail(405, message(405));
      const entries = [...query];
      if (entries.length !== 1 || entries[0][0] !== 'view' || entries[0][1] !== 'summary') throw fail(400, message(400));
      return {data: await operations.resolveImageResources(body, {signal})};
    } catch (error) {throw fail(error.statusCode || 500, message(error.statusCode || 500));}
  };
}
