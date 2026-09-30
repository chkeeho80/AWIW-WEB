import catalog from '../resources/model-hub/catalog.json' with {type:'json'};
function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
export const MODEL_HUB_CATALOG=freeze(catalog);
