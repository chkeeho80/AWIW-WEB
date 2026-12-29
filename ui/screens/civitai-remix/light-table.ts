// Draws pictures standing in space (WebGL). A picture can turn into the one thing taken from it: its subject, its light, its
// lines, its colours or its texture.

export type Texture = { t: WebGLTexture; ar: number };
/** One picture in space: the middle of it, half its width and height, how it is turned and how it looks. */
export type Plate = { x: number; y: number; z: number; w: number; h: number; ry: number; a: number; lod: number; k: number; warp: number };
/** How a picture's essence is drawn: as it is, subject, light, composition, colour or mood, treatment. */
export type Essence = 0 | 1 | 2 | 3 | 4 | 5;

/** The lens: at this depth the page is 2 high. */
export const LENS = 1.6;
const LONGEST = 1024;

const PLACE = `#version 300 es
in vec2 p;uniform vec3 c;uniform vec2 s;uniform float ry,asp;out vec2 uv;
void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);vec2 q=p*s;vec3 w=vec3(q.x*cos(ry),q.y,q.x*sin(ry))+c;gl_Position=vec4(w.x*${LENS.toFixed(1)}/asp,w.y*${LENS.toFixed(1)},(w.z-3.)*.1*w.z,w.z);}`;
const LOOK = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D t,t2;uniform vec2 s;uniform float a,lod,k,warp,time,mixr;uniform int mode;
float h(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float L(vec3 c){return dot(c,vec3(.3,.59,.11));}
void main(){vec2 u=uv+warp*(vec2(n(uv*3.+time*.35),n(uv*3.+9.-time*.3))-.5);
 vec3 c=textureLod(t,u,lod).rgb;vec4 e=vec4(c,1.);
 if(mode==1){float r=length((uv-.5)*vec2(1.1,1.15));e.a=smoothstep(.62,.2,r);}
 if(mode==2){vec3 g=textureLod(t,u,max(lod,2.)).rgb;e=vec4(mix(c,g,.5)*smoothstep(.38,.95,L(g))*1.5,.0);}
 if(mode==3){vec2 d=1.6/vec2(textureSize(t,0));float l=max(lod,1.);float gx=L(textureLod(t,u+vec2(d.x,0),l).rgb)-L(textureLod(t,u-vec2(d.x,0),l).rgb),gy=L(textureLod(t,u+vec2(0,d.y),l).rgb)-L(textureLod(t,u-vec2(0,d.y),l).rgb);float z=smoothstep(.05,.3,length(vec2(gx,gy))*1.7);e=vec4(vec3(.93,.95,1.)*z*.85,.0);}
 if(mode==4){vec3 g=textureLod(t,u,6.2).rgb;float m=L(g);e=vec4(clamp(m+(g-m)*1.7,0.,1.),1.);}
 if(mode==5){vec3 g=textureLod(t,u,3.).rgb;e=vec4(vec3(L(c-g))*1.8+.12,.35);}
 e.rgb*=(mode==2||mode==3)?1.:e.a;
 vec4 r=mix(vec4(c,1.),e,k);
 if(mixr>0.){vec3 f=textureLod(t2,uv,lod).rgb;float m=smoothstep(0.,.35,mixr*1.35-n(uv*4.)*.55-h(uv*300.)*.03);r=mix(r,vec4(f,1.),m);}
 vec2 q=abs(uv-.5)*2.*s-s+.012;float d=length(max(q,0.))-.012;float edge=1.-smoothstep(-fwidth(d),fwidth(d)*.2,d);
 o=r*edge*a;}`;

export class LightTable {
  private at = new Map<string, WebGLUniformLocation | null>();
  private asp = 1;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;

  /** Null where the browser cannot draw in space. */
  static on(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
    return gl && new LightTable(gl);
  }
  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const program = this.program = gl.createProgram();
    for (const [kind, source] of [[gl.VERTEX_SHADER, PLACE], [gl.FRAGMENT_SHADER, LOOK]] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'p'); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || 'The pictures could not be drawn.');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1i(this.uniform('t'), 0); gl.uniform1i(this.uniform('t2'), 1);
  }
  private uniform(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name));
    return this.at.get(name)!;
  }
  private keep(source: ImageBitmap | ImageData, ar: number): Texture {
    const { gl } = this, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as ImageBitmap); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.MIRRORED_REPEAT);
    return { t, ar };
  }
  /** What stands where a picture could not be read. */
  blank(ar: number, [red, green, blue] = [38, 39, 44]) { return this.keep(new ImageData(new Uint8ClampedArray([red!, green!, blue!, 255]), 1, 1), ar); }
  async load(url: string): Promise<Texture> {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image, less = Math.min(1, LONGEST / Math.max(width, height));
    const bitmap = await createImageBitmap(image, { resizeWidth: Math.max(1, Math.round(width * less)), resizeHeight: Math.max(1, Math.round(height * less)), resizeQuality: 'high' });
    try { return this.keep(bitmap, width / height); } finally { bitmap.close(); }
  }
  drop({ t }: Texture) { this.gl.deleteTexture(t); }
  size(width: number, height: number) {
    const { gl } = this, dense = Math.min(devicePixelRatio || 1, 2);
    gl.canvas.width = Math.max(1, width * dense); gl.canvas.height = Math.max(1, height * dense);
    this.asp = width / height || 1;
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  }
  clear(time: number) {
    const { gl } = this;
    gl.clearColor(.027, .03, .04, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(this.uniform('asp'), this.asp); gl.uniform1f(this.uniform('time'), time);
  }
  /** `into`, dissolving in by `mixed` from 0 to 1, takes the picture's place. */
  draw(texture: Texture, plate: Plate, mode: Essence, into?: Texture | null, mixed = 0) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture.t);
    if (into) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, into.t); }
    gl.uniform3f(this.uniform('c'), plate.x, plate.y, plate.z); gl.uniform2f(this.uniform('s'), plate.w, plate.h);
    for (const name of ['ry', 'a', 'lod', 'k', 'warp'] as const) gl.uniform1f(this.uniform(name), plate[name]);
    gl.uniform1f(this.uniform('mixr'), into ? mixed : 0); gl.uniform1i(this.uniform('mode'), mode);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  close() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
