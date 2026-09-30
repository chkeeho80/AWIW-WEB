// A small deterministic canvas for UI tests. It records opaque source masks and
// keeps snapshots distinct so undo and decoded-image races can be exercised.
export function installEditorCanvas(window) {
  const contexts = new WeakMap(), snapshots = new Map(); let next = 0;
  function context(canvas) {
    if (contexts.has(canvas)) return contexts.get(canvas);
    let pixels = new Uint8ClampedArray(), path = null;
    const ensure = () => { if (pixels.length !== canvas.width * canvas.height * 4) pixels = new Uint8ClampedArray(canvas.width * canvas.height * 4); return pixels; };
    const color = () => ctx.globalCompositeOperation === 'destination-out' ? [0,0,0,0] : ctx.fillStyle === '#000' || ctx.strokeStyle === '#000' ? [0,0,0,255] : [255,255,255,255];
    function dot(x,y,radius) { const bytes=ensure(),rgba=color(); for(let iy=Math.max(0,Math.floor(y-radius));iy<Math.min(canvas.height,y+radius);iy++)for(let ix=Math.max(0,Math.floor(x-radius));ix<Math.min(canvas.width,x+radius);ix++)if(Math.hypot(ix-x,iy-y)<=radius)bytes.set(rgba,(iy*canvas.width+ix)*4); }
    const ctx = { fillStyle:'#000',strokeStyle:'#000',globalCompositeOperation:'source-over',lineWidth:1,
      fillRect() { const bytes=ensure(),rgba=ctx.fillStyle==='#000'?[0,0,0,255]:[255,255,255,255]; for(let i=0;i<bytes.length;i+=4)bytes.set(rgba,i); },
      clearRect() {ensure().fill(0);},
      getImageData(){return {data:ensure().slice(),width:canvas.width,height:canvas.height};},
      putImageData(image){ensure().set(image.data);},
      drawImage(image){const bytes=ensure();if(image.pixels?.length===bytes.length)bytes.set(image.pixels);else for(let i=0;i<bytes.length;i+=4)bytes.set([255,255,255,255],i);},
      beginPath(){path=null;},moveTo(x,y){path={x,y};},lineTo(x,y){path={x,y};},arc(x,y,radius){path={x,y,radius};},
      stroke(){if(path)dot(path.x,path.y,ctx.lineWidth/2);},fill(){if(path)dot(path.x,path.y,path.radius||1);},
    };contexts.set(canvas,ctx);return ctx;
  }
  window.HTMLCanvasElement.prototype.getContext=function(){return context(this);};
  window.HTMLCanvasElement.prototype.toDataURL=function(){const url='data:image/png;base64,'+Buffer.from(String(++next)).toString('base64');snapshots.set(url,{pixels:context(this).getImageData().data,width:this.width,height:this.height});return url;};
  window.HTMLCanvasElement.prototype.getBoundingClientRect=function(){return {left:10,top:20,width:160,height:80,right:170,bottom:100};};
  return {snapshots,loadBitmap:async url=>snapshots.get(url)||{url},context};
}
