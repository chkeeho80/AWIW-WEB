// What Remi thinks with: the AI the person has connected. Words go to it, never a picture or a file. Without one it has no thoughts.
export function createMind(aiBrain){
  let running=null;
  /** Nothing when no AI is connected. */
  async function think(system,schema,context,{maxTokens=1000,signal}={}){
    const brain=await aiBrain.choose();
    signal?.throwIfAborted();
    if(brain.kind!=='paid')return;
    return (await aiBrain.ask({system,schema,prompt:JSON.stringify(context),maxTokens,signal,expectedBrain:brain.provider})).data;
  }
  /** One thought at a time of those it has by itself. It costs this PC nothing, so somebody touching the keys does not end it; being told to forget does. */
  async function quietly(run){
    if(running)return {result:'busy'};
    const own=running=new AbortController(),signal=AbortSignal.any([own.signal,AbortSignal.timeout(180000)]);
    try{return await run((system,schema,context,how)=>think(system,schema,context,{...how,signal}),signal);}
    catch{return {result:own.signal.aborted?'stopped':'failed'};}
    finally{running=null;}
  }
  return {think,quietly,stop:()=>running?.abort()};
}
