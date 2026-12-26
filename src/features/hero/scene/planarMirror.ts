import {
  DataTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  type Object3D,
  type PerspectiveCamera,
  Plane,
  RGBAFormat,
  type Scene,
  UnsignedByteType,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";

/**
 * Planar reflection pass for a horizontal wet surface (`y = planeY`),
 * reusing the reflected-camera and oblique near-plane projection math of
 * Three.js's `Reflector` without its material, `onBeforeRender`, or MSAA
 * overhead.
 *
 * Rendered explicitly before the post-processing composer into a half-float
 * target (matching the composer and `compileAsComposed`, so Three.js reuses
 * every compiled shader program). Rather than splitting meshes and lights
 * onto separate `Layers` — which risks light-count mismatches and shader
 * recompilations — callers pass the few objects to hide during the pass
 * (the road plane itself, kerbs, contact shadows).
 */

export type PlanarMirrorOptions = {
  /** World height of the horizontal reflecting plane. */
  planeY: number;
  /** Resolution multiplier relative to the renderer's drawing buffer. */
  scale?: number;
  /** Oblique near-plane bias so coplanar geometry does not bleed through. */
  clipBias?: number;
};

export type MirrorPose = {
  position: Vector3;
  look: Vector3;
  up: Vector3;
};

const UP_NORMAL = new Vector3(0, 1, 0);
const noMirrorObjects = new Set<Object3D>();
const _blackPixel = new Uint8Array([0, 0, 0, 255]);

/**
 * Registers an object (such as a road-level contact shadow disc) to be hidden
 * during every planar reflection pass so it never mirrors upside-down.
 */
export function registerNoMirror(object: Object3D): () => void {
  noMirrorObjects.add(object);
  return () => {
    noMirrorObjects.delete(object);
  };
}

/**
 * Allocates a 1x1 black placeholder texture for tiers that disable planar
 * reflections, avoiding any WebGLRenderTarget allocation on mobile.
 */
export function createEmptyMirrorTexture(): DataTexture {
  const texture = new DataTexture(_blackPixel, 1, 1, RGBAFormat, UnsignedByteType);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Mirrors a horizontal-plane camera pose across `y = planeY` (pure helper
 * exported for unit tests).
 */
export function reflectCameraPose(
  cameraPosition: Vector3,
  cameraTarget: Vector3,
  cameraUp: Vector3,
  planeY: number,
  out: MirrorPose,
): MirrorPose {
  out.position.set(cameraPosition.x, 2 * planeY - cameraPosition.y, cameraPosition.z);
  out.look.set(cameraTarget.x, 2 * planeY - cameraTarget.y, cameraTarget.z);
  out.up.set(cameraUp.x, -cameraUp.y, cameraUp.z);
  return out;
}

/**
 * Builds the projective clip-to-UV matrix mapping world-space points on the
 * mirror into `[0, 1]` reflection texture coordinates. Must be called with
 * the un-oblique projection matrix (before `applyObliqueClipPlane`).
 */
export function writeMirrorTextureMatrix(
  projectionMatrix: Matrix4,
  matrixWorldInverse: Matrix4,
  out: Matrix4,
): Matrix4 {
  out.set(
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.5, 0.0, 0.5,
    0.0, 0.0, 0.5, 0.5,
    0.0, 0.0, 0.0, 1.0,
  );
  out.multiply(projectionMatrix);
  out.multiply(matrixWorldInverse);
  return out;
}

const _plane = new Plane();
const _clipPlane = new Vector4();
const _q = new Vector4();
const _planePoint = new Vector3();

/**
 * Replaces the near plane of `reflectionCamera.projectionMatrix` with the
 * mirror plane (Lengyel oblique frustum clipping), preventing geometry under
 * `y = planeY` from leaking into the reflection.
 */
export function applyObliqueClipPlane(
  reflectionCamera: PerspectiveCamera,
  planeY: number,
  clipBias: number,
): void {
  _planePoint.set(0, planeY, 0);
  _plane.setFromNormalAndCoplanarPoint(UP_NORMAL, _planePoint);
  _plane.applyMatrix4(reflectionCamera.matrixWorldInverse);
  _clipPlane.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);

  const elements = reflectionCamera.projectionMatrix.elements;
  _q.x = (Math.sign(_clipPlane.x) + elements[8]) / elements[0];
  _q.y = (Math.sign(_clipPlane.y) + elements[9]) / elements[5];
  _q.z = -1.0;
  _q.w = (1.0 + elements[10]) / elements[14];

  const denom = _clipPlane.dot(_q);
  if (Math.abs(denom) < 1e-6) return;
  _clipPlane.multiplyScalar(2.0 / denom);

  elements[2] = _clipPlane.x;
  elements[6] = _clipPlane.y;
  elements[10] = _clipPlane.z + 1.0 - clipBias;
  elements[14] = _clipPlane.w;
}

export type PlanarMirror = {
  readonly target: WebGLRenderTarget;
  readonly textureMatrix: Matrix4;
  /** Updates `target` and `textureMatrix`; no-op when `enabled` is false. */
  update: (
    gl: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    enabled: boolean,
    hidden?: readonly (Object3D | null | undefined)[],
  ) => void;
  /** Frees the GPU render target. */
  dispose: () => void;
};

/**
 * Allocates a reusable planar reflection pass for a horizontal wet road.
 * Scratch vectors and the virtual camera are allocated once per mirror so
 * per-frame updates allocate zero objects.
 */
export function createPlanarMirror({
  planeY,
  scale = 0.5,
  clipBias = 0.02,
}: PlanarMirrorOptions): PlanarMirror {
  const target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  const textureMatrix = new Matrix4();
  const savedSize = { x: 0, y: 0 };
  const camPos = new Vector3();
  const camLook = new Vector3();
  const camUp = new Vector3();
  const rotMatrix = new Matrix4();
  const pose: MirrorPose = {
    position: new Vector3(),
    look: new Vector3(),
    up: new Vector3(),
  };
  let reflectionCamera: PerspectiveCamera | null = null;
  let savedVisible: boolean[] = [];
  const savedRegistryVisible: boolean[] = [];
  const registryList: Object3D[] = [];

  const ensureSize = (gl: WebGLRenderer) => {
    const dpr = gl.getPixelRatio();
    const w = gl.domElement.clientWidth || gl.domElement.width / Math.max(1, dpr);
    const h = gl.domElement.clientHeight || gl.domElement.height / Math.max(1, dpr);
    const nextW = Math.max(1, Math.round(w * dpr * scale));
    const nextH = Math.max(1, Math.round(h * dpr * scale));
    if (nextW === savedSize.x && nextH === savedSize.y) return;
    savedSize.x = nextW;
    savedSize.y = nextH;
    target.setSize(nextW, nextH);
  };

  return {
    target,
    textureMatrix,
    update(gl, scene, camera, enabled, hidden = []) {
      if (!enabled) return;
      camera.updateMatrixWorld();
      camPos.setFromMatrixPosition(camera.matrixWorld);
      // Camera below the reflecting plane sees nothing valid in the upward reflection.
      if (camPos.y <= planeY + 1e-3) return;

      ensureSize(gl);

      if (!reflectionCamera) {
        reflectionCamera = camera.clone();
      } else {
        reflectionCamera.fov = camera.fov;
        reflectionCamera.aspect = camera.aspect;
        reflectionCamera.near = camera.near;
        reflectionCamera.far = camera.far;
      }
      reflectionCamera.layers.mask = camera.layers.mask;

      rotMatrix.extractRotation(camera.matrixWorld);
      camLook.set(0, 0, -1).applyMatrix4(rotMatrix).add(camPos);
      camUp.set(0, 1, 0).applyMatrix4(rotMatrix);
      reflectCameraPose(camPos, camLook, camUp, planeY, pose);

      reflectionCamera.position.copy(pose.position);
      reflectionCamera.up.copy(pose.up);
      reflectionCamera.lookAt(pose.look);
      reflectionCamera.updateMatrixWorld();
      reflectionCamera.projectionMatrix.copy(camera.projectionMatrix);
      reflectionCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);

      writeMirrorTextureMatrix(
        reflectionCamera.projectionMatrix,
        reflectionCamera.matrixWorldInverse,
        textureMatrix,
      );
      applyObliqueClipPlane(reflectionCamera, planeY, clipBias);

      if (savedVisible.length < hidden.length) savedVisible = new Array(hidden.length);
      for (let i = 0; i < hidden.length; i += 1) {
        const object = hidden[i];
        if (!object) continue;
        savedVisible[i] = object.visible;
        object.visible = false;
      }

      registryList.length = 0;
      let regCount = 0;
      noMirrorObjects.forEach((object) => {
        registryList.push(object);
        savedRegistryVisible[regCount] = object.visible;
        object.visible = false;
        regCount += 1;
      });

      const previousTarget = gl.getRenderTarget();
      const previousXr = gl.xr.enabled;
      const previousShadowAuto = gl.shadowMap.autoUpdate;
      gl.xr.enabled = false;
      gl.shadowMap.autoUpdate = false;
      try {
        gl.setRenderTarget(target);
        gl.state.buffers.depth.setMask(true);
        gl.clear();
        gl.render(scene, reflectionCamera);
      } finally {
        gl.setRenderTarget(previousTarget);
        gl.xr.enabled = previousXr;
        gl.shadowMap.autoUpdate = previousShadowAuto;
        for (let i = 0; i < hidden.length; i += 1) {
          const object = hidden[i];
          if (object) object.visible = savedVisible[i];
        }
        for (let i = 0; i < regCount; i += 1) {
          registryList[i].visible = savedRegistryVisible[i];
        }
        registryList.length = 0;
      }
    },
    dispose() {
      target.dispose();
    },
  };
}
