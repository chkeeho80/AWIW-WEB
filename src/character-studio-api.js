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
  async function request(path, body, { method = body === undefined ? 'GET' : 'POST', signal } = {}) {
    const generating = body !== undefined && path.endsWith('/generate');
    let response;
    try { response = await fetcher(path, { method, ...(signal ? { signal } : {}), headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
    catch (error) { if (generating) { error.uncertain = true; error.requestId = body.requestId; } throw error; }
    let data;
    try { data = await response.json(); } catch { throw Object.assign(new Error('The application returned an unreadable reply. Refresh this exact request before trying again.'), { status: response.status, uncertain: generating, requestId: body?.requestId }); }
    if (!response.ok) throw Object.assign(new Error(data?.error?.message || data?.message || response.statusText || 'The application request failed.'), { status: response.status, code: data?.error?.code || data?.code, messageCode: data?.error?.messageCode, messageValues: data?.error?.messageValues, details: data?.error?.details || data?.details, uncertain: generating && response.status >= 500, requestId: body?.requestId });
    return data;
  }
  const environment = value => `/api/comfy/environments/${id(value)}`;
  const image = (value, owner = 'legacy') => environment(value) + (owner === 'advanced' ? '/mcp-image-advanced' : '/mcp-image');
  const ownerOf = (options = {}, fallback = 'legacy') => { const owner = options.owner || (options.advanced === true ? 'advanced' : fallback); if (!['advanced','legacy'].includes(owner)) throw new Error('Use the retained candidate owner.'); return owner; };
  const catalog = (environmentId, options = {}) => { const query = new URLSearchParams(); for (const name of ['recipeId','choiceField','choiceOffset','choiceLimit']) if (options[name] !== undefined) query.set(name,String(options[name])); return request(image(environmentId,'advanced') + '/catalog' + (query.size ? '?' + query : ''),undefined,{signal:options.signal}); };
  const edit = value => environment(value) + '/image/edit';
  const native = '/api/mcp-composers/image-edit-native';
  return {
    environments: () => request('/api/comfy/environments'),
    catalog,
    legacyCatalog: environmentId => request(image(environmentId) + '/catalog'),
    loraChoices: async (environmentId, options = {}) => (await catalog(environmentId,{...options,choiceField:'loras',choiceOffset:options.choiceOffset??options.offset??0,choiceLimit:options.choiceLimit??options.limit??100})).options?.loras || [],
    async allLoraChoices(environmentId, options = {}) {
      const items=[];let offset=0;
      while(offset<8192){
        const limit=Math.min(100,8192-offset),data=await catalog(environmentId,{...options,choiceField:'loras',choiceOffset:offset,choiceLimit:limit}),page=data.options?.loras;
        if(!Array.isArray(page))throw new Error('The native LoRA catalog could not be read.');
        const total=data.options?.loraCount;if(Number.isSafeInteger(total)&&total>8192)throw new Error('Use paged LoRA choices for this catalog; the all-files limit is 8192.');
        items.push(...page);offset+=page.length;
        if(page.length<limit||Number.isSafeInteger(total)&&offset>=total)return items;
      }
      throw new Error('Use paged LoRA choices for this catalog; the all-files limit is 8192.');
    },
    getCollection: (options = {}) => request('/api/character-studio/collection',undefined,options),
    getFaceSimilarity: (characterId, options = {}) => request('/api/character-studio/face-similarity?characterId='+id(characterId),undefined,options),
    analyzeFaceSimilarity: (input, options = {}) => request('/api/character-studio/face-similarity/analyze',{characterId:decodeURIComponent(id(input.characterId))},options),
    prepareFaceSimilarity: (_input = {}, options = {}) => request('/api/character-studio/face-similarity/prepare',{},options),
    saveCollection: (input, options = {}) => request('/api/character-studio/collection',input,{...options,method:'PUT'}),
    importCollection: (input, options = {}) => request('/api/character-studio/collection/import',input,{...options,method:'POST'}),
    lifecycle: (input, options = {}) => request('/api/character-studio/collection/lifecycle',input,{...options,method:'POST'}),
    setBaseline: (input, options = {}) => request('/api/mcp-characters/characters/'+id(input.characterId)+'/baseline',Object.fromEntries(Object.entries(input).filter(([key])=>key!=='characterId')),options),
    editCatalog: environmentId => request(edit(environmentId) + '/catalog'),
    generateCandidate: (environmentId, input, options = {}) => request(image(environmentId,ownerOf(options,'advanced')) + '/generate', { requestId: requestId(input.requestId), settings: input.settings, ...nameFields(input.name), ...(input.characterContext ? { characterContext: input.characterContext } : {}) }).then(receipt),
    getCandidateJob: (environmentId, value, options = {}) => request(image(environmentId,ownerOf(options)) + '/jobs/' + requestId(value)).then(receipt),
    saveCandidate: (environmentId, input, options = {}) => request(image(environmentId,ownerOf(options)) + '/save', { requestId: requestId(input.requestId), fileIndex: input.fileIndex }).then(receipt),
    prepareReferenceSource: (environmentId, source) => request(edit(environmentId) + '/sources', source),
    generateReference: (environmentId, input) => request(native + '/generate', { environmentId, requestId: requestId(input.requestId), settings: input.settings, ...nameFields(input.name), ...(input.characterContext ? { characterContext: input.characterContext } : {}) }).then(receipt),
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
