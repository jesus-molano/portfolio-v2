"use client";

import { useGLTF } from "@react-three/drei";
import { useEffect, useMemo } from "react";
import { type Bone, Group, type Object3D } from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { applyDriverMaterials } from "@/features/hero/scene/Driver";
import { captureBindPose, DRIVER_SCALE, DRIVER_SEAT, poseDriver, type RestBone } from "@/features/hero/scene/driverPose";
import { DRIVER_URL, SUNGLASSES_URL } from "@/features/hero/scene/modelUrls";
import { prepareSunglasses } from "@/features/hero/scene/Sunglasses";
import type { QualityTier } from "@/features/hero/useQualityTier";
import { adopt, cloneOwned } from "./cloneBare";

/** The bind pose stored on the cached scene, shared with the hero's Driver. */
const REST_POSE_KEY = "vaBindPose";

/**
 * Jesús at the wheel at night: the hero's driver, posed once and cloned,
 * so the hero keeps its own (a scene graph node has one parent). At night
 * he is a shape under the street light: short crop, beard and aviators.
 */
export function NightDriver({ tier = "high" }: { tier?: QualityTier }) {
  const { scene } = useGLTF(DRIVER_URL);
  const glasses = useGLTF(SUNGLASSES_URL).scene;

  const driver = useMemo(() => {
    const bones = new Map<string, Bone>();
    scene.traverse((object) => {
      if ((object as Bone).isBone) bones.set(object.name, object as Bone);
    });
    const stored = scene.userData[REST_POSE_KEY] as Map<string, RestBone> | undefined;
    const rest = stored ?? captureBindPose(bones);
    // eslint-disable-next-line react-hooks/immutability -- the cached GLTF scene owns its bind pose
    scene.userData[REST_POSE_KEY] = rest;
    // Pose a copy of our own, seated in a car frame of our own: the pose's
    // targets are in the car's space (poseDriver reads the character's
    // parent), and the shared scene's parent is the hero's car only while
    // the hero is mounted; posed in whatever frame it happened to have, his
    // hands missed the wheel and the door. Posed here he sits as in the hero.
    // Its own geometries, materials and textures (cloneOwned), released with the night.
    const owned = cloneOwned<Object3D>(scene, (source) => cloneSkinned(source));
    const copy = owned.object;
    const copyBones = new Map<string, Bone>();
    copy.traverse((object) => {
      if ((object as Bone).isBone) copyBones.set(object.name, object as Bone);
    });
    const seat = new Group();
    copy.position.set(DRIVER_SEAT.x, DRIVER_SEAT.y, DRIVER_SEAT.z);
    copy.rotation.set(0, Math.PI, 0);
    copy.scale.setScalar(DRIVER_SCALE);
    seat.add(copy);
    poseDriver(copy, copyBones, rest);
    seat.remove(copy);
    applyDriverMaterials(copy);
    const head = copy.getObjectByName("head");
    if (!head) return owned;
    const shades = cloneOwned(glasses);
    // Prepare the cloned shades directly so deep links or LOAD GAME never render raw GLB lenses.
    const prepared = prepareSunglasses(shades.object, tier);
    const createdMaterials = new Set<object>();
    prepared.glasses.traverse((node) => {
      const m = (node as { material?: unknown }).material;
      if (Array.isArray(m)) m.forEach((item) => item && createdMaterials.add(item));
      else if (m) createdMaterials.add(m);
    });
    head.add(shades.object);
    return adopt(owned, {
      object: shades.object,
      dispose: () => {
        createdMaterials.forEach((m) => (m as { dispose: () => void }).dispose());
        shades.dispose();
      },
    });
  }, [scene, glasses, tier]);
  useEffect(() => () => driver.dispose(), [driver]);

  return (
    <primitive
      object={driver.object}
      position={[DRIVER_SEAT.x, DRIVER_SEAT.y, DRIVER_SEAT.z]}
      rotation-y={Math.PI}
      scale={DRIVER_SCALE}
    />
  );
}
