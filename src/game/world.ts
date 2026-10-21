import { basis, RIDE } from "./math";

/** McGregor half-loop: flat entry, past vertical, 170° and about 21 m. */
export const CORK = {
  z0: -258,
  radius: 11,
  theta: (170 * Math.PI) / 180,
  half: 3.2,
};

export type Veh = {
  id: string;
  name: string;
  z: number;
  len: number;
  wid: number;
  h: number;
};

/**
 * Demo order, driven nose-first: gold Cybercab, Cybertruck, Semi in the middle,
 * then Model Y and Model 3. The hop is off flat pavement — there is no ski jump.
 */
export const LINEUP: Veh[] = [
  { id: "cybercab", name: "Cybercab", z: -64, len: 3.4, wid: 1.9, h: 1.4 },
  { id: "cybertruck", name: "Cybertruck", z: -74, len: 5.8, wid: 2.1, h: 1.95 },
  { id: "semi", name: "Semi", z: -90, len: 9.5, wid: 2.6, h: 3.9 },
  { id: "modely", name: "Model Y", z: -106, len: 4.8, wid: 2, h: 1.72 },
  { id: "model3", name: "Model 3", z: -118, len: 4.6, wid: 1.9, h: 1.45 },
];

/** Land past the last bumper and the kickflip counts as cleared. */
export const LINE_CLEAR = -126;

export const BARRIER = { z0: -56, z1: -132, x: 5.1, h: 1.15, thick: 0.45 };

export type Surface = { y: number; pitch: number; kind: "pad" | "void" };

export function corkFrame(u: number) {
  const t = Math.max(0, Math.min(1, u));
  const theta = t * CORK.theta;
  const R = CORK.radius;
  const y = R * (1 - Math.cos(theta));
  const z = CORK.z0 - R * Math.sin(theta);
  const ny = Math.cos(theta);
  const nz = Math.sin(theta);
  return { theta, y, z, ny, nz };
}

/** Roller-coaster circuit. The rail sits on a steel trestle, clear of the ground. */
export const COURSE = { half: 3.3 };
export const TRACK_DECK = 6.4;
export const LINE_S = 18;

export type RailPoint = {
  x: number;
  y: number;
  z: number;
  ux: number;
  uy: number;
  uz: number;
  rx: number;
  ry: number;
  rz: number;
  half: number;
};

type Ang = { yaw: number; pitch: number; roll: number };
type Node = Ang & { s: number; x: number; y: number; z: number; hide: boolean; half: number; draw: boolean };

const LANE = 3.3;

type V3 = { x: number; y: number; z: number };

function vadd(a: V3, b: V3): V3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
function vsub(a: V3, b: V3): V3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function vmul(a: V3, s: number): V3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
function vdot(a: V3, b: V3) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function vcross(a: V3, b: V3): V3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function vnorm(a: V3): V3 {
  const m = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / m, y: a.y / m, z: a.z / m };
}
function vrot(v: V3, axis: V3, ang: number): V3 {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return vadd(vadd(vmul(v, c), vmul(vcross(axis, v), s)), vmul(axis, vdot(axis, v) * (1 - c)));
}
function nearAng(prev: number, ang: number) {
  let a = ang;
  while (a - prev > Math.PI) a -= Math.PI * 2;
  while (prev - a > Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Inclined clothoid loop. The circle is rolled about the direction of travel and
 * sheared so the exit sits beside the entrance — two different vertical planes —
 * instead of a wall of track across the lane.
 */
function pushShiftedLoop(nodes: Node[], rTop: number, rBot: number, incline: number, shift: number, advance: number, rejoin = true) {
  const a0 = nodes[nodes.length - 1];
  const flat = basis(a0.yaw, 0, 0);
  const F = vnorm({ x: flat.fx, y: 0, z: flat.fz });
  const U: V3 = { x: 0, y: 1, z: 0 };
  const Rgt = vnorm(vcross(F, U));
  const pts: V3[] = [{ x: a0.x, y: a0.y, z: a0.z }];
  let th = 0;
  let x = a0.x;
  let y = a0.y;
  let z = a0.z;
  const target = Math.PI * 2;
  const lean0 = vadd(vmul(U, Math.cos(incline)), vmul(Rgt, Math.sin(incline)));
  while (th < target - 1e-4) {
    const w = (1 + Math.cos(th)) * 0.5;
    const R = rTop + (rBot - rTop) * w * w;
    const ds = Math.min(1, Math.max(0.35, (target - th) * R));
    const dth = ds / R;
    const mid = Math.min(target, th + dth * 0.5);
    const tangent = vadd(vmul(F, Math.cos(mid)), vmul(lean0, Math.sin(mid)));
    const shear = (1 - Math.cos(mid)) / (target * R);
    const step = vadd(vmul(tangent, ds), vmul(vadd(vmul(Rgt, shift), vmul(F, advance)), shear * ds));
    x += step.x;
    y += step.y;
    z += step.z;
    th += dth;
    pts.push({ x, y, z });
  }
  let up = U;
  const frames: { p: V3; f: V3; u: V3 }[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const f = vnorm(vsub(next, prev));
    let side = vsub(up, vmul(f, vdot(up, f)));
    if (Math.hypot(side.x, side.y, side.z) < 1e-4) side = vsub(Rgt, vmul(f, vdot(Rgt, f)));
    up = vnorm(side);
    frames.push({ p: pts[i], f, u: up });
  }
  const last = frames[frames.length - 1];
  let targetUp = vsub(U, vmul(last.f, vdot(U, last.f)));
  if (Math.hypot(targetUp.x, targetUp.y, targetUp.z) > 1e-4) {
    targetUp = vnorm(targetUp);
    const twist = Math.atan2(vdot(vcross(last.u, targetUp), last.f), vdot(last.u, targetUp));
    for (let i = 1; i < frames.length; i++) {
      const a = -twist * (i / (frames.length - 1));
      frames[i].u = vnorm(vrot(frames[i].u, frames[i].f, a));
    }
  }
  const ease = Math.max(6, Math.floor(frames.length * 0.12));
  for (let i = 0; i < ease; i++) {
    const e = i / ease;
    const f = frames[i].f;
    let flatUp = vsub(U, vmul(f, vdot(U, f)));
    if (Math.hypot(flatUp.x, flatUp.y, flatUp.z) < 1e-4) continue;
    flatUp = vnorm(flatUp);
    frames[i].u = vnorm(vadd(vmul(frames[i].u, e), vmul(flatUp, 1 - e)));
  }
  let prev = { yaw: a0.yaw, pitch: a0.pitch, roll: a0.roll };
  let s = a0.s;
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i].f;
    const u = frames[i].u;
    const cp = Math.hypot(f.x, f.z);
    const pitch = Math.atan2(f.y, cp);
    const yaw = cp < 1e-3 ? prev.yaw : Math.atan2(-f.x, -f.z);
    const b = basis(nearAng(prev.yaw, yaw), nearAng(prev.pitch, pitch), 0);
    const roll = Math.atan2(vdot(u, { x: b.rx, y: b.ry, z: b.rz }), vdot(u, { x: b.ux, y: b.uy, z: b.uz }));
    const ang = { yaw: nearAng(prev.yaw, yaw), pitch: nearAng(prev.pitch, pitch), roll: nearAng(prev.roll, roll) };
    const p = frames[i].p;
    const prevP = frames[i - 1].p;
    s += Math.hypot(p.x - prevP.x, p.y - prevP.y, p.z - prevP.z);
    nodes.push({ s, x: p.x, y: p.y, z: p.z, yaw: ang.yaw, pitch: ang.pitch, roll: ang.roll, hide: false, half: LANE, draw: true });
    prev = ang;
  }
  flatten(nodes);
  const end = nodes[nodes.length - 1];
  if (!rejoin) return;
  const lat = (end.x - a0.x) * Rgt.x + (end.y - a0.y) * Rgt.y + (end.z - a0.z) * Rgt.z;
  if (Math.abs(lat) < 1.2) return;
  const length = Math.max(30, Math.abs(lat) * 3.3);
  const amp = (lat * Math.PI) / (2 * length);
  pushSeg(nodes, length, (t, base) => ({ ...base, yaw: base.yaw + Math.sin(t * Math.PI) * amp }));
}

function flatten(nodes: Node[]) {
  const tail = nodes[nodes.length - 1];
  const wrapped = tail.roll - Math.round(tail.roll / (Math.PI * 2)) * Math.PI * 2;
  if (Math.abs(tail.pitch) < 0.04 && Math.abs(wrapped) < 0.12) return;
  const pitch0 = tail.pitch;
  const rollFix = Math.abs(wrapped) < 0.12 ? 0 : wrapped;
  const length = Math.max(36, Math.abs(rollFix) * 22);
  pushSeg(nodes, length, (u, base) => ({
    yaw: base.yaw,
    pitch: pitch0 * (1 - u),
    roll: base.roll - rollFix * u,
  }));
}

function flatRight(n: Node): V3 {
  const b = basis(n.yaw, 0, 0);
  return vnorm({ x: b.rx, y: 0, z: b.rz });
}

function pushRejoin(nodes: Node[], home: Node, right: V3) {
  const end = nodes[nodes.length - 1];
  const lat = (end.x - home.x) * right.x + (end.z - home.z) * right.z;
  if (Math.abs(lat) < 1.4) return;
  const length = Math.max(34, Math.abs(lat) * 3.1);
  const amp = (lat * Math.PI) / (2 * length);
  pushSeg(nodes, length, (t, base) => ({ ...base, yaw: base.yaw + Math.sin(t * Math.PI) * amp }));
}

function rollTo(turns: number) {
  return (u: number, a0: Ang) => ({ ...a0, roll: a0.roll + u * turns * Math.PI });
}

function pushSeg(
  nodes: Node[],
  length: number,
  angAt: (u: number, a0: Ang) => Ang,
  hide?: (u: number) => boolean,
  halfAt?: (u: number) => number,
) {
  const a0 = nodes[nodes.length - 1];
  const base: Ang = { yaw: a0.yaw, pitch: a0.pitch, roll: a0.roll };
  const n = Math.max(2, Math.ceil(length / 1.1));
  const ds = length / n;
  for (let i = 1; i <= n; i++) {
    const prev = nodes[nodes.length - 1];
    const u = i / n;
    const ang = angAt(u, base);
    const b = basis(ang.yaw, ang.pitch, ang.roll);
    nodes.push({
      s: prev.s + ds,
      x: prev.x + b.fx * ds,
      y: prev.y + b.fy * ds,
      z: prev.z + b.fz * ds,
      yaw: ang.yaw,
      pitch: ang.pitch,
      roll: ang.roll,
      hide: hide ? hide(u) : false,
      half: halfAt ? halfAt(u) : LANE,
      draw: true,
    });
  }
}

function hold(_u: number, a0: Ang): Ang {
  return a0;
}

function rise(amp: number) {
  return (u: number, a0: Ang) => ({ ...a0, pitch: a0.pitch + Math.sin(u * Math.PI) * amp });
}

function fall(amp: number) {
  return (u: number, a0: Ang) => ({ ...a0, pitch: a0.pitch - Math.sin(u * Math.PI) * amp });
}

function bank(dir: number) {
  return (u: number, a0: Ang) => ({
    yaw: a0.yaw + dir * u * Math.PI,
    pitch: a0.pitch,
    roll: a0.roll + Math.sin(u * Math.PI) * 1.15 * (dir < 0 ? 1 : -1),
  });
}

function pushCorkscrew(nodes: Node[], radius: number, advance: number) {
  const a0 = nodes[nodes.length - 1];
  const flat = basis(a0.yaw, 0, 0);
  const F = vnorm({ x: flat.fx, y: 0, z: flat.fz });
  const Rt = vnorm({ x: flat.rx, y: 0, z: flat.rz });
  const Up: V3 = { x: 0, y: 1, z: 0 };
  const turns = Math.PI * 2;
  const ease = 0.16;
  const n = Math.max(8, Math.ceil((advance + turns * radius) / 1.05));
  const pts: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const th = u * turns;
    let e = 1;
    if (u < ease) {
      const t = u / ease;
      e = t * t * (3 - 2 * t);
    } else if (u > 1 - ease) {
      const t = (1 - u) / ease;
      e = t * t * (3 - 2 * t);
    }
    const arm = radius * e;
    pts.push({
      x: a0.x + F.x * advance * u + Rt.x * arm * Math.sin(th) + Up.x * arm * (1 - Math.cos(th)),
      y: a0.y + F.y * advance * u + Rt.y * arm * Math.sin(th) + Up.y * arm * (1 - Math.cos(th)),
      z: a0.z + F.z * advance * u + Rt.z * arm * Math.sin(th) + Up.z * arm * (1 - Math.cos(th)),
    });
  }
  let prev = { yaw: a0.yaw, pitch: a0.pitch, roll: a0.roll };
  let s = a0.s;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[i - 1];
    const ahead = pts[Math.min(pts.length - 1, i + 1)];
    const f = vnorm(vsub(ahead, q));
    const cp = Math.hypot(f.x, f.z);
    const pitch = Math.atan2(f.y, cp);
    const yaw = cp < 1e-3 ? prev.yaw : Math.atan2(-f.x, -f.z);
    const th = (i / n) * turns;
    const ang = {
      yaw: nearAng(prev.yaw, yaw),
      pitch: nearAng(prev.pitch, pitch),
      roll: nearAng(prev.roll, a0.roll + th),
    };
    s += Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    nodes.push({ s, x: p.x, y: p.y, z: p.z, yaw: ang.yaw, pitch: ang.pitch, roll: ang.roll, hide: false, half: LANE, draw: true });
    prev = ang;
  }
}

function levelPitch(nodes: Node[]) {
  const tail = nodes[nodes.length - 1];
  if (Math.abs(tail.pitch) < 0.04) return;
  const pitch0 = tail.pitch;
  pushSeg(nodes, 16, (u, base) => ({
    yaw: base.yaw,
    pitch: pitch0 * (1 - u),
    roll: base.roll,
  }));
}

function buildCourse(returnLen: number): Node[] {
  const nodes: Node[] = [{ s: 0, x: 46, y: TRACK_DECK, z: 120, yaw: 0, pitch: 0, roll: 0, hide: false, half: LANE, draw: true }];
  pushSeg(nodes, 18, hold);
  pushSeg(nodes, 44, rise(0.55));
  pushSeg(nodes, 44, fall(0.55));
  const home = nodes[nodes.length - 1];
  const homeR = flatRight(home);
  pushShiftedLoop(nodes, 16, 34, 0.58, 26, 22, false);
  pushSeg(nodes, 8, hold);
  pushSeg(nodes, 32, rise(0.5));
  pushShiftedLoop(nodes, 14, 30, -0.64, -36, 24, false);
  pushSeg(nodes, 8, hold);
  pushSeg(nodes, 32, fall(0.5));
  pushShiftedLoop(nodes, 13, 28, 0.55, 22, 18, false);
  pushRejoin(nodes, home, homeR);
  pushRejoin(nodes, home, homeR);
  pushSeg(nodes, 10, hold);
  pushSeg(nodes, 40, rise(0.58));
  pushSeg(nodes, 88, rollTo(1));
  pushSeg(nodes, 22, hold);
  pushSeg(nodes, 16, (u, a0) => ({ ...a0, pitch: a0.pitch + Math.sin(u * Math.PI * 2) * 0.16 }));
  pushCorkscrew(nodes, 14, 120);
  pushSeg(nodes, 10, hold);
  pushSeg(nodes, 40, fall(0.58));
  pushSeg(nodes, 22 * Math.PI, bank(-1));
  levelPitch(nodes);
  pushSeg(nodes, returnLen, hold);
  pushSeg(nodes, 22 * Math.PI, bank(-1));
  levelPitch(nodes);
  pushSeg(nodes, 12, hold);
  return nodes;
}

let cached: Node[] | null = null;

function courseNodes(): Node[] {
  if (cached) return cached;
  const a = buildCourse(80);
  const b = buildCourse(140);
  const za = a[a.length - 1].z;
  const zb = b[b.length - 1].z;
  const target = a[0].z;
  const len = 80 + ((target - za) * 60) / (zb - za || 1);
  const nodes = buildCourse(Math.max(20, len));
  const end = nodes[nodes.length - 1];
  const start = nodes[0];
  const n = Math.min(18, nodes.length - 2);
  for (let i = 0; i < n; i++) {
    const u = (i + 1) / n;
    const k = u * u;
    const node = nodes[nodes.length - n + i];
    node.x += (start.x - end.x) * k;
    node.y += (start.y - end.y) * k;
    node.z += (start.z - end.z) * k;
  }
  cached = sealMobius(nodes);
  return cached;
}

function sealMobius(nodes: Node[]): Node[] {
  const start = nodes[0];
  const end = nodes[nodes.length - 1];
  const twist = end.roll - start.roll;
  const turns = Math.round(twist / Math.PI);
  const even = ((turns % 2) + 2) % 2 === 0;
  const odd = even ? turns + Math.sign(turns || 1) : turns;
  const want = odd * Math.PI;
  const extra = want - twist;
  const length = Math.max(1, end.s);
  if (Math.abs(extra) > 1e-3) {
    for (const node of nodes) node.roll += (extra * node.s) / length;
  }
  const copy: Node[] = [];
  for (let i = 1; i < nodes.length; i++) {
    const node = nodes[i];
    copy.push({ ...node, s: node.s + length, roll: node.roll + want, draw: false });
  }
  return nodes.concat(copy);
}

function sampleNode(s: number) {
  const nodes = courseNodes();
  const L = nodes[nodes.length - 1].s;
  let t = s % L;
  if (t < 0) t += L;
  let lo = 0;
  let hi = nodes.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (nodes[mid].s <= t) lo = mid;
    else hi = mid;
  }
  const a = nodes[lo];
  const b = nodes[hi];
  const u = (t - a.s) / Math.max(1e-4, b.s - a.s);
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    z: a.z + (b.z - a.z) * u,
    yaw: a.yaw + (b.yaw - a.yaw) * u,
    pitch: a.pitch + (b.pitch - a.pitch) * u,
    roll: a.roll + (b.roll - a.roll) * u,
  };
}

export function courseLength() {
  const nodes = courseNodes();
  return nodes[nodes.length - 1].s;
}

export function courseBend(s: number) {
  const ds = 1.6;
  const a = courseCar(s - ds);
  const b = courseCar(s);
  const c = courseCar(s + ds);
  const ax = b.x - a.x;
  const ay = b.y - a.y;
  const az = b.z - a.z;
  const cx = c.x - b.x;
  const cy = c.y - b.y;
  const cz = c.z - b.z;
  const la = Math.hypot(ax, ay, az) || 1;
  const lc = Math.hypot(cx, cy, cz) || 1;
  const span = (la + lc) * 0.5;
  const up = basis(b.yaw, b.pitch, b.roll);
  const kUp = ((cx / lc - ax / la) * up.ux + (cy / lc - ay / la) * up.uy + (cz / lc - az / la) * up.uz) / span;
  return { kUp, uy: up.uy };
}

function suctionAt(s: number, hold: number, gravity: number) {
  const { kUp, uy } = courseBend(s);
  const need = -hold - gravity * uy;
  let vMax = 140;
  let vMin = 0;
  if (kUp > 0.004) {
    if (need > 0) vMin = Math.sqrt(need / kUp);
  } else if (kUp < -0.004) {
    vMax = need >= 0 ? 0 : Math.sqrt(Math.max(0, need / kUp)) * 0.9;
  } else if (gravity * uy < -hold) {
    vMax = 0;
  }
  return { min: vMin, max: Math.max(0, vMax) };
}

/** Fan limit at this exact point, with no lookahead. */
export function suctionHere(s: number, holdG: number, gravity: number) {
  return suctionAt(s, Math.max(0, holdG) * gravity, gravity);
}
export function suctionEnvelope(s: number, holdG: number, gravity: number, speed = 30) {
  const hold = Math.max(0, holdG) * gravity;
  const here = suctionAt(s, hold, gravity);
  let vMax = here.max;
  let vMin = here.min;
  const horizon = 320;
  const brake = 16;
  for (let d = 4; d <= horizon; d += 4) {
    const ahead = suctionAt(s + d, hold, gravity);
    vMin = Math.max(vMin, ahead.min);
    const allow = Math.sqrt(ahead.max * ahead.max + 2 * brake * d);
    vMax = Math.min(vMax, allow);
  }
  return { min: vMin, max: Math.max(0, vMax) };
}

export function courseCar(s: number) {
  const p = sampleNode(s);
  const b = basis(p.yaw, p.pitch, p.roll);
  return {
    x: p.x + b.ux * RIDE,
    y: p.y + b.uy * RIDE,
    z: p.z + b.uz * RIDE,
    yaw: p.yaw,
    pitch: p.pitch,
    roll: p.roll,
    uy: b.uy,
    wild: p.y > TRACK_DECK + 3.6 || Math.abs(Math.sin(p.pitch)) > 0.55 || Math.abs(Math.sin(p.roll)) > 0.45,
  };
}

export function courseRibbons(): RailPoint[][] {
  const runs: RailPoint[][] = [];
  let cur: RailPoint[] = [];
  const flush = () => {
    if (cur.length > 1) runs.push(cur);
    cur = [];
  };
  for (const p of courseNodes()) {
    if (p.hide || !p.draw) {
      flush();
      continue;
    }
    const b = basis(p.yaw, p.pitch, p.roll);
    cur.push({ x: p.x, y: p.y, z: p.z, ux: b.ux, uy: b.uy, uz: b.uz, rx: b.rx, ry: b.ry, rz: b.rz, half: p.half });
  }
  flush();
  for (const run of runs) {
    const a = run[0];
    const b = run[run.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 2) continue;
    run.push({
      x: a.x,
      y: a.y,
      z: a.z,
      ux: -a.ux,
      uy: -a.uy,
      uz: -a.uz,
      rx: -a.rx,
      ry: -a.ry,
      rz: -a.rz,
      half: a.half,
    });
  }
  return runs;
}

export function courseLine() {
  return sampleNode(LINE_S);
}

/** Free-flight contact with either face of the Möbius ribbon. */
export function ribbonTouch(
  x: number,
  y: number,
  z: number,
  px: number,
  py: number,
  pz: number,
): { s: number; lateral: number; yaw: number; pitch: number; roll: number } | null {
  const nodes = courseNodes();
  let best: { score: number; s: number; lateral: number; yaw: number; pitch: number; roll: number } | null = null;
  for (const n of nodes) {
    if (n.hide) continue;
    const b = basis(n.yaw, n.pitch, n.roll);
    const dx = x - n.x;
    const dy = y - n.y;
    const dz = z - n.z;
    const lateral = dx * b.rx + dy * b.ry + dz * b.rz;
    const normal = dx * b.ux + dy * b.uy + dz * b.uz;
    const along = dx * b.fx + dy * b.fy + dz * b.fz;
    if (Math.abs(lateral) > n.half - 0.15) continue;
    if (Math.abs(along) > 1.35) continue;
    const prevN = (px - n.x) * b.ux + (py - n.y) * b.uy + (pz - n.z) * b.uz;
    const approach = normal - prevN;
    const close = normal < 0.82 && normal > -0.25 && approach < 0.2;
    const crossed = prevN > 0.2 && normal < 0.4 && approach < 0;
    if (!close && !crossed) continue;
    const score = Math.abs(normal) + Math.abs(along) * 0.2 + (normal < 0 ? 0.4 : 0);
    if (best && score >= best.score) continue;
    best = { score, s: n.s, lateral, yaw: n.yaw, pitch: n.pitch, roll: n.roll };
  }
  return best;
}
export function corkPose(u: number) {
  const f = corkFrame(u);
  return {
    x: 0,
    y: f.y + f.ny * RIDE,
    z: f.z + f.nz * RIDE,
    roll: 0,
    pitch: f.theta,
    roadY: f.y,
    bank: f.theta,
    theta: f.theta,
  };
}

export function surfaceAt(x: number, z: number): Surface {
  if (Math.abs(x) < 90 && z < 160 && z > -560) {
    return { y: 0, pitch: 0, kind: "pad" };
  }
  return { y: -8, pitch: 0, kind: "void" };
}

export function vehicleHit(x: number, y: number, z: number): string | null {
  for (const v of LINEUP) {
    if (Math.abs(z - v.z) > v.len * 0.5 + 1.35) continue;
    if (Math.abs(x) > v.wid * 0.5 + 0.85) continue;
    if (y > v.h + 0.35) continue;
    return v.name;
  }
  return null;
}

export function barrierHit(x: number, y: number, z: number): boolean {
  if (y > BARRIER.h + 0.45) return false;
  if (z > BARRIER.z0 || z < BARRIER.z1) return false;
  const ax = Math.abs(x);
  return Math.abs(ax - BARRIER.x) < BARRIER.thick + 0.85;
}
