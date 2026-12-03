// These analytic atmosphere shaders are shared by Three.js and the still renderer.
export const atmosphereUniforms = `
uniform float uNight;
uniform float uTime;
uniform vec3 uSun;
uniform vec3 uMoon;
uniform vec3 uKey;
uniform vec3 uEye;
`;

export const atmosphereGLSL = `
float hash31(vec3 p) {
  p = fract(p * 0.1031 + 0.117);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
                 mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
                 mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) {
  return 0.57 * noise3(p) + 0.28 * noise3(p * 2.07 + vec3(31,7,12))
       + 0.15 * noise3(p * 4.16 - vec3(5,17,3));
}
vec3 skyline(vec3 d) {
  float y = d.y;
  vec3 day = mix(vec3(0.187,0.176,0.292), vec3(0.585,0.334,0.305), smoothstep(-0.57,-0.11,y));
  day = mix(day, vec3(0.180,0.189,0.370), smoothstep(-0.09,0.42,y));
  day = mix(day, vec3(0.055,0.071,0.160), smoothstep(0.18,0.94,y));
  float sun = max(0.0,dot(d,uSun));
  day += vec3(0.35,0.175,0.065) * pow(sun, 11.0);
  day += vec3(0.43,0.245,0.119) * pow(sun, 62.0);
  day += vec3(0.29,0.154,0.061) * pow(sun, 325.0);
  float sd = length(d - uSun);
  day = mix(day, vec3(1.0,0.926,0.704), 1.0-smoothstep(0.028,0.032,sd));

  vec3 night = mix(vec3(0.041,0.052,0.122), vec3(0.126,0.147,0.283), smoothstep(-0.62,-0.12,y));
  night = mix(night,vec3(0.014,0.024,0.082),smoothstep(-0.07,0.45,y));
  float lunar = max(0.0,dot(d,uMoon));
  night += vec3(0.080,0.129,0.236)*pow(lunar,42.0);
  float md = length(d-uMoon);
  float full = 1.0-smoothstep(0.030,0.032,md);
  vec3 moonRight = normalize(cross(vec3(0,1,0),uMoon));
  float cut = smoothstep(0.025,0.028,length(d-normalize(uMoon+moonRight*0.015+vec3(0,0.008,0))));
  night = mix(night,vec3(0.70,0.86,1.0), full*cut);

  vec3 cell = floor(d*127.0);
  vec3 local = fract(d*127.0) - (vec3(hash31(cell),hash31(cell+30.1),hash31(cell-15.2))*0.54+0.23);
  float star = (1.0-smoothstep(0.07,0.153,length(local))) * step(0.964,hash31(cell+8.0));
  star *= smoothstep(-0.14,0.02,y) * smoothstep(0.034,0.080,md);
  float glow = 0.43 + 0.23 * sin(hash31(cell+5.2)*6.283 + uTime*1.3);
  night += star * glow * vec3(0.76,0.87,1.0);
  return clamp(mix(day,night,uNight),0.0,1.0);
}
vec3 cirrus(vec3 d, vec3 background) {
  float h = max(0.024, d.y + 0.16);
  vec3 w = vec3(d.x * 1.1/h, d.z * 4.5/h, d.y*4.0 + uTime*0.011);
  float band = smoothstep(-0.15,-0.04,d.y) * (1.0 - smoothstep(0.063,0.46,d.y));
  float alpha = band * smoothstep(0.48,0.79,fbm3(w + vec3(2.2,3.1,11.0)));
  float light = pow(max(0.0,dot(d,uSun)),8.0);
  vec3 hue = mix(vec3(0.54,0.49,0.61),vec3(0.98,0.69,0.55),light);
  hue = mix(hue,vec3(0.28,0.36,0.54),uNight);
  return mix(background,hue,alpha*mix(0.50,0.26,uNight));
}
vec4 cloudDeck(vec3 d) {
  if (d.y >= -0.011) return vec4(0.0);
  float t = (-10.85-uEye.y)/d.y;
  if (t <= 0.0) return vec4(0.0);
  vec3 p = (uEye + t*d)*vec3(0.15,0.21,0.15) + vec3(uTime*0.030,3.5,-uTime*0.012);
  float coarse = noise3(p*0.51);
  float tex = fbm3(p + vec3(3.4,0.0,2.1)*coarse);
  float lit = smoothstep(0.20,0.77,tex + 0.16*(tex-noise3(p + vec3(-0.33,0.0,-0.25))));
  float intoSun = pow(max(0.0,dot(d,uSun)),5.5);
  vec3 low = mix(vec3(0.418,0.418,0.552),vec3(0.655,0.499,0.556),intoSun);
  vec3 high = mix(vec3(0.727,0.699,0.799),vec3(0.944,0.800,0.748),intoSun);
  vec3 day = mix(low,high,lit);
  vec3 night = mix(vec3(0.079,0.104,0.200),vec3(0.304,0.370,0.540),lit);
  float fade = smoothstep(0.015,0.115,-d.y)*(0.84 + 0.16*smoothstep(0.24,0.68,tex));
  return vec4(mix(day,night,uNight),fade);
}
vec3 skyRGB(vec3 direction) {
  vec3 d = normalize(direction);
  vec3 sky = cirrus(d,skyline(d));
  vec4 deck = cloudDeck(d);
  return mix(sky,deck.rgb,deck.a);
}
`;

export const cloudUniforms = `
uniform vec3 uCenter;
uniform vec2 uSize;
uniform float uSeed;
uniform float uOpacity;
uniform float uMist;
`;

export const cloudGLSL = `
vec4 cloudRGBA(vec2 coord,vec3 world) {
  vec2 p = coord * 2.0 - 1.0;
  vec3 sampleAt = vec3(p.x*3.3,p.y*2.9,uSeed) + vec3(uTime*0.024,0,0);
  float storm = fbm3(sampleAt);
  float field = -2.0;
  for (int i=0;i<6;i++) {
    float k = float(i);
    float s = hash31(vec3(k,uSeed,1.0));
    float b = hash31(vec3(k,uSeed,2.0));
    vec2 center = vec2(-0.72+k*0.277+(s-0.5)*0.16,0.28*cos((-0.72+k*0.277)*2.21)+(b-0.5)*0.40-0.14);
    vec2 radius = vec2(0.24+s*0.19,0.37+b*0.38);
    field = max(field,1.0-length((p-center)/radius));
  }
  float edge = field + (storm-0.51)*0.85;
  float alpha = smoothstep(-0.19,0.27,edge) * (1.0-smoothstep(0.77,1.0,abs(p.x)))*(1.0-smoothstep(0.83,1.0,abs(p.y)));
  float texture = noise3(sampleAt*2.03+vec3(6.1,7.3,14.8));
  float diffuse = smoothstep(-0.70,0.71,p.y+(storm-0.5)*1.68);
  diffuse = clamp(diffuse + (storm-fbm3(sampleAt+vec3(-0.34,0.41,0)))*0.92 + (texture-0.5)*0.12,0.0,1.0);
  vec3 ray = normalize(world-uEye);
  float warm = pow(max(0.0,dot(ray,uSun)),3.6);
  vec3 base = mix(vec3(0.395,0.407,0.555),vec3(0.646,0.491,0.576),warm);
  vec3 bright = mix(vec3(0.807,0.795,0.893),vec3(1.0,0.883,0.800),warm);
  vec3 colorDay = mix(base,bright,diffuse);
  vec3 colorNight = mix(vec3(0.104,0.133,0.257),vec3(0.465,0.539,0.719),diffuse);
  vec3 cloudColor = mix(colorDay,colorNight,uNight);
  cloudColor = mix(cloudColor,mix(vec3(0.822,0.833,0.887),vec3(0.520,0.630,0.815),uNight),uMist*0.58);
  return vec4(cloudColor,alpha*uOpacity);
}
`;

export const waterGLSL = `
vec4 waterRGBA(vec2 uv,vec3 tint) {
  float x = uv.x, y = uv.y, time = uTime;
  float stretch = y/(0.52+0.62*y);
  float stream = noise3(vec3(x*32.0,stretch*3.65-time*1.9,13.0));
  float wisp = noise3(vec3(x*75.0,stretch*7.5-time*3.7,20.0));
  float bands = sin(x * 112.0 + sin(y * 9.5 - time*1.2)*0.9) * 0.5 + 0.5;
  float foam = smoothstep(0.32,0.85,0.57*stream + 0.34*wisp + 0.12*bands);
  float rim = 1.0-smoothstep(0.016,0.115,x*(1.0-x));
  vec3 base = mix(vec3(0.31,0.53,0.63),vec3(0.71,0.85,0.86),clamp(foam+rim*0.42,0.0,1.0));
  base = mix(base,tint,0.30);
  base = mix(base,vec3(0.91,0.95,0.94),1.0-smoothstep(0.0,0.093,y)+smoothstep(0.79,1.0,y)*0.36);
  base = mix(base,mix(vec3(0.15,0.26,0.42),vec3(0.52,0.74,0.85),foam+0.25),uNight);
  float edge = smoothstep(0.0,0.045,x) * (1.0-smoothstep(0.955,1.0,x));
  float dissolve = 1.0-smoothstep(0.82,1.0,y);
  return vec4(base,edge*dissolve*(0.62+foam*0.36));
}
`;

export const shadeGLSL = `
vec3 shadeRGB(vec3 srgb,vec3 normal,float shadow,vec3 vWorld,float emissive) {
  vec3 n = normalize(normal);
  float sky = n.y*0.5+0.5;
  float key = max(0.0,dot(n,uKey));
  float fill = max(0.0,dot(n,normalize(vec3(0.26,0.58,0.76))));
  vec3 dayLight = vec3(0.68,0.69,0.85) + sky*vec3(0.24,0.21,0.12)
               + shadow*key*vec3(0.30,0.20,0.10) + fill*vec3(0.055,0.045,0.087);
  float nightKey = max(0.0,dot(n,normalize(vec3(-0.52,0.62,-0.52))));
  vec3 nightLight = vec3(0.29,0.35,0.53) + sky*vec3(0.10,0.14,0.18) + shadow*nightKey*vec3(0.15,0.20,0.31);
  vec3 color = srgb*mix(dayLight,nightLight,uNight);
  float cabinGlow = exp(-length((vWorld-vec3(-0.17,1.56,0.52))*vec3(1.18,1.69,1.0))*1.27);
  color += cabinGlow*mix(0.17,0.32,uNight)*vec3(1.0,0.56,0.22)*(0.44+fill*0.56);
  float mist = (1.0-smoothstep(-8.5,-3.0,vWorld.y))*0.17;
  color = mix(color,mix(vec3(0.51,0.45,0.58),vec3(0.174,0.229,0.375),uNight),mist);
  return clamp(mix(color,srgb,emissive),0.0,1.0);
}
`;
