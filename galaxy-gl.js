'use strict';

(() => {
  const Atlas = (window.ResearchAtlas = window.ResearchAtlas || {});

  const QUAD_VERTS = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);

  const FULLSCREEN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
out vec2 vUv;
void main() {
  vUv = aQuad * 0.5 + 0.5;
  gl_Position = vec4(aQuad, 0.0, 1.0);
}`;

  // 0A. One-shot 360-degree Volumetric Deep-Space Equirectangular Sky Baker
  // Baked ONCE per scene/preset change into a 1024x512 seamless spherical texture (zero per-frame FBM cost).
  const SKYBOX_BAKE_FS = `#version 300 es
precision highp float;
uniform float uNebula;     // 1.0 = rich nebula dome, 0.0 = clean deep-field dome
uniform float uIsGalaxy;   // 1.0 = Milky Way overview, 0.0 = paper star-system nebula
uniform float uSkySeed;
uniform vec3 uColorA;      // primary accent tint
uniform vec3 uColorB;      // secondary deep-space tint

in vec2 vUv;
out vec4 fragColor;

float hash31(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yxz + 19.19);
  return fract((p.xxy + p.yxx) * p.zyx);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0, 0, 0));
  float n100 = hash31(i + vec3(1, 0, 0));
  float n010 = hash31(i + vec3(0, 1, 0));
  float n110 = hash31(i + vec3(1, 1, 0));
  float n001 = hash31(i + vec3(0, 0, 1));
  float n101 = hash31(i + vec3(1, 0, 1));
  float n011 = hash31(i + vec3(0, 1, 1));
  float n111 = hash31(i + vec3(1, 1, 1));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 4; i++) {
    v += a * noise3(p);
    p = p * 2.04 + vec3(13.7, 7.3, 19.1);
    a *= 0.5;
  }
  return v;
}

float ridged3(vec3 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 3; i++) {
    float n = 1.0 - abs(noise3(p) * 2.0 - 1.0);
    v += a * n * n;
    p = p * 2.18 + vec3(5.3, 17.9, 9.7);
    a *= 0.5;
  }
  return v;
}

vec3 farStarLayer(vec3 dir, float scale, float threshold, float sharpness) {
  vec3 cell = floor(dir * scale);
  vec3 f = fract(dir * scale) - 0.5;
  vec3 rnd = hash33(cell);
  vec3 offset = (rnd - 0.5) * 0.58;
  float d2 = dot(f - offset, f - offset);
  float exist = step(threshold, rnd.x);
  float lum = exist * exp(-d2 * sharpness) * (0.24 + 0.76 * pow(rnd.y, 2.4));
  vec3 warm = vec3(1.00, 0.82, 0.60);
  vec3 mid  = vec3(0.92, 0.96, 1.00);
  vec3 cool = vec3(0.64, 0.84, 1.00);
  vec3 tint = rnd.z < 0.5 ? mix(warm, mid, rnd.z * 2.0) : mix(mid, cool, (rnd.z - 0.5) * 2.0);
  return tint * lum;
}

void main() {
  // Exact 3D unit sphere direction from equirectangular UV (continuous across poles & +-pi seam)
  float lon = (vUv.x - 0.5) * 6.283185307;
  float lat = (vUv.y - 0.5) * 3.141592654;
  float cl = cos(lat);
  vec3 dir = vec3(cl * cos(lon), sin(lat), cl * sin(lon));

  vec3 seedVec = vec3(
    sin(uSkySeed * 6.2831 + 0.7),
    cos(uSkySeed * 9.4247 + 1.9),
    sin(uSkySeed * 12.566 + 3.1)
  );

  // True velvety obsidian deep-space base
  vec3 col = vec3(0.006, 0.011, 0.025) + vec3(0.003, 0.006, 0.014) * (0.5 + 0.5 * dir.y);

  // Diagonal Milky Way plane in overview; unique tilted nebula plane per paper
  vec3 paperAxis = normalize(vec3(0.42 * seedVec.x + 0.18, 0.76, 0.38 * seedVec.z - 0.14));
  vec3 galAxis = normalize(mix(paperAxis, normalize(vec3(-0.54, 0.77, -0.34)), uIsGalaxy));
  float galLat = dot(dir, galAxis);
  float galBand = exp(-galLat * galLat * mix(10.5, 22.0, uIsGalaxy));
  float galWide = exp(-galLat * galLat * mix(3.4, 5.8, uIsGalaxy));

  // Domain-warped 3D volumetric gas & Great Rift dark dust lanes
  vec3 pBase = dir * 2.65 + seedVec * 2.8;
  float warpN = fbm3(pBase * 1.15);
  vec3 pWarped = pBase + vec3(warpN - 0.5) * 1.25;

  float cloud = fbm3(pWarped * 1.55);
  float filaments = ridged3(pWarped * 2.15);
  float dustRaw = fbm3(dir * 4.6 + vec3(warpN * 1.35) + seedVec * 1.9);

  // High-contrast dark absorbing dust rifts along the galactic equator & dense pillars
  float riftMask = smoothstep(0.40, 0.72, dustRaw) * (0.34 + 0.66 * exp(-galLat * galLat * 36.0));
  float dustTrans = mix(1.0, 0.07, riftMask * mix(0.58, 0.94, uNebula));

  // Off-center golden galactic bulge along the diagonal Milky Way spine
  vec3 coreDir = normalize(vec3(-0.26, -0.16, -0.95));
  float coreAlign = max(0.0, dot(dir, coreDir));
  float bulge = pow(coreAlign, 12.0) * uIsGalaxy;
  float coreHalo = pow(coreAlign, 4.2) * uIsGalaxy;

  // Milky Way band: deep cobalt outer star-wings + warm amber dust clouds + delicate H-II knots
  vec3 mwCold = vec3(0.055, 0.115, 0.255);
  vec3 mwWarm = vec3(0.275, 0.185, 0.115);
  vec3 mwCore = vec3(0.420, 0.295, 0.175);
  float h2Mask = pow(clamp(filaments * cloud, 0.0, 1.0), 3.2) * galBand * smoothstep(0.52, 0.84, fbm3(dir * 5.2 + seedVec));
  vec3 h2Col = vec3(0.32, 0.09, 0.21) * h2Mask * 0.48 * uIsGalaxy;

  vec3 milkyWay = (mwCold * galWide * 0.30 + mix(mwCold, mwWarm, smoothstep(0.38, 0.78, cloud)) * galBand * 0.52)
                + mwWarm * coreHalo * 0.16
                + mwCore * bulge * 0.42
                + h2Col;
  milkyWay *= mix(0.18, 1.0, uNebula);

  // Paper-specific jewel-toned filamentary emission & reflection nebula
  float lumA = dot(uColorA, vec3(0.299, 0.587, 0.114));
  vec3 richA = clamp(mix(vec3(lumA), uColorA, 1.44), 0.0, 1.0);
  float lumB = dot(uColorB, vec3(0.299, 0.587, 0.114));
  vec3 richB = clamp(mix(vec3(lumB), uColorB, 1.32), 0.0, 1.0);

  float nebMask = smoothstep(0.38, 0.84, cloud) * (0.28 + 0.72 * galWide);
  float filMask = pow(clamp(filaments, 0.0, 1.0), 3.0) * (0.22 + 0.78 * galBand);
  float rimGlow = pow(clamp(filaments, 0.0, 1.0), 4.0) * smoothstep(0.36, 0.66, dustRaw) * galBand;
  vec3 nebCol = richA * (nebMask * 0.17 + filMask * 0.28 + rimGlow * 0.22)
              + richB * (smoothstep(0.42, 0.86, 1.0 - cloud * 0.72 + filaments * 0.32) * galWide * 0.16);
  nebCol *= mix(0.10, 1.0, uNebula) * mix(1.0, 0.24, uIsGalaxy);

  col += (milkyWay + nebCol) * dustTrans;

  // Fine galactic background star dust baked into the dome
  vec3 dustStars = farStarLayer(dir + seedVec * 0.13, 300.0, 0.89, 260.0) * (0.12 + 0.16 * galBand);
  col += dustStars * mix(0.24, 1.0, dustTrans) * mix(0.85, 1.05, uNebula);

  // Store dustTrans in alpha so real-time pinpoint stars respect dark dust absorption
  fragColor = vec4(min(col, vec3(0.30)), clamp(dustTrans, 0.0, 1.0));
}`;

  // 0B. Ultra-fast Per-Frame 360-degree Sky Dome Sampler (1 texture lookup + 1 cheap pinpoint star layer)
  const SKYBOX_SAMPLE_FS = `#version 300 es
precision highp float;
uniform sampler2D uSkyCurr;
uniform sampler2D uSkyPrev;
uniform float uSkyBlend;   // 1.0 = steady state (only samples uSkyCurr), <1.0 = transition cross-fade
uniform vec2 uRes;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFront;
uniform float uFocal;
uniform float uTime;
uniform float uReduced;
uniform float uNebula;
uniform float uSkySeed;
uniform float uSkyBoost;
uniform vec3 uLensCenter;    // screenPx.x, screenPx.y, diskRadiusPx
uniform float uLensStrength; // 0..1

in vec2 vUv;
out vec4 fragColor;

vec3 hash33(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yxz + 19.19);
  return fract((p.xxy + p.yxx) * p.zyx);
}

vec3 crispStarLayer(vec3 dir, float scale, float threshold) {
  vec3 cell = floor(dir * scale);
  vec3 f = fract(dir * scale) - 0.5;
  vec3 rnd = hash33(cell);
  vec3 offset = (rnd - 0.5) * 0.56;
  float d2 = dot(f - offset, f - offset);
  float exist = step(threshold, rnd.x);
  float lum = exist * exp(-d2 * 380.0) * (0.28 + 0.72 * pow(rnd.y, 2.2));
  vec3 warm = vec3(1.00, 0.84, 0.62);
  vec3 mid  = vec3(0.92, 0.96, 1.00);
  vec3 cool = vec3(0.66, 0.85, 1.00);
  vec3 tint = rnd.z < 0.5 ? mix(warm, mid, rnd.z * 2.0) : mix(mid, cool, (rnd.z - 0.5) * 2.0);
  return tint * lum;
}

void main() {
  float px = vUv.x * uRes.x;
  float py = (1.0 - vUv.y) * uRes.y;
  float lensGlow = 0.0;
  float lensStarBoost = 1.0;

  // Real-time Einstein gravitational lensing around galactic-center black hole (sky dome only)
  if (uLensStrength > 0.001 && uLensCenter.z > 2.0) {
    vec2 delta = vec2(px, py) - uLensCenter.xy;
    float r = length(delta);
    float rDisk = uLensCenter.z;
    float rShadow = rDisk * 0.295;
    float rEinstein = rDisk * 0.56;
    float env = 1.0 - smoothstep(rDisk * 1.15, rDisk * 2.85, r);
    if (env > 0.001) {
      float innerSafe = smoothstep(0.0, rShadow * 0.72, r);
      float rSafe = max(r, rShadow * 0.55);
      float defl = ((rEinstein * rEinstein) / rSafe) * env * innerSafe * uLensStrength;
      vec2 dir2 = r > 0.25 ? delta / r : vec2(1.0, 0.0);
      vec2 lensedPx = vec2(px, py) - dir2 * defl;
      px = lensedPx.x;
      py = lensedPx.y;
      float outsideShadow = smoothstep(rShadow * 0.94, rShadow * 1.14, r);
      float ringBand = exp(-pow((r - rEinstein) / (rDisk * 0.105), 2.0)) * outsideShadow;
      lensGlow = ringBand * 0.042 * uLensStrength;
      lensStarBoost = 1.0 + ringBand * 0.65 * uLensStrength;
    }
  }

  vec3 rayCam = normalize(vec3((px - uRes.x * 0.5) / uFocal, (uRes.y * 0.49 - py) / uFocal, -1.0));
  vec3 dir = normalize(uCamRight * rayCam.x + uCamUp * rayCam.y + uCamFront * rayCam.z);

  vec2 eqUv = vec2(
    atan(dir.z, dir.x) * 0.159154943 + 0.5,
    asin(clamp(dir.y, -1.0, 1.0)) * 0.318309886 + 0.5
  );

  vec4 dome = texture(uSkyCurr, eqUv);
  if (uSkyBlend < 0.999) {
    dome = mix(texture(uSkyPrev, eqUv), dome, uSkyBlend);
  }

  float breathe = uReduced > 0.5 ? 1.0 : (1.0 + 0.028 * sin(uTime * 0.38 + dir.x * 2.2 - dir.z * 1.8));
  vec3 col = dome.rgb * breathe * (1.0 + uSkyBoost * 0.72);

  // Single ultra-cheap native-resolution pinpoint star layer (zero FBM cost)
  vec3 starShift = vec3(uSkySeed * 0.09, -uSkySeed * 0.06, uSkySeed * 0.05);
  vec3 farStars = crispStarLayer(dir + starShift, 152.0, 0.916) * 0.34;
  col += farStars * lensStarBoost * mix(0.24, 1.0, dome.a) * mix(0.92, 1.06, uNebula);
  if (lensGlow > 0.0005) {
    col += vec3(0.76, 0.90, 1.00) * lensGlow * mix(0.85, 1.15, uNebula);
  }

  // Subtle observatory edge vignette
  vec2 centered = vUv - vec2(0.5, 0.51);
  float vig = 1.0 - dot(centered, centered) * 0.45;
  col *= clamp(vig, 0.58, 1.0);

  col = min(col, vec3(0.31));
  fragColor = vec4(col, 1.0);
}`;

  const BRIGHT_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform float uThreshold;
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec4 c = texture(uScene, vUv);
  float lum = max(c.r, max(c.g, c.b));
  float knee = 0.18;
  float soft = clamp((lum - uThreshold + knee) / (2.0 * knee), 0.0, 1.0);
  soft = soft * soft * knee;
  float contrib = max(lum - uThreshold, soft) / max(lum, 0.0001);
  vec3 bloom = c.rgb * contrib;
  fragColor = vec4(bloom, 1.0);
}`;

  const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uStep;
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec3 sum = texture(uTex, vUv).rgb * 0.227027;
  sum += texture(uTex, vUv + uStep * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv - uStep * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv + uStep * 3.230769).rgb * 0.070270;
  sum += texture(uTex, vUv - uStep * 3.230769).rgb * 0.070270;
  fragColor = vec4(sum, 1.0);
}`;

  const COMPOSITE_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloomNear;
uniform sampler2D uBloomWide;
uniform float uBloomStrength;
uniform float uWarpChroma;
uniform float uWarpFlash;
uniform vec2 uWarpCenter;
in vec2 vUv;
out vec4 fragColor;

vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 dir = vUv - uWarpCenter;
  float dist2 = dot(dir, dir);
  float dist = sqrt(dist2);

  vec4 base;
  vec3 bloomNear;
  if (uWarpChroma > 0.001) {
    float ca = uWarpChroma * 0.011 * smoothstep(0.025, 0.44, dist2);
    vec2 uvR = clamp(vUv + dir * ca, vec2(0.001), vec2(0.999));
    vec2 uvB = clamp(vUv - dir * ca, vec2(0.001), vec2(0.999));
    vec4 sR = texture(uScene, uvR);
    vec4 sG = texture(uScene, vUv);
    vec4 sB = texture(uScene, uvB);
    base = vec4(sR.r, sG.g, sB.b, max(sG.a, max(sR.a, sB.a) * 0.85));

    vec2 bUvR = clamp(vUv + dir * (ca * 1.45), vec2(0.001), vec2(0.999));
    vec2 bUvB = clamp(vUv - dir * (ca * 1.45), vec2(0.001), vec2(0.999));
    bloomNear = vec3(
      texture(uBloomNear, bUvR).r,
      texture(uBloomNear, vUv).g,
      texture(uBloomNear, bUvB).b
    );
  } else {
    base = texture(uScene, vUv);
    bloomNear = texture(uBloomNear, vUv).rgb;
  }

  vec3 bloom = (bloomNear * 0.65 + texture(uBloomWide, vUv).rgb * 0.55) * uBloomStrength;

  // Restrained cyan-gold optical climax bloom & subtle anamorphic glint
  vec3 flashCol = vec3(0.0);
  if (uWarpFlash > 0.001) {
    float coreFlash = exp(-dist * 4.8);
    float auraFlash = exp(-dist * 2.25);
    float ringFlash = exp(-pow((dist - 0.14 - uWarpFlash * 0.18) * 14.0, 2.0)) * 0.42;
    float anamorphic = exp(-abs(dir.y) * 26.0) * exp(-abs(dir.x) * 3.4) * 0.48;
    vec3 gold = vec3(1.00, 0.85, 0.54);
    vec3 cyan = vec3(0.42, 0.88, 0.98);
    flashCol = (gold * coreFlash * 0.92 + cyan * auraFlash * 0.46 + mix(cyan, gold, 0.45) * (ringFlash + anamorphic)) * uWarpFlash * 0.56;
  }

  vec3 hdr = base.rgb + bloom + flashCol;
  vec3 col = acesFilm(hdr);
  // Premultiplied alpha: preserve crisp opaque planet cores while letting bloom
  // float translucently over the real ESO/Hubble sky backdrop without dark halos.
  vec3 luminous = bloom + flashCol;
  float bloomLuma = clamp(max(luminous.r, max(luminous.g, luminous.b)) * 0.92, 0.0, 1.0);
  float alpha = clamp(base.a + (1.0 - base.a) * bloomLuma, 0.0, 1.0);
  alpha = max(alpha, max(col.r, max(col.g, col.b)));
  fragColor = vec4(col, alpha);
}`;

  // 1B. Hyperspace Tunnel Light Streaks (active only during transitions)
  const WARP_STREAM_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
layout(location=1) in vec4 aStream; // x: theta, y: radialRing, z: depthSeed, w: toneSeed

uniform vec2 uRes;
uniform float uWarp;
uniform float uWarpPhase;
uniform vec2 uWarpCenter; // screen px
uniform vec2 uWarpLateral;
uniform float uNebula;

out vec2 vUv;
out vec3 vColor;
out float vAlpha;

void main() {
  float z = fract(aStream.z - uWarpPhase);
  float depth = 0.26 + z * 5.0;
  float invD = 1.0 / depth;
  float minDim = min(uRes.x, uRes.y);
  vec2 dir = vec2(cos(aStream.x), sin(aStream.x));
  vec2 drift = uWarpLateral * (1.0 - z) * minDim * 0.16;
  vec2 center = uWarpCenter + dir * (aStream.y * minDim * 0.46 * invD) + drift;

  vec2 toPt = center - uWarpCenter + uWarpLateral * 26.0;
  float lenToPt = length(toPt);
  vec2 axis = lenToPt > 1.0 ? toPt / lenToPt : dir;
  vec2 perp = vec2(-axis.y, axis.x);

  float streakLen = (14.0 + 92.0 * invD) * uWarp * (0.52 + 0.68 * aStream.w);
  float streakThick = (0.85 + 1.55 * invD) * (0.68 + 0.48 * aStream.w);
  vec2 screenPx = center + axis * (aQuad.x * streakLen) + perp * (aQuad.y * streakThick);

  vec2 ndc = vec2((screenPx.x / uRes.x) * 2.0 - 1.0, 1.0 - (screenPx.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.98, 1.0);

  float zFade = smoothstep(0.0, 0.14, z) * smoothstep(1.0, 0.72, z);
  vec3 cyan = vec3(0.56, 0.90, 1.00);
  vec3 white = vec3(0.96, 0.98, 1.00);
  vec3 gold = vec3(1.00, 0.85, 0.56);
  vColor = aStream.w < 0.55 ? mix(cyan, white, aStream.w / 0.55) : mix(white, gold, (aStream.w - 0.55) / 0.45);
  vAlpha = zFade * smoothstep(0.0, 0.20, uWarp) * (0.42 + 0.44 * uWarp) * mix(0.76, 1.0, uNebula);
  vUv = aQuad;
}`;

  const WARP_STREAM_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vColor;
in float vAlpha;
out vec4 fragColor;
void main() {
  float across = abs(vUv.y);
  float core = exp(-across * across * 6.5);
  float halo = exp(-across * across * 2.0) * 0.35;
  float along = smoothstep(-1.0, 0.55, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
  float head = exp(-pow((vUv.x - 0.65) * 4.5, 2.0)) * 0.65;
  float intensity = (core + halo) * (along + head * along) * vAlpha;
  vec3 col = mix(vColor, vec3(1.0), clamp(head * 0.7 + core * 0.3, 0.0, 1.0)) * intensity;
  fragColor = vec4(col, clamp(intensity * 0.8, 0.0, 1.0));
}`;

  // 1. Volumetric 3D Starfield + Warp Streaks (Instanced Quads)
  const STARFIELD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
layout(location=1) in vec3 aPos;
layout(location=2) in vec4 aMeta; // x: size, y: temp, z: phase, w: dustFlag

uniform vec2 uRes;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFront;
uniform vec4 uEye;       // (x, y, z, d)
uniform float uFocal;
uniform float uVSpread;
uniform float uTime;
uniform float uWarp;
uniform float uNebula;
uniform float uReduced;
uniform vec3 uStarFlow;
uniform vec3 uLensCenter;    // screenPx.x, screenPx.y, diskRadiusPx
uniform float uLensStrength; // 0..1

out vec2 vUv;
out vec3 vColor;
out float vAlpha;
out float vDust;
out float vStretch;

vec3 starTempColor(float t) {
  vec3 warm = vec3(1.00, 0.80, 0.58);
  vec3 mid  = vec3(0.93, 0.96, 1.00);
  vec3 cool = vec3(0.62, 0.82, 1.00);
  return t < 0.5 ? mix(warm, mid, t * 2.0) : mix(mid, cool, (t - 0.5) * 2.0);
}

void main() {
  // Subtle infinite-feeling 3D star volume anchored with deep parallax & optional co-moving galactic stream
  vec3 basePos = dot(uStarFlow, uStarFlow) > 1e-6
    ? mod(aPos - uStarFlow + 9.0, 18.0) - 9.0
    : aPos;
  vec3 rel = basePos - uEye.xyz * 0.22;
  vec3 v = vec3(rel.x, rel.y * uVSpread, rel.z);
  float side = dot(uCamRight, v);
  float up = dot(uCamUp, v);
  float front = dot(uCamFront, v);
  float d = uEye.w * 0.35 + 4.8 - front;

  if (d <= 0.25) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float invD = 1.0 / d;
  vec2 center = vec2(uRes.x * 0.5 + side * uFocal * invD, uRes.y * 0.49 - up * uFocal * invD);

  float dust = aMeta.w;
  float depthFade = smoothstep(11.5, 2.4, d) * smoothstep(0.25, 1.2, d);
  float twinkle = uReduced > 0.5 ? 1.0 : (0.82 + 0.18 * sin(uTime * (1.2 + aMeta.y * 1.4) + aMeta.z));

  float pxSize;
  if (dust > 0.5) {
    pxSize = aMeta.x * (uFocal * 0.011) * invD;
    vAlpha = depthFade * (0.045 + 0.055 * uNebula) * (1.0 - uWarp * 0.45);
    vColor = mix(vec3(0.24, 0.46, 0.72), vec3(0.56, 0.38, 0.68), aMeta.y);
  } else {
    pxSize = clamp(aMeta.x * (1.6 + 6.5 * invD), 1.4, 9.5);
    vAlpha = depthFade * twinkle * (0.28 + 0.62 * smoothstep(9.0, 1.8, d)) * mix(0.62, 1.0, uNebula);
    vColor = starTempColor(aMeta.y);
  }

  // Real-time Einstein gravitational lensing around the galactic-center black hole (background stars only)
  float lensStretch = 0.0;
  vec2 lensRad = vec2(1.0, 0.0);
  vec2 lensTang = vec2(0.0, 1.0);
  if (uLensStrength > 0.001 && uLensCenter.z > 2.0 && dust < 0.5 && uWarp < 0.35) {
    vec2 beta = center - uLensCenter.xy;
    float b = length(beta);
    float rDisk = uLensCenter.z;
    float env = 1.0 - smoothstep(rDisk * 1.05, rDisk * 2.95, b);
    float depthWeight = smoothstep(0.55, 1.9, d);
    float effStrength = uLensStrength * env * depthWeight * (1.0 - smoothstep(0.02, 0.30, uWarp));
    if (effStrength > 0.001) {
      float rE = rDisk * 0.56;
      float thetaPlus = 0.5 * (b + sqrt(b * b + 4.0 * rE * rE));
      float displacedR = mix(b, thetaPlus, effStrength);
      vec2 uDir = b > 0.25 ? beta / b : vec2(cos(aMeta.z), sin(aMeta.z));
      center = uLensCenter.xy + uDir * displacedR;
      float uNorm = b / max(rE, 1.0);
      float uSoft = sqrt(uNorm * uNorm + 0.44 * 0.44);
      float magRaw = 0.5 * ((uSoft * uSoft + 2.0) / (uSoft * sqrt(uSoft * uSoft + 4.0)) + 1.0);
      float magBoost = clamp((magRaw - 1.0) * effStrength, 0.0, 0.85);
      vAlpha = min(1.35, vAlpha * (1.0 + magBoost * 0.72));
      vColor = mix(vColor, vec3(0.94, 0.98, 1.00), magBoost * 0.35);
      float shear = clamp((thetaPlus / max(b, rE * 0.38) - 1.0) * 0.65, 0.0, 1.45) * effStrength;
      lensStretch = pxSize * shear;
      lensRad = uDir;
      lensTang = vec2(-uDir.y, uDir.x);
    }
  }

  // Warp streak along radial vector from viewport center
  vec2 fromCenter = center - vec2(uRes.x * 0.5, uRes.y * 0.49);
  float radLen = length(fromCenter);
  vec2 radial = radLen > 1.0 ? fromCenter / radLen : vec2(1.0, 0.0);
  vec2 perp = vec2(-radial.y, radial.x);

  float stretch = (dust > 0.5 || uReduced > 0.5) ? 0.0 : uWarp * clamp(radLen / (min(uRes.x, uRes.y) * 0.36), 0.15, 2.4) * (18.0 + 26.0 * invD);
  vec2 offsetPx;
  if (stretch > 0.05) {
    offsetPx = radial * (aQuad.x * (pxSize + stretch)) + perp * (aQuad.y * pxSize);
    vStretch = clamp(stretch / max(pxSize, 1.0), 0.0, 8.0);
  } else if (lensStretch > 0.05) {
    offsetPx = lensTang * (aQuad.x * (pxSize + lensStretch)) + lensRad * (aQuad.y * pxSize * 0.88);
    vStretch = clamp(lensStretch / max(pxSize, 1.0), 0.0, 3.0);
  } else {
    offsetPx = aQuad * pxSize;
    vStretch = 0.0;
  }
  vec2 screenPx = center + offsetPx;

  vec2 ndc = vec2((screenPx.x / uRes.x) * 2.0 - 1.0, 1.0 - (screenPx.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.99, 1.0);
  vUv = aQuad;
  vDust = dust;
}`;

  const STARFIELD_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vColor;
in float vAlpha;
in float vDust;
in float vStretch;
out vec4 fragColor;
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  if (vDust > 0.5) {
    float g = exp(-r2 * 3.4) * (1.0 - r2);
    vec3 col = vColor * (g * vAlpha);
    fragColor = vec4(col, g * vAlpha * 0.35);
    return;
  }
  float r = sqrt(r2);
  float core = exp(-r2 * mix(9.5, 4.2, clamp(vStretch * 0.25, 0.0, 1.0)));
  float halo = exp(-r2 * 2.8) * 0.34;
  float crossSpike = 0.0;
  if (vStretch < 0.2) {
    float sx = exp(-abs(vUv.y) * 14.0) * exp(-abs(vUv.x) * 3.6);
    float sy = exp(-abs(vUv.x) * 14.0) * exp(-abs(vUv.y) * 3.6);
    crossSpike = (sx + sy) * 0.22 * (1.0 - r);
  }
  float intensity = (core * 1.25 + halo + crossSpike) * vAlpha * (1.0 + vStretch * 0.14);
  vec3 col = mix(vColor, vec3(1.0), core * 0.55) * intensity;
  fragColor = vec4(col, clamp(intensity * 0.75, 0.0, 1.0));
}`;

  // 2B. Supermassive Galactic-Center Kerr Black Hole (Gargantua / Sgr A* style)
  const BLACKHOLE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
uniform vec2 uRes;
uniform vec3 uCenter; // screenPx.x, screenPx.y, diskRadiusPx
out vec2 vUv;
void main() {
  float extent = uCenter.z * 1.48;
  vec2 px = uCenter.xy + aQuad * extent;
  vec2 ndc = vec2((px.x / uRes.x) * 2.0 - 1.0, 1.0 - (px.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = aQuad * 1.48;
}`;

  const BLACKHOLE_FS = `#version 300 es
precision highp float;
uniform float uTime;
uniform float uReduced;
uniform float uAlpha;
uniform float uIntensity;
uniform float uHover;
uniform float uSinElev;
uniform float uTiltSign;
uniform vec2 uDiskRight;
uniform vec2 uDiskUp;
in vec2 vUv;
out vec4 fragColor;

float bhHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float bhNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(bhHash(i), bhHash(i + vec2(1.0, 0.0)), f.x),
    mix(bhHash(i + vec2(0.0, 1.0)), bhHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float bhPlasma(float r, float ang, float t) {
  float swirl = ang + 4.4 / (r + 0.24) - t * (0.62 / (r + 0.34));
  vec2 p1 = vec2(cos(swirl) * r * 3.6, sin(swirl) * r * 3.6);
  vec2 p2 = vec2(cos(swirl * 1.7 + 1.4) * r * 7.2, sin(swirl * 1.7 + 1.4) * r * 7.2);
  float n1 = bhNoise(p1 + vec2(r * 2.4, -t * 0.14));
  float n2 = bhNoise(p2 + vec2(-r * 3.1, t * 0.22));
  float rings = 0.62 + 0.38 * sin(r * 24.0 - t * 1.1 + n1 * 3.8);
  return clamp(0.38 + 0.62 * (n1 * 0.65 + n2 * 0.35) * rings, 0.0, 1.35);
}

void main() {
  float r = length(vUv);
  if (r > 1.46 || uAlpha <= 0.002) discard;

  float t = uReduced > 0.5 ? 0.0 : uTime;
  // Project quad coords into the 3D-oriented galactic disk plane frame
  float px = dot(vUv, uDiskRight);
  float py = dot(vUv, uDiskUp);

  float rShadow = 0.295;
  float shadow = 1.0 - smoothstep(rShadow - 0.016, rShadow + 0.020, r);
  float outsideShadow = 1.0 - shadow;

  // Relativistic Doppler beaming: approaching side (-px) burns hotter white-gold; receding side shifts amber-rust
  float dopplerCoord = clamp(-px / max(r, 0.24), -1.0, 1.0);
  float doppler = mix(0.62, 1.46, dopplerCoord * 0.5 + 0.5);
  float hoverPulse = uHover * (uReduced > 0.5 ? 0.26 : 0.24 + 0.08 * sin(t * 3.8));
  float hoverBoost = 1.0 + hoverPulse;

  // 1. Primary 3D-tilted relativistic accretion disk
  float ey = max(0.16, uSinElev);
  vec2 dPos = vec2(px, py / ey);
  float dr = length(dPos);
  float dAng = atan(dPos.y, dPos.x);
  float dInner = smoothstep(0.30, 0.42, dr);
  float dOuter = exp(-pow(max(0.0, dr - 0.42) * 2.35, 1.32)) * smoothstep(1.22, 0.82, dr);
  float dFilament = bhPlasma(dr, dAng, t);
  float dBright = dInner * dOuter * dFilament * doppler;

  // Split front half (crosses in front of the black shadow) vs back half (occluded by event horizon)
  float frontHalf = smoothstep(-0.04, 0.09, py * uTiltSign);
  float backHalf = 1.0 - frontHalf;
  float diskBack = dBright * backHalf * outsideShadow;
  float diskFront = dBright * frontHalf * (0.85 + 0.15 * smoothstep(0.02, 0.16, abs(py)));

  // 2. Gravitationally lensed upper & lower halo arches (bent light from far side of disk)
  float lensFactor = pow(clamp(1.0 - uSinElev, 0.0, 1.0), 1.28);
  float lAng = atan(py, px);
  float lFil = bhPlasma(r * 1.12, lAng * 1.15, t * 0.85);
  float upperMask = smoothstep(-0.08, 0.24, -py * uTiltSign);
  float lowerMask = smoothstep(-0.06, 0.28, py * uTiltSign);
  float archBand = smoothstep(0.285, 0.335, r) * exp(-pow(max(0.0, r - 0.34) * 4.4, 1.25));
  float subArchBand = smoothstep(0.285, 0.325, r) * exp(-pow(max(0.0, r - 0.33) * 6.4, 1.35));
  float lensedGlow = lensFactor * outsideShadow * lFil * doppler * (archBand * upperMask * 0.92 + subArchBand * lowerMask * 0.46);

  // 3. Razor-thin golden-white photon ring & subtle outer gravitational sheen
  float photonRing = exp(-pow((r - 0.310) / 0.020, 2.0)) * (0.78 + 0.34 * (dopplerCoord * 0.5 + 0.5));
  float innerRim = exp(-pow((r - 0.335) / 0.055, 2.0)) * 0.32 * outsideShadow;
  float outerHalo = exp(-r * r * 2.65) * 0.14 * outsideShadow;
  float einsteinHover = uHover * exp(-pow((r - 0.44) / 0.045, 2.0)) * 0.24 * outsideShadow;

  // Temperature-mapped color palette (deep amber -> incandescent gold -> blue-white core)
  vec3 deepAmber = vec3(0.86, 0.36, 0.10);
  vec3 warmGold  = vec3(1.00, 0.76, 0.38);
  vec3 hotWhite  = vec3(1.00, 0.96, 0.88);
  vec3 hoverCyan = vec3(0.68, 0.92, 1.00);

  float totalDisk = (diskBack + diskFront + lensedGlow) * uIntensity * hoverBoost;
  vec3 diskCol = mix(deepAmber, warmGold, smoothstep(0.18, 0.72, totalDisk * 0.75 + (dopplerCoord * 0.5 + 0.5) * 0.35));
  diskCol = mix(diskCol, hotWhite, smoothstep(0.75, 1.45, totalDisk));

  vec3 col = diskCol * totalDisk * 1.12;
  col += mix(warmGold, hotWhite, 0.65) * (photonRing * (0.95 + 0.35 * uHover) + innerRim) * (0.72 + 0.28 * uIntensity);
  col += vec3(0.95, 0.64, 0.32) * outerHalo * uIntensity;
  col += hoverCyan * einsteinHover;

  // Premultiplied alpha: obsidian shadow occludes background stars (alpha=1), while front plasma shines cleanly over it
  float diskOcc = clamp((diskBack + diskFront) * 0.42, 0.0, 0.55);
  float occ = clamp(max(shadow, diskOcc + photonRing * 0.45), 0.0, 1.0);
  float edgeFade = 1.0 - smoothstep(1.22, 1.46, r);
  fragColor = vec4(col * edgeFade * uAlpha, occ * edgeFade * uAlpha);
}`;

  // 2. Living Solar Corona Star Shader (Instanced Quads)
  const SOLAR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
layout(location=1) in vec3 aCenter;  // screenPx.x, screenPx.y, radiusPx
layout(location=2) in vec4 aColor;   // rgb (0..1), alpha
layout(location=3) in vec4 aFlags;   // x: isLead, y: seed, z: hot, w: pulse

uniform vec2 uRes;
uniform float uCoronaScale;
out vec2 vUv;
out vec4 vColor;
out vec4 vFlags;

void main() {
  float extent = aCenter.z * 5.6 * uCoronaScale;
  vec2 px = aCenter.xy + aQuad * extent;
  vec2 ndc = vec2((px.x / uRes.x) * 2.0 - 1.0, 1.0 - (px.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = aQuad;
  vColor = aColor;
  vFlags = aFlags;
}`;

  const SOLAR_FS = `#version 300 es
precision highp float;
uniform float uTime;
uniform float uReduced;
in vec2 vUv;
in vec4 vColor;
in vec4 vFlags;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = rot * p * 2.05;
    a *= 0.5;
  }
  return v;
}

void main() {
  float r = length(vUv);
  if (r > 1.0) discard;

  float t = uReduced > 0.5 ? 0.0 : uTime;
  float seed = vFlags.y * 19.7;
  float isLead = vFlags.x;
  float hot = vFlags.z;
  float pulse = vFlags.w;

  // Normalized photosphere radius inside quad (extent = 5.6 * r_core)
  float coreR = 0.185;
  float angle = atan(vUv.y, vUv.x);

  // Flowing plasma surface inside photosphere
  float plasma = 0.0;
  float sphereMask = smoothstep(coreR + 0.035, coreR - 0.02, r);
  if (sphereMask > 0.001) {
    vec2 sp = vUv / max(coreR, 0.001);
    float z = sqrt(max(0.0, 1.0 - min(1.0, dot(sp, sp))));
    vec2 flow = sp * 2.6 + vec2(t * 0.24 + seed, -t * 0.16);
    float turb = fbm(flow + fbm(flow * 1.4 - t * 0.18));
    float limb = pow(1.0 - z, 1.4);
    plasma = (0.75 + 0.55 * turb + 0.45 * limb) * sphereMask;
  }

  // Dynamic corona wisps radiating outward
  vec2 coronaCoord = vec2(cos(angle) * 2.2 + seed, sin(angle) * 2.2 + seed);
  float rays = fbm(coronaCoord * 1.8 + vec2(r * 3.8 - t * 0.42, t * 0.12));
  float innerGlow = exp(-r * 6.2) * (1.05 + 0.35 * rays);
  float outerHalo = exp(-r * 2.75) * (0.28 + 0.20 * rays) * (1.0 - r);

  // Subtle cinematic diffraction spikes (crisp anamorphic flare)
  float hSpike = exp(-abs(vUv.y) * 42.0) * exp(-abs(vUv.x) * (2.6 - 0.55 * hot)) * (1.0 - r);
  float vSpike = exp(-abs(vUv.x) * 46.0) * exp(-abs(vUv.y) * 4.0) * (1.0 - r);
  float diag1 = exp(-abs(vUv.x - vUv.y) * 44.0) * exp(-r * 6.8) * 0.34;
  float diag2 = exp(-abs(vUv.x + vUv.y) * 44.0) * exp(-r * 6.8) * 0.34;
  float spikes = (hSpike * 0.85 + vSpike * 0.56 + diag1 + diag2) * (0.72 + 0.45 * isLead + 0.35 * hot);

  // Delicate lead-star resonance ring
  float ring = 0.0;
  if (isLead > 0.5) {
    float ringR = 0.41 + 0.03 * sin(t * 1.3 + pulse);
    ring = exp(-pow((r - ringR) * 34.0, 2.0)) * (0.30 + 0.18 * hot);
  }

  vec3 tint = isLead > 0.5 ? mix(vec3(1.0, 0.78, 0.42), vColor.rgb, 0.22) : mix(vColor.rgb, vColor.rgb * 1.15, 0.5);
  vec3 hotCore = vec3(1.0, 0.98, 0.93);

  vec3 col = vec3(0.0);
  col += mix(tint, hotCore, clamp(plasma * 0.64, 0.0, 1.0)) * plasma * 1.38;
  col += mix(tint, hotCore, 0.28) * innerGlow * (1.02 + 0.32 * hot);
  col += tint * outerHalo * (1.05 + 0.32 * hot);
  col += mix(tint, hotCore, 0.56) * spikes * 1.25;
  col += vec3(1.0, 0.86, 0.58) * ring;

  col *= vColor.a;
  float outA = clamp((sphereMask * 0.96 + innerGlow * 0.72 + outerHalo * 0.45 + spikes * 0.45 + ring * 0.45) * vColor.a, 0.0, 1.0);
  fragColor = vec4(col, outA);
}`;

  // 2C. Single-Paper Solar Wind Ion Stream (Instanced Quads, radially streaming & heliospherically swept)
  const SOLAR_WIND_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
layout(location=1) in vec3 aDir;   // unit emission direction
layout(location=2) in vec4 aSeed;  // x: phase, y: speed, z: size, w: tint

uniform vec2 uRes;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFront;
uniform vec4 uEye;
uniform float uFocal;
uniform float uVSpread;
uniform vec3 uCenter;
uniform vec3 uHelixDir;
uniform float uHelixSweep;
uniform float uMaxRadius;
uniform float uTime;
uniform float uReduced;
uniform float uAlpha;

out vec2 vUv;
out vec3 vColor;
out float vAlpha;

vec3 windWorldPos(vec3 dir, float u, float maxR, float sweep) {
  float r = 0.032 + pow(u, 0.90) * maxR;
  float twist = (1.0 - min(1.0, sweep * 2.5)) * u * 0.24;
  float ct = cos(twist);
  float st = sin(twist);
  vec3 dRot = vec3(dir.x * ct - dir.z * st, dir.y, dir.x * st + dir.z * ct);
  return uCenter + dRot * r - uHelixDir * (sweep * pow(u, 1.55));
}

bool projectPt(vec3 wp, out vec2 sp, out float depth) {
  vec3 rel = wp - uEye.xyz;
  vec3 v = vec3(rel.x, rel.y * uVSpread, rel.z);
  float side = dot(uCamRight, v);
  float up = dot(uCamUp, v);
  float front = dot(uCamFront, v);
  depth = uEye.w - front;
  if (depth <= 0.14) return false;
  float s = uFocal / depth;
  sp = vec2(uRes.x * 0.5 + side * s, uRes.y * 0.49 - up * s);
  return true;
}

void main() {
  if (uAlpha <= 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float t = uReduced > 0.5 ? 0.35 : uTime;
  float u = fract(aSeed.x + t * aSeed.y * 0.22);
  float uTail = max(0.002, u - 0.052);

  vec3 pHead = windWorldPos(aDir, u, uMaxRadius, uHelixSweep);
  vec3 pTail = windWorldPos(aDir, uTail, uMaxRadius, uHelixSweep);
  vec2 sHead;
  vec2 sTail;
  float dHead;
  float dTail;
  if (!projectPt(pHead, sHead, dHead) || !projectPt(pTail, sTail, dTail)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec2 seg = sHead - sTail;
  float segLen = length(seg);
  vec2 axis = segLen > 0.2 ? seg / segLen : vec2(1.0, 0.0);
  vec2 perp = vec2(-axis.y, axis.x);

  float depthScale = clamp(1.35 / max(dHead, 0.35), 0.55, 1.65);
  float halfLen = clamp(segLen * 0.68, 2.2, 16.5) * (0.68 + 0.52 * aSeed.z);
  float halfThick = clamp((0.80 + 0.65 * aSeed.z) * depthScale, 0.78, 2.15);
  vec2 center = (sHead + sTail) * 0.5;
  vec2 screenPx = center + axis * (aQuad.x * halfLen) + perp * (aQuad.y * halfThick);

  vec2 ndc = vec2((screenPx.x / uRes.x) * 2.0 - 1.0, 1.0 - (screenPx.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = aQuad;

  float env = smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.52, u);
  vec3 goldIon = vec3(1.00, 0.88, 0.62);
  vec3 cyanIon = vec3(0.54, 0.90, 1.00);
  vec3 softWhite = vec3(0.86, 0.96, 1.00);
  vColor = mix(goldIon, mix(cyanIon, softWhite, aSeed.w * 0.35), smoothstep(0.08, 0.48, u));
  vAlpha = env * uAlpha * (0.28 + 0.24 * aSeed.w);
}`;

  const SOLAR_WIND_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vColor;
in float vAlpha;
out vec4 fragColor;
void main() {
  float across = abs(vUv.y);
  float core = exp(-across * across * 7.5);
  float halo = exp(-across * across * 2.2) * 0.34;
  float along = smoothstep(-1.0, 0.55, vUv.x) * smoothstep(1.0, 0.62, vUv.x);
  float head = exp(-pow((vUv.x - 0.55) * 3.8, 2.0)) * 0.55;
  float intensity = (core + halo) * (along + head * along) * vAlpha;
  vec3 col = mix(vColor, vec3(1.0, 0.99, 0.96), clamp(head * 0.45 + core * 0.25, 0.0, 1.0)) * intensity;
  fragColor = vec4(col, clamp(intensity * 0.72, 0.0, 1.0));
}`;

  // 3. Real-time Lit Atmospheric 3D Planet Shader + Windward Magnetosphere Bow Shock (Instanced Quads)
  const PLANET_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
layout(location=1) in vec3 aScreen;  // screenPx.x, screenPx.y, radiusPx
layout(location=2) in vec3 aCamPos;  // planet pos in camera space (side, up, -d)
layout(location=3) in vec4 aColor;   // rgb, alpha
layout(location=4) in vec4 aFlags;   // x: selected, y: hover, z: seed, w: reveal
layout(location=5) in float aBow;    // magnetosphere bow shock strength (0..1.5)

uniform vec2 uRes;
out vec2 vUv;
out vec3 vCamPos;
out vec4 vColor;
out vec4 vFlags;
out float vBow;

void main() {
  float extent = aScreen.z * 4.0;
  vec2 px = aScreen.xy + aQuad * extent;
  vec2 ndc = vec2((px.x / uRes.x) * 2.0 - 1.0, 1.0 - (px.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = aQuad;
  vCamPos = aCamPos;
  vColor = aColor;
  vFlags = aFlags;
  vBow = aBow;
}`;

  const PLANET_FS = `#version 300 es
precision highp float;
uniform vec3 uLightCamPos; // central star light pos in camera space
uniform vec3 uWindBiasCam; // helical cruise windward bias in camera space
uniform float uTime;
uniform float uReduced;
in vec2 vUv;
in vec3 vCamPos;
in vec4 vColor;
in vec4 vFlags;
in float vBow;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = p * 2.1 + vec2(3.1, 1.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  float r = length(vUv);
  if (r > 1.0) discard;

  float selected = vFlags.x;
  float hover = vFlags.y;
  float seed = vFlags.z;
  float alpha = vColor.a * vFlags.w;
  float t = uReduced > 0.5 ? 0.0 : uTime;

  // Planet solid radius inside quad (extent = 4.0 * radiusPx, preserving exact visual scale)
  float bodyR = 0.258;
  vec3 lightVec = uLightCamPos - vCamPos;
  float lightDist = length(lightVec);
  vec3 L = lightDist > 0.001 ? lightVec / lightDist : normalize(vec3(0.5, 0.4, 0.75));
  vec3 V = vec3(0.0, 0.0, 1.0);

  vec3 baseHue = vColor.rgb;
  vec3 atmoColor = mix(baseHue, vec3(0.75, 0.94, 1.0), 0.48);

  vec3 col = vec3(0.0);
  float outA = 0.0;

  // Analytic 3D sphere shading
  float bodyMask = smoothstep(bodyR + 0.022, bodyR - 0.016, r);
  if (bodyMask > 0.001) {
    vec2 sp = vUv / bodyR;
    // Flip Y so +Y is camera up to match uLightCamPos
    vec2 nxy = vec2(sp.x, -sp.y);
    float nz = sqrt(max(0.0, 1.0 - min(1.0, dot(nxy, nxy))));
    vec3 N = vec3(nxy, nz);

    // Subtle banded cloud / terrain texture rotating slowly
    float lon = atan(N.x, N.z) + t * 0.14 + seed * 6.283;
    float lat = asin(clamp(N.y, -1.0, 1.0));
    float band = fbm(vec2(lon * 1.5, lat * 4.6 + seed * 5.0));
    vec3 albedo = mix(baseHue * 0.56, mix(baseHue, vec3(0.96, 0.98, 1.0), 0.42), band);

    float ndl = dot(N, L);
    float diff = smoothstep(-0.16, 0.85, ndl);
    float twilight = exp(-pow((ndl + 0.03) * 4.8, 2.0)) * 0.36;
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 20.0) * 0.48 * smoothstep(0.0, 0.3, ndl);
    float fresnel = pow(1.0 - nz, 2.5);
    float rimLight = fresnel * (0.44 + 0.96 * smoothstep(-0.45, 0.65, ndl));

    vec3 starLightColor = vec3(1.0, 0.94, 0.82);
    vec3 nightAmbient = mix(vec3(0.05, 0.09, 0.17), baseHue * 0.16, 0.5);
    vec3 surface = albedo * (nightAmbient + starLightColor * diff * 1.15)
                 + vec3(1.0, 0.78, 0.56) * twilight * baseHue
                 + starLightColor * spec
                 + atmoColor * rimLight * (1.1 + 0.4 * max(selected, hover));

    col += surface * bodyMask;
    outA = max(outA, bodyMask);
  }

  // Outer atmospheric scattering halo
  float haloDist = max(0.0, r - bodyR * 0.86);
  float atmoHalo = exp(-haloDist * 8.9) * (0.42 + 0.25 * max(selected, hover)) * (1.0 - r);
  col += atmoColor * atmoHalo;
  outA = max(outA, atmoHalo * 0.7);

  // Windward pale-cyan magnetosphere bow shock (attenuates with distance, illuminates on focus)
  if (vBow > 0.008) {
    vec3 windRaw = L + uWindBiasCam;
    float wLen = length(windRaw);
    vec3 W = wLen > 0.001 ? windRaw / wLen : L;
    vec2 wScreen = vec2(W.x, -W.y);
    float wProj = length(wScreen);
    float sideMix = smoothstep(0.16, 0.54, wProj);
    float standoff = bodyR * (1.56 + 0.14 * max(selected, hover));
    float bowSignal = 0.0;
    if (sideMix > 0.001) {
      vec2 wDir = wProj > 0.001 ? wScreen / wProj : vec2(1.0, 0.0);
      vec2 wPerp = vec2(-wDir.y, wDir.x);
      float ax = dot(vUv, wDir);
      float ay = dot(vUv, wPerp);
      float curv = 1.28 / max(standoff, 0.1);
      float shockX = standoff - curv * ay * ay;
      float gradNorm = sqrt(1.0 + 4.0 * curv * curv * ay * ay);
      float dShock = abs(ax - shockX) / gradNorm;
      float wingFade = smoothstep(-bodyR * 1.45, standoff * 0.55, ax) * exp(-ay * ay * 3.8) * smoothstep(1.0, 0.78, r);
      float shockFront = exp(-pow(dShock / 0.023, 2.0)) * wingFade;
      float behind = shockX - ax;
      float sheath = smoothstep(0.0, 0.035, behind) * exp(-max(0.0, behind) * 14.5) * smoothstep(bodyR * 0.98, bodyR * 1.18, r) * wingFade * 0.44;
      float shimmer = uReduced > 0.5 ? 1.0 : (0.88 + 0.12 * sin(abs(ay) * 28.0 - t * 3.6 + seed * 14.0));
      bowSignal += (shockFront + sheath) * shimmer * sideMix;
    }
    if (sideMix < 0.999) {
      float ringShock = exp(-pow((r - standoff * 0.92) / 0.034, 2.0)) * (0.48 + 0.24 * max(0.0, W.z));
      bowSignal += ringShock * (1.0 - sideMix);
    }
    float occMask = W.z < -0.15 ? (1.0 - bodyMask * 0.85) : (1.0 - bodyMask * 0.35);
    bowSignal *= occMask * vBow;
    vec3 bowCol = mix(vec3(0.46, 0.88, 0.98), vec3(0.84, 0.98, 1.00), clamp(bowSignal * 0.65 + max(selected, hover) * 0.3, 0.0, 1.0));
    col += bowCol * bowSignal * 0.92;
    outA = max(outA, clamp(bowSignal * 0.72, 0.0, 1.0));
  }

  // Precision orbital lock reticle when selected or hovered
  if (selected > 0.01 || hover > 0.01) {
    float ringR = mix(0.49, 0.56, selected) + 0.013 * sin(t * 2.4);
    float ring = exp(-pow((r - ringR) * 43.0, 2.0)) * (0.55 * selected + 0.32 * hover);
    col += mix(atmoColor, vec3(0.95, 0.99, 1.0), 0.5) * ring * 1.2;
    outA = max(outA, ring * 0.8);
  }

  col *= alpha;
  outA = clamp(outA * alpha, 0.0, 1.0);
  fragColor = vec4(col, outA);
}`;

  // 4. 3D Antialiased Ribbon Shader (Energy Arcs, Orbital Tracks, Gravity Ripples, Leader Lines)
  const RIBBON_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;    // screen px
layout(location=1) in vec2 aUV;     // u: along curve 0..1, v: across -1..1
layout(location=2) in vec4 aColor;  // rgba
layout(location=3) in vec4 aStyle;  // x: pulseSpeed, y: pulseCount, z: phase, w: glowBoost

uniform vec2 uRes;
out vec2 vUV;
out vec4 vColor;
out vec4 vStyle;

void main() {
  vec2 ndc = vec2((aPos.x / uRes.x) * 2.0 - 1.0, 1.0 - (aPos.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUV = aUV;
  vColor = aColor;
  vStyle = aStyle;
}`;

  const RIBBON_FS = `#version 300 es
precision highp float;
uniform float uTime;
uniform float uReduced;
in vec2 vUV;
in vec4 vColor;
in vec4 vStyle;
out vec4 fragColor;

void main() {
  float across = abs(vUV.y);
  float edgeFade = smoothstep(0.0, 0.04, vUV.x) * smoothstep(1.0, 0.96, vUV.x);
  float t = uReduced > 0.5 ? 0.31 : uTime * vStyle.x;
  float pCount = vStyle.y;

  // Astrophysics Mode 10: Roche-Lobe Binary Tidal Plasma Bridge (共同一作)
  if (pCount > 9.5 && pCount < 10.5) {
    float u = vUV.x;
    float midDist = abs(u - 0.5) * 2.0; // 0 at L1 pinch, 1 at stars
    float waist = 0.10 + 0.34 * pow(midDist, 1.35);
    float braid = sin(u * 9.4247 - t * 2.2 + vStyle.z) * waist;
    float s1 = exp(-pow((vUV.y - braid) * 4.8, 2.0));
    float s2 = exp(-pow((vUV.y + braid) * 4.8, 2.0));
    float l1Pinch = exp(-midDist * midDist * 6.5) * exp(-across * across * 6.2) * 0.95;
    float softField = exp(-across * across * 2.2) * (0.28 + 0.24 * (1.0 - midDist));
    float surge1 = exp(-pow(fract(u * 2.0 - t * 0.9 + vStyle.z) * 5.0 - 2.5, 2.0));
    float surge2 = exp(-pow(fract((1.0 - u) * 2.0 - t * 0.9 + vStyle.z + 0.5) * 5.0 - 2.5, 2.0));
    float surge = (surge1 + surge2) * exp(-across * across * 4.2) * 0.55;
    float shape = ((s1 + s2) * 0.62 + l1Pinch + softField) * edgeFade;
    float intensity = (shape + surge * vStyle.w) * vColor.a;
    vec3 hotWhite = vec3(1.00, 0.96, 0.84);
    vec3 col = mix(vColor.rgb, hotWhite, clamp(l1Pinch * 0.72 + (s1 + s2) * 0.25 + surge * 0.5, 0.0, 1.0)) * intensity;
    fragColor = vec4(col, clamp(intensity * 0.9, 0.0, 1.0));
    return;
  }

  // Astrophysics Mode 11: Gravitational Lensing Twin-Rail Resonance Arc (共同通讯)
  if (pCount > 10.5 && pCount < 11.5) {
    float u = vUV.x;
    float rail1 = exp(-pow((vUV.y - 0.44) * 5.4, 2.0));
    float rail2 = exp(-pow((vUV.y + 0.44) * 5.4, 2.0));
    float rails = rail1 + rail2;
    float cavity = exp(-across * across * 2.1) * 0.16;
    float p1 = fract(u * 2.0 - t + vStyle.z);
    float p2 = fract((1.0 - u) * 2.0 - t + vStyle.z + 0.5);
    float b1 = exp(-pow(min(p1, 1.0 - p1) * 11.0, 2.0));
    float b2 = exp(-pow(min(p2, 1.0 - p2) * 11.0, 2.0));
    float standing = 0.86 + 0.14 * cos(u * 18.8495 - t * 3.0);
    float pulse = (b1 * rail1 + b2 * rail2 + (b1 + b2) * 0.28 * exp(-across * across * 3.0));
    float shape = (rails * 0.72 * standing + cavity) * edgeFade;
    float intensity = (shape + pulse * vStyle.w) * vColor.a;
    vec3 col = mix(vColor.rgb, vec3(0.90, 0.99, 1.0), clamp(rails * 0.35 + pulse * 0.75, 0.0, 1.0)) * intensity;
    fragColor = vec4(col, clamp(intensity * 0.88, 0.0, 1.0));
    return;
  }

  // Astrophysics Mode 12: Hohmann Transfer Segmented Dashed Geodesic (共同指导)
  if (pCount > 11.5 && pCount < 12.5) {
    float u = vUV.x;
    float dashPhase = fract(u * 13.0 - t * 0.48 + vStyle.z);
    float dash = smoothstep(0.05, 0.15, dashPhase) * (1.0 - smoothstep(0.56, 0.66, dashPhase));
    float core = exp(-across * across * 8.4);
    float soft = exp(-across * across * 2.4) * 0.36;
    float beadP = fract(u * 2.0 - t * 0.85 + vStyle.z);
    float bead = exp(-pow(min(beadP, 1.0 - beadP) * 14.5, 2.0)) * exp(-across * across * 3.2);
    float shape = (core * (0.14 + 0.92 * dash) + soft * (0.28 + 0.72 * dash)) * edgeFade;
    float intensity = (shape + bead * vStyle.w) * vColor.a;
    vec3 col = mix(vColor.rgb, vec3(0.97, 0.91, 1.0), clamp(core * dash * 0.42 + bead * 0.82, 0.0, 1.0)) * intensity;
    fragColor = vec4(col, clamp(intensity * 0.88, 0.0, 1.0));
    return;
  }

  // Astrophysics Mode 13: Unidirectional Tidal Gravity Inflow Stream (通讯/指导 -> 恒星质心)
  if (pCount > 12.5 && pCount < 13.5) {
    float u = vUV.x; // 0 = outer author planet, 1 = central star barycenter
    float taper = smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.82, 1.0, u));
    float grad = 0.42 + 0.58 * u;
    float core = exp(-across * across * 7.8);
    float soft = exp(-across * across * 2.1) * 0.34;
    float flowP = fract(u * 1.5 - t * 0.75 + vStyle.z);
    float flow = exp(-pow(min(flowP, 1.0 - flowP) * 9.5, 2.0)) * exp(-across * across * 3.6) * taper;
    float shape = (core + soft) * taper * grad;
    float intensity = (shape + flow * vStyle.w) * vColor.a;
    vec3 col = mix(vColor.rgb, vec3(1.0, 0.95, 0.86), clamp(u * 0.32 + flow * 0.68, 0.0, 1.0)) * intensity;
    fragColor = vec4(col, clamp(intensity * 0.84, 0.0, 1.0));
    return;
  }

  float core = exp(-across * across * 7.2);
  float soft = exp(-across * across * 1.9) * 0.42;

  float pulse = 0.0;
  float alongMask = 1.0;
  if (pCount > 0.5) {
    float p1 = fract(vUV.x * pCount - t + vStyle.z);
    float p2 = fract((1.0 - vUV.x) * pCount - t + vStyle.z + 0.37);
    float b1 = exp(-pow(min(p1, 1.0 - p1) * 11.0, 2.0));
    float b2 = exp(-pow(min(p2, 1.0 - p2) * 11.0, 2.0));
    pulse = (b1 + b2) * exp(-across * across * 3.8);
    alongMask = edgeFade;
  } else if (pCount < -2.5) {
    // Mode -3: Helical solar-system comet wake (fades gracefully from deep-space tail u=0 to bright head u=1)
    float u = vUV.x;
    alongMask = pow(u, 1.65) * smoothstep(1.0, 0.95, u);
    float headGlint = exp(-pow((0.965 - u) * 15.0, 2.0)) * exp(-across * across * 3.0);
    float wave = 0.5 + 0.5 * sin(u * 14.0 - t * 2.4 + vStyle.z * 6.283);
    pulse = (headGlint * 0.85 + wave * 0.24 * pow(u, 2.0)) * exp(-across * across * 4.2);
  } else if (pCount < -1.5) {
    // Tapered radial flyby velocity streak (tail at u=0 -> bright head at u=1)
    alongMask = smoothstep(0.0, 0.82, vUV.x) * smoothstep(1.0, 0.92, vUV.x);
    pulse = exp(-pow((0.92 - vUV.x) * 8.0, 2.0)) * exp(-across * across * 2.8);
  } else if (pCount < -0.5) {
    // Progressive orbital sweep with glowing leading ignition spark at u=1
    alongMask = smoothstep(0.0, 0.05, vUV.x);
    pulse = exp(-pow((1.0 - vUV.x) * 11.0, 2.0)) * exp(-across * across * 2.4);
  }

  float shape = (core + soft) * alongMask;
  float intensity = (shape + pulse * vStyle.w) * vColor.a;
  vec3 col = mix(vColor.rgb, vec3(0.94, 0.99, 1.0), clamp(core * 0.35 + pulse * 0.72, 0.0, 1.0)) * intensity;
  fragColor = vec4(col, clamp(intensity * 0.88, 0.0, 1.0));
}`;

  function compileShader(gl, type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Shader compile failed: ' + log);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error('Program link failed: ' + log);
    }
    const uniforms = {};
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(prog, i);
      if (info) uniforms[info.name] = gl.getUniformLocation(prog, info.name);
    }
    return { prog, u: uniforms };
  }

  class GalaxyGL {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = canvas.getContext('webgl2', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        powerPreference: 'high-performance'
      });
      if (!this.gl) throw new Error('WebGL 2 unavailable');
      this.ok = true;
      this.w = 1;
      this.h = 1;
      this.pw = 1;
      this.ph = 1;
      this.ribbonData = new Float32Array(26000 * 12);
      this.normalsX = new Float32Array(512);
      this.normalsY = new Float32Array(512);
      this.solarData = new Float32Array(512 * 11);
      this.planetData = new Float32Array(512 * 15);
      this.skyCurr = null;
      this.skyPrev = null;
      this.skyKey = '';
      this.init();
    }

    init() {
      const gl = this.gl;
      this.halfFloatExt = gl.getExtension('EXT_color_buffer_float');

      this.progs = {
        skyBake: createProgram(gl, FULLSCREEN_VS, SKYBOX_BAKE_FS),
        skySample: createProgram(gl, FULLSCREEN_VS, SKYBOX_SAMPLE_FS),
        starfield: createProgram(gl, STARFIELD_VS, STARFIELD_FS),
        stream: createProgram(gl, WARP_STREAM_VS, WARP_STREAM_FS),
        blackhole: createProgram(gl, BLACKHOLE_VS, BLACKHOLE_FS),
        solarWind: createProgram(gl, SOLAR_WIND_VS, SOLAR_WIND_FS),
        solar: createProgram(gl, SOLAR_VS, SOLAR_FS),
        planet: createProgram(gl, PLANET_VS, PLANET_FS),
        ribbon: createProgram(gl, RIBBON_VS, RIBBON_FS),
        bright: createProgram(gl, FULLSCREEN_VS, BRIGHT_FS),
        blur: createProgram(gl, FULLSCREEN_VS, BLUR_FS),
        composite: createProgram(gl, FULLSCREEN_VS, COMPOSITE_FS)
      };

      // Shared quad buffer
      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, QUAD_VERTS, gl.STATIC_DRAW);

      this.fsVao = gl.createVertexArray();
      gl.bindVertexArray(this.fsVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      // Build procedural 3D volumetric starfield, hyperspace streams, and single-paper solar wind ions
      this.buildStarfield();
      this.buildWarpStreams();
      this.buildSolarWind();

      // Dynamic instanced solar stars VAO
      this.solarBuf = gl.createBuffer();
      this.solarVao = gl.createVertexArray();
      gl.bindVertexArray(this.solarVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.solarBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.solarData.byteLength, gl.DYNAMIC_DRAW);
      const sStride = 11 * 4;
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, sStride, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, sStride, 3 * 4);
      gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, sStride, 7 * 4);
      gl.vertexAttribDivisor(3, 1);

      // Dynamic instanced 3D lit planets + magnetosphere bow shock VAO
      this.planetBuf = gl.createBuffer();
      this.planetVao = gl.createVertexArray();
      gl.bindVertexArray(this.planetVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.planetBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.planetData.byteLength, gl.DYNAMIC_DRAW);
      const pStride = 15 * 4;
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, pStride, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, pStride, 3 * 4);
      gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, pStride, 6 * 4);
      gl.vertexAttribDivisor(3, 1);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, pStride, 10 * 4);
      gl.vertexAttribDivisor(4, 1);
      gl.enableVertexAttribArray(5);
      gl.vertexAttribPointer(5, 1, gl.FLOAT, false, pStride, 14 * 4);
      gl.vertexAttribDivisor(5, 1);

      // Dynamic ribbon VAO
      this.ribbonBuf = gl.createBuffer();
      this.ribbonVao = gl.createVertexArray();
      gl.bindVertexArray(this.ribbonVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.ribbonData.byteLength, gl.DYNAMIC_DRAW);
      const rStride = 12 * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, rStride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, rStride, 2 * 4);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, rStride, 4 * 4);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, rStride, 8 * 4);

      gl.bindVertexArray(null);
      this.fbos = null;
    }

    buildStarfield() {
      const gl = this.gl;
      let seed = 918273645;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const starCount = 1800;
      const dustCount = 0;
      this.maxStars = starCount + dustCount;
      const data = new Float32Array(this.maxStars * 7);
      let off = 0;

      for (let i = 0; i < starCount; i++) {
        const u = rand() * 2 - 1;
        const theta = rand() * Math.PI * 2;
        const r = 1.4 + Math.pow(rand(), 0.62) * 8.4;
        const band = rand() < 0.42 ? u * 0.28 : u;
        const rad = Math.sqrt(Math.max(0.01, 1 - band * band));
        data[off++] = r * rad * Math.cos(theta);
        data[off++] = r * band;
        data[off++] = r * rad * Math.sin(theta);
        data[off++] = 0.55 + Math.pow(rand(), 5.5) * 2.4;
        data[off++] = rand();
        data[off++] = rand() * 6.283;
        data[off++] = 0.0; // crisp star
      }

      this.starBuf = gl.createBuffer();
      this.starVao = gl.createVertexArray();
      gl.bindVertexArray(this.starVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 7 * 4;
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 3 * 4);
      gl.vertexAttribDivisor(2, 1);
      gl.bindVertexArray(null);
    }

    buildWarpStreams() {
      const gl = this.gl;
      let seed = 314159265;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      this.streamCount = 420;
      const data = new Float32Array(this.streamCount * 4);
      let off = 0;
      for (let i = 0; i < this.streamCount; i++) {
        data[off++] = rand() * Math.PI * 2;
        data[off++] = 0.24 + Math.pow(rand(), 0.72) * 1.72;
        data[off++] = rand();
        data[off++] = rand();
      }
      this.streamBuf = gl.createBuffer();
      this.streamVao = gl.createVertexArray();
      gl.bindVertexArray(this.streamVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.streamBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 4 * 4, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.bindVertexArray(null);
    }

    buildSolarWind() {
      const gl = this.gl;
      let seed = 271828183;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      this.maxWindCount = 160;
      const data = new Float32Array(this.maxWindCount * 7);
      let off = 0;
      for (let i = 0; i < this.maxWindCount; i++) {
        // Slightly concentrated toward the orbital disk plane, yet fully 3D volumetric
        const theta = rand() * Math.PI * 2;
        const uRaw = rand() * 2 - 1;
        const elev = rand() < 0.65 ? uRaw * 0.46 : uRaw * 0.88;
        const rXZ = Math.sqrt(Math.max(0.01, 1 - elev * elev));
        data[off++] = rXZ * Math.cos(theta);
        data[off++] = elev;
        data[off++] = rXZ * Math.sin(theta);
        data[off++] = rand();                   // phase
        data[off++] = 0.78 + rand() * 0.48;     // speed
        data[off++] = 0.70 + rand() * 0.65;     // size
        data[off++] = rand();                   // tint
      }
      this.windBuf = gl.createBuffer();
      this.windVao = gl.createVertexArray();
      gl.bindVertexArray(this.windVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.windBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 7 * 4;
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 3 * 4);
      gl.vertexAttribDivisor(2, 1);
      gl.bindVertexArray(null);
    }

    createFBO(w, h, wrapS = null) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const internal = this.halfFloatExt ? gl.RGBA16F : gl.RGBA8;
      const type = this.halfFloatExt ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS ?? gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { fbo, tex, w, h };
    }

    ensureSkyTargets() {
      if (this.skyCurr && this.skyPrev) return;
      const gl = this.gl;
      this.skyCurr = this.createFBO(1024, 512, gl.REPEAT);
      this.skyPrev = this.createFBO(1024, 512, gl.REPEAT);
      this.skyKey = '';
    }

    bakeSkyTarget(target, skyDome, nebula) {
      const gl = this.gl;
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.w, target.h);
      const bk = this.progs.skyBake;
      gl.useProgram(bk.prog);
      gl.uniform1f(bk.u.uNebula, nebula);
      gl.uniform1f(bk.u.uIsGalaxy, skyDome.isGalaxy);
      gl.uniform1f(bk.u.uSkySeed, skyDome.seed);
      gl.uniform3f(bk.u.uColorA, skyDome.colorA[0], skyDome.colorA[1], skyDome.colorA[2]);
      gl.uniform3f(bk.u.uColorB, skyDome.colorB[0], skyDome.colorB[1], skyDome.colorB[2]);
      gl.bindVertexArray(this.fsVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    ensureBakedSky(skyDome, preset) {
      this.ensureSkyTargets();
      const nebula = preset === 'field' ? 0.0 : 1.0;
      const nextKey = (preset === 'field' ? 'F:' : 'N:') + (skyDome.key || (skyDome.isGalaxy ? 'galaxy' : 'paper'));
      if (this.skyKey === nextKey) return;
      if (this.skyKey) {
        // Preserve previous dome in skyPrev for seamless hardware cross-fade during transitions
        const tmp = this.skyPrev;
        this.skyPrev = this.skyCurr;
        this.skyCurr = tmp;
      } else {
        this.bakeSkyTarget(this.skyPrev, skyDome, nebula);
      }
      this.bakeSkyTarget(this.skyCurr, skyDome, nebula);
      this.skyKey = nextKey;
    }

    destroyFBOs() {
      if (!this.fbos) return;
      const gl = this.gl;
      for (const target of Object.values(this.fbos)) {
        gl.deleteFramebuffer(target.fbo);
        gl.deleteTexture(target.tex);
      }
      this.fbos = null;
    }

    destroySkyTargets() {
      const gl = this.gl;
      for (const target of [this.skyCurr, this.skyPrev]) {
        if (!target) continue;
        gl.deleteFramebuffer(target.fbo);
        gl.deleteTexture(target.tex);
      }
      this.skyCurr = null;
      this.skyPrev = null;
      this.skyKey = '';
    }

    resize(cssW, cssH, dpr) {
      this.w = cssW;
      this.h = cssH;
      const pw = Math.max(1, Math.round(cssW * dpr));
      const ph = Math.max(1, Math.round(cssH * dpr));
      if (this.pw === pw && this.ph === ph && this.fbos) return;
      this.pw = pw;
      this.ph = ph;
      this.canvas.width = pw;
      this.canvas.height = ph;
      this.destroyFBOs();
      const hw = Math.max(1, pw >> 1);
      const hh = Math.max(1, ph >> 1);
      const qw = Math.max(1, pw >> 2);
      const qh = Math.max(1, ph >> 2);
      this.fbos = {
        scene: this.createFBO(pw, ph),
        nearA: this.createFBO(hw, hh),
        nearB: this.createFBO(hw, hh),
        wideA: this.createFBO(qw, qh),
        wideB: this.createFBO(qw, qh)
      };
    }

    ensureRibbonCapacity(neededFloats) {
      if (neededFloats <= this.ribbonData.length) return;
      const next = new Float32Array(Math.max(neededFloats, this.ribbonData.length * 2));
      next.set(this.ribbonData);
      this.ribbonData = next;
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.ribbonData.byteLength, gl.DYNAMIC_DRAW);
    }

    appendPolyline(points, halfWidth, color, style, closed = false) {
      const n = points.length;
      if (n < 2) return;
      const segs = closed ? n : n - 1;
      const needed = this.ribbonVerts * 12 + segs * 6 * 12;
      this.ensureRibbonCapacity(needed);
      const buf = this.ribbonData;
      let off = this.ribbonVerts * 12;

      if (n > this.normalsX.length) {
        const cap = Math.max(n, this.normalsX.length * 2);
        this.normalsX = new Float32Array(cap);
        this.normalsY = new Float32Array(cap);
      }
      const normalsX = this.normalsX;
      const normalsY = this.normalsY;
      for (let i = 0; i < n; i++) {
        const prev = points[i > 0 ? i - 1 : closed ? n - 1 : 0];
        const next = points[i < n - 1 ? i + 1 : closed ? 0 : n - 1];
        let tx = next.x - prev.x;
        let ty = next.y - prev.y;
        const len = Math.hypot(tx, ty) || 1;
        tx /= len;
        ty /= len;
        normalsX[i] = -ty * halfWidth;
        normalsY[i] = tx * halfWidth;
      }

      const [r, g, b, a] = color;
      const [s0, s1, s2, s3] = style;
      const emit = (x, y, u, v, pt) => {
        const pa = pt.a !== undefined ? a * pt.a : a;
        const boost = pt.boost || 0;
        buf[off++] = x;
        buf[off++] = y;
        buf[off++] = u;
        buf[off++] = v;
        buf[off++] = boost > 0 ? Math.min(1, r + boost * 0.42) : r;
        buf[off++] = boost > 0 ? Math.min(1, g + boost * 0.14) : g;
        buf[off++] = boost > 0 ? Math.min(1, b - boost * 0.12) : b;
        buf[off++] = pa;
        buf[off++] = s0;
        buf[off++] = s1;
        buf[off++] = s2;
        buf[off++] = s3;
      };

      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % n;
        const p0 = points[i];
        const p1 = points[j];
        const u0 = i / segs;
        const u1 = (i + 1) / segs;
        const ax = p0.x + normalsX[i], ay = p0.y + normalsY[i];
        const bx = p0.x - normalsX[i], by = p0.y - normalsY[i];
        const cx = p1.x + normalsX[j], cy = p1.y + normalsY[j];
        const dx = p1.x - normalsX[j], dy = p1.y - normalsY[j];
        emit(ax, ay, u0, 1, p0);
        emit(bx, by, u0, -1, p0);
        emit(cx, cy, u1, 1, p1);
        emit(cx, cy, u1, 1, p1);
        emit(bx, by, u0, -1, p0);
        emit(dx, dy, u1, -1, p1);
      }
      this.ribbonVerts = off / 12;
    }

    render(frame) {
      if (!this.ok || !this.fbos) return;
      const gl = this.gl;
      const {
        w, h, camMat, eye, focal, verticalSpread, time, preset, reduced,
        skyDome = null,
        warp = 0,
        warpChroma = 0,
        warpFlash = 0,
        warpPhase = 0,
        warpCenter = null,
        warpLateral = null,
        starFlow = null,
        coronaScale = 1.0,
        blackHole = null,
        solarWind = null,
        windBiasCam = null,
        tracks, arcs, ripples, stars, planets, lightCamPos, leaders
      } = frame;

      const useSkybox = preset !== 'photo' && Boolean(skyDome);
      const nebula = preset === 'field' ? 0.0 : 1.0;
      const wcx = warpCenter ? warpCenter.x : w * 0.5;
      const wcy = warpCenter ? warpCenter.y : h * 0.49;
      const wlx = warpLateral ? warpLateral.x : 0;
      const wly = warpLateral ? warpLateral.y : 0;
      const lensStrength = blackHole && blackHole.lensStrength > 0.002 ? blackHole.lensStrength : 0.0;
      const lensX = blackHole ? blackHole.x : 0.0;
      const lensY = blackHole ? blackHole.y : 0.0;
      const lensR = blackHole ? blackHole.radius : 1.0;

      // Pre-bake 360-degree equirectangular sky dome ONLY when scene or preset changes
      if (useSkybox) {
        this.ensureBakedSky(skyDome, preset);
      }

      // === PASS 1: Render 3D scene into offscreen FBO ===
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.scene.fbo);
      gl.viewport(0, 0, this.pw, this.ph);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      // 1-0. Fast 360-degree Volumetric Deep-Space Sky Dome Sampler (with optional BH Einstein lensing)
      if (useSkybox) {
        gl.disable(gl.BLEND);
        const ss = this.progs.skySample;
        gl.useProgram(ss.prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.skyCurr.tex);
        gl.uniform1i(ss.u.uSkyCurr, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.skyPrev.tex);
        gl.uniform1i(ss.u.uSkyPrev, 1);
        gl.uniform1f(ss.u.uSkyBlend, skyDome.blend ?? 1.0);
        gl.uniform2f(ss.u.uRes, w, h);
        gl.uniform3f(ss.u.uCamRight, camMat[0], camMat[1], camMat[2]);
        gl.uniform3f(ss.u.uCamUp, camMat[3], camMat[4], camMat[5]);
        gl.uniform3f(ss.u.uCamFront, camMat[6], camMat[7], camMat[8]);
        gl.uniform1f(ss.u.uFocal, focal);
        gl.uniform1f(ss.u.uTime, time);
        gl.uniform1f(ss.u.uReduced, reduced ? 1.0 : 0.0);
        gl.uniform1f(ss.u.uNebula, nebula);
        gl.uniform1f(ss.u.uSkySeed, skyDome.seed);
        gl.uniform1f(ss.u.uSkyBoost, skyDome.boost || 0);
        gl.uniform3f(ss.u.uLensCenter, lensX, lensY, lensR);
        gl.uniform1f(ss.u.uLensStrength, lensStrength);
        gl.bindVertexArray(this.fsVao);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      gl.enable(gl.BLEND);

      // 1A. Volumetric 3D Starfield + Warp Streaks + Real-Time Einstein Lensing (additive premultiplied)
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const sf = this.progs.starfield;
      gl.useProgram(sf.prog);
      gl.uniform2f(sf.u.uRes, w, h);
      gl.uniform3f(sf.u.uCamRight, camMat[0], camMat[1], camMat[2]);
      gl.uniform3f(sf.u.uCamUp, camMat[3], camMat[4], camMat[5]);
      gl.uniform3f(sf.u.uCamFront, camMat[6], camMat[7], camMat[8]);
      gl.uniform4f(sf.u.uEye, eye.x, eye.y, eye.z, eye.d);
      gl.uniform1f(sf.u.uFocal, focal);
      gl.uniform1f(sf.u.uVSpread, verticalSpread);
      gl.uniform1f(sf.u.uTime, time);
      gl.uniform1f(sf.u.uWarp, warp);
      gl.uniform1f(sf.u.uNebula, nebula);
      gl.uniform1f(sf.u.uReduced, reduced ? 1.0 : 0.0);
      gl.uniform3f(sf.u.uStarFlow, starFlow ? starFlow[0] : 0, starFlow ? starFlow[1] : 0, starFlow ? starFlow[2] : 0);
      gl.uniform3f(sf.u.uLensCenter, lensX, lensY, lensR);
      gl.uniform1f(sf.u.uLensStrength, lensStrength);

      // Adaptive star count by viewport area & preset
      const areaFactor = Math.max(0.5, Math.min(1.0, (w * h) / (1000 * 650)));
      const activeStars = Math.min(this.maxStars, Math.round((preset === 'field' ? 950 : 1800) * areaFactor));
      gl.bindVertexArray(this.starVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, activeStars);

      // 1A-2. Dedicated Hyperspace Tunnel Streams (zero cost when idle)
      if (warp > 0.005 && !reduced) {
        const ws = this.progs.stream;
        gl.useProgram(ws.prog);
        gl.uniform2f(ws.u.uRes, w, h);
        gl.uniform1f(ws.u.uWarp, warp);
        gl.uniform1f(ws.u.uWarpPhase, warpPhase);
        gl.uniform2f(ws.u.uWarpCenter, wcx, wcy);
        gl.uniform2f(ws.u.uWarpLateral, wlx, wly);
        gl.uniform1f(ws.u.uNebula, nebula);
        gl.bindVertexArray(this.streamVao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.streamCount);
      }

      // 1B. Build ribbons: spacetime curvature grid, orbital tracks, gravity ripples/reticles, 3D energy arcs, leader lines
      this.ribbonVerts = 0;
      for (const track of tracks) {
        if (track.points.length >= 2) {
          this.appendPolyline(track.points, track.width, track.color, track.style || [0, 0, 0, 0], track.closed);
        }
      }
      for (const rip of ripples) {
        if (rip.points.length >= 2) {
          this.appendPolyline(
            rip.points,
            rip.width,
            rip.color,
            rip.style || [0, 0, 0, 0],
            rip.closed !== undefined ? rip.closed : true
          );
        }
      }
      for (const arc of arcs) {
        if (arc.points.length >= 2) {
          this.appendPolyline(arc.points, arc.width, arc.color, arc.style, false);
        }
      }
      for (const line of leaders) {
        this.appendPolyline(line.points, line.width, line.color, [0, 0, 0, 0], false);
      }

      if (this.ribbonVerts > 0) {
        const rb = this.progs.ribbon;
        gl.useProgram(rb.prog);
        gl.uniform2f(rb.u.uRes, w, h);
        gl.uniform1f(rb.u.uTime, time);
        gl.uniform1f(rb.u.uReduced, reduced ? 1.0 : 0.0);
        gl.bindVertexArray(this.ribbonVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.ribbonData.subarray(0, this.ribbonVerts * 12));
        gl.drawArrays(gl.TRIANGLES, 0, this.ribbonVerts);
      }

      // 1B-2. Supermassive Galactic-Center Kerr Black Hole (premultiplied alpha: pure black shadow + HDR glow)
      if (
        blackHole &&
        blackHole.alpha > 0.004 &&
        blackHole.radius > 4 &&
        blackHole.x > -blackHole.radius * 1.6 &&
        blackHole.x < w + blackHole.radius * 1.6 &&
        blackHole.y > -blackHole.radius * 1.6 &&
        blackHole.y < h + blackHole.radius * 1.6
      ) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const bh = this.progs.blackhole;
        gl.useProgram(bh.prog);
        gl.uniform2f(bh.u.uRes, w, h);
        gl.uniform3f(bh.u.uCenter, blackHole.x, blackHole.y, blackHole.radius);
        gl.uniform1f(bh.u.uTime, time);
        gl.uniform1f(bh.u.uReduced, reduced ? 1.0 : 0.0);
        gl.uniform1f(bh.u.uAlpha, blackHole.alpha);
        gl.uniform1f(bh.u.uIntensity, blackHole.intensity);
        gl.uniform1f(bh.u.uHover, blackHole.hover);
        gl.uniform1f(bh.u.uSinElev, blackHole.sinElev);
        gl.uniform1f(bh.u.uTiltSign, blackHole.tiltSign);
        gl.uniform2f(bh.u.uDiskRight, blackHole.diskRight[0], blackHole.diskRight[1]);
        gl.uniform2f(bh.u.uDiskUp, blackHole.diskUp[0], blackHole.diskUp[1]);
        gl.bindVertexArray(this.fsVao);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      // 1B-3. Single-Paper Solar Wind Ion Stream (additive luminous plasma streaks)
      if (solarWind && solarWind.alpha > 0.004 && solarWind.count > 0) {
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const sw = this.progs.solarWind;
        gl.useProgram(sw.prog);
        gl.uniform2f(sw.u.uRes, w, h);
        gl.uniform3f(sw.u.uCamRight, camMat[0], camMat[1], camMat[2]);
        gl.uniform3f(sw.u.uCamUp, camMat[3], camMat[4], camMat[5]);
        gl.uniform3f(sw.u.uCamFront, camMat[6], camMat[7], camMat[8]);
        gl.uniform4f(sw.u.uEye, eye.x, eye.y, eye.z, eye.d);
        gl.uniform1f(sw.u.uFocal, focal);
        gl.uniform1f(sw.u.uVSpread, verticalSpread);
        gl.uniform3f(sw.u.uCenter, solarWind.center.x, solarWind.center.y, solarWind.center.z);
        gl.uniform3f(sw.u.uHelixDir, solarWind.helixDir.x, solarWind.helixDir.y, solarWind.helixDir.z);
        gl.uniform1f(sw.u.uHelixSweep, solarWind.helixSweep);
        gl.uniform1f(sw.u.uMaxRadius, solarWind.maxRadius);
        gl.uniform1f(sw.u.uTime, solarWind.time);
        gl.uniform1f(sw.u.uReduced, reduced ? 1.0 : 0.0);
        gl.uniform1f(sw.u.uAlpha, solarWind.alpha);
        gl.bindVertexArray(this.windVao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, Math.min(this.maxWindCount, solarWind.count));
      }

      // 1C. Draw 3D Lit Atmospheric Planets + Windward Bow Shocks (premultiplied alpha so bodies occlude stars)
      if (planets.length > 0) {
        const count = Math.min(planets.length, 512);
        let off = 0;
        const buf = this.planetData;
        for (let i = 0; i < count; i++) {
          const p = planets[i];
          buf[off++] = p.x;
          buf[off++] = p.y;
          buf[off++] = p.r;
          buf[off++] = p.camX;
          buf[off++] = p.camY;
          buf[off++] = p.camZ;
          buf[off++] = p.cr;
          buf[off++] = p.cg;
          buf[off++] = p.cb;
          buf[off++] = p.alpha;
          buf[off++] = p.selected ? 1 : 0;
          buf[off++] = p.hover ? 1 : 0;
          buf[off++] = p.seed;
          buf[off++] = p.reveal;
          buf[off++] = p.bow || 0;
        }
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const pl = this.progs.planet;
        gl.useProgram(pl.prog);
        gl.uniform2f(pl.u.uRes, w, h);
        gl.uniform3f(pl.u.uLightCamPos, lightCamPos.x, lightCamPos.y, lightCamPos.z);
        gl.uniform3f(
          pl.u.uWindBiasCam,
          windBiasCam ? windBiasCam.x : 0,
          windBiasCam ? windBiasCam.y : 0,
          windBiasCam ? windBiasCam.z : 0
        );
        gl.uniform1f(pl.u.uTime, time);
        gl.uniform1f(pl.u.uReduced, reduced ? 1.0 : 0.0);
        gl.bindVertexArray(this.planetVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.planetBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf.subarray(0, count * 15));
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
      }

      // 1D. Draw Living Solar Corona Stars (additive luminous blend)
      if (stars.length > 0) {
        const count = Math.min(stars.length, 512);
        let off = 0;
        const buf = this.solarData;
        for (let i = 0; i < count; i++) {
          const s = stars[i];
          buf[off++] = s.x;
          buf[off++] = s.y;
          buf[off++] = s.r;
          buf[off++] = s.cr;
          buf[off++] = s.cg;
          buf[off++] = s.cb;
          buf[off++] = s.alpha;
          buf[off++] = s.lead ? 1 : 0;
          buf[off++] = s.seed;
          buf[off++] = s.hot ? 1 : 0;
          buf[off++] = s.pulse;
        }
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const sl = this.progs.solar;
        gl.useProgram(sl.prog);
        gl.uniform2f(sl.u.uRes, w, h);
        gl.uniform1f(sl.u.uCoronaScale, coronaScale);
        gl.uniform1f(sl.u.uTime, time);
        gl.uniform1f(sl.u.uReduced, reduced ? 1.0 : 0.0);
        gl.bindVertexArray(this.solarVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.solarBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf.subarray(0, count * 11));
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
      }

      // === PASS 2: Extract bright pixels & dual-scale separable Gaussian Bloom ===
      gl.disable(gl.BLEND);
      gl.bindVertexArray(this.fsVao);

      // Extract bright into nearA (1/2 res)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.nearA.fbo);
      gl.viewport(0, 0, this.fbos.nearA.w, this.fbos.nearA.h);
      gl.useProgram(this.progs.bright.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fbos.scene.tex);
      gl.uniform1i(this.progs.bright.u.uScene, 0);
      const baseThreshold = preset === 'field' ? 0.54 : useSkybox ? 0.50 : 0.36;
      gl.uniform1f(this.progs.bright.u.uThreshold, Math.max(0.18, baseThreshold - warpFlash * 0.14 - warp * 0.04));
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Blur nearA -> nearB (H) -> nearA (V)
      this.runBlur(this.fbos.nearA, this.fbos.nearB, 1.4);

      // Downsample & wide blur into wideA (1/4 res) -> wideB -> wideA
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.wideA.fbo);
      gl.viewport(0, 0, this.fbos.wideA.w, this.fbos.wideA.h);
      gl.useProgram(this.progs.blur.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fbos.nearA.tex);
      gl.uniform1i(this.progs.blur.u.uTex, 0);
      gl.uniform2f(this.progs.blur.u.uStep, 1.5 / this.fbos.nearA.w, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      this.runBlur(this.fbos.wideA, this.fbos.wideB, 2.2);

      // === PASS 3: ACES Filmic Tone-Mapped Composite to screen ===
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.pw, this.ph);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const cp = this.progs.composite;
      gl.useProgram(cp.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fbos.scene.tex);
      gl.uniform1i(cp.u.uScene, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.fbos.nearA.tex);
      gl.uniform1i(cp.u.uBloomNear, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.fbos.wideA.tex);
      gl.uniform1i(cp.u.uBloomWide, 2);
      gl.uniform1f(
        cp.u.uBloomStrength,
        (preset === 'field' ? 0.48 : 0.74) + warp * 0.34 + warpFlash * 0.58
      );
      gl.uniform1f(cp.u.uWarpChroma, reduced ? 0.0 : warpChroma);
      gl.uniform1f(cp.u.uWarpFlash, reduced ? 0.0 : warpFlash);
      gl.uniform2f(cp.u.uWarpCenter, wcx / Math.max(1, w), 1.0 - wcy / Math.max(1, h));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.bindVertexArray(null);
    }

    runBlur(srcDst, scratch, spread) {
      const gl = this.gl;
      const bl = this.progs.blur;
      gl.useProgram(bl.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(bl.u.uTex, 0);

      // Horizontal
      gl.bindFramebuffer(gl.FRAMEBUFFER, scratch.fbo);
      gl.viewport(0, 0, scratch.w, scratch.h);
      gl.bindTexture(gl.TEXTURE_2D, srcDst.tex);
      gl.uniform2f(bl.u.uStep, spread / srcDst.w, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Vertical
      gl.bindFramebuffer(gl.FRAMEBUFFER, srcDst.fbo);
      gl.viewport(0, 0, srcDst.w, srcDst.h);
      gl.bindTexture(gl.TEXTURE_2D, scratch.tex);
      gl.uniform2f(bl.u.uStep, 0, spread / scratch.h);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    dispose() {
      this.ok = false;
      this.destroyFBOs();
      this.destroySkyTargets();
    }
  }

  Atlas.GalaxyGL = GalaxyGL;
})();
