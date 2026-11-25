import sharp from 'sharp';

// Cube face order is forward, left, back, right, up, down. In the building
// camera's coordinates a positive yaw turns left while pixels increase right.
export const cubeAngles = [[0,0],[90,0],[180,0],[-90,0],[0,90],[0,-90]];
const clamp = (x, max) => Math.min(max, Math.max(0, x));

export async function stitchPanorama(inputs, width = 2048) {
  const faces = await Promise.all(inputs.map(bytes => sharp(bytes).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true})));
  const side = faces[0].info.width;
  if (faces.length !== 6 || faces.some(f => f.info.width !== side || f.info.height !== side || f.info.channels !== 3)) throw Error('Six square camera faces are required.');
  const height = width / 2, pixels = Buffer.alloc(width * height * 3);
  const horizontal = Array.from({length:width}, (_,i) => {
    const angle = (.5 - (i+.5)/width)*2*Math.PI;
    return [Math.sin(angle), Math.cos(angle)];
  });
  for (let j=0; j<height; j++) {
    const pitch = (.5-(j+.5)/height)*Math.PI, y = Math.sin(pitch), radius = Math.cos(pitch);
    for (let i=0; i<width; i++) {
      const x=horizontal[i][0]*radius, z=horizontal[i][1]*radius;
      const ax=Math.abs(x), ay=Math.abs(y), az=Math.abs(z);
      let face, u, v;
      if (ay>=ax && ay>=az) { face=y>0?4:5; u=-x/ay; v=(y>0?z:-z)/ay; }
      else if (az>=ax) { face=z>0?0:2; u=(z>0?-x:x)/az; v=-y/az; }
      else { face=x>0?1:3; u=(x>0?z:-z)/ax; v=-y/ax; }
      const fx=clamp((u+1)*side/2-.5,side-1), fy=clamp((v+1)*side/2-.5,side-1);
      const x0=Math.floor(fx), y0=Math.floor(fy), x1=Math.min(x0+1,side-1), y1=Math.min(y0+1,side-1);
      const a=fx-x0, b=fy-y0, src=faces[face].data, out=(j*width+i)*3;
      for(let c=0;c<3;c++) pixels[out+c]=Math.round((1-b)*((1-a)*src[(y0*side+x0)*3+c]+a*src[(y0*side+x1)*3+c])+b*((1-a)*src[(y1*side+x0)*3+c]+a*src[(y1*side+x1)*3+c]));
    }
  }
  return sharp(pixels,{raw:{width,height,channels:3}}).png().toBuffer();
}

export async function panoramaFrame(bytes, yaw=0, pitch=0, fov=65, width=1280, height=720) {
  const {data,info}=await sharp(bytes).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
  const a=yaw*Math.PI/180, b=pitch*Math.PI/180, scale=Math.tan(fov*Math.PI/360);
  const sy=Math.sin(a),cy=Math.cos(a),sp=Math.sin(b),cp=Math.cos(b),out=Buffer.alloc(width*height*3);
  for(let j=0;j<height;j++) {
    const v=(1-2*(j+.5)/height)*scale, forward=cp-sp*v, y=sp+cp*v;
    for(let i=0;i<width;i++){
      const u=(2*(i+.5)/width-1)*scale*width/height;
      const lon=Math.atan2(sy*forward-cy*u,cy*forward+sy*u),lat=Math.atan2(y,Math.hypot(forward,u));
      const sx=(.5-lon/(2*Math.PI))*info.width-.5, sy2=clamp((.5-lat/Math.PI)*info.height-.5,info.height-1);
      const floorX=Math.floor(sx),x0=(floorX+info.width)%info.width,x1=(x0+1)%info.width,y0=Math.floor(sy2),y1=Math.min(y0+1,info.height-1);
      const dx=sx-floorX,dy=sy2-y0;
      for(let c=0;c<3;c++)out[(j*width+i)*3+c]=Math.round((1-dy)*((1-dx)*data[(y0*info.width+x0)*3+c]+dx*data[(y0*info.width+x1)*3+c])+dy*((1-dx)*data[(y1*info.width+x0)*3+c]+dx*data[(y1*info.width+x1)*3+c]));
    }
  }
  return sharp(out,{raw:{width,height,channels:3}}).png().toBuffer();
}
