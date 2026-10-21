import { TRIMS } from "./content";
import { clamp, GRAVITY, wrapPi } from "./math";
import type { Sim } from "./sim";
import { CORK, suctionEnvelope } from "./world";

export type PilotCmd = {
  throttle: number;
  steer: number;
  boost: boolean;
  lift: boolean;
  vecPitch: number;
  vecYaw: number;
  suction: boolean;
  label: string;
  why: string;
  plan: number;
};

export type Pilot = {
  label: string;
  last: PilotCmd;
  reset: () => void;
  think: (sim: Sim, dt?: number) => PilotCmd;
};

const IDLE: PilotCmd = {
  throttle: 0,
  steer: 0,
  boost: false,
  lift: false,
  vecPitch: 0,
  vecYaw: 0,
  suction: true,
  label: "FSD",
  why: "",
  plan: 0,
};

function lane(sim: Sim) {
  const targetYaw = clamp(sim.x * 0.18, -0.4, 0.4);
  return clamp((targetYaw - wrapPi(sim.yaw)) * 4.4, -1, 1);
}

function holdSpeed(sim: Sim, want: number) {
  return clamp((want - sim.speed) * 0.28, -1, 1);
}

function narrate(sim: Sim, phase: string, cmd: PilotCmd) {
  const kmh = Math.round(Math.abs(sim.speed) * 0.36) * 10;
  const air = Math.round(sim.air * 100);
  const alt = Math.max(0, Math.round(sim.y - 0.55));
  const hold = TRIMS[sim.trim].hold;
  if (phase === "sprint") return kmh < 96 ? `${kmh} km/h. Nozzles open until 60.` : `${kmh} km/h. 60 is done.`;
  if (phase === "charge") {
    return cmd.throttle < 0
      ? `${kmh} km/h is too fast for the hop. Braking.`
      : `${kmh} km/h. Air ${air}%. Saving the rest for the landing.`;
  }
  if (phase === "stunt") {
    if (sim.mission === "kickflip" && sim.flip < 6.2 && alt > 6) return `${alt} m. Roll now. The fans catch us after.`;
    if (alt > 5 && sim.z > -132) return `${alt} m. Holding height until the Semi is behind.`;
    return `${alt} m. Corner jets only, so the landing stays soft.`;
  }
  if (phase === "recover") return sim.vy < -2 ? `Coming down. Feathering lift under 1 g.` : `Level. Setting the wheels down.`;
  if (phase === "toArch") return `${kmh} km/h, on the center. The arch is ahead.`;
  if (phase === "stick") return `Past vertical. ${hold} g of fan. Holding so you can see it.`;
  if (phase === "rewind" || phase === "reverse") return `Back down the arch. Fans stay sealed. Nozzles off.`;
  if (phase === "climb") {
    return sim.arc > 0.78 ? `Over the lip, inverted. Roll upright before the ground.` : `On the arch. ${hold} g is enough to stay stuck.`;
  }
  if (phase === "right") return `Inverted. Roll first, then a short hover so it lands flat.`;
  if (phase === "bypass") return `Lineup is in the lane. Wide, then back to the center.`;
  if (phase === "feint") return `Short run at the arch, then back. This trim does not fly the lip.`;
  if (phase === "encore") return air > 8 ? `Stopped. Last of the air on yaw and nose, then down.` : `Tank nearly empty. Setting down.`;
  if (phase === "return") return `Too deep. Reversing to the mouth of the arch.`;
  if (Math.abs(sim.speed) < 2) return `Parked on the center line. Holding.`;
  return `${kmh} km/h. Nose back to the lane.`;
}

/** Positive steer rolls toward upright when the car is banked. */
function levelRoll(sim: Sim) {
  const r = wrapPi(sim.roll);
  if (Math.abs(r) < 0.22) return 0;
  return clamp(r * 1.7, -1, 1);
}

function levelPitch(sim: Sim) {
  const p = wrapPi(sim.pitch);
  if (Math.abs(p) < 0.12) return 0;
  return clamp(-p * 1.15, -1, 1);
}

/** Hold just past vertical, under the crown, so suction can be seen before the full loop. */
function stickThrottle(sim: Sim) {
  const drive = TRIMS[sim.trim].drive * 0.85;
  const theta = sim.arc * CORK.theta;
  const hold = (GRAVITY * Math.sin(theta)) / Math.max(drive, 1);
  if (sim.arc > 0.64) return -1;
  if (sim.arc >= 0.57) {
    if (Math.abs(sim.speed) < 1.15) return 0;
    if (sim.speed > 0) return -0.55;
    return clamp(hold + 0.2, 0, 1);
  }
  const want = sim.arc < 0.42 ? 7.5 : 2.2;
  if (sim.speed > want + 1.4) return sim.speed > 11 ? -0.9 : -0.5;
  if (sim.speed < want - 0.5) return clamp(hold + 0.32, 0.25, 1);
  return clamp(hold + 0.06, 0.15, 1);
}

export function createPilot(): Pilot {
  let phase = "idle";
  let t = 0;
  let wasAir = false;
  let backing = false;
  let trick = -1;
  let rolledBack = false;
  let suctionShown = false;
  let held = 0;
  let label = "FSD";
  let last = IDLE;
  let live: Sim | null = null;

  function reset() {
    phase = "idle";
    t = 0;
    wasAir = false;
    backing = false;
    trick = -1;
    rolledBack = false;
    suctionShown = false;
    held = 0;
    label = "FSD";
    last = IDLE;
  }

  function go(next: string) {
    if (next === "stick") held = 0;
    phase = next;
    t = 0;
    wasAir = false;
  }

  function out(partial: Partial<PilotCmd>): PilotCmd {
    const cmd = { ...IDLE, ...partial };
    if (!cmd.why && live) cmd.why = narrate(live, phase, cmd);
    label = cmd.label;
    last = cmd;
    return cmd;
  }

  function think(sim: Sim, dt = 1 / 60): PilotCmd {
    live = sim;
    if (sim.result) return out({ label: sim.result.ok ? "FSD · done" : "FSD · again" });
    t += dt;
    if (!sim.grounded && !sim.latched) wasAir = true;
    const rocket = sim.trim === "rocket";
    const canBoost = TRIMS[sim.trim].boost > 0;

    if (sim.mission === "wheels") {
      const spec = TRIMS[sim.trim];
      const fans = suctionEnvelope(sim.along, spec.hold, GRAVITY, sim.speed);
      const limit = fans.max * 0.92;
      const target = Math.min(spec.top * 0.98, Math.max(0, limit));
      const braking = sim.speed > target + 1.2;
      const gas = canBoost && !braking && sim.air > 0.04 && sim.speed < target - 3;
      const dry = canBoost && sim.air <= 0.04;
      const loaded = fans.max < spec.top * 0.72;
      const why = gas
        ? `${Math.round(sim.speed * 3.6)} km/h. 80 kN until the next bend, then the valves close.`
        : dry
          ? `Tank empty. Motors and the fans from here.`
          : braking
            ? `${Math.round(target * 3.6)} km/h is the limit into that crest. Easing off.`
            : loaded
              ? `The bend loads the car. Fans are what keep it on the strip.`
              : `${Math.round(sim.speed * 3.6)} km/h. On the line. The fans have margin.`;
      const label = gas ? "FSD · cold gas" : dry ? "FSD · tank spent" : braking ? "FSD · easing off" : loaded ? "FSD · suction" : "FSD · the line";
      return out({
        throttle: braking ? -0.9 : sim.speed < target - 1.5 ? 1 : 0.35,
        steer: 0,
        boost: gas,
        lift: false,
        suction: true,
        label,
        why,
        plan: target,
      });
    }

    if (phase === "idle") {
      if (sim.latched) go(sim.mission === "invert" && !suctionShown ? "stick" : rocket ? "climb" : "reverse");
      else if (sim.invertReleased) go("right");
      else if (!sim.grounded && (sim.mission === "kickflip" || sim.chain)) go("stunt");
      else if (sim.mission === "invert") go("toArch");
      else if (sim.mission === "kickflip") go("charge");
      else go("sprint");
    }

    if (
      sim.latched &&
      phase !== "climb" &&
      phase !== "reverse" &&
      phase !== "stick" &&
      phase !== "rewind"
    ) {
      go(sim.mission === "invert" && !suctionShown ? "stick" : rocket ? "climb" : "reverse");
    }
    if (sim.invertReleased && !sim.grounded && phase !== "right") go("right");

    if (phase === "sprint") {
      const done = sim.finishedTime !== null || sim.z < 24;
      if (done && sim.mission !== "drag") {
        go(!rocket && sim.mission === "free" ? "bypass" : "charge");
      } else {
        return out({
          throttle: 1,
          steer: lane(sim),
          boost: canBoost,
          suction: true,
          label: "FSD · straight to 60",
        });
      }
    }

    if (phase === "bypass") {
      const past = sim.z < -148;
      const home = past && Math.abs(sim.x) < 1.4 && Math.abs(wrapPi(sim.yaw)) < 0.35;
      if (sim.z < -190 && home) go("toArch");
      else {
        const targetX = past ? 0 : 8.2;
        const aim = clamp((sim.x - targetX) * 0.2, -0.55, 0.55);
        return out({
          throttle: holdSpeed(sim, past ? 16 : 20),
          steer: clamp((aim - wrapPi(sim.yaw)) * 4.2, -1, 1),
          boost: false,
          suction: true,
          label: past ? "FSD · in toward the arch" : "FSD · around the line",
        });
      }
    }

    if (phase === "stick") {
      const showing = sim.arc > 0.55 && sim.arc < 0.66 && Math.abs(sim.speed) < 1.35;
      if (showing) held += dt;
      else if (held < 0.2) held = 0;
      if (held > 1.8) go("rewind");
      else {
        return out({
          throttle: stickThrottle(sim),
          steer: 0,
          boost: false,
          suction: true,
          label: showing ? "FSD · suction holds" : "FSD · show suction",
        });
      }
    }

    if (phase === "rewind") {
      if (!sim.latched) {
        suctionShown = true;
        go("toArch");
      } else {
        return out({
          throttle: -1,
          steer: 0,
          boost: false,
          suction: true,
          label: "FSD · down, then the arch",
        });
      }
    }

    if (phase === "feint") {
      if (!rolledBack && sim.z < -228) rolledBack = true;
      if (rolledBack && sim.z > -216 && sim.speed > -2) go("toArch");
      else {
        return out({
          throttle: rolledBack ? (sim.z > -218 ? 0.25 : -1) : 0.7,
          steer: lane(sim),
          boost: false,
          suction: true,
          label: rolledBack ? "FSD · rolls down once" : "FSD · run at the arch",
        });
      }
    }

    if (phase === "charge") {
      if (!rocket && sim.mission === "kickflip") {
        return out({
          throttle: sim.speed > 0.8 ? -1 : 0,
          steer: lane(sim),
          suction: true,
          label: "FSD · Rocket only",
        });
      }
      const cap = sim.mission === "free" ? 34 : 52;
      const braking = sim.speed > cap && sim.z > -8;
      const ready =
        rocket &&
        sim.grounded &&
        sim.z < 6 &&
        sim.z > -12 &&
        sim.speed > (sim.mission === "free" ? 26 : 42) &&
        sim.speed < cap + 8;
      const jumped = !sim.grounded && wasAir;
      if (ready) go("stunt");
      else if (jumped) go("stunt");
      else {
        return out({
          throttle: braking ? -0.85 : 1,
          steer: lane(sim),
          boost: canBoost && !braking && sim.speed < cap - 10 && sim.z > 10 && sim.air > 0.75,
          suction: true,
          label: braking ? "FSD · slowing for the hop" : rocket ? "FSD · speed toward the line" : "FSD · toward the line",
        });
      }
    }

    if (phase === "stunt") {
      const needFlip = sim.mission === "kickflip";
      const flipDone = !needFlip || sim.flip > 6.2;
      const clear = sim.z < -132;
      if (sim.grounded && !wasAir) {
        return out({
          throttle: 0.15,
          steer: lane(sim),
          lift: rocket,
          vecPitch: rocket ? 0.9 : 0,
          suction: true,
          label: "FSD · hop",
        });
      }
      if (wasAir && sim.grounded) go("recover");
      else if (!needFlip) {
        const descending = clear && sim.y > 1.6;
        const soft = sim.y < 5 && sim.vy < -4;
        return out({
          throttle: 0,
          steer: lane(sim),
          lift: rocket && sim.air > 0.05 && (descending ? soft || sim.y < 2.4 : sim.y < 6.5 || sim.vy < 0),
          vecPitch: rocket ? clamp(-wrapPi(sim.pitch) * 1.1, -0.4, 0.4) : 0,
          vecYaw: rocket ? clamp(-wrapPi(sim.yaw) * 0.8, -0.3, 0.3) : 0,
          suction: true,
          label: descending ? "FSD · set down soft" : "FSD · over the line",
        });
      } else if (sim.y < 8 && sim.flip < 0.3 && Math.abs(wrapPi(sim.pitch)) < 0.7) {
        return out({
          throttle: 0,
          steer: levelRoll(sim),
          lift: rocket && sim.air > 0.08 && sim.y < 12,
          vecPitch: rocket ? clamp(-wrapPi(sim.pitch) * 1.4, -0.5, 0.25) : 0,
          vecYaw: rocket ? clamp(-sim.x * 0.12, -0.3, 0.3) : 0,
          suction: true,
          label: "FSD · up before the roll",
        });
      } else if (!flipDone) {
        return out({
          throttle: 0,
          steer: 1,
          lift: false,
          vecPitch: rocket ? clamp(-wrapPi(sim.pitch) * 1.2, -0.4, 0.4) : 0,
          vecYaw: rocket ? clamp(-sim.x * 0.1, -0.25, 0.25) : 0,
          suction: true,
          label: "FSD · kickflip over the line",
        });
      } else {
        const soft = sim.y < 5.5 && sim.vy < -4;
        return out({
          throttle: 0,
          steer: levelRoll(sim),
          lift: rocket && sim.air > 0.04 && (clear ? soft || sim.y < 2.6 : sim.y < 7 || sim.vy < -1),
          vecPitch: rocket ? levelPitch(sim) : 0,
          vecYaw: rocket ? clamp(-sim.x * 0.1 - sim.yawRate * 0.1, -0.3, 0.3) : 0,
          suction: true,
          label: clear ? "FSD · set down soft" : "FSD · hold the roll",
        });
      }
    }

    if (phase === "recover") {
      if (wasAir && sim.grounded && t > 0.15) {
        go(sim.mission === "free" ? (sim.z < -266 ? "return" : "toArch") : "settle");
      } else {
        const needRoll = sim.chain && sim.flip > 0.25 && sim.flip < 6.05 && sim.y > 5;
        const feather = rocket && !needRoll && sim.vy < -0.3 && sim.y < 14 && sim.air > 0.03;
        return out({
          throttle: 0,
          steer: needRoll ? 1 : levelRoll(sim),
          boost: false,
          lift: feather,
          vecPitch: rocket ? levelPitch(sim) : 0,
          vecYaw: rocket ? clamp(sim.x * 0.08 - sim.yawRate * 0.12, -0.45, 0.45) : 0,
          suction: true,
          label: needRoll ? "FSD · last roll" : feather ? "FSD · feather" : "FSD · level",
        });
      }
    }

    if (phase === "toArch") {
      if (!sim.latched && sim.z < -266) go("return");
      else {
        const want = rocket ? 18 : 13;
        return out({
          throttle: holdSpeed(sim, want),
          steer: lane(sim),
          boost: false,
          suction: true,
          label: "FSD · toward the arch",
        });
      }
    }

    if (phase === "return") {
      if (sim.z > -246 && Math.abs(sim.speed) < 6) go("toArch");
      else {
        return out({
          throttle: sim.z < -246 ? -1 : 0,
          steer: sim.speed < -1 ? -lane(sim) : lane(sim),
          suction: true,
          label: "FSD · turning toward the arch",
        });
      }
    }

    if (phase === "climb") {
      return out({
        throttle: 1,
        steer: 0,
        boost: canBoost && sim.arc > 0.78,
        lift: false,
        suction: true,
        label: sim.arc > 0.78 ? "FSD · off the lip" : "FSD · the arch",
      });
    }

    if (phase === "reverse") {
      const full = sim.mission === "invert";
      if (full) {
        if (sim.arc > 0.88 || (sim.arc > 0.72 && Math.abs(sim.speed) < 1.6 && t > 0.5)) backing = true;
      } else if (sim.topped || sim.arc > 0.66) backing = true;
      if (!sim.latched && backing) {
        go("settle");
      } else {
        return out({
          throttle: backing ? -1 : 1,
          steer: 0,
          boost: false,
          suction: true,
          label: backing ? "FSD · reverse" : "FSD · the arch",
        });
      }
    }

    if (phase === "right") {
      const r = wrapPi(sim.roll);
      const upright = Math.abs(r) < 0.5 && Math.abs(wrapPi(sim.pitch)) < 0.6;
      const hover = rocket && upright && t > 0.9 && t < 1.65 && sim.y > 3.2 && sim.y < 9 && sim.air > 0.1;
      const feather = rocket && !hover && upright && sim.vy < -0.3 && sim.y < 12;
      if (wasAir && sim.grounded && !sim.invertReleased && t > 0.2) {
        go(sim.mission === "free" ? "encore" : "settle");
      } else {
        const mixing = t < 0.85 && rocket;
        return out({
          throttle: 0,
          steer: mixing && t < 0.45 ? 1 : levelRoll(sim),
          boost: rocket && sim.air > 0.35 && t > 0.15 && t < 0.55,
          lift: hover ? sim.vy < 0.55 : feather,
          vecPitch: rocket ? (t < 0.32 ? 0.8 : t < 0.62 ? -0.7 : levelPitch(sim)) : 0,
          vecYaw: rocket ? (t < 0.28 ? 0.6 : t < 0.58 ? -0.65 : clamp(-sim.yawRate * 0.12, -0.4, 0.4)) : 0,
          suction: true,
          label: mixing ? "FSD · nose, yaw, roll" : hover ? "FSD · hover" : feather ? "FSD · feather" : "FSD · roll upright",
        });
      }
    }

    if (phase === "encore") {
      const slow = sim.grounded && sim.speed < 5 && Math.abs(wrapPi(sim.roll)) < 0.45;
      if (!slow && trick < 0) {
        return out({
          throttle: sim.speed > 3 ? -1 : 0.35,
          steer: lane(sim),
          vecYaw: rocket ? clamp(-wrapPi(sim.yaw) * 0.7, -1, 1) : 0,
          suction: true,
          label: "FSD · stopping and aiming",
        });
      }
      if (trick < 0) trick = 0;
      trick += dt;
      if (trick < 1.2) {
        return out({
          throttle: 0,
          steer: Math.sin(trick * 6.2) * 0.7,
          boost: false,
          lift: rocket && sim.air > 0.08,
          vecPitch: rocket ? Math.sin(trick * 8.2) * 0.85 : 0,
          vecYaw: rocket ? Math.cos(trick * 5.4) * 0.9 : 0,
          suction: true,
          label: "FSD · hover: yaw + nose + roll",
        });
      }
      const upright = Math.abs(wrapPi(sim.roll)) < 0.4 && Math.abs(wrapPi(sim.pitch)) < 0.45;
      if (sim.grounded && upright && trick > 1.7) go("settle");
      else {
        return out({
          throttle: 0,
          steer: levelRoll(sim),
          lift: rocket && sim.air > 0.04 && sim.y < 10 && (sim.vy < -2.2 || !upright),
          vecPitch: rocket ? levelPitch(sim) : 0,
          vecYaw: rocket ? clamp(-sim.yawRate * 0.25, -0.6, 0.6) : 0,
          suction: true,
          label: "FSD · set down",
        });
      }
    }

    const yaw = wrapPi(sim.yaw);
    const wantYaw = clamp(sim.x * 0.22, -0.45, 0.45);
    const parked = Math.abs(sim.x) < 0.85 && Math.abs(yaw) < 0.22;
    let throttle = 0;
    if (parked || Math.abs(yaw) > 0.75) {
      throttle = Math.abs(sim.speed) > 0.45 ? -Math.sign(sim.speed) * 0.4 : 0;
    } else if (Math.abs(sim.speed) > 8) {
      throttle = -Math.sign(sim.speed) * 0.65;
    } else {
      throttle = sim.speed < 5.5 ? 0.16 : -0.25;
    }
    return out({
      throttle,
      steer: sim.speed < -1 ? -lane(sim) : lane(sim),
      vecYaw: rocket && Math.abs(sim.speed) < 6 ? clamp(wrapPi(wantYaw - yaw) * 1.4, -1, 1) : 0,
      suction: true,
      label: parked ? "FSD · holding the pad" : "FSD · aiming and parking",
    });
  }

  return {
    get label() {
      return label;
    },
    reset,
    think,
    get last() {
      return last;
    },
  };
}
