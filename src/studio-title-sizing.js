/** Soft-wrap the editorial title without changing its text or draft history. */
export function resizeStudioArticleTitle(field){
 if(!field)return;
 field.style.height='auto';
 if(field.scrollHeight>0)field.style.height=Math.ceil(field.scrollHeight)+'px';
}

export function bindStudioTitleSize(field,{signal}={}){
 const view=field?.ownerDocument?.defaultView;
 if(!view)return()=>{};
 const events=new view.AbortController(),options={signal:events.signal};let disposed=false,width=field.clientWidth;
 signal?.addEventListener('abort',()=>events.abort(),{once:true,signal:events.signal});
 const resize=()=>{if(!disposed)resizeStudioArticleTitle(field);};
 field.addEventListener('input',resize,options);
 field.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing)event.preventDefault();},options);
 view.addEventListener('resize',resize,options);
 const observer=typeof view.ResizeObserver==='function'?new view.ResizeObserver(()=>{if(!disposed&&width!==field.clientWidth){width=field.clientWidth;resize();}}):null;
 observer?.observe(field);resize();
 return()=>{disposed=true;events.abort();observer?.disconnect();};
}
