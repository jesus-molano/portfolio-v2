/**
 * Wet asphalt at night. The street is dark violet; every light source
 * (`uLights`, up to six) is mirrored by the water film as a long streak
 * running from below the light toward the camera, where the reflected ray
 * meets the road. The puddle mask makes the streaks break up. Lane lines
 * run along +x (the street's direction). Fog as everywhere else.
 */
export const WET_ROAD_LIGHTS = 7;

export const wetRoadVertexShader = /* glsl */ `
  uniform mat4 uMirrorMatrix;
  varying vec3 vWorld;
  varying vec4 vMirrorCoord;
  varying float vFogDepth;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vMirrorCoord = uMirrorMatrix * world;
    vec4 mvPosition = viewMatrix * world;
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const wetRoadFragmentShader = /* glsl */ `
  #define LIGHTS ${WET_ROAD_LIGHTS}
  uniform vec3 uBase;
  uniform vec3 uLine;
  uniform vec3 uLightPos[LIGHTS];
  uniform vec3 uLightColor[LIGHTS];
  uniform float uLightLevel[LIGHTS];
  uniform float uKerbNear;
  uniform float uKerbFar;
  uniform float uWet;
  uniform float uCarX;
  uniform vec3 uHeadColor;
  uniform float uHeadLevel;
  uniform vec3 uTailColor;
  uniform float uBrakeLevel;
  uniform sampler2D uNoise;
  uniform sampler2D uMirrorMap;
  uniform float uMirrorMix;
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  varying vec3 vWorld;
  varying vec4 vMirrorCoord;
  varying float vFogDepth;

  const float ROAD_NOISE_INV = 1.0 / 256.0;

  // 1-tap cubic-smooth noise from the shared 256×256 RGBA texture.
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return texture2D(uNoise, (i + f + 0.5) * ROAD_NOISE_INV).r;
  }

  void main() {
    vec2 p = vWorld.xz;
    float grain = noise(p * 3.1) * 0.5 + noise(p * 11.7) * 0.25;
    vec3 color = uBase * (0.82 + 0.36 * grain);
    // Puddles: patches where the film is thicker and the mirror sharper.
    float puddle = smoothstep(0.48, 0.72, noise(p * 0.23 + 7.0) * 0.7 + noise(p * 0.9) * 0.3);
    float wet = uWet * (0.45 + 0.55 * puddle);

    // Centre line, dashed, along x.
    float dash = step(0.5, fract(vWorld.x / 6.0));
    float centre = (1.0 - smoothstep(0.06, 0.09, abs(vWorld.z + 1.75))) * dash;
    // Edge lines just inside each kerb.
    float edge = (1.0 - smoothstep(0.05, 0.08, abs(vWorld.z - (uKerbNear - 0.3))))
      + (1.0 - smoothstep(0.05, 0.08, abs(vWorld.z - (uKerbFar + 0.3))));
    float paint = clamp(centre + edge, 0.0, 1.0);
    color = mix(color, uLine, paint * 0.55);

    float mirrorWeight = 0.0;
    // Dynamic uniform gate: mobile / lower levels skip every planar mirror fetch.
    if (uMirrorMix > 0.001 && vMirrorCoord.w > 0.001) {
      vec2 mUv = vMirrorCoord.xy / max(vMirrorCoord.w, 1e-4);
      float inX = step(0.0, mUv.x) * step(mUv.x, 1.0);
      float inY = step(0.0, mUv.y) * step(mUv.y, 1.0);
      if (inX * inY > 0.5) {
        vec3 toCam = cameraPosition - vWorld;
        float camDist = max(length(toCam), 1e-4);
        float viewY = clamp(toCam.y / camDist, 0.0, 1.0);
        float om = 1.0 - viewY;
        float om2 = om * om;
        float fresnel = 0.08 + 0.72 * om2 * om2 * om;
        float ripple = noise(p * 1.4 + vec2(3.1, 7.4)) - 0.5;
        mUv.x += ripple * mix(0.014, 0.003, puddle);
        float spreadY = mix(0.024, 0.005, puddle);
        vec2 uvC = clamp(mUv, vec2(0.002), vec2(0.998));
        vec2 uvU = clamp(mUv + vec2(0.0, spreadY), vec2(0.002), vec2(0.998));
        vec2 uvD = clamp(mUv - vec2(0.0, spreadY), vec2(0.002), vec2(0.998));
        vec3 sampled = texture2D(uMirrorMap, uvC).rgb * 0.5
          + texture2D(uMirrorMap, uvU).rgb * 0.25
          + texture2D(uMirrorMap, uvD).rgb * 0.25;
        sampled = max(sampled, vec3(0.0));
        mirrorWeight = uMirrorMix * wet * fresnel * (1.0 - paint * 0.65);
        color = mix(color, sampled, clamp(mirrorWeight * 0.82, 0.0, 0.78));
      }
    }

    float streakGain = mix(1.0, 0.55, clamp(uMirrorMix, 0.0, 1.0));
    vec2 camXZ = cameraPosition.xz;
    for (int i = 0; i < LIGHTS; i++) {
      float level = uLightLevel[i];
      if (level <= 0.0) continue;
      vec3 L = uLightPos[i];
      // The light's mirror image under the road; the streak lies on the ground
      // under the segment from the camera to it, so it runs toward the viewer.
      vec3 M = vec3(L.x, -L.y, L.z);
      vec2 a = M.xz;
      vec2 ab = camXZ - a;
      float abLen2 = max(dot(ab, ab), 1e-4);
      float t = clamp(dot(p - a, ab) / abLen2, 0.0, 1.0);
      vec2 closest = a + ab * t;
      vec2 dAcross = p - closest;
      // Narrow across, long along; tighter in the puddles.
      float width = mix(0.55, 0.22, puddle) * (1.0 + t * 0.6);
      float streak = exp(-dot(dAcross, dAcross) / (width * width));
      // Brightest near the point below the light, fading toward the camera.
      float along = exp(-t * 3.2) * smoothstep(0.0, 0.03, t + 0.02);
      vec2 dPool = p - L.xz;
      float pool = exp(-dot(dPool, dPool) / 9.0) * 0.35;
      color += uLightColor[i] * level * (streak * along * wet * 1.6 * streakGain + pool);
    }

    // The headlights' fans: each widens ahead of its lamp and fades with distance.
    float ahead = vWorld.x - (uCarX + 2.1);
    if (ahead > 0.0 && uHeadLevel > 0.0) {
      float spread = 0.45 + ahead * 0.3;
      float left = (vWorld.z + 0.62) / spread;
      float right = (vWorld.z - 0.62) / spread;
      float fan = exp(-left * left) + exp(-right * right);
      float reach = smoothstep(0.0, 1.2, ahead) * exp(-ahead * 0.16);
      color += uHeadColor * uHeadLevel * fan * reach * (0.35 + 0.65 * wet);
    }

    // The tail and brake lights' streaks on the wet asphalt behind the car.
    float behind = (uCarX - 2.15) - vWorld.x;
    if (behind > 0.0 && uBrakeLevel > 0.0) {
      float spread = 0.28 + behind * 0.22;
      float left = (vWorld.z + 0.6) / spread;
      float right = (vWorld.z - 0.6) / spread;
      float tailFan = exp(-left * left) + exp(-right * right);
      float reach = smoothstep(0.0, 0.35, behind) * exp(-behind * 0.28);
      color += uTailColor * uBrakeLevel * tailFan * reach * (0.35 + 0.65 * wet);
    }

    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    gl_FragColor = vec4(mix(color, fogColor, fogFactor), 1.0);
  }
`;
