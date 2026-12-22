// Один шейдер на весь макет: солнце с тенью, небо с запечённым затенением, запечённый свет ламп.
export const worldVert = /* glsl */ `
precision highp float;
in vec3 position; in vec3 aN; in vec4 aC; in vec4 aB;
#ifdef INSTANCED
in vec4 iP;
#endif
uniform mat4 modelMatrix, viewMatrix, projectionMatrix, uShadowM; uniform float uScale;
#ifdef MOVING
uniform sampler2D uLight; uniform float uR;
#endif
#ifdef MAPPED
in vec2 uv; out vec2 vUv;
#endif
out vec3 vW; out vec3 vN; out vec3 vC; out vec4 vB; out vec4 vS; flat out int vId;
void main(){
  vec3 p = position * uScale; float id = floor(aC.a * 255. + .5);
#ifdef INSTANCED
  vec4 w = vec4(p * iP.w + iP.xyz, 1.); vec3 n = aN;
#else
  vec4 w = modelMatrix * vec4(p, 1.); vec3 n = mat3(modelMatrix) * aN;
#endif
  vW = w.xyz; vN = normalize(n); vC = pow(aC.rgb, vec3(2.05)); vB = vec4(aB.r, aB.gba * aB.gba * 2.); vId = int(id);
#ifdef MOVING
  vec4 l = textureLod(uLight, w.xz / (2. * uR) + .5, 0.); vB.gba = l.gba * l.gba * 2. * (.75 + .25 * vN.y); vB.r *= mix(l.r, 1., .5);
#endif
#ifdef MAPPED
  vUv = uv;
#endif
  vS = uShadowM * vec4(w.xyz + vN * .05, 1.);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const worldFrag = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2DShadow;
in vec3 vW; in vec3 vN; in vec3 vC; in vec4 vB; in vec4 vS; flat in int vId; out vec4 o;
uniform sampler2DShadow uShadow; uniform float uShadowPx;
uniform vec3 uSun, uSunC, uSky, uGround, uCam, uHaze; uniform float uHazeK, uExp, uT, uNight;
uniform float uL[7]; uniform vec3 uHeadP, uHeadD; uniform float uHead; uniform float uR;
#ifdef TERRAIN
uniform sampler2D uLight;
#endif
#ifdef MAPPED
uniform sampler2D uMap; in vec2 vUv;
#endif
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
float shadow(){
  vec3 p = vS.xyz; if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1. || p.z > 1.) return 1.;
  p.z -= .0012; float a = h2(gl_FragCoord.xy) * 6.283, s = 0.; vec2 r = vec2(cos(a), sin(a)) * uShadowPx;
  s += texture(uShadow, p); s += texture(uShadow, p + vec3(r * 1.5, 0)); s += texture(uShadow, p - vec3(r * 1.5, 0));
  s += texture(uShadow, p + vec3(-r.y, r.x, 0) * 1.9); s += texture(uShadow, p - vec3(-r.y, r.x, 0) * 1.9); return s * .2;
}
vec3 film(vec3 x){ x *= uExp; return clamp((x * (2.35 * x + .06)) / (x * (2.2 * x + .56) + .13), 0., 1.); }
const vec3 LAMP = vec3(1., .56, .2), WIN = vec3(1., .5, .16), TREE = vec3(1., .42, .2);
void main(){
  vec3 n = normalize(vN), v = normalize(uCam - vW), c = vC; vec4 b = vB;
#ifdef TERRAIN
  vec4 l = texture(uLight, vW.xz / (2. * uR) + .5); b = vec4(l.r, l.gba * l.gba * 2.);
#endif
#ifdef MAPPED
  c *= pow(texture(uMap, vUv).rgb, vec3(2.2));
#endif
  float snow = smoothstep(.62, .8, min(c.r, min(c.g, c.b)));
  float ndl = dot(n, uSun), sh = ndl > -.15 ? shadow() : 0.;
  // снег мягче рассеивает свет: край тени теплее и шире
  float dif = mix(max(ndl, 0.), max((ndl + .15) / 1.15, 0.), snow);
  float ao = b.r * mix(b.r, 1., .35 + .3 * snow);
  vec3 amb = mix(uGround, uSky, n.y * .5 + .5) * ao;
  vec3 lit = uSunC * dif * sh + amb;
  lit += LAMP * b.g * uL[1] * 1.9 + WIN * b.b * ((uL[2] + uL[3] + uL[4]) / 3.) * 2.3 + TREE * b.a * uL[5] * 2.2;
  if (uHead > 0.) { vec3 d = vW - uHeadP; float q = length(d); d /= q; float k = smoothstep(.83, .97, dot(d, uHeadD)); lit += LAMP * k * uHead * max(dot(n, -d) * .8 + .2, 0.) * 9. / (1. + q * q * .22); }
  vec3 col = c * lit;
  if (snow > 0.) { // искры на снегу, видны вблизи
    float dist = length(uCam - vW), near = smoothstep(30., 8., dist);
    if (near > 0.) { vec2 g = floor((vW.xz + vW.y * .7) * 46.); float s = step(.986, h2(g + floor(dot(v, vec3(9., 7., 8.)) * 3.))); col += lit * s * near * snow * .8 * step(.93, n.y); }
  }
  if (vId == 7) { // лёд: трещины, иней, отражение неба под скользящим углом
    float f = pow(1. - max(v.y, 0.), 4.), fr = ns(vW.xz * 1.7) * .6 + ns(vW.xz * 5.) * .4;
    float cr = abs(ns(vW.xz * .9 + 40.) - .5), c2 = abs(ns(vW.xz * 1.9 + 9.) - .5); float w = max(fwidth(cr), .003);
    col *= mix(.55, 1.25, smoothstep(.45, .75, fr)); col += lit * .25 * (smoothstep(w * 2.5, 0., cr) + .5 * smoothstep(w * 3., 0., c2)); col = mix(col, uHaze * .9, .12 + .6 * f);
    float sp = pow(max(dot(reflect(-v, n), uSun), 0.), 90.); col += uSunC * sp * sh * 1.2;
  } else if (vId > 0) {
    float k = uL[vId]; vec3 e = c * vec3(1., .86, .62) * (vId == 6 ? 1.7 : vId == 1 ? 3. : 1.9);
    if (vId == 5) { vec3 q = floor(vW * 7.); float ph = h2(q.xz + q.y); k *= .45 + .75 * smoothstep(-.2, .9, sin(uT * (1. + ph) + ph * 40.)); e *= 1.5; }
    else if (vId != 1) k *= .9 + .1 * ns(vec2(uT * 1.6, float(vId) * 9.));
    vec3 off = c * lit * .25 + uHaze * .1 * pow(1. - max(dot(n, v), 0.), 2.);
    col = mix(off, e, clamp(k, 0., 1.5) * mix(.45, 1., uNight));
  }
  col = mix(col, uHaze, uHazeK * smoothstep(-4., 14., vW.y + 6. * ns(vW.xz * .2 + uT * .3)));
  col = pow(film(col), vec3(1. / 2.2)); o = vec4(col + (h2(gl_FragCoord.xy + .5) - .5) / 255., 1.);
}`;

export const depthVert = /* glsl */ `
precision highp float; in vec3 position; uniform mat4 modelMatrix, uShadowM; uniform float uScale;
#ifdef INSTANCED
in vec4 iP;
#endif
void main(){
#ifdef INSTANCED
  vec4 w = vec4(position * uScale * iP.w + iP.xyz, 1.);
#else
  vec4 w = modelMatrix * vec4(position * uScale, 1.);
#endif
  vec4 p = uShadowM * w; gl_Position = vec4(p.xyz * 2. - 1., 1.); }`;
export const depthFrag = `precision mediump float; out vec4 o; void main(){ o = vec4(1.); }`;

export const backVert = /* glsl */ `precision highp float; in vec3 position; out vec2 p; void main(){ p = position.xy; gl_Position = vec4(position.xy, .9999, 1.); }`;
export const backFrag = /* glsl */ `precision highp float; in vec2 p; out vec4 o; uniform vec3 uTop, uBot; uniform float uAsp;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){ float t = smoothstep(-.75, .95, p.y); vec3 c = mix(uBot, uTop, t); float r = length((p - vec2(0., -.12)) * vec2(uAsp, 1.) * vec2(.62, 1.)); c = mix(c * 1.06, c * .86, smoothstep(.2, 1.7, r)); o = vec4(c + (h2(gl_FragCoord.xy) - .5) / 128., 1.); }`;

export const pointVert = /* glsl */ `
precision highp float; in vec3 position; in vec2 aS; uniform mat4 viewMatrix, projectionMatrix; uniform float uPx, uL[7]; out float vK; flat out int vI;
void main(){ vec4 v = viewMatrix * vec4(position, 1.); v.z += .25; int i = int(aS.y); vI = i; vK = uL[i] * (i == 5 ? .55 : 1.); gl_Position = projectionMatrix * v; gl_PointSize = aS.x * uPx * projectionMatrix[1][1] / -v.z; if (vK < .01) gl_Position = vec4(9.); }`;
export const pointFrag = /* glsl */ `
precision highp float; in float vK; flat in int vI; out vec4 o; uniform float uNight;
void main(){ float r = length(gl_PointCoord * 2. - 1.); if (r > 1.) discard; float a = pow(1. - r, 3.) * .55 + pow(1. - r, 9.) * .5; vec3 c = vI == 5 ? vec3(1., .55, .3) : vec3(1., .72, .38); o = vec4(c * a * vK * mix(.2, 1., uNight), 1.); }`;

export const snowVert = /* glsl */ `
precision highp float; in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform float uFall, uDrift, uAmt, uPx, uR; out float vA;
void main(){
  float k = fract(position.y - uFall * (.7 + .6 * fract(position.x * 17.3)));
  float sp = fract(position.z * 31.7), y = mix(-.4, 15., k);
  vec2 q = vec2(position.x, position.z) * 2. - 1.; q.x = fract((q.x + uDrift * (.7 + .6 * sp)) * .5 + .5) * 2. - 1.;
  q *= uR; q += vec2(sin(uFall * 21. + sp * 40.), cos(uFall * 17. + sp * 60.)) * .35;
  float r = length(q); vA = smoothstep(uR, uR - 2.5, r) * smoothstep(0., .1, k) * smoothstep(1., .85, k);
  if (fract(position.x * 91.7 + position.z * 13.1) > uAmt) vA = 0.;
  vec4 v = viewMatrix * vec4(q.x, y, q.y, 1.); gl_Position = vA > 0. ? projectionMatrix * v : vec4(9.);
  gl_PointSize = clamp((.05 + .05 * sp) * uPx * projectionMatrix[1][1] / -v.z, 1.5, 14.);
}`;
export const snowFrag = /* glsl */ `precision highp float; in float vA; out vec4 o; uniform vec3 uFlake; void main(){ float r = length(gl_PointCoord * 2. - 1.); o = vec4(uFlake, vA * smoothstep(1., .2, r) * .9); }`;

export const tableVert = /* glsl */ `precision highp float; in vec3 position; uniform mat4 viewMatrix, projectionMatrix; out vec2 p; void main(){ p = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
export const tableFrag = /* glsl */ `precision highp float; in vec2 p; out vec4 o; uniform vec3 uSun; uniform float uK; void main(){ vec2 s = -uSun.xz * 5.; float a = smoothstep(33., 18., length(p - s)) * .5 + smoothstep(24.5, 20.8, length(p)) * .45; o = vec4(.03, .035, .045, a * uK); }`;
