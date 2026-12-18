import {createHash} from 'node:crypto';
import {lstat,readFile,readdir,realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {parseComfyArguments} from './comfy-runtime.mjs';
import {inspectDownloadDirectory,pathKey,validateDownloadPath,safeDownloadFilename} from './download-routing.mjs';
import { fail as appFail } from './app-error.mjs';
import { MODEL_EXTENSION_PATTERN } from './metadata.mjs';

const fail = message => appFail(409, message, 'model-paths-unavailable');
const digest=value=>createHash('sha256').update(value).digest('hex');
const aliases={clip:'text_encoders',unet:'diffusion_models'};
const roles=['checkpoints','diffusion_models','text_encoders','vae','vae_approx','model_patches','loras','upscale_models','latent_upscale_models','clip_vision','controlnet','embeddings','ipadapter','ip_adapter','adapters','t2i_adapter','tts','asr'];
// Some native engines load a complete named snapshot, rather than independent
// weights anywhere under a model category. Only the curated catalog owns layout.
export function hubComponentDirectory(root,component){
  if(component.directory===undefined)return root;
  if(typeof component.directory!=='string'||!component.directory||component.directory.length>600||component.directory.includes('\\'))throw fail('The catalog model directory is invalid.');
  const parts=component.directory.split('/');
  for(const part of parts)if(!part||part==='.'||part==='..')throw fail('The catalog model directory is invalid.');else safeDownloadFilename(part);
  return validateDownloadPath(path.join(root,...parts));
}
async function text(file,optional=false,signal){signal?.throwIfAborted();try{const info=await lstat(file);signal?.throwIfAborted();if(!info.isFile()||info.isSymbolicLink()||info.size>1024*1024)throw fail('A model path configuration is not a regular, bounded file: '+file);return await readFile(file,{encoding:'utf8',signal});}catch(error){signal?.throwIfAborted();if(optional&&error.code==='ENOENT')return null;throw error;}}
function scalar(raw){
  const value=raw.trim();if(value.startsWith('"')){try{const parsed=JSON.parse(value);if(typeof parsed!=='string')throw new Error();return parsed;}catch{throw fail('A model path YAML uses unsupported quoted syntax.');}}
  if(value.startsWith("'")){const match=value.match(/^'((?:[^']|'')*)'\s*(?:#.*)?$/);if(!match)throw fail('A model path YAML uses unsupported quoted syntax.');return match[1].replaceAll("''","'");}
  const result=value.replace(/\s+#.*$/,'').trim();if(!result||/^[&*!\[\]{}]/.test(result))throw fail('A model path YAML uses unsupported values.');return result;
}
export function parseHubModelYaml(source){
  const sections=[];let current,block;
  for(const raw of source.replace(/^\uFEFF/,'').split(/\r?\n/)){
    if(!raw.trim()||raw.trimStart().startsWith('#'))continue;
    const indent=raw.length-raw.trimStart().length,head=raw.match(/^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(?:#.*)?$/);
    if(head){current={};sections.push(current);block=null;continue;}
    if(!current)throw fail('A model path YAML could not be interpreted completely.');
    if(block&&indent>block.indent){current[block.key].push(scalar(raw));continue;}block=null;
    const pair=raw.match(/^\s+([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*?)\s*$/);if(!pair||Object.hasOwn(current,pair[1]))throw fail('A model path YAML could not be interpreted completely.');
    if(/^\|[-+]?(?:\s+#.*)?$/.test(pair[2])){current[pair[1]]=[];block={key:pair[1],indent};}else current[pair[1]]=scalar(pair[2]);
  }
  return sections;
}
function expandedBase(value,file){const expanded=value.replace(/^~(?=$|[\\/])/,homedir()).replace(/\$\{([^}]+)\}|\$([A-Za-z_][A-Za-z0-9_]*)|%([^%]+)%/g,(all,a,b,c)=>process.env[a||b||c]??all);if(/\$\{|\$[A-Za-z_]|%[^%]+%/.test(expanded))throw fail('A model path uses an unresolved environment variable.');return path.resolve(path.dirname(file),expanded);}

// Interpret declared Comfy paths without importing Python or running node code.
// Unknown YAML is a visible blocker, never a guessed download destination.
export async function resolveHubModelPaths({environment,launchConfig={},launchContext={}},{signal}={}){
  signal?.throwIfAborted();
  if(!environment?.root||!path.isAbsolute(environment.root))throw fail('Register a local ComfyUI folder in Launcher first.');
  const url=new URL(environment.url);if(url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw fail('Model Hub writes only to a registered local ComfyUI installation.');
  const root=validateDownloadPath(environment.root);await inspectDownloadDirectory(root);
  signal?.throwIfAborted();
  if(!(await lstat(path.join(root,'main.py')).catch(error=>{signal?.throwIfAborted();if(error.code==='ENOENT')return null;throw error;}))?.isFile())throw fail('The registered ComfyUI folder no longer contains main.py.');
  const declarations=await text(path.join(root,'folder_paths.py'),false,signal);
  const advanced=parseComfyArguments(launchConfig.advancedArguments),baseOptions=advanced.flatMap((arg,index)=>arg==='--base-directory'?[advanced[index+1]]:arg.startsWith('--base-directory=')?[arg.slice(17)]:[]);
  if(baseOptions.length>1||baseOptions.some(value=>!value||!path.isAbsolute(value)))throw fail('Choose an absolute, unambiguous ComfyUI base directory in Launcher.');
  const models=validateDownloadPath(launchConfig.modelsDirectory||path.join(baseOptions[0]||root,'models'));
  const folders=Object.fromEntries(roles.map(role=>[role,[]]));
  const add=(role,folder,label,first=false)=>{role=aliases[role]||role;if(!folders[role])return;const normalized=validateDownloadPath(folder),id=digest(role+'\0'+pathKey(normalized)).slice(0,24),item={id,path:normalized,label};const index=folders[role].findIndex(v=>v.id===id);if(index>=0)folders[role].splice(index,1);first?folders[role].unshift(item):folders[role].push(item);};
  for(const role of roles){
    signal?.throwIfAborted();
    const escaped=role.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),match=declarations.match(new RegExp('folder_names_and_paths\\[["\\\']'+escaped+'["\\\']\\]\\s*=\\s*\\(\\[([^\\]]+)\\]'));
    if(!match)continue;
    const children=[...match[1].matchAll(/os\.path\.join\(models_dir,\s*["']([^"']+)["']\)/g)].map(m=>m[1]);
    if(!children.length||match[1].replace(/os\.path\.join\(models_dir,\s*["'][^"']+["']\)/g,'').replace(/[\s,]/g,''))throw fail('A ComfyUI model category has a custom path expression. Configure its model paths explicitly.');
    // Prefer the canonical folder for new files; legacy aliases remain searchable.
    children.sort((a,b)=>Number(b===role)-Number(a===role));for(const child of children)add(role,path.join(models,child),'ComfyUI · '+child);
  }
  // AWIW Radio's shipped model_roots contract always searches models_dir/tts,
  // including when no optional speech nodes have been installed yet.
  add('tts',path.join(models,'tts'),'AWIW Voice · tts');
  add('asr',path.join(models,'asr'),'AWIW Voice · asr');
  const configFiles=[path.join(root,'extra_model_paths.yaml'),...(launchConfig.extraModelPathsConfigs||[])],evidence=[];
  for(const [index,file]of [...new Set(configFiles)].entries()){
    signal?.throwIfAborted();const configPath=validateDownloadPath(file),source=await text(configPath,index===0,signal);if(source==null)continue;evidence.push([configPath,digest(source)]);
    for(const section of parseHubModelYaml(source)){
      const base=section.base_path?expandedBase(section.base_path,configPath):path.dirname(configPath),isDefault=section.is_default==='true'||section.is_default==='True';
      if(section.is_default&&!['true','false','True','False'].includes(section.is_default))throw fail('The extra model path default flag is not a boolean.');
      for(const [role,value]of Object.entries(section)){if(['base_path','is_default'].includes(role))continue;for(const child of (Array.isArray(value)?value:[value]).flatMap(v=>v.split(/\r?\n/)).filter(Boolean))add(role,path.resolve(base,child),'Extra · '+path.basename(configPath),isDefault);}
    }
  }
  const rootInfo=await lstat(root);signal?.throwIfAborted();return {environment:{id:environment.id,name:environment.name,root},folders,configSource:launchContext.configSource||'preset',presetName:launchContext.presetName||'',extraConfigFiles:evidence.map(([file])=>file),fingerprint:digest(JSON.stringify({root:pathKey(root),rootIdentity:[rootInfo.dev,rootInfo.ino,rootInfo.birthtimeMs],models,config:launchConfig,declarations:digest(declarations),evidence,folders}))};
}

export async function inventoryHubFiles(folders,filenames,{limit=60000,sizeBytes=[],signal}={}){
  signal?.throwIfAborted();
  const wanted=new Set(filenames.map(name=>name.toLowerCase())),sizes=new Set(sizeBytes),matches=new Map(),files=[],issues=[];let visited=0;
  for(const folder of folders){
    signal?.throwIfAborted();
    try{
      const checked=await inspectDownloadDirectory(folder.path);if(checked.absent.length)continue;
      const walk=async(directory,depth)=>{
        signal?.throwIfAborted();if(depth>16)throw fail('The model folder is nested too deeply to inspect.');
        for(const entry of await readdir(directory,{withFileTypes:true})){
          signal?.throwIfAborted();if(++visited>limit)throw fail('The model folder has too many entries to inspect in one check.');
          const absolute=path.join(directory,entry.name);
          if(entry.isSymbolicLink()){issues.push('A linked model folder or file was not inspected: '+absolute);continue;}
          if(entry.isDirectory()){await walk(absolute,depth+1);continue;}
          if(entry.isFile()&&(wanted.has(entry.name.toLowerCase())||MODEL_EXTENSION_PATTERN.test(entry.name))){
            const data={path:absolute,folderId:folder.id,sizeBytes:(await lstat(absolute)).size};signal?.throwIfAborted();
            if(wanted.has(entry.name.toLowerCase())){if(!matches.has(entry.name.toLowerCase()))matches.set(entry.name.toLowerCase(),[]);matches.get(entry.name.toLowerCase()).push(data);}
            if(wanted.has(entry.name.toLowerCase())||sizes.has(data.sizeBytes))files.push(data);
          }
        }
        signal?.throwIfAborted();
      };
      await walk(await realpath(folder.path),0);
    }catch(error){signal?.throwIfAborted();if(error.name==='AbortError'||error.code==='ABORT_ERR')throw error;issues.push(error.message);}
  }
  return {matches,files,issues};
}
