import { fail } from './civitai-client.mjs';

const paths = new Set(['/api/civitai/settings', '/api/civitai/content-ratings', '/api/civitai/check']);
export const isCivitaiSettingsPath = path => paths.has(path);
export function createCivitaiSettingsHttpHandler(operations) {
  return async function handle({ method, path, body = {}, signal }) {
    const get = method === 'GET' || method === 'HEAD', options = { signal };
    if (path === '/api/civitai/settings') {
      if (get) return { data: await operations.readSettings({}, options) };
      if (method === 'POST') return { data: await operations.saveSettings(body, options) };
      throw fail(405, 'Use GET to read or POST to save Civitai settings.');
    }
    if (path === '/api/civitai/content-ratings') {
      if (get) return { data: await operations.readContentRatings({}, options) };
      if (method === 'POST') return { data: await operations.saveContentRatings(body, options) };
      throw fail(405, 'Use GET to read or POST to save Civitai content ratings.');
    }
    if (path === '/api/civitai/check') {
      if (method !== 'POST') throw fail(405, 'Use POST to check the Civitai connection.');
      return { data: await operations.checkConnection(body, options) };
    }
    return null;
  };
}
