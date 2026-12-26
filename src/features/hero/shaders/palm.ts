export const palmVertexShader = /* glsl */ `
  attribute float aSway;
  attribute float aShade;
  attribute float aFlutter;
  uniform float uTime;
  varying float vFogDepth;
  varying float vShade;
  varying vec3 vWorld;

  void main() {
    vec3 p = position;
    vec4 origin = instanceMatrix[3];
    float phase = origin.x * 0.37 + origin.z * 0.21;
    // Slow sway of the whole palm, stronger toward the frond tips.
    float sway = aSway * (sin(uTime * 1.1 + phase) * 0.3 + sin(uTime * 2.3 + phase * 1.7) * 0.07);
    p.x += sway;
    p.z += sway * 0.4;
    // Quick flutter of the leaflet tips.
    float flutter = aFlutter * sin(uTime * 4.7 + phase * 3.0 + position.x * 1.9 + position.z * 1.3);
    p.y += flutter * 0.07;
    p.x += flutter * 0.03;

    vShade = aShade;
    vec4 worldPos = modelMatrix * instanceMatrix * vec4(p, 1.0);
    vWorld = worldPos.xyz;
    vec4 mvPosition = viewMatrix * worldPos;
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const palmFragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uTip;
  uniform vec3 uSunDir;
  uniform vec3 uRimColor;
  uniform vec3 uFogWarm;
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  varying float vFogDepth;
  varying float vShade;
  varying vec3 vWorld;

  void main() {
    // Deep violet silhouette, lifted toward lilac at the frond tips.
    float tip = clamp(vShade, 0.0, 1.0);
    vec3 color = mix(uColor, uTip, tip);
    vec3 toFrag = vWorld - cameraPosition;
    float fragLen = length(toFrag);
    vec3 viewRay = fragLen > 1e-4 ? toFrag / fragLen : vec3(0.0, 0.0, -1.0);
    // Warm sunset translucency glowing along backlit frond tips.
    float sunBack = max(0.0, dot(viewRay, uSunDir));
    color += uRimColor * (sunBack * sunBack) * tip * 0.55;
    vec3 horiz = vec3(viewRay.x, 0.0, viewRay.z);
    float hLen = length(horiz);
    vec3 hDir = hLen > 1e-4 ? horiz / hLen : vec3(0.0, 0.0, -1.0);
    float sunAlign = max(0.0, dot(hDir, uSunDir));
    vec3 dirFog = mix(fogColor, uFogWarm, sunAlign * sunAlign * 0.45);
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    gl_FragColor = vec4(mix(color, dirFog, fogFactor), 1.0);
  }
`;
