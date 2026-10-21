import { MISSIONS, TRIMS, type MissionId, type TrimId } from "./content";
import { basis, clamp, GRAVITY, MPH60, RIDE, wrapPi } from "./math";
import { barrierHit, CORK, corkPose, COURSE, courseBend, courseCar, courseLength, LINE_CLEAR, LINE_S, ribbonTouch, suctionEnvelope, suctionHere, surfaceAt, TRACK_DECK, vehicleHit } from "./world";

export type Result = {
  ok: boolean;
  title: string;
  detail: string;
};

export type Sim = {
  trim: TrimId;
  mission: MissionId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  rollRate: number;
  speed: number;
  grounded: boolean;
  latched: boolean;
  /** Stuck to the orange loop or corkscrew, not the McGregor arch. */
  toy: boolean;
  rail: "loop" | "screw" | "none";
  /** Free flight has caught the Möbius ribbon and should drive it. */
  onRibbon: boolean;
  /** Ignore the strip briefly after jumping off, so suction-off does not stick again. */
  ribbonCool: number;
  /** Distance along the coaster rail, meters. */
  along: number;
  /** Meters right of the ribbon center. */
  offset: number;
  /** Heading relative to the ribbon, radians. Positive noses left, same sign as pad steer. */
  nose: number;
  suction: boolean;
  air: number;
  crashed: boolean;
  result: Result | null;
  shake: number;
  gLong: number;
  boosting: boolean;
  lifting: boolean;
  /** Nose up +, commanded this step. */
  vecPitch: number;
  /** Nose left +, commanded this step. */
  vecYaw: number;
  /** Bank left +, the wheel/roll stick. */
  vecRoll: number;
  pitchRate: number;
  yawRate: number;
  /** 0–1 valve position. Rear is the diffuser. Corners point down. Nose pair points sideways. */
  jet: {
    fl: number;
    fr: number;
    rl: number;
    rr: number;
    yawL: number;
    yawR: number;
    rear: number;
  };
  timer: number;
  timing: boolean;
  finishedTime: number | null;
  chain: boolean;
  flip: number;
  invertReleased: boolean;
  /** 0 at the mouth of the half-loop, 1 at the 170° lip. */
  arc: number;
  /** Reached the inverted crown, so driving back down counts. */
  topped: boolean;
  sfx: "land" | "crash" | "success" | "fail" | null;
  objective: string;
  clock: number;
};

const SPAWN: Record<MissionId, { x: number; z: number }> = {
  kickflip: { x: 0, z: 18 },
  invert: { x: 0, z: -214 },
  drag: { x: 0, z: 62 },
  free: { x: 0, z: 62 },
  wheels: { x: 46, z: 120 },
};

export function createSim(trim: TrimId, mission: MissionId): Sim {
  const s = SPAWN[mission];
  const spec = TRIMS[trim];
  const missionSpec = MISSIONS.find((m) => m.id === mission)!;
  const sim: Sim = {
    trim,
    mission,
    x: s.x,
    y: RIDE,
    z: s.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    rollRate: 0,
    speed: 0,
    grounded: true,
    latched: false,
    toy: false,
    rail: "none",
    along: 0,
    onRibbon: false,
    ribbonCool: 0,
    offset: 0,
    nose: 0,
    suction: true,
    air: 1,
    crashed: false,
    result: null,
    shake: 0,
    gLong: 0,
    boosting: false,
    lifting: false,
    vecPitch: 0,
    vecYaw: 0,
    vecRoll: 0,
    pitchRate: 0,
    yawRate: 0,
    jet: { fl: 0, fr: 0, rl: 0, rr: 0, yawL: 0, yawR: 0, rear: 0 },
    timer: 0,
    timing: false,
    finishedTime: null,
    chain: false,
    flip: 0,
    invertReleased: false,
    arc: 0,
    topped: false,
    sfx: null,
    objective: objectiveFor(mission, spec.name, missionSpec.hint),
    clock: 0,
  };
  if (mission === "wheels") {
    const p = courseCar(0);
    sim.x = p.x;
    sim.y = p.y;
    sim.z = p.z;
    sim.yaw = p.yaw;
    sim.pitch = p.pitch;
    sim.roll = p.roll;
  }
  return sim;
}

function nearAng(prev: number, a: number) {
  while (a - prev > Math.PI) a -= Math.PI * 2;
  while (prev - a > Math.PI) a += Math.PI * 2;
  return a;
}

function poseOnRibbon(yaw: number, pitch: number, roll: number, nose: number, prevYaw: number) {
  if (Math.abs(nose) < 1e-4) return { yaw, pitch, roll };
  const road = basis(yaw, pitch, roll);
  const c = Math.cos(nose);
  const s = Math.sin(nose);
  const fx = road.fx * c - road.rx * s;
  const fy = road.fy * c - road.ry * s;
  const fz = road.fz * c - road.rz * s;
  const cp = Math.hypot(fx, fz);
  const outPitch = Math.atan2(fy, cp);
  const outYaw = nearAng(prevYaw, cp < 1e-3 ? prevYaw : Math.atan2(-fx, -fz));
  const flat = basis(outYaw, outPitch, 0);
  const outRoll = Math.atan2(
    road.ux * flat.rx + road.uy * flat.ry + road.uz * flat.rz,
    road.ux * flat.ux + road.uy * flat.uy + road.uz * flat.uz,
  );
  return { yaw: outYaw, pitch: outPitch, roll: nearAng(roll, outRoll) };
}

function stepCoaster(
  sim: Sim,
  throttle: number,
  steer: number,
  boost: boolean,
  spec: (typeof TRIMS)[TrimId],
  dt: number,
  guided: boolean,
  vecYaw: number,
  lift: boolean,
) {
  const prevSpeed = sim.speed;
  const here = courseCar(sim.along);
  const road = basis(here.yaw, here.pitch, here.roll);
  if (sim.mission === "free" && !sim.suction) {
    releaseRibbon(sim, road);
    return;
  }
  let a = throttle > 0 ? throttle * spec.drive * 0.62 : throttle * spec.brake;
  sim.boosting = false;
  if (boost && spec.boost > 0 && sim.air > 0 && throttle > 0) {
    a += spec.boost;
    sim.boosting = true;
  }
  a += -GRAVITY * road.fy;
  a -= sim.speed * 0.012 + sim.speed * Math.abs(sim.speed) * 0.00035;
  const stickG = 0;
  const holdG = (sim.suction ? spec.hold : 0.35) + stickG;
  const hereLimit = suctionHere(sim.along, holdG, GRAVITY);
  let cap = Math.min(spec.top, hereLimit.max);
  for (const d of [3, 6]) {
    cap = Math.min(cap, suctionHere(sim.along + d, holdG, GRAVITY).max);
  }
  sim.speed = clamp(sim.speed + a * dt, -30, cap);
  if (sim.suction && sim.speed > 4 && hereLimit.min > 6 && sim.speed < hereLimit.min * 0.82) {
    crash(sim, "Suction overloaded.");
    return;
  }
  sim.gLong = (sim.speed - prevSpeed) / Math.max(dt, 1e-4) / 9.81;
  sim.jet.rear = sim.boosting ? 1 : 0;
  burnJets(sim, spec, dt);

  if (guided) {
    sim.nose = 0;
    sim.offset *= Math.exp(-8 * dt);
  } else {
    const rocket = spec.id === "rocket";
    const wheel = rocket ? steer : clamp(steer + vecYaw, -1, 1);
    const reverse = sim.speed >= 0 ? 1 : -1;
    const sf = clamp(Math.abs(sim.speed) / 8, 0, 1);
    sim.nose += wheel * 2.25 * sf * reverse * dt;
    if (rocket && vecYaw) sim.nose += vecYaw * 0.95 * dt;
  }
  sim.vecRoll = steer;

  const nose = sim.nose;
  const advance = sim.speed * Math.cos(nose) * dt;
  if (!guided) sim.offset += -sim.speed * Math.sin(nose) * dt;
  const edge = COURSE.half - 0.8;
  if (Math.abs(sim.offset) > edge) {
    crash(sim, "Off the orange.");
    return;
  }

  const L = courseLength();
  const prev = sim.along;
  let next = prev + advance;
  let wrapped = false;
  if (next >= L) {
    next -= L;
    wrapped = true;
    sim.topped = true;
  }
  if (next < 0) next = 0;
  const crossed =
    advance > 0.05 &&
    ((!wrapped && prev < LINE_S && next >= LINE_S) || (wrapped && next >= LINE_S));
  sim.along = next;
  const p = courseCar(sim.along);
  const bend = courseBend(sim.along);
  const pressed = sim.speed * sim.speed * bend.kUp + GRAVITY * bend.uy;
  if (-pressed - holdG * GRAVITY > GRAVITY * 0.8) {
    crash(sim, "Off the orange.");
    return;
  }
  const frame = basis(p.yaw, p.pitch, p.roll);
  sim.x = p.x + frame.rx * sim.offset;
  sim.y = p.y + frame.ry * sim.offset;
  sim.z = p.z + frame.rz * sim.offset;
  const pose = guided ? p : poseOnRibbon(p.yaw, p.pitch, p.roll, sim.nose, sim.yaw);
  sim.yaw = pose.yaw;
  sim.pitch = pose.pitch;
  sim.roll = pose.roll;
  sim.grounded = true;
  sim.latched = p.wild;
  sim.toy = p.wild;
  sim.rail = p.wild ? (Math.abs(Math.sin(p.roll)) > 0.55 ? "screw" : "loop") : "none";
  if (p.uy < -0.65) sim.objective = "Underside.";
  else if (Math.abs(Math.sin(p.roll)) > 0.55) sim.objective = "The twist.";
  else if (p.wild && Math.abs(Math.sin(p.pitch)) > 0.65) sim.objective = "The loop.";
  else if (p.y > TRACK_DECK + 4) sim.objective = "Over the hill.";
  else if (!sim.timing) sim.objective = "To the line.";
  else sim.objective = "Lap running.";
  if (!crossed || sim.result || sim.mission !== "wheels") return;
  if (!sim.timing) {
    sim.timing = true;
    sim.timer = 0;
    sim.topped = false;
    sim.objective = "Clock running.";
    return;
  }
  if (sim.topped) {
    sim.finishedTime = sim.timer;
    sim.timing = false;
    finish(sim, { ok: true, title: `${sim.timer.toFixed(2)} s`, detail: "Both sides of the strip." }, "success");
  }
}

function objectiveFor(mission: MissionId, trimName: string, hint: string) {
  if (mission === "invert" && trimName === "Performance") {
    return "Suction holds. Reverse down.";
  }
  if (mission === "kickflip" && trimName === "Rocket") {
    return "Space lifts off the pad. One roll.";
  }
  if (mission === "kickflip" && trimName !== "Rocket") {
    return `${trimName} stays down. This one is Rocket.`;
  }
  return hint;
}

function finish(sim: Sim, result: Result, sfx: Sim["sfx"]) {
  if (sim.result) return;
  sim.result = result;
  sim.sfx = sfx;
  sim.boosting = false;
  sim.lifting = false;
  clearJet(sim);
  sim.shake = result.ok ? 0.25 : 0.7;
}

function crash(sim: Sim, detail: string) {
  sim.crashed = true;
  sim.vx = sim.vy = sim.vz = 0;
  sim.speed = 0;
  sim.rollRate = 0;
  finish(sim, { ok: false, title: "Crash", detail }, "crash");
}

function releaseRibbon(sim: Sim, road: ReturnType<typeof basis>) {
  const pop = 7;
  const c = Math.cos(sim.nose);
  const s = Math.sin(sim.nose);
  const fx = road.fx * c - road.rx * s;
  const fy = road.fy * c - road.ry * s;
  const fz = road.fz * c - road.rz * s;
  sim.x += road.ux * 1.5;
  sim.y += road.uy * 1.5;
  sim.z += road.uz * 1.5;
  sim.vx = fx * sim.speed + road.ux * pop;
  sim.vy = fy * sim.speed + road.uy * pop;
  sim.vz = fz * sim.speed + road.uz * pop;
  sim.onRibbon = false;
  sim.grounded = false;
  sim.latched = false;
  sim.toy = false;
  sim.rail = "none";
  sim.ribbonCool = 0.7;
  sim.objective = "Off the strip. Hover clear.";
}

function launch(sim: Sim) {
  const p = sim.pitch;
  const sp = sim.speed;
  const vy = Math.min(12, Math.max(-2, sp * Math.sin(p)));
  const vh = sp * Math.cos(Math.max(0, p));
  sim.vx = -Math.sin(sim.yaw) * vh;
  sim.vy = vy;
  sim.vz = -Math.cos(sim.yaw) * vh;
  sim.grounded = false;
  sim.latched = false;
  sim.rollRate = 0;
  if (sim.mission === "kickflip" && sim.z > -70) {
    sim.chain = true;
    sim.flip = 0;
  }
}

export function stepSim(
  sim: Sim,
  throttle: number,
  steer: number,
  boost: boolean,
  lift: boolean,
  dt: number,
  vecPitch = 0,
  vecYaw = 0,
  guided = false,
) {
  if (sim.result) return;
  sim.sfx = null;
  sim.clock += dt;
  if (sim.ribbonCool > 0) sim.ribbonCool = Math.max(0, sim.ribbonCool - dt);
  if (sim.mission === "wheels" && sim.timing && sim.finishedTime === null) sim.timer += dt;
  sim.shake *= Math.exp(-2.6 * dt);
  sim.vecPitch = vecPitch;
  sim.vecYaw = vecYaw;
  sim.vecRoll = 0;
  clearJet(sim);
  const spec = TRIMS[sim.trim];
  if (sim.mission === "wheels" || (sim.mission === "free" && sim.onRibbon)) {
    stepCoaster(sim, throttle, steer, boost, spec, dt, guided, vecYaw, lift);
    return;
  }

  if (sim.latched && !sim.suction) {
    detachCork(sim, sim.arc, "off");
    if (sim.result) return;
  }

  if (sim.latched) {
    stepLatched(sim, throttle, boost, spec, dt);
    return;
  }
  if (sim.grounded) {
    stepGround(sim, throttle, steer, boost, lift, vecPitch, vecYaw, spec, dt);
    return;
  }
  stepAir(sim, throttle, steer, boost, lift, vecPitch, vecYaw, spec, dt);
}

function clearJet(sim: Sim) {
  const j = sim.jet;
  j.fl = j.fr = j.rl = j.rr = j.yawL = j.yawR = j.rear = 0;
}

/** Rocket valves. Right-side down-jets bank the car left. Front down-jets raise the nose. */
function writeJets(
  sim: Sim,
  spec: (typeof TRIMS)[TrimId],
  boost: boolean,
  lift: boolean,
  steer: number,
  vecPitch: number,
  vecYaw: number,
) {
  const j = sim.jet;
  const air = sim.air > 0.01;
  j.rear = air && boost && spec.boost > 0 ? 1 : 0;
  if (!air || spec.lift <= 0) return;
  const space = lift ? 1 : 0;
  const noseUp = Math.max(0, vecPitch);
  const noseDown = Math.max(0, -vecPitch);
  const fireRight = Math.max(0, steer);
  const fireLeft = Math.max(0, -steer);
  j.fl = clamp(space + noseUp * 0.95 + fireLeft * 0.95, 0, 1);
  j.fr = clamp(space + noseUp * 0.95 + fireRight * 0.95, 0, 1);
  j.rl = clamp(space + noseDown * 0.95 + fireLeft * 0.95, 0, 1);
  j.rr = clamp(space + noseDown * 0.95 + fireRight * 0.95, 0, 1);
  j.yawL = clamp(Math.max(0, -vecYaw), 0, 1);
  j.yawR = clamp(Math.max(0, vecYaw), 0, 1);
}

function cornerAccel(sim: Sim, spec: (typeof TRIMS)[TrimId]) {
  const j = sim.jet;
  return (j.fl + j.fr + j.rl + j.rr) * (spec.lift / 4);
}

function burnJets(sim: Sim, spec: (typeof TRIMS)[TrimId], dt: number) {
  const j = sim.jet;
  const rear = j.rear > 0.2 ? 1 : 0;
  const corners = (j.fl + j.fr + j.rl + j.rr) / 4;
  const yaw = (j.yawL + j.yawR) * 0.5;
  if (spec.boost > 0) {
    const tank = spec.id === "rocket" ? 3 : 1;
    const flow = (rear + corners + yaw * 0.35) / 5.5 / tank;
    sim.air = Math.max(0, sim.air - flow * dt);
  }
  sim.boosting = rear > 0;
  sim.lifting = corners > 0.12;
}

function detachCork(sim: Sim, u: number, reason: "end" | "off") {
  const pose = corkPose(Math.min(1, Math.max(0, u)));
  sim.x = pose.x;
  sim.y = pose.y;
  sim.z = pose.z;
  sim.latched = false;
  sim.grounded = false;
  sim.lifting = false;
  const b = basis(0, pose.pitch, 0);
  if (reason === "end") {
    const exit = Math.max(sim.speed, 12);
    sim.yaw = Math.PI;
    sim.pitch = 0;
    sim.roll = Math.PI;
    sim.rollRate = 0;
    sim.vx = b.fx * exit;
    sim.vy = Math.max(2.4, b.fy * exit);
    sim.vz = b.fz * exit;
    sim.speed = exit;
    sim.invertReleased = true;
    sim.air = Math.max(sim.air, 0.85);
    sim.objective = "Off the lip, inverted. Roll upright.";
    return;
  }
  sim.yaw = 0;
  sim.pitch = pose.pitch;
  sim.roll = 0;
  sim.vx = b.fx * sim.speed + b.ux * 3.5;
  sim.vy = b.fy * sim.speed + b.uy * 3.5;
  sim.vz = b.fz * sim.speed + b.uz * 3.5;
  sim.invertReleased = false;
  if (sim.mission === "invert") {
    crash(sim, "Suction let go.");
  }
}

function leaveLoop(sim: Sim) {
  sim.latched = false;
  sim.grounded = true;
  sim.pitch = 0;
  sim.roll = 0;
  sim.yaw = 0;
  sim.y = RIDE;
  sim.x = 0;
  sim.z = CORK.z0 + 2.4;
  sim.vy = 0;
  sim.vx = 0;
  sim.speed = clamp(sim.speed, -9, 9);
  sim.vz = -sim.speed;
  if (!sim.topped) return;
  sim.topped = false;
  if (sim.mission === "invert") {
    finish(
      sim,
      {
        ok: true,
        title: "Up to 2 g.",
        detail: "Past vertical. Hung. Back down.",
      },
      "success",
    );
  } else if (sim.mission === "free") {
    finish(sim, { ok: true, title: "Full pad.", detail: "60. The line. The arch." }, "success");
  }
}

function stepLatched(
  sim: Sim,
  throttle: number,
  boost: boolean,
  spec: (typeof TRIMS)[TrimId],
  dt: number,
) {
  const prev = sim.speed;
  const theta = sim.arc * CORK.theta;
  let a = throttle > 0 ? throttle * spec.drive * 0.85 : throttle * spec.brake * 1.35;
  sim.boosting = false;
  if (boost && spec.boost > 0 && sim.air > 0 && throttle >= 0) {
    a += spec.boost;
    sim.boosting = true;
  }
  const gTan = -GRAVITY * Math.sin(theta);
  a += gTan;
  a -= sim.speed * Math.abs(sim.speed) * 0.04 + sim.speed * 0.08;
  const park = Math.abs(throttle) < 0.08 && Math.abs(sim.speed) < 1.2 && theta > 0.85;
  if (park) a = -sim.speed * 12;
  sim.speed = clamp(sim.speed + a * dt, -14, Math.min(spec.top, 42));
  sim.gLong = park ? 0 : (sim.speed - prev) / dt / 9.81;
  sim.jet.rear = sim.boosting ? 1 : 0;
  burnJets(sim, spec, dt);

  const length = CORK.radius * CORK.theta;
  sim.arc += (sim.speed / length) * dt;
  if (sim.arc < 0) {
    leaveLoop(sim);
    return;
  }
  if (sim.arc >= 1) {
    detachCork(sim, 1, "end");
    return;
  }
  if (sim.arc > 0.68) sim.topped = true;

  const pose = corkPose(sim.arc);
  sim.x = pose.x;
  sim.y = pose.y;
  sim.z = pose.z;
  sim.roll = 0;
  sim.pitch = pose.pitch;
  sim.yaw = 0;
  sim.grounded = true;
  sim.lifting = false;
  if (sim.topped && sim.speed >= 0) {
    sim.objective = "On the ceiling. Reverse, or off the lip.";
  }
}

function hop(sim: Sim, pitch: number) {
  const along = sim.speed;
  sim.grounded = false;
  sim.latched = false;
  sim.pitch = pitch;
  sim.roll = 0;
  sim.rollRate = 0;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  sim.vx = -Math.sin(sim.yaw) * along * cp;
  sim.vy = along * sp + 2.6;
  sim.vz = -Math.cos(sim.yaw) * along * cp;
  if (sim.mission === "kickflip" && sim.z > -70) {
    sim.chain = true;
    sim.flip = 0;
  }
  sim.objective = sim.mission === "wheels" ? "Airborne." : "Airborne. Space holds.";
}

function stepGround(
  sim: Sim,
  throttle: number,
  steer: number,
  boost: boolean,
  lift: boolean,
  vecPitch: number,
  vecYaw: number,
  spec: (typeof TRIMS)[TrimId],
  dt: number,
) {
  const rocket = spec.id === "rocket";
  if (!rocket) {
    throttle = clamp(throttle + vecPitch, -1, 1);
    steer = clamp(steer + vecYaw, -1, 1);
  }
  const surf = surfaceAt(sim.x, sim.z);
  const onCourse = sim.x > 28 && sim.x < 94 && sim.z < 130 && sim.z > -110;
  const off = Math.abs(sim.x) > 12 && !onCourse && surf.kind === "pad";
  const prev = sim.speed;
  let a = 0;
  if (throttle > 0) a = throttle * spec.drive * (off ? 0.45 : 1);
  else if (throttle < 0) a = throttle * spec.brake;
  sim.boosting = false;
  if (boost && spec.boost > 0 && sim.air > 0 && throttle >= 0) {
    a += spec.boost;
    sim.boosting = true;
  }
  const drag = sim.speed * 0.045 + sim.speed * Math.abs(sim.speed) * 0.00115;
  a -= Math.sign(sim.speed) * Math.abs(drag);
  if (off) a -= sim.speed * 0.6;
  sim.speed = clamp(sim.speed + a * dt, -14, spec.top);
  sim.gLong = (sim.speed - prev) / Math.max(dt, 1e-4) / 9.81;
  sim.jet.rear = sim.boosting ? 1 : 0;
  sim.vecRoll = steer;

  if (rocket) {
    writeJets(sim, spec, boost, lift, 0, vecPitch, vecYaw);
    const net = cornerAccel(sim, spec);
    if (net > 11) {
      const j = sim.jet;
      sim.pitchRate = (j.fl + j.fr - (j.rl + j.rr)) * 0.4;
      sim.yawRate = (j.yawR - j.yawL) * 0.5;
      burnJets(sim, spec, dt);
      hop(sim, surf.pitch);
      return;
    }
    sim.lifting = false;
    sim.boosting = sim.jet.rear > 0.2;
    const yaw = sim.jet.yawR - sim.jet.yawL;
    if (yaw !== 0) {
      const heading = sim.yaw;
      sim.yaw += yaw * 0.95 * dt;
      const side = yaw * 3.2 * dt;
      sim.x += -Math.cos(heading) * side;
      sim.z += Math.sin(heading) * side;
    }
  }

  burnJets(sim, spec, dt);

  const reverse = sim.speed >= 0 ? 1 : -1;
  const sf = clamp(Math.abs(sim.speed) / 8, 0, 1);
  sim.yaw += steer * 2.25 * sf * reverse * dt;

  const pitch = surf.pitch;
  const hspeed = sim.speed * Math.cos(pitch);
  sim.x += -Math.sin(sim.yaw) * hspeed * dt;
  sim.z += -Math.cos(sim.yaw) * hspeed * dt;

  if (
    sim.suction &&
    sim.z < CORK.z0 + 1.2 &&
    sim.z > CORK.z0 - 3.5 &&
    Math.abs(sim.x) < CORK.half * 0.82 &&
    sim.speed > 7 &&
    Math.abs(wrapPi(sim.yaw)) < 0.55
  ) {
    sim.latched = true;
    sim.toy = false;
    sim.arc = 0;
    sim.topped = false;
    sim.objective = "Latched. Suction holds, even stopped.";
    return;
  }

  const next = surfaceAt(sim.x, sim.z);
  const target = next.y + RIDE;
  if (next.kind === "void" || sim.y - target > 1.2) {
    launch(sim);
    return;
  }

  const hit = vehicleHit(sim.x, target, sim.z);
  if (hit) {
    crash(sim, `Into the ${hit}.`);
    return;
  }
  if (barrierHit(sim.x, target, sim.z)) {
    crash(sim, "Barrier.");
    return;
  }

  sim.y = target;
  sim.pitch = next.pitch;
  sim.roll += (0 - sim.roll) * Math.min(1, 10 * dt);
  sim.rollRate = 0;
  sim.vy = 0;
  sim.grounded = true;
  sim.lifting = false;
  sim.chain = false;
  trackDrag(sim, dt);
}

function trackDrag(sim: Sim, dt: number) {
  const zone = sim.z < 100 && sim.z > 28;
  if (!sim.timing && zone && sim.speed > 1.2 && sim.finishedTime === null && (sim.mission === "drag" || sim.mission === "free")) {
    sim.timing = true;
    sim.timer = 0;
  }
  if (sim.timing && sim.finishedTime === null && sim.mission !== "wheels") {
    sim.timer += dt;
    if (sim.speed >= MPH60) {
      sim.finishedTime = sim.timer;
      sim.timing = false;
      const spec = TRIMS[sim.trim];
      const t = sim.timer;
      const beatLive = t <= 0.81;
      const beatSpec = t <= spec.target + 0.015;
      if (sim.mission === "drag" || sim.mission === "free") {
        const title = beatLive ? "Under 0.81" : beatSpec ? "In spec" : "Out of spec";
        const detail =
          beatLive || beatSpec ? `${t.toFixed(2)} s.` : `${t.toFixed(2)} s. Spec is ${spec.target.toFixed(2)}.`;
        if (sim.mission === "drag") {
          finish(sim, { ok: beatSpec, title, detail }, beatSpec ? "success" : "fail");
        } else if (beatSpec) {
          sim.sfx = "success";
          sim.objective = `${t.toFixed(2)} s till 60 mph.`;
        }
      }
    }
  }
}

function stepAir(
  sim: Sim,
  _throttle: number,
  steer: number,
  boost: boolean,
  lift: boolean,
  vecPitch: number,
  vecYaw: number,
  spec: (typeof TRIMS)[TrimId],
  dt: number,
) {
  const rocket = spec.id === "rocket";
  if (!rocket) {
    steer = clamp(steer + vecYaw, -1, 1);
  }
  const b = basis(sim.yaw, sim.pitch, sim.roll);
  sim.boosting = false;
  sim.lifting = false;

  if (rocket) {
    writeJets(sim, spec, boost, lift, steer, vecPitch, vecYaw);
    burnJets(sim, spec, dt);
    const j = sim.jet;
    const net = cornerAccel(sim, spec);
    sim.vx += b.ux * net * dt;
    sim.vy += b.uy * net * dt;
    sim.vz += b.uz * net * dt;
    if (j.rear > 0) {
      const push = spec.boost;
      sim.vx += b.fx * push * dt;
      sim.vy += b.fy * push * dt;
      sim.vz += b.fz * push * dt;
    }
    const side = (j.yawR - j.yawL) * 9;
    sim.vx += -b.rx * side * dt;
    sim.vy += -b.ry * side * dt;
    sim.vz += -b.rz * side * dt;
    sim.pitchRate += vecPitch * 6.4 * dt;
    sim.rollRate += -steer * spec.roll * dt;
    sim.yawRate += vecYaw * 5.2 * dt;
    sim.vecRoll = steer;
  } else {
    if (boost && spec.boost > 0 && sim.air > 0) {
      const fx = -Math.sin(sim.yaw);
      const fz = -Math.cos(sim.yaw);
      sim.vx += fx * spec.boost * dt;
      sim.vz += fz * spec.boost * dt;
      sim.boosting = true;
      sim.jet.rear = 1;
    }
    burnJets(sim, spec, dt);
    if (spec.roll > 0) sim.rollRate += -steer * spec.roll * dt;
  }

  sim.vy -= GRAVITY * dt;
  if (sim.vy > (rocket ? 16 : 14)) sim.vy = rocket ? 16 : 14;

  sim.rollRate *= Math.exp(-2.1 * dt);
  const wrapped = wrapPi(sim.roll);
  if (Math.abs(steer) < 0.15 && Math.abs(wrapped) < 0.65) {
    sim.rollRate += -wrapped * 8 * dt;
  }
  sim.roll += sim.rollRate * dt;
  if (sim.chain) sim.flip += Math.abs(sim.rollRate) * dt;

  if (rocket) {
    sim.pitchRate *= Math.exp(-1.5 * dt);
    sim.yawRate *= Math.exp(-1.7 * dt);
    if (Math.abs(vecPitch) < 0.12 && Math.abs(wrapPi(sim.pitch)) < 0.5) {
      sim.pitchRate += -wrapPi(sim.pitch) * 2.5 * dt;
    }
    sim.pitch += sim.pitchRate * dt;
    sim.yaw += sim.yawRate * dt;
  } else {
    const level = Math.abs(sim.pitch) > 1.1 ? 0.45 : 1.7;
    sim.pitch += (0 - sim.pitch) * Math.min(1, dt * level);
  }

  const ox = sim.x;
  const oy = sim.y;
  const oz = sim.z;
  sim.x += sim.vx * dt;
  sim.y += sim.vy * dt;
  sim.z += sim.vz * dt;

  if (sim.mission === "free" && catchRibbon(sim, ox, oy, oz)) return;

  const b2 = basis(sim.yaw, sim.pitch, sim.roll);
  const fwdSp = sim.vx * b2.fx + sim.vy * b2.fy + sim.vz * b2.fz;
  sim.speed = fwdSp;
  sim.gLong = ((sim.jet.rear > 0 ? spec.boost : 0) + cornerAccel(sim, spec)) / 9.81;

  const wide = sim.ribbonCool > 0 || sim.y > TRACK_DECK - 1;
  const xLim = wide ? 420 : 80;
  const zHi = wide ? 280 : 150;
  const zLo = wide ? -900 : -540;
  if (sim.y < -4 || Math.abs(sim.x) > xLim || sim.z > zHi || sim.z < zLo) {
    crash(sim, "Left the pad.");
    return;
  }

  const next = surfaceAt(sim.x, sim.z);
  const floor = next.y + RIDE;
  if (next.kind !== "void" && sim.vy <= 0 && sim.y <= floor + 0.15) {
    land(sim, floor, next.pitch);
    return;
  }

  const bodyY = sim.y;
  const hit = vehicleHit(sim.x, bodyY, sim.z);
  if (hit) {
    crash(sim, `Too low. ${hit}.`);
    return;
  }
  if (barrierHit(sim.x, bodyY, sim.z)) {
    crash(sim, "Barrier.");
  }
}

function catchRibbon(sim: Sim, px: number, py: number, pz: number) {
  if (sim.ribbonCool > 0 || !sim.suction) return false;
  const hit = ribbonTouch(sim.x, sim.y, sim.z, px, py, pz);
  if (!hit) return false;
  const road = basis(hit.yaw, hit.pitch, hit.roll);
  const body = basis(sim.yaw, sim.pitch, sim.roll);
  const fwd = body.fx * road.fx + body.fy * road.fy + body.fz * road.fz;
  const side = body.fx * road.rx + body.fy * road.ry + body.fz * road.rz;
  sim.along = hit.s;
  sim.offset = hit.lateral;
  sim.nose = Math.atan2(-side, fwd);
  sim.speed = sim.vx * road.fx + sim.vy * road.fy + sim.vz * road.fz;
  sim.onRibbon = true;
  sim.grounded = true;
  sim.latched = false;
  const p = courseCar(sim.along);
  const frame = basis(p.yaw, p.pitch, p.roll);
  sim.x = p.x + frame.rx * sim.offset;
  sim.y = p.y + frame.ry * sim.offset;
  sim.z = p.z + frame.rz * sim.offset;
  const pose = poseOnRibbon(p.yaw, p.pitch, p.roll, sim.nose, sim.yaw);
  sim.yaw = pose.yaw;
  sim.pitch = pose.pitch;
  sim.roll = pose.roll;
  sim.vx = sim.vy = sim.vz = 0;
  sim.rollRate = 0;
  sim.pitchRate = 0;
  sim.yawRate = 0;
  sim.sfx = "land";
  sim.objective = "On the strip.";
  return true;
}

function land(sim: Sim, floor: number, pitch: number) {
  const upright = Math.abs(wrapPi(sim.roll)) < 0.8;
  const impact = sim.vy;
  const hard = impact < -15.5;
  sim.y = floor;
  sim.vx = 0;
  sim.vz = 0;
  sim.vy = 0;
  sim.grounded = true;
  sim.pitch = pitch;
  sim.rollRate = 0;
  sim.pitchRate = 0;
  sim.yawRate = 0;
  sim.speed = Math.max(0, sim.speed * 0.35);

  if (!upright) {
    crash(sim, "Roof first.");
    return;
  }
  if (hard) {
    crash(sim, "Too hard.");
    return;
  }

  sim.roll = 0;
  sim.shake = Math.min(0.55, Math.abs(impact) * 0.03 + 0.12);
  sim.sfx = "land";

  if (sim.chain && sim.mission === "kickflip") {
    const cleared = sim.z < LINE_CLEAR;
    const flipped = sim.flip > 5.6;
    sim.chain = false;
    if (cleared && flipped) {
      finish(
        sim,
        {
          ok: true,
          title: "Tony Hawk would be proud.",
          detail: "One roll. Over the line.",
        },
        "success",
      );
    } else if (cleared) {
      finish(
        sim,
        {
          ok: false,
          title: "Over. No roll.",
          detail: "Hold A or D through the line.",
        },
        "fail",
      );
    } else {
      finish(
        sim,
        {
          ok: false,
          title: "Short.",
          detail: "Down before the Model 3.",
        },
        "fail",
      );
    }
    return;
  }

  if (sim.invertReleased && (sim.mission === "invert" || sim.mission === "free")) {
    sim.invertReleased = false;
    if (sim.mission === "invert") {
      finish(
        sim,
        {
          ok: true,
          title: "Well, it worked.",
          detail: "Off the lip. Upright. Down.",
        },
        "success",
      );
    } else {
      finish(sim, { ok: true, title: "Full pad.", detail: "Off the lip. Upright. Down." }, "success");
    }
  }
}
