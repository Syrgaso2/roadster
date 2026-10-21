export type TrimId = "performance" | "thrust" | "rocket";
export type MissionId = "drag" | "kickflip" | "invert" | "free" | "wheels";

export type TrimSpec = {
  id: TrimId;
  name: string;
  tag: string;
  blurb: string;
  seats: 1 | 2;
  drive: number;
  brake: number;
  boost: number;
  lift: number;
  roll: number;
  hold: number;
  top: number;
  target: number;
  note: string;
};

/** Four rear nozzles, the figure Tesla quoted at McGregor: over 80 kN. */
export const REAR_THRUST = 80_000 / 1700;
export const TOP_SPEED = 420 / 3.6;

export const TRIMS: Record<TrimId, TrimSpec> = {
  performance: {
    id: "performance",
    name: "Performance",
    tag: "Road ready",
    blurb: "Fans. No nozzles. Two seats.",
    seats: 2,
    drive: 19.5,
    brake: 18,
    boost: 0,
    lift: 0,
    roll: 0,
    hold: 4,
    top: TOP_SPEED,
    target: 1.6,
    note: "Deposit $50,000",
  },
  thrust: {
    id: "thrust",
    name: "Thrust",
    tag: "Race ready",
    blurb: "Four rear nozzles. 80 kN.",
    seats: 2,
    drive: 22,
    brake: 18,
    boost: REAR_THRUST,
    lift: 0,
    roll: 2.6,
    hold: 11,
    top: TOP_SPEED,
    target: 0.9,
    note: "Deposit $250,000",
  },
  rocket: {
    id: "rocket",
    name: "Rocket",
    tag: "Air ready",
    blurb: "Ten nozzles. 600 L of air.",
    seats: 1,
    drive: 24,
    brake: 18,
    boost: REAR_THRUST,
    lift: 20,
    roll: 9,
    hold: 16,
    top: TOP_SPEED,
    target: 0.59,
    note: "Invite only",
  },
};

export type MissionSpec = {
  id: MissionId;
  name: string;
  hint: string;
  recommend: TrimId;
};

export const MISSIONS: MissionSpec[] = [
  {
    id: "kickflip",
    name: "Kickflip",
    hint: "Off the pad. One roll over the line.",
    recommend: "rocket",
  },
  {
    id: "invert",
    name: "Upside down",
    hint: "Past vertical. Hang. Reverse, or fly the lip.",
    recommend: "rocket",
  },
  {
    id: "drag",
    name: "0.81",
    hint: "Standing start. Rear nozzles. 60 mph.",
    recommend: "thrust",
  },
  {
    id: "free",
    name: "Full pad",
    hint: "0–60. The line. The arch.",
    recommend: "rocket",
  },
  {
    id: "wheels",
    name: "Hot Wheels",
    hint: "Same steering as the pad. Hold the wheel over and you leave the strip.",
    recommend: "rocket",
  },
];

export const QUOTES: { line: string; who: string }[] = [
  { line: "Well, it worked.", who: "Elon Musk" },
  { line: "Flying cars are real.", who: "Elon Musk" },
  { line: "Well, not anymore.", who: "Elon Musk" },
  { line: "Tony Hawk would be proud.", who: "Lars Moravy" },
  { line: "We call that the kickflip.", who: "Lars Moravy" },
  { line: "It can basically fly like a rocket.", who: "Elon Musk" },
  { line: "We enter production in 2028.", who: "Elon Musk" },
  { line: "It will probably work.", who: "Elon Musk" },
  { line: "Crazier even than Hot Wheels.", who: "Elon Musk" },
];
