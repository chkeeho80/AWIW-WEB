const id = value => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value)) throw new Error('Choose an existing environment or request.');
  return encodeURIComponent(value);
};
const requestId = value => {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) throw new Error('Keep one stable lowercase UUID for this generation request.');
  return value;
};
const receipt = value => ({ ...value, ...(value?.asset?.assetId ? { assetId: value.asset.assetId } : {}), ...(value?.asset?.sourceId ? { sourceId: value.asset.sourceId } : {}) });
const nameFields = value => {
  if (value === undefined || value === '') return {};
  if (typeof value !== 'string') throw new Error('Use a short image name.');
  return { name: value.slice(0, 160) };
};

/** Thin adapters over existing owners. No generation retries or runtime changes. */
export function createCharacterStudioApi({ fetcher = (...args) => fetch(...args) } = {}) {
  async function request(path, body) {
    const generating = body !== undefined && path.endsWith('/generate');
    let response;
    try { response = await fetcher(path, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
    catch (error) { if (generating) { error.uncertain = true; error.requestId = body.requestId; } throw error; }
    let data;
    try { data = await response.json(); } catch { throw Object.assign(new Error('The application returned an unreadable reply. Refresh this exact request before trying again.'), { status: response.status, uncertain: generating, requestId: body?.requestId }); }
    if (!response.ok) throw Object.assign(new Error(data?.error?.message || data?.message || response.statusText || 'The application request failed.'), { status: response.status, code: data?.error?.code || data?.code, details: data?.error?.details || data?.details, uncertain: generating && response.status >= 500, requestId: body?.requestId });
    return data;
  }
  const environment = value => `/api/comfy/environments/${id(value)}`;
  const image = value => environment(value) + '/mcp-image';
  const edit = value => environment(value) + '/image/edit';
  const native = '/api/mcp-composers/image-edit-native';
  return {
    environments: () => request('/api/comfy/environments'),
    catalog: environmentId => request(image(environmentId) + '/catalog'),
    editCatalog: environmentId => request(edit(environmentId) + '/catalog'),
    generateCandidate: (environmentId, input) => request(image(environmentId) + '/generate', { requestId: requestId(input.requestId), settings: input.settings, ...nameFields(input.name) }).then(receipt),
    getCandidateJob: (environmentId, value) => request(image(environmentId) + '/jobs/' + requestId(value)).then(receipt),
    saveCandidate: (environmentId, input) => request(image(environmentId) + '/save', { requestId: requestId(input.requestId), fileIndex: input.fileIndex }).then(receipt),
    prepareReferenceSource: (environmentId, source) => request(edit(environmentId) + '/sources', source),
    generateReference: (environmentId, input) => request(native + '/generate', { environmentId, requestId: requestId(input.requestId), settings: input.settings, ...nameFields(input.name) }).then(receipt),
    async getReferenceJob(environmentId, value) {
      const admitted = await request(native + '/jobs/' + requestId(value) + '?environmentId=' + id(environmentId));
      if (!admitted.nativeId) return receipt(admitted);
      const nativeJob = await request(edit(environmentId) + '/jobs/' + id(admitted.nativeId));
      const status = ['failed', 'canceled'].includes(nativeJob.status) ? nativeJob.status
        : ['failed', 'canceled'].includes(admitted.status) ? admitted.status
          : nativeJob.status === 'complete' ? nativeJob.outputsFinalized === true && nativeJob.result?.id ? 'complete' : 'running'
            : nativeJob.status || admitted.status;
      return receipt({ ...admitted, requestStatus: admitted.status, status, nativeId: admitted.nativeId, promptId: admitted.nativeId, nativeJob, ...(nativeJob.result ? { result: nativeJob.result } : {}), ...(nativeJob.outputsFinalized !== undefined ? { outputsFinalized: nativeJob.outputsFinalized } : {}) });
    },
    saveReference: (environmentId, input) => request(native + '/save', { environmentId, requestId: requestId(input.requestId), ...nameFields(input.name) }).then(receipt),
  };
}
