export type Actions = {
  throttle: number;
  steer: number;
  boost: boolean;
  lift: boolean;
  /** Nose up is positive. Arrows, d-pad and right stick. */
  vecPitch: number;
  /** Nose left is positive. Arrows, d-pad and right stick. */
  vecYaw: number;
  suctionToggle: boolean;
  fsdToggle: boolean;
  /** Edge of the bottom face button (Cross / A). Menus only. */
  confirm: boolean;
  reset: boolean;
  pause: boolean;
};

const BLOCK = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyQ",
  "KeyF",
  "KeyI",
  "KeyJ",
  "KeyK",
  "KeyL",
  "ShiftLeft",
  "ShiftRight",
]);

const keys = new Set<string>();
let override: Set<string> | null = null;
let steerOverride: number | null = null;
const touch = { steer: 0, throttle: 0, boost: false, lift: false, yaw: 0, pitch: 0 };
let prevReset = false;
let prevPause = false;
let prevSuction = false;
let prevFsd = false;
let prevConfirm = false;
let suctionPulse = false;
let preferred = -1;
let legacyPad: boolean | null = null;

type Haptic = {
  playEffect?: (type: string, params: Record<string, number>) => Promise<unknown>;
};

function activeKeys() {
  return override ?? keys;
}

export function setKeys(codes: string[]) {
  override = codes.length ? new Set(codes) : null;
}

export function setSteer(v: number | null) {
  steerOverride = v;
}

export function setTouchAxis(steer: number, throttle: number) {
  touch.steer = steer;
  touch.throttle = throttle;
}

export function setTouchButton(which: "boost" | "lift", down: boolean) {
  touch[which] = down;
}

export function setTouchAttitude(yaw: number, pitch: number) {
  touch.yaw = yaw;
  touch.pitch = pitch;
}

export function pulseSuction() {
  suctionPulse = true;
}

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

function listPads() {
  const raw = navigator.getGamepads?.();
  if (!raw) return [];
  const out: Gamepad[] = [];
  for (const pad of raw) {
    if (pad?.connected) out.push(pad);
  }
  return out;
}

function lively(pad: Gamepad) {
  for (const button of pad.buttons) {
    if (button.pressed || button.value > 0.3) return true;
  }
  // Sticks only. Legacy DualShock parks L2/R2 at -1 on axes 3 and 4,
  // which would look like a deflection and steal the active pad.
  const rightY = pad.mapping === "standard" || pad.axes.length < 6 ? 3 : 5;
  for (const i of [0, 1, 2, rightY]) {
    if (Math.abs(pad.axes[i] ?? 0) > 0.4) return true;
  }
  return false;
}

function activePad() {
  const pads = listPads();
  if (!pads.length) {
    preferred = -1;
    legacyPad = null;
    return null;
  }
  const hot = pads.find(lively);
  if (hot) preferred = hot.index;
  const chosen = pads.find((pad) => pad.index === preferred) ?? pads.find((pad) => pad.mapping === "standard") ?? pads[0];
  if (chosen.index !== preferred) legacyPad = null;
  preferred = chosen.index;
  return chosen;
}

/** Short Swedish-facing name for the connected pad. */
export function connectedPadName() {
  const pad = activePad();
  if (!pad) return "";
  const id = pad.id.toLowerCase();
  if (id.includes("dualsense") || id.includes("0ce6") || id.includes("0df2")) return "DualSense";
  // Xbox ids include "Wireless Controller". Match them before the Sony alias.
  if (id.includes("xbox") || id.includes("045e") || id.includes("xinput")) return "Xbox";
  if (id.includes("dualshock") || id.includes("05c4") || id.includes("09cc") || id.includes("wireless controller")) return "DualShock";
  if (id.includes("8bitdo")) return "8BitDo";
  if (id.includes("pro controller") || id.includes("057e")) return "Pro Controller";
  const name = pad.id.split("(")[0].trim();
  return (name || "Handkontroll").slice(0, 28);
}

function sonyLegacy(pad: Gamepad) {
  if (pad.mapping === "standard" || pad.axes.length < 6) return false;
  if (legacyPad !== null) return legacyPad;
  const id = pad.id.toLowerCase();
  const xbox = id.includes("xbox") || id.includes("045e") || id.includes("xinput");
  const sony = !xbox && (id.includes("054c") || id.includes("dual") || id.includes("wireless controller"));
  const resting = (pad.axes[3] ?? 0) < -0.5 && (pad.axes[4] ?? 0) < -0.5;
  legacyPad = sony && resting && (pad.buttons[7]?.value ?? 0) < 0.05;
  return legacyPad;
}

/**
 * W3C standard layout, which is what current browsers use for
 * DualShock 4, DualSense, Xbox and most XInput pads:
 * left stick axes 0/1, right stick 2/3, L2/R2 buttons 6/7.
 * A few old Chrome DualShock reports kept triggers on axes 3/4 at rest -1.
 */
function readPad(pad: Gamepad) {
  const legacy = sonyLegacy(pad);
  const lx = pad.axes[0] ?? 0;
  const ly = pad.axes[1] ?? 0;
  const rx = pad.axes[2] ?? 0;
  const ry = legacy ? (pad.axes[5] ?? 0) : (pad.axes[3] ?? 0);
  const l2 = legacy ? ((pad.axes[3] ?? -1) + 1) / 2 : (pad.buttons[6]?.value ?? 0);
  const r2 = legacy ? ((pad.axes[4] ?? -1) + 1) / 2 : (pad.buttons[7]?.value ?? 0);
  return { lx, ly, rx, ry, l2, r2 };
}

function radial(x: number, y: number, dz = 0.16) {
  const m = Math.hypot(x, y);
  if (m < dz || m === 0) return { x: 0, y: 0 };
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  return { x: x * k, y: y * k };
}

function down(pad: Gamepad, index: number) {
  const button = pad.buttons[index];
  return !!button && (button.pressed || button.value > 0.5);
}

export function rumble(duration: number, weak: number, strong: number) {
  const pad = activePad();
  if (!pad) return;
  const extra = pad as Gamepad & { vibrationActuator?: Haptic | null; hapticActuators?: Haptic[] };
  const haptic = extra.vibrationActuator ?? extra.hapticActuators?.[0];
  haptic?.playEffect?.("dual-rumble", {
    duration,
    weakMagnitude: weak,
    strongMagnitude: strong,
    startDelay: 0,
  })?.catch(() => {});
}

export function readActions(): Actions {
  const held = activeKeys();
  let steer = 0;
  let throttle = 0;
  if (held.has("KeyA")) steer += 1;
  if (held.has("KeyD")) steer -= 1;
  if (held.has("KeyW")) throttle += 1;
  if (held.has("KeyS")) throttle -= 1;

  let vecPitch = 0;
  let vecYaw = 0;
  if (held.has("ArrowUp") || held.has("KeyI")) vecPitch += 1;
  if (held.has("ArrowDown") || held.has("KeyK")) vecPitch -= 1;
  if (held.has("ArrowLeft") || held.has("KeyJ")) vecYaw += 1;
  if (held.has("ArrowRight") || held.has("KeyL")) vecYaw -= 1;

  if (steerOverride !== null && steer === 0) steer = steerOverride;

  const pad = override ? null : activePad();
  let boost = held.has("ShiftLeft") || held.has("ShiftRight") || touch.boost;
  let lift = held.has("Space") || touch.lift;
  let padSuction = false;
  let padFsd = false;
  let padPause = false;
  let padReset = false;
  let padConfirm = false;

  if (pad) {
    const raw = readPad(pad);
    const left = radial(raw.lx, raw.ly);
    const right = radial(raw.rx, raw.ry, 0.18);
    steer = clamp(steer - left.x, -1, 1);
    throttle = clamp(throttle - left.y, -1, 1);
    vecYaw = clamp(vecYaw - right.x, -1, 1);
    vecPitch = clamp(vecPitch - right.y, -1, 1);
    if (down(pad, 12)) vecPitch = clamp(vecPitch + 1, -1, 1);
    if (down(pad, 13)) vecPitch = clamp(vecPitch - 1, -1, 1);
    if (down(pad, 14)) vecYaw = clamp(vecYaw + 1, -1, 1);
    if (down(pad, 15)) vecYaw = clamp(vecYaw - 1, -1, 1);
    if (raw.r2 > 0.15 || down(pad, 5)) boost = true;
    if (raw.l2 > 0.15 || down(pad, 4) || down(pad, 0)) lift = true;
    padSuction = down(pad, 2);
    padFsd = down(pad, 3);
    padPause = down(pad, 9);
    padReset = down(pad, 8);
    padConfirm = down(pad, 0);
  }

  if (touch.steer) steer = clamp(steer + touch.steer, -1, 1);
  if (touch.throttle) throttle = clamp(throttle + touch.throttle, -1, 1);
  if (touch.yaw) vecYaw = clamp(vecYaw + touch.yaw, -1, 1);
  if (touch.pitch) vecPitch = clamp(vecPitch + touch.pitch, -1, 1);

  const resetNow = held.has("KeyR") || padReset;
  const pauseNow = held.has("Escape") || padPause;
  const suctionNow = held.has("KeyQ") || padSuction;
  const fsdNow = held.has("KeyF") || padFsd;
  const reset = resetNow && !prevReset;
  const pause = pauseNow && !prevPause;
  const suctionToggle = (suctionNow && !prevSuction) || suctionPulse;
  const fsdToggle = fsdNow && !prevFsd;
  const confirm = padConfirm && !prevConfirm;
  prevReset = resetNow;
  prevPause = pauseNow;
  prevSuction = suctionNow;
  prevFsd = fsdNow;
  prevConfirm = padConfirm;
  suctionPulse = false;

  return { throttle, steer, boost, lift, vecPitch, vecYaw, suctionToggle, fsdToggle, confirm, reset, pause };
}

function onDown(e: KeyboardEvent) {
  if (BLOCK.has(e.code)) e.preventDefault();
  keys.add(e.code);
}

function onUp(e: KeyboardEvent) {
  keys.delete(e.code);
}

function onPad(e: GamepadEvent) {
  if (e.gamepad.connected) {
    preferred = e.gamepad.index;
    legacyPad = null;
  } else if (preferred === e.gamepad.index) {
    preferred = -1;
    legacyPad = null;
  }
}

export function bindInput() {
  window.addEventListener("keydown", onDown);
  window.addEventListener("keyup", onUp);
  window.addEventListener("gamepadconnected", onPad);
  window.addEventListener("gamepaddisconnected", onPad);
  const clear = () => keys.clear();
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", clear);
  return () => {
    window.removeEventListener("keydown", onDown);
    window.removeEventListener("keyup", onUp);
    window.removeEventListener("gamepadconnected", onPad);
    window.removeEventListener("gamepaddisconnected", onPad);
    window.removeEventListener("blur", clear);
    document.removeEventListener("visibilitychange", clear);
    keys.clear();
  };
}
