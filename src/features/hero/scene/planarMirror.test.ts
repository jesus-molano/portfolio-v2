import { Matrix4, PerspectiveCamera, Vector3, Vector4 } from "three";
import { describe, expect, it } from "vitest";
import { applyObliqueClipPlane, reflectCameraPose, writeMirrorTextureMatrix } from "./planarMirror";

describe("planarMirror math", () => {
  it("mirrors camera position, look target, and up vector across y = planeY", () => {
    const out = { position: new Vector3(), look: new Vector3(), up: new Vector3() };
    reflectCameraPose(
      new Vector3(2, 2.5, 8),
      new Vector3(0, 1.0, -5),
      new Vector3(0.1, 0.99, 0).normalize(),
      0.1,
      out,
    );
    expect(out.position.x).toBeCloseTo(2);
    expect(out.position.y).toBeCloseTo(-2.3);
    expect(out.position.z).toBeCloseTo(8);
    expect(out.look.y).toBeCloseTo(-0.8);
    expect(out.up.y).toBeLessThan(0);
    expect(out.up.x).toBeGreaterThan(0);
  });

  it("maps the reflected camera optical axis to the centre of the UV texture", () => {
    const camera = new PerspectiveCamera(50, 16 / 9, 0.2, 500);
    camera.position.set(0, -2, 10);
    camera.lookAt(0, 2, -10);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const matrix = writeMirrorTextureMatrix(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
      new Matrix4(),
    );
    // Point directly along the reflected camera look line.
    const point = new Vector4(0, 0, 0, 1).applyMatrix4(matrix);
    expect(point.w).toBeGreaterThan(0);
    expect(point.x / point.w).toBeCloseTo(0.5, 4);
    expect(point.y / point.w).toBeCloseTo(0.5, 4);
  });

  it("modifies the projection matrix third row for oblique clipping while leaving the clip well-formed", () => {
    const camera = new PerspectiveCamera(50, 16 / 9, 0.2, 500);
    camera.position.set(0, -2, 10);
    camera.up.set(0, -1, 0);
    camera.lookAt(0, 2, -10);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const before = camera.projectionMatrix.clone();
    applyObliqueClipPlane(camera, 0.1, 0.02);

    // Elements [2], [6], [10], [14] encode the oblique near plane.
    expect(camera.projectionMatrix.elements[10]).not.toBeCloseTo(before.elements[10], 3);
    for (const value of camera.projectionMatrix.elements) {
      expect(Number.isFinite(value)).toBe(true);
    }
    // A point right on the plane y = 0.1 maps close to the near plane z_ndc ≈ -1.
    const onPlane = new Vector4(0, 0.1, 0, 1)
      .applyMatrix4(camera.matrixWorldInverse)
      .applyMatrix4(camera.projectionMatrix);
    expect(onPlane.z / onPlane.w).toBeGreaterThan(-1.05);
    expect(onPlane.z / onPlane.w).toBeLessThan(-0.95);
  });
});
