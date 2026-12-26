"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, Matrix4, type Mesh, type PerspectiveCamera, type ShaderMaterial, UniformsLib, UniformsUtils, Vector3 } from "three";
import { palette } from "@/design/tokens";
import { createNoiseTexture } from "@/features/hero/scene/noiseTexture";
import { createEmptyMirrorTexture, createPlanarMirror } from "@/features/hero/scene/planarMirror";
import { qualityRuntime } from "@/features/hero/scene/qualityStore";
import type { QualityTier } from "@/features/hero/useQualityTier";
import { HEADLIGHT } from "./carPath";
import { night } from "./nightState";
import type { NightSet } from "./sets/types";
import { WET_ROAD_LIGHTS, wetRoadFragmentShader, wetRoadVertexShader } from "./shaders/wetRoad";

/** The street plane: long along x, wide enough to be the ground of every set. */
const SIZE = { x: 420, z: 140 } as const;
/** Kerb stones: height and depth. */
const KERB = { h: 0.16, d: 0.35 } as const;

/**
 * The wet street every stop shares: dark violet asphalt that mirrors the
 * stop's lights as long streaks, its lane lines, the two kerbs, and the
 * car's headlights on the asphalt ahead of it. Its uniforms switch with the
 * stop, so one draw serves the whole drive.
 */
export function Street({ sets, tier = "high" }: { sets: readonly NightSet[]; tier?: QualityTier }) {
  const streetMesh = useRef<Mesh>(null);
  const material = useRef<ShaderMaterial>(null);
  const near = useRef<Mesh>(null);
  const far = useRef<Mesh>(null);
  const lastStop = useRef(-1);
  const mirror = useMemo(
    () => (tier === "high" ? createPlanarMirror({ planeY: 0, scale: 0.5, clipBias: 0.02 }) : null),
    [tier],
  );
  const emptyMirror = useMemo(() => (tier === "low" ? createEmptyMirrorTexture() : null), [tier]);
  useEffect(() => () => mirror?.dispose(), [mirror]);
  useEffect(() => () => emptyMirror?.dispose(), [emptyMirror]);
  const uniforms = useMemo(
    () => ({
      ...UniformsUtils.merge([UniformsLib.fog]),
      // Kept outside UniformsUtils.merge so it does not clone and orphan the texture handle.
      uBase: { value: new Color("#1d1430") },
      uLine: { value: new Color("#8f86a8") },
      uLightPos: { value: Array.from({ length: WET_ROAD_LIGHTS }, () => new Vector3()) },
      uLightColor: { value: Array.from({ length: WET_ROAD_LIGHTS }, () => new Color()) },
      uLightLevel: { value: new Array<number>(WET_ROAD_LIGHTS).fill(0) },
      uKerbNear: { value: 1.9 },
      uKerbFar: { value: -5.4 },
      uWet: { value: 1 },
      uCarX: { value: 0 },
      uHeadColor: { value: new Color(HEADLIGHT) },
      uHeadLevel: { value: 0.55 },
      uTailColor: { value: new Color("#ff3d6e") },
      uBrakeLevel: { value: 0.45 },
      uNoise: { value: createNoiseTexture() },
      uMirrorMap: { value: mirror ? mirror.target.texture : emptyMirror },
      uMirrorMatrix: { value: new Matrix4() },
      uMirrorMix: { value: 0 },
    }),
    [mirror, emptyMirror],
  );
  useEffect(() => () => uniforms.uNoise.value.dispose(), [uniforms]);

  // eslint-disable-next-line react-hooks/immutability -- per-frame scene state, the R3F pattern
  useFrame(() => {
    // eslint-disable-next-line react-hooks/immutability -- per-frame scene state, the R3F pattern
    uniforms.uCarX.value = night.car.car.x;
    uniforms.uBrakeLevel.value = 0.45 + 0.75 * night.car.car.brake;
    if (night.stop === lastStop.current) return;
    lastStop.current = night.stop;
    const set = sets[night.stop];
    if (!set) return;
    for (let i = 0; i < WET_ROAD_LIGHTS; i += 1) {
      const streak = set.streaks[i];
      uniforms.uLightLevel.value[i] = streak ? streak.level : 0;
      if (!streak) continue;
      (uniforms.uLightPos.value[i] as Vector3).set(...streak.position);
      (uniforms.uLightColor.value[i] as Color).set(streak.color);
    }
    uniforms.uKerbNear.value = set.kerbs.near;
    uniforms.uKerbFar.value = set.kerbs.far;
    near.current?.position.set(0, KERB.h / 2, set.kerbs.near + KERB.d / 2);
    far.current?.position.set(0, KERB.h / 2, set.kerbs.far - KERB.d / 2);
  });

  // Render reflection after stop/car/camera updates (<= 0) and before NightEffects composer (1).
  useFrame(({ gl, scene, camera }) => {
    const shader = material.current;
    if (!shader) return;
    const active = mirror !== null && qualityRuntime.mirror;
    if (active) {
      mirror.update(gl, scene, camera as PerspectiveCamera, true, [streetMesh.current]);
      shader.uniforms.uMirrorMatrix.value.copy(mirror.textureMatrix);
      shader.uniforms.uMirrorMix.value = 1;
    } else {
      shader.uniforms.uMirrorMix.value = 0;
    }
  }, 0.5);

  return (
    <group>
      <mesh ref={streetMesh} rotation-x={-Math.PI / 2} position={[0, 0, -20]}>
        <planeGeometry args={[SIZE.x, SIZE.z]} />
        <shaderMaterial
          ref={material}
          uniforms={uniforms}
          vertexShader={wetRoadVertexShader}
          fragmentShader={wetRoadFragmentShader}
          fog
        />
      </mesh>
      <mesh ref={near}>
        <boxGeometry args={[SIZE.x, KERB.h, KERB.d]} />
        <meshStandardMaterial color={palette.asphalt} roughness={0.6} />
      </mesh>
      <mesh ref={far}>
        <boxGeometry args={[SIZE.x, KERB.h, KERB.d]} />
        <meshStandardMaterial color={palette.asphalt} roughness={0.6} />
      </mesh>
    </group>
  );
}
