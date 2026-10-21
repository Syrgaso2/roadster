/** Shared flight basis. yaw 0 faces world −Z. +yaw turns the nose toward −X (left on a chase cam). */

export const GRAVITY = 14;
export const RIDE = 0.55;
export const MPH60 = 26.8224;

export function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

export function wrapPi(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function smooth(u: number) {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
}

export type Basis = {
  fx: number;
  fy: number;
  fz: number;
  ux: number;
  uy: number;
  uz: number;
  rx: number;
  ry: number;
  rz: number;
};

export function basis(yaw: number, pitch: number, roll: number): Basis {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);

  let fx = -sy;
  let fy = 0;
  let fz = -cy;
  let rx = cy;
  let ry = 0;
  let rz = -sy;
  let ux = 0;
  let uy = 1;
  let uz = 0;

  const f2x = fx * cp + ux * sp;
  const f2y = fy * cp + uy * sp;
  const f2z = fz * cp + uz * sp;
  const u2x = ux * cp - fx * sp;
  const u2y = uy * cp - fy * sp;
  const u2z = uz * cp - fz * sp;
  fx = f2x;
  fy = f2y;
  fz = f2z;
  ux = u2x;
  uy = u2y;
  uz = u2z;

  const u3x = ux * cr + rx * sr;
  const u3y = uy * cr + ry * sr;
  const u3z = uz * cr + rz * sr;
  ux = u3x;
  uy = u3y;
  uz = u3z;

  // right = forward × up
  rx = fy * uz - fz * uy;
  ry = fz * ux - fx * uz;
  rz = fx * uy - fy * ux;

  return { fx, fy, fz, ux, uy, uz, rx, ry, rz };
}

/** Mesh +X so the frame stays right-handed and the nose (+Z) matches forward. */
export function meshX(b: Basis) {
  return {
    x: b.uy * b.fz - b.uz * b.fy,
    y: b.uz * b.fx - b.ux * b.fz,
    z: b.ux * b.fy - b.uy * b.fx,
  };
}
