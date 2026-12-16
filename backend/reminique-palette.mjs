// The review object stays public-safe. Only the local receipt consumer
// can read the sample, and neither pixels nor frames are retained.
const samples=new WeakMap();
export const paletteOf=review=>samples.get(review);
export function rememberPalette(review,value){
  if(value)samples.set(review,value);
  return review;
}
export function paletteSample(bytes,width,height,channels=4){
  const dx=Math.ceil(width/64),dy=Math.ceil(height/64);
  let warm=0,cool=0,count=0,total=0;
  for(let y=Math.floor(dy/2);y<height;y+=dy)for(let x=Math.floor(dx/2);x<width;x+=dx){
    const p=(y*width+x)*channels;
    total++;
    if(channels===4&&bytes[p+3]<128)continue;
    const r=bytes[p],g=bytes[p+1],b=bytes[p+2];
    if(r-b>=32&&r>=g&&g>=b)warm++;
    if(b-r>=32&&r<=g&&g<=b)cool++;
    count++;
  }
  if(count<16||count<total/4)return;
  if(warm>=count*.6&&cool<count*.15)return 'warmPalette';
  if(cool>=count*.6&&warm<count*.15)return 'coolPalette';
}
