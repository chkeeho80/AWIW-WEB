// Keep the submission mask monochrome. The tinted canvas is only for display.
export function displayMask(canvas,overlay) {
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
    let selected=false,wholeImage=true;
    for(let i=0;i<pixels.data.length;i+=4){const alpha=pixels.data[i];if(alpha>0)selected=true;if(alpha!==255)wholeImage=false;pixels.data[i]=63;pixels.data[i+1]=214;pixels.data[i+2]=188;pixels.data[i+3]=Math.round(alpha*.46);}
    overlay.putImageData(pixels,0,0);return {selected,wholeImage};
  }
export function brushMask(raw,overlay,tool,brushSize,point,from=point) {
    for (const [ctx, rawMask] of [[raw,true],[overlay,false]]) {
      ctx.globalCompositeOperation = !rawMask && tool === 'erase' ? 'destination-out' : 'source-over';
      ctx.strokeStyle = rawMask ? tool === 'erase' ? '#000' : '#fff' : 'rgba(63,214,188,.46)'; ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = brushSize; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(from.x,from.y);ctx.lineTo(point.x,point.y);ctx.stroke();
      ctx.beginPath();ctx.arc(point.x,point.y,brushSize/2,0,Math.PI*2);ctx.fill();
    }
}
