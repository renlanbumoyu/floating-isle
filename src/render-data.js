import { buildIsland, cloudBanks, randomSeed, cross, unit, dot, sub, scale, add, FOV,
  KEY_DIRECTION, SUN_DIRECTION, MOON_DIRECTION, spillEnd, ground, TAU } from './island.js';
import { atmosphereUniforms, atmosphereGLSL, cloudUniforms, cloudGLSL, shadeGLSL, waterGLSL } from './atmosphere.js';

const precision = 'precision highp float;\n';
const cameraGLSL = `
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uForward;
`;
const shadowGLSL = `
uniform sampler2D uShadow;
uniform vec3 uLightRight;
uniform vec3 uLightUp;
uniform float uShadowTexel;
float shadowTap(vec2 uv,float d) {
  vec2 tex = texture(uShadow,uv).rg;
  float top = (tex.x*65280.0+tex.y*255.0)/65535.0;
  return step(top,d);
}
float shadowAt(vec3 p,vec3 n) {
  vec2 uv = vec2(dot(p,uLightRight),dot(p,uLightUp))*0.05+0.5;
  float d = dot(p,uKey)*0.05+0.5 + mix(0.009,0.0035,max(0.0,dot(n,uKey)));
  vec2 L = vec2(uShadowTexel*1.24,0.0);
  return 0.20*(shadowTap(uv,d)+shadowTap(uv+L,d)+shadowTap(uv-L,d)+shadowTap(uv+L.yx,d)+shadowTap(uv-L.yx,d));
}
`;
const meshVert = `
${cameraGLSL}
in vec3 position;
in vec3 color;
in vec3 normal;
in vec2 uv;
out vec3 world;
out vec3 tint;
out vec3 nrm;
out vec2 texcoord;
void main() {
  world = position;
  tint = color;
  nrm = normal;
  texcoord = uv;
  gl_Position = projectionMatrix*viewMatrix*vec4(position,1.0);
}
`;
const skyVert = `
in vec3 position;
out vec2 clip;
void main() { clip=position.xy; gl_Position=vec4(clip,1.0,1.0); }
`;
const skyFrag = `
${cameraGLSL}
${atmosphereUniforms}
${atmosphereGLSL}
uniform vec2 uLens;
uniform vec2 uShift;
in vec2 clip;
out vec4 frag;
void main() {
  vec2 offset = (clip-uShift)*uLens;
  vec3 ray = uForward + offset.x*uRight + offset.y*uUp;
  vec3 rgb = skyRGB(ray);
  float dither = (hash31(vec3(gl_FragCoord.xy,0.39))-0.5)/255.0;
  frag = vec4(rgb + dither,1.0);
}
`;
const solidFrag = `
${atmosphereUniforms}
${shadowGLSL}
${shadeGLSL}
in vec3 world;
in vec3 tint;
in vec3 nrm;
uniform float uEmissive;
out vec4 frag;
void main() { frag=vec4(shadeRGB(tint,nrm,shadowAt(world,nrm),world,uEmissive),1.0); }
`;
const fallFrag = `
${atmosphereUniforms}
${atmosphereGLSL}
${waterGLSL}
in vec3 tint;
in vec2 texcoord;
out vec4 frag;
void main() { frag=waterRGBA(texcoord,tint); }
`;
const cloudVert = `
${cameraGLSL}
${cloudUniforms}
in vec3 position;
out vec2 texcoord;
out vec3 world;
void main() {
  texcoord=position.xy+0.5;
  world=uCenter+uRight*position.x*uSize.x+uUp*position.y*uSize.y;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.0);
}
`;
const cloudFrag = `
${atmosphereUniforms}
${atmosphereGLSL}
${cloudUniforms}
${cloudGLSL}
in vec2 texcoord;
in vec3 world;
out vec4 frag;
void main() { frag=cloudRGBA(texcoord,world); }
`;
const particleVert = `
${atmosphereUniforms}
${cameraGLSL}
uniform float uFocal;
in vec3 position;
in vec4 shape;
out float age;
out float kind;
out float seed;
out float alpha;
void main() {
  seed=shape.x;
  kind=shape.z;
  vec3 p=position;
  float size=shape.w;
  age=fract(shape.y+uTime*(0.12+seed*0.027));
  alpha=1.0;
  float f=6.283185*seed;
  if (kind<0.5) {
    p+=vec3(age*1.13+sin(f+age*4.0)*age*0.18,age*2.0,age*-0.36+cos(f)*age*0.37);
    size*=0.37+age*1.36;
    alpha=sin(age*3.14159)*0.31;
  } else if (kind<1.5) {
    p+=vec3(cos(f)*(0.43+1.0*age),age*0.48,sin(f)*(0.25+0.63*age));
    size*=0.72+age*1.4;
    alpha=sin(age*3.14159)*0.31;
  } else if (kind<2.5) {
    p+=vec3(sin(f+uTime*0.28)*0.20,sin(f+uTime*0.85)*0.26,cos(f+uTime*0.63)*0.20);
    alpha=mix(0.22,0.65,uNight)*(0.24+0.76*pow(sin(uTime*(0.66+seed)+f)*0.5+0.5,2.0));
  } else if (kind<3.5) {
    alpha=mix(0.23,0.62,uNight);
  } else {
    p+=vec3(sin(uTime*0.16+seed*.2)*1.4,cos(f+uTime*.60)*.11,-sin(uTime*.16+seed*.2)*.68);
    age=sin(uTime*3.9+f)*.5+.5;
    alpha=(1.0-uNight)*.64;
  }
  vec4 view=viewMatrix*vec4(p,1.0);
  gl_Position=projectionMatrix*view;
  gl_PointSize=clamp(uFocal*size/max(1.0,-view.z),1.0,96.0);
}
`;
const particleFrag = `
${atmosphereUniforms}
in float age;
in float kind;
in float seed;
in float alpha;
out vec4 frag;
float segment(vec2 p,vec2 a,vec2 b) {
  vec2 h=b-a;
  return length(p-a-clamp(dot(p-a,h)/dot(h,h),0.0,1.0)*h);
}
void main() {
  vec2 p=gl_PointCoord*2.0-1.0;
  float r=length(p);
  vec3 hue;
  float opacity;
  if (kind<0.5) {
    hue=mix(vec3(0.68,0.64,0.68),vec3(0.36,0.47,0.66),uNight);
    opacity=pow(1.0-smoothstep(0.12,1.0,r),2.0);
  } else if (kind<1.5) {
    hue=mix(vec3(0.85,0.89,0.92),vec3(0.55,0.69,0.84),uNight);
    opacity=pow(1.0-smoothstep(0.16,1.0,r),2.0);
  } else if (kind<3.5) {
    hue=vec3(1.0,0.75+exp(-r*8.0)*0.18,0.42);
    opacity=(exp(-r*4.6)-0.010)*smoothstep(0.0,0.20,1.0-r);
    if (kind<2.5) opacity=max(opacity,1.0-smoothstep(0.03,0.31,r));
  } else {
    vec2 q=vec2(abs(p.x),p.y);
    vec2 shoulder=vec2(0.40,-0.16-age*0.23);
    float d=min(segment(q,vec2(0,0.06),shoulder),segment(q,shoulder,vec2(.90,0.10-age*0.50)));
    hue=vec3(0.25,0.20,0.28);
    opacity=1.0-smoothstep(0.042,0.145,d);
  }
  frag=vec4(hue,clamp(opacity*alpha,0.0,1.0));
}
`;

export const shaders = Object.fromEntries(Object.entries({
  sky: [skyVert,skyFrag], solid: [meshVert,solidFrag], falls: [meshVert,fallFrag],
  cloud: [cloudVert,cloudFrag], particles: [particleVert,particleFrag],
}).map(([name,[vert,frag]]) => [name,[precision+vert,precision+frag]]));

const WORLD_UP = [0,1,0];
const SHADOW_SIZE = 512;
const lightRight = unit(cross(WORLD_UP,KEY_DIRECTION));
const lightUp = unit(cross(KEY_DIRECTION,lightRight));

function bakeShadow(meshes) {
  const size = SHADOW_SIZE, depth = new Float32Array(size*size);
  const toLight = p => [(dot(p,lightRight)*0.05+0.5)*size,(dot(p,lightUp)*0.05+0.5)*size,dot(p,KEY_DIRECTION)*0.05+0.5];
  for (const mesh of [meshes.land,meshes.details,meshes.cottage]) {
    const a = mesh.positions;
    for (let i=0;i<a.length;i+=9) {
      const [p,q,r] = [toLight(a.slice(i,i+3)),toLight(a.slice(i+3,i+6)),toLight(a.slice(i+6,i+9))];
      const [bx,by] = [q[0]-p[0],q[1]-p[1]], [cx,cy] = [r[0]-p[0],r[1]-p[1]], det = bx*cy-cx*by;
      if (Math.abs(det)<1e-5) continue;
      const x0 = Math.max(0,Math.floor(Math.min(p[0],q[0],r[0]))), x1 = Math.min(size-1,Math.floor(Math.max(p[0],q[0],r[0])));
      const y0 = Math.max(0,Math.floor(Math.min(p[1],q[1],r[1]))), y1 = Math.min(size-1,Math.floor(Math.max(p[1],q[1],r[1])));
      for (let y=y0;y<=y1;y++) for (let x=x0;x<=x1;x++) {
        const dx=x+0.5-p[0], dy=y+0.5-p[1];
        const u=(dx*cy-dy*cx)/det, v=(dy*bx-dx*by)/det;
        if (u<0 || v<0 || u+v>1) continue;
        const d=p[2]+u*(q[2]-p[2])+v*(r[2]-p[2]), k=y*size+x;
        if (d>depth[k]) depth[k]=d;
      }
    }
  }
  const rgba = new Uint8Array(depth.length*4);
  for (let i=0;i<depth.length;i++) {
    const d = Math.round(Math.min(1,depth[i])*65535);
    rgba[i*4]=d>>>8;
    rgba[i*4+1]=d&255;
    rgba[i*4+3]=255;
  }
  return rgba;
}

function attributes(mesh) {
  const position = new Float32Array(mesh.positions), color = new Float32Array(mesh.colors.length*3);
  const normal = new Float32Array(position.length);
  for (let i=0;i<mesh.colors.length;i++) {
    const c=mesh.colors[i];
    color.set([(c>>>16)/255,((c>>>8)&255)/255,(c&255)/255],i*3);
  }
  for (let i=0;i<position.length;i+=9) {
    const a=position.subarray(i,i+3), b=position.subarray(i+3,i+6), c=position.subarray(i+6,i+9);
    const n=unit(cross(sub(b,a),sub(c,a)));
    normal.set(n,i); normal.set(n,i+3); normal.set(n,i+6);
  }
  return { position, color, normal, ...(mesh.uv.length?{ uv:new Float32Array(mesh.uv) }:{}) };
}

function particlesFor(island) {
  const rand=randomSeed(7609), position=[], shape=[];
  const point=(at,kind,size,seed=rand(),phase=rand())=>{ position.push(...at); shape.push(seed,phase,kind,size); };
  for (let i=0;i<21;i++) point(island.chimney,0,0.64+rand()*0.71);
  for (let i=0;i<26;i++) point(add(spillEnd,[(rand()-0.5)*1.75,0.23+(rand()-0.5)*1.18,(rand()-0.5)*0.9]),1,0.57+rand()*1.07);
  for (let i=0;i<41;i++) {
    const a=rand()*TAU, r=0.75+rand()*3.5, x=Math.cos(a)*r, z=Math.sin(a)*r*0.8;
    point([x,ground(x,z)+0.34+rand()*1.49,z],2,0.055+rand()*0.11);
  }
  for (const p of island.windows) point(p,3,1.62);
  for (let i=0;i<5;i++) point([-7.8-i*.55,2.31+(i%2)*.16+i*.09,-4.3-i*.39],4,.39+rand()*.16);
  return { position:new Float32Array(position), shape:new Float32Array(shape) };
}

export function createRenderData() {
  const island=buildIsland();
  const meshNames=Object.keys(island.meshes);
  const draws=meshNames.map(name=>({
    key:name, shader:name==='falls'?'falls':'solid', attrs:attributes(island.meshes[name]),
    transparent:name==='falls', double:name==='falls', emissive:name==='glass'?1:name==='ripples'?0.20:0,
  }));
  draws.unshift({ key:'sky', shader:'sky', attrs:{position:new Float32Array([-1,-1,0,3,-1,0,-1,3,0])} });
  draws.push({ key:'particles', shader:'particles', transparent:true, points:true, attrs:particlesFor(island) });
  const plane=new Float32Array([-.5,-.5,0,.5,-.5,0,.5,.5,0,-.5,-.5,0,.5,.5,0,-.5,.5,0]);
  const clouds=cloudBanks.map(([x,y,z,w,h,opacity],i)=>({
    key:`cloud-${i}`, shader:'cloud', transparent:true, attrs:{position:plane}, center:[x,y,z],
    size:[w,h], opacity, seed:3.4+i*1.31, mist:i===13?0.6:0,
  }));
  draws.push(...clouds);
  return { draws, clouds, cottageFocus:island.cottageFocus, shadow:bakeShadow(island.meshes) };
}

export const attributeSizes = { position:3, normal:3, color:3, uv:2, shape:4 };
export const fixedUniforms = {
  uSun:SUN_DIRECTION, uMoon:MOON_DIRECTION, uKey:KEY_DIRECTION,
  uLightRight:lightRight, uLightUp:lightUp, uShadowTexel:1/SHADOW_SIZE,
};
export const shadowSize = SHADOW_SIZE;

export function cameraUniforms({ position, target, aspect, shift, pixelHeight }) {
  const forward=unit(sub(target,position)), right=unit(cross(forward,WORLD_UP));
  const up=cross(right,forward), tan=Math.tan(FOV*Math.PI/360), lens=[tan*aspect,tan];
  return { uForward:forward,uRight:right,uUp:up,uEye:position,uShift:shift,uLens:lens,uFocal:pixelHeight/(tan*2) };
}

export function matrices(cam) {
  const pos = cam.uEye, x = cam.uRight, y = cam.uUp, z = scale(cam.uForward,-1);
  const near=0.12, far=260;
  return {
    viewMatrix:[x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -dot(x,pos),-dot(y,pos),-dot(z,pos),1],
    projectionMatrix:[1/cam.uLens[0],0,0,0, 0,1/cam.uLens[1],0,0,
      -cam.uShift[0],-cam.uShift[1],-(far+near)/(far-near),-1, 0,0,-2*far*near/(far-near),0],
  };
}

export function cloudsFor(clouds, eye, forward, time) {
  return clouds.map(c => {
    const [x,y,z]=c.center;
    const center=[x + Math.sin(time*.078+c.seed)*1.65, y+Math.sin(time*.095+c.seed*1.72)*0.18, z+Math.cos(time*.095+c.seed)*0.76];
    const distance = dot(sub(center,eye),forward);
    return { key:c.key, distance, uniforms:{uCenter:center,uSize:c.size,uSeed:c.seed,uOpacity:c.opacity,uMist:c.mist} };
  }).sort((a,b)=>b.distance-a.distance);
}
