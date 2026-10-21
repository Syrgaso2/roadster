import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createAudio } from "./audio";
import { MISSIONS, QUOTES, TRIMS, type MissionId, type TrimId } from "./content";
import { createPilot } from "./fsd";
import { GRAVITY } from "./math";
import {
  bindInput,
  connectedPadName,
  pulseSuction,
  readActions,
  rumble,
  setTouchAttitude,
  setTouchAxis,
  setTouchButton,
} from "./input";
import { createScene, type Scene } from "./scene";
import { createSim, stepSim, type Result, type Sim } from "./sim";
import { courseBend, suctionHere } from "./world";

const SAVE_KEY = "roadster-mcgregor-v1";

type Phase = "menu" | "play" | "paused" | "result";

function loadBests(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function storeBest(bests: Record<string, number>, key: string, value: number) {
  const prev = bests[key];
  if (prev !== undefined && prev <= value) return bests;
  const next = { ...bests, [key]: value };
  localStorage.setItem(SAVE_KEY, JSON.stringify(next));
  return next;
}

export function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<Sim>(createSim("rocket", "kickflip"));
  const phaseRef = useRef<Phase>("menu");
  const trimRef = useRef<TrimId>("rocket");
  const missionRef = useRef<MissionId>("kickflip");
  const audioRef = useRef<ReturnType<typeof createAudio> | null>(null);
  const reduceRef = useRef(false);
  const fsdOnRef = useRef(false);
  const pilotRef = useRef(createPilot());

  const speedRef = useRef<HTMLSpanElement>(null);
  const unitRef = useRef<HTMLSpanElement>(null);
  const gRef = useRef<HTMLSpanElement>(null);
  const airRef = useRef<HTMLSpanElement>(null);
  const objRef = useRef<HTMLParagraphElement>(null);
  const timerRef = useRef<HTMLSpanElement>(null);
  const flipRef = useRef<HTMLSpanElement>(null);
  const telRef = useRef<HTMLSpanElement>(null);
  const vecRef = useRef<HTMLParagraphElement>(null);
  const fsdRef = useRef<HTMLParagraphElement>(null);
  const whyRef = useRef<HTMLParagraphElement>(null);
  const horizonRef = useRef<HTMLDivElement>(null);

  const [phase, setPhase] = useState<Phase>("menu");
  const [trim, setTrim] = useState<TrimId>("rocket");
  const [mission, setMission] = useState<MissionId>("kickflip");
  const [fsd, setFsd] = useState(false);
  const [suctionOn, setSuctionOn] = useState(true);
  const [result, setResult] = useState<Result | null>(null);
  const [muted, setMuted] = useState(false);
  const [padName, setPadName] = useState("");
  const [bests, setBests] = useState(loadBests);
  const [quote] = useState(() => Math.floor(Math.random() * QUOTES.length));
  const bars = useRef<Record<string, { fill: HTMLSpanElement | null; val: HTMLSpanElement | null }>>({});
  const binds = useRef<Record<string, { fill: (el: HTMLSpanElement | null) => void; val: (el: HTMLSpanElement | null) => void }>>({});
  function bindBar(name: string) {
    let bind = binds.current[name];
    if (!bind) {
      const slot = { fill: null as HTMLSpanElement | null, val: null as HTMLSpanElement | null };
      bars.current[name] = slot;
      bind = {
        fill: (el) => {
          slot.fill = el;
        },
        val: (el) => {
          slot.val = el;
        },
      };
      binds.current[name] = bind;
    }
    return bind;
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    reduceRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scene: Scene = createScene(canvas);
    const audio = createAudio();
    audioRef.current = audio;
    const unbind = bindInput();
    let dead = false;
    let last = performance.now();
    let acc = 0;

    const disarmFsd = () => {
      fsdOnRef.current = false;
      setFsd(false);
    };

    const fresh = (keepFsd = false) => {
      if (!keepFsd) disarmFsd();
      simRef.current = createSim(trimRef.current, missionRef.current);
      pilotRef.current.reset();
      phaseRef.current = "play";
      setSuctionOn(true);
      setResult(null);
      setPhase("play");
    };

    const paintHud = (sim: Sim) => {
      const mph = Math.abs(sim.speed) * 2.23694;
      const kmh = Math.abs(sim.speed) * 3.6;
      if (speedRef.current) speedRef.current.textContent = mph.toFixed(0);
      if (unitRef.current) unitRef.current.textContent = `${kmh.toFixed(0)} km/h`;
      if (gRef.current) gRef.current.textContent = `${sim.gLong.toFixed(1)} g`;
      if (airRef.current) airRef.current.style.transform = `scaleX(${Math.max(0, sim.air)})`;
      if (objRef.current) objRef.current.textContent = sim.objective;
      if (timerRef.current) {
        const show = sim.timing || sim.finishedTime !== null;
        timerRef.current.textContent = show ? `${(sim.finishedTime ?? sim.timer).toFixed(2)} s` : "";
      }
      if (flipRef.current) {
        flipRef.current.textContent = sim.chain ? `Roll ${Math.round((Math.min(sim.flip, 6.28) / 6.28) * 360)}°` : "";
      }
      if (telRef.current) {
        const alt = Math.max(0, sim.y - 0.55);
        const climb = (Math.abs(sim.pitch) * 180) / Math.PI;
        const bank = (Math.abs(Math.atan2(Math.sin(sim.roll), Math.cos(sim.roll))) * 180) / Math.PI;
        const deg = Math.round(climb > 12 ? climb : bank);
        telRef.current.textContent = sim.latched || alt > 2 ? `${alt.toFixed(0)} m · ${deg}°` : "";
      }
      if (vecRef.current) {
        if (sim.trim !== "rocket" || phaseRef.current === "menu") {
          vecRef.current.textContent = "";
        } else {
          const j = sim.jet;
          const bits: string[] = [];
          if (j.rear > 0.2) bits.push("FWD");
          if (sim.mission === "wheels" && j.fl + j.fr + j.rl + j.rr > 0.25) bits.push("DOWN");
          else if (j.fl + j.fr + j.rl + j.rr > 0.25) bits.push("UP");
          if (sim.vecPitch > 0.2) bits.push("NOSE UP");
          if (sim.vecPitch < -0.2) bits.push("NOSE DN");
          if (j.yawR > 0.2) bits.push("YAW L");
          if (j.yawL > 0.2) bits.push("YAW R");
          vecRef.current.textContent = bits.length ? bits.join(" · ") : "↑↓ nose · ←→ yaw";
        }
      }
      const on = fsdOnRef.current && phaseRef.current !== "menu";
      const specNow = TRIMS[sim.trim];
      const j = sim.jet;
      const sealed = sim.suction && (sim.grounded || sim.latched);
      let loadG = sim.gLong;
      let limit = specNow.top;
      if (sim.mission === "wheels") {
        const bend = courseBend(sim.along);
        loadG = (sim.speed * sim.speed * bend.kUp + GRAVITY * bend.uy) / GRAVITY;
        const stickG = j.fl + j.fr + j.rl + j.rr > 0.5 ? 3.2 : 0;
        limit = Math.min(specNow.top, suctionHere(sim.along, (sealed ? specNow.hold : 0) + stickG, GRAVITY).max);
      }
      const need = Math.max(0, -loadG);
      const vacG = sealed ? Math.min(specNow.hold, need) : 0;
      const plan = on ? pilotRef.current.last.plan : 0;
      const mphNow = Math.abs(sim.speed) * 2.23694;
      const spdText = plan > 1 ? `${mphNow.toFixed(0)}/${(plan * 2.23694).toFixed(0)}` : mphNow.toFixed(0);
      if (fsdRef.current) fsdRef.current.textContent = on ? pilotRef.current.label : "Manual";
      if (whyRef.current) whyRef.current.textContent = on ? pilotRef.current.last.why : "You have the wheel.";
      const setBar = (name: string, pct: number, text: string) => {
        const bar = bars.current[name];
        if (!bar) return;
        if (bar.fill) bar.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, pct))})`;
        if (bar.val) bar.val.textContent = text;
      };
      setBar("REAR", j.rear, `${Math.round(j.rear * 100)}`);
      setBar("FL", j.fl, `${Math.round(j.fl * 100)}`);
      setBar("FR", j.fr, `${Math.round(j.fr * 100)}`);
      setBar("RL", j.rl, `${Math.round(j.rl * 100)}`);
      setBar("RR", j.rr, `${Math.round(j.rr * 100)}`);
      setBar("YAW L", j.yawL, `${Math.round(j.yawL * 100)}`);
      setBar("YAW R", j.yawR, `${Math.round(j.yawR * 100)}`);
      setBar("VAC", specNow.hold > 0 ? vacG / specNow.hold : 0, sealed ? vacG.toFixed(1) : "0.0");
      setBar("LOAD", Math.abs(loadG) / 12, loadG.toFixed(1));
      setBar("AIR", sim.air, `${Math.round(sim.air * 100)}`);
      setBar("SPD", limit > 1 ? Math.abs(sim.speed) / limit : 0, spdText);
      if (horizonRef.current) {
        horizonRef.current.style.transform = `rotate(${(-sim.roll * 180) / Math.PI}deg)`;
      }
    };

    const frame = (now: number) => {
      if (dead) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const actions = readActions();
      if (actions.fsdToggle) {
        const next = !fsdOnRef.current;
        fsdOnRef.current = next;
        setFsd(next);
        if (next) pilotRef.current.reset();
      }
      let gas = actions.throttle;
      if (phaseRef.current === "menu" && (actions.confirm || actions.pause)) {
        fresh(true);
      } else if (phaseRef.current === "play") {
        if (actions.pause) {
          phaseRef.current = "paused";
          setPhase("paused");
        } else if (actions.reset) {
          fresh();
        } else {
          const auto = fsdOnRef.current;
          if (!auto && actions.suctionToggle) {
            const live0 = simRef.current;
            live0.suction = !live0.suction;
            setSuctionOn(live0.suction);
            audio.suction(live0.suction);
          }
          acc += dt;
          let guard = 0;
          while (acc >= 1 / 60 && guard++ < 6) {
            const live = simRef.current;
            let throttle = actions.throttle;
            let steer = actions.steer;
            let boost = actions.boost;
            let lift = actions.lift;
            let vecPitch = actions.vecPitch;
            let vecYaw = actions.vecYaw;
            if (auto) {
              const cmd = pilotRef.current.think(live);
              throttle = cmd.throttle;
              steer = cmd.steer;
              boost = cmd.boost;
              lift = cmd.lift;
              vecPitch = cmd.vecPitch;
              vecYaw = cmd.vecYaw;
              if (live.suction !== cmd.suction) {
                live.suction = cmd.suction;
                setSuctionOn(cmd.suction);
                audio.suction(cmd.suction);
              }
            }
            gas = throttle;
            stepSim(live, throttle, steer, boost, lift, 1 / 60, vecPitch, vecYaw, auto);
            acc -= 1 / 60;
            if (live.result) break;
          }
          if (acc > 1 / 60) acc = 0;
          if (reduceRef.current) simRef.current.shake = 0;
          const live = simRef.current;
          if (live.sfx) {
            audio.play(live.sfx);
            if (!reduceRef.current) {
              if (live.sfx === "crash") rumble(220, 0.45, 1);
              else if (live.sfx === "land") rumble(90, 0.55, 0.3);
              else if (live.sfx === "success") rumble(40, 0.4, 0.25);
            }
            live.sfx = null;
          }
          if (live.result && phaseRef.current === "play") {
            phaseRef.current = "result";
            setResult(live.result);
            setPhase("result");
            if (live.result.ok && (live.mission === "drag" || live.mission === "wheels") && live.finishedTime !== null) {
              const key = `${live.mission}:${live.trim}`;
              setBests((prev) => storeBest(prev, key, live.finishedTime as number));
            }
          }
        }
      } else if (phaseRef.current === "paused" && actions.pause) {
        phaseRef.current = "play";
        setPhase("play");
      } else if (phaseRef.current === "result" && (actions.confirm || actions.reset)) {
        fresh(fsdOnRef.current);
      }
      const live = simRef.current;
      if (phaseRef.current !== "menu") {
        scene.update(live, dt, phaseRef.current);
        audio.update(live.speed, gas, live.boosting, live.lifting, live.suction);
        paintHud(live);
      } else {
        scene.update(live, dt, "menu");
      }
      requestAnimationFrame(frame);
    };

    const onResize = () => scene.resize();
    onResize();
    window.addEventListener("resize", onResize);
    const pads = window.setInterval(() => setPadName(connectedPadName()), 1000);
    const id = requestAnimationFrame(frame);
    return () => {
      dead = true;
      cancelAnimationFrame(id);
      window.removeEventListener("resize", onResize);
      window.clearInterval(pads);
      unbind();
      scene.dispose();
    };
  }, []);

  function toggleFsd() {
    const next = !fsdOnRef.current;
    fsdOnRef.current = next;
    setFsd(next);
    if (next) pilotRef.current.reset();
  }

  function begin() {
    audioRef.current?.unlock();
    trimRef.current = trim;
    missionRef.current = mission;
    simRef.current = createSim(trim, mission);
    pilotRef.current.reset();
    phaseRef.current = "play";
    setSuctionOn(true);
    setResult(null);
    setPhase("play");
  }

  function resume() {
    phaseRef.current = "play";
    setPhase("play");
  }

  function toMenu() {
    phaseRef.current = "menu";
    setPhase("menu");
  }

  const spec = TRIMS[trim];

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-bg text-fg">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none" />

      {phase !== "menu" && (
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="pointer-events-auto rounded-md bg-bg/80 px-3 py-2 backdrop-blur-sm">
              <div className="flex items-end gap-2">
                <span ref={speedRef} className="font-display text-5xl leading-none tabular-nums">
                  0
                </span>
                <span className="pb-1 font-display text-sm text-muted">mph</span>
              </div>
              <div className="mt-1 flex gap-3 text-xs text-muted">
                <span ref={unitRef}>0 km/h</span>
                <span ref={gRef}>0.0 g</span>
                <span ref={telRef} className="font-display text-sm text-fg tabular-nums" />
                <span ref={timerRef} className="font-display text-sm text-primary tabular-nums" />
                <span ref={flipRef} className="font-display text-sm text-fg" />
              </div>
              <p ref={vecRef} className="mt-1 font-display text-xs tracking-widest text-primary" />
              {padName ? <p className="mt-1 text-[10px] tracking-widest text-muted">{padName}</p> : null}
              <div className="mt-2 flex items-center gap-3">
                <button type="button" className="flex items-center gap-2" onClick={() => pulseSuction()}>
                  <span className={"h-2 w-2 rounded-full " + (suctionOn ? "bg-primary" : "bg-border")} />
                  <span className="font-display text-xs tracking-widest">SUCTION</span>
                </button>
                <button
                  type="button"
                  className={
                    "h-9 rounded-md border px-3 font-display text-xs tracking-widest " +
                    (fsd ? "border-primary bg-primary text-fg" : "border-border bg-bg/80 text-fg")
                  }
                  onClick={toggleFsd}
                >
                  {fsd ? "FSD ON" : "FSD"}
                </button>
              </div>
            </div>
            <div className="pointer-events-auto flex items-center gap-2">
              <div className="rounded-md bg-bg/80 px-3 py-2 text-right backdrop-blur-sm">
                <div className="font-display text-sm">{spec.name}</div>
                <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-surface">
                  <span ref={airRef} className="block h-full w-full origin-left bg-fg" />
                </div>
                <div className="mt-1 text-xs text-muted">Air</div>
              </div>
              <button
                type="button"
                className="grid h-11 min-w-11 place-items-center rounded-md border border-border bg-bg/80 px-2 text-xs text-fg"
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  audioRef.current?.setMuted(next);
                }}
              >
                {muted ? "Off" : "Mute"}
              </button>
              <button
                type="button"
                className="grid h-11 w-11 place-items-center rounded-md border border-border bg-bg/80 text-xs"
                onClick={() => {
                  if (phaseRef.current === "play") {
                    phaseRef.current = "paused";
                    setPhase("paused");
                  } else if (phaseRef.current === "paused") {
                    resume();
                  }
                }}
              >
                Pause
              </button>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-2 top-32 rounded-md bg-bg/85 px-2 py-1 backdrop-blur-sm pointer-fine:inset-x-auto pointer-fine:left-4 pointer-fine:top-32 pointer-fine:w-60">
            <p ref={fsdRef} className="font-display text-[10px] leading-none tracking-wide text-fg">
              Manual
            </p>
            <p ref={whyRef} className="mt-0.5 line-clamp-2 text-[10px] leading-tight text-muted">
              You have the wheel.
            </p>
            <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-px">
              {THRUSTERS.map((name) => (
                <Meter key={name} name={name} bind={bindBar(name)} />
              ))}
              {METERS.map((name) => (
                <Meter key={name} name={name} bind={bindBar(name)} />
              ))}
            </div>
          </div>

          <div className="flex items-end justify-between gap-3">
            <div ref={horizonRef} className="relative h-14 w-14 overflow-hidden rounded-full border border-border bg-surface">
              <div className="absolute inset-x-0 top-1/2 h-1/2 bg-bg" />
              <div className="absolute inset-x-2 top-1/2 h-px bg-fg" />
              <div className="absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" />
            </div>
            <p ref={objRef} className="mb-36 max-w-sm rounded-md bg-bg/75 px-3 py-2 text-sm text-fg pointer-fine:mb-0">
              {MISSIONS.find((m) => m.id === mission)?.hint}
            </p>
          </div>
        </div>
      )}

      {phase !== "menu" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between p-4 pb-6 pointer-fine:hidden">
          <div className="flex items-end gap-2">
            <Joystick
              onChange={(x, y) => {
                setTouchAxis(-x, y);
              }}
            />
            {trim === "rocket" && (
              <div className="flex flex-col items-center">
                <span className="mb-1 font-display text-[10px] tracking-widest text-fg">VECTOR</span>
                <Joystick
                  size={84}
                  onChange={(x, y) => {
                    setTouchAttitude(-x, y);
                  }}
                />
              </div>
            )}
          </div>
          <div className="pointer-events-auto flex gap-3">
            <button
              type="button"
              className={
                "h-16 w-16 touch-none rounded-full border font-display text-xs " +
                (suctionOn ? "border-primary bg-primary text-fg" : "border-border bg-bg/80 text-fg")
              }
              onPointerDown={(e) => {
                e.preventDefault();
                pulseSuction();
              }}
            >
              Vac
            </button>
            <HoldButton label="Boost" onHold={(d) => setTouchButton("boost", d)} />
            <HoldButton label="Lift" onHold={(d) => setTouchButton("lift", d)} />
          </div>
        </div>
      )}

      {phase === "menu" && (
        <div className="absolute inset-0 overflow-y-auto bg-bg md:bg-transparent">
          <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-4 md:m-4 md:max-h-[calc(100dvh-2rem)] md:overflow-y-auto md:rounded-lg md:bg-bg/95 md:p-5">
            <p className="text-xs tracking-widest text-muted">MCGREGOR · 15 OCT 2026</p>
            <h1 className="font-display text-5xl leading-none sm:text-6xl">ROADSTER</h1>
            <blockquote className="border-l border-primary pl-3">
              <p className="font-display text-lg leading-snug text-fg">“{QUOTES[quote].line}”</p>
              <p className="mt-1 text-xs tracking-widest text-muted">{QUOTES[quote].who}</p>
            </blockquote>
            <button type="button" onClick={begin} className="h-12 rounded-md bg-primary font-display text-lg text-fg">
              Start
            </button>
            <button
              type="button"
              onClick={toggleFsd}
              className={
                "h-11 rounded-md border font-display " +
                (fsd ? "border-primary bg-primary text-fg" : "border-border bg-bg text-fg")
              }
            >
              {fsd ? "FSD on" : "FSD off"}
            </button>
            <div className="grid gap-2">
              <p className="text-xs tracking-widest text-muted">TRIM</p>
              {(["performance", "thrust", "rocket"] as TrimId[]).map((id) => {
                const t = TRIMS[id];
                const on = trim === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTrim(id)}
                    className={
                      "rounded-md border px-3 py-2 text-left " +
                      (on ? "border-primary bg-surface" : "border-border bg-bg")
                    }
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-display">{t.name}</span>
                      <span className="text-xs text-muted">{t.tag}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted">{t.blurb}</p>
                  </button>
                );
              })}
            </div>
            <div className="grid gap-2">
              <p className="text-xs tracking-widest text-muted">RUN</p>
              {MISSIONS.map((m) => {
                const on = mission === m.id;
                const b = bests[`${m.id}:${trim}`];
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMission(m.id)}
                    className={
                      "rounded-md border px-3 py-2 text-left " +
                      (on ? "border-primary bg-surface" : "border-border bg-bg")
                    }
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-display">{m.name}</span>
                      <span className="text-xs text-muted">
                        {b !== undefined ? (m.id === "drag" || m.id === "wheels" ? `best ${b.toFixed(2)} s` : "done") : TRIMS[m.recommend].name}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted">{m.hint}</p>
                  </button>
                );
              })}
            </div>
            <p className="text-xs tracking-widest text-muted">W A S D · Q SUCTION · F FSD · SHIFT · SPACE</p>
            <p className="text-xs tracking-widest text-muted">
              {padName ? `${padName} · ` : "PS · XBOX · "}
              STICKS · R2 L2 · △ FSD · OPTIONS
            </p>
            <p className="text-xs text-muted">1,341 hp · 310 mi · 250 mph · 1,700 kg · RWD</p>
          </div>
        </div>
      )}

      {phase === "paused" && (
        <div className="absolute inset-0 grid place-items-center bg-bg/70 p-4">
          <div className="w-full max-w-sm rounded-lg border border-border bg-surface p-5">
            <h2 className="font-display text-2xl">Paused</h2>
            <p className="mt-3 font-display text-lg leading-snug">“It will probably work.”</p>
            <p className="mt-1 text-xs tracking-widest text-muted">ELON MUSK</p>
            <p className="mt-4 text-xs tracking-widest text-muted">A RESUME · R RESTART</p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={resume} className="h-11 flex-1 rounded-md bg-primary text-fg">
                Resume
              </button>
              <button type="button" onClick={toMenu} className="h-11 flex-1 rounded-md border border-border">
                Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {phase === "result" && result && (
        <div className="absolute inset-0 grid place-items-center bg-bg/70 p-4">
          <div className="w-full max-w-sm rounded-lg border border-border bg-surface p-5">
            <h2 className="font-display text-2xl">{result.title}</h2>
            <p className="mt-2 text-sm text-muted">{result.detail}</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  simRef.current = createSim(trimRef.current, missionRef.current);
                  pilotRef.current.reset();
                  phaseRef.current = "play";
                  setResult(null);
                  setPhase("play");
                }}
                className="h-11 flex-1 rounded-md bg-primary text-fg"
              >
                Again
              </button>
              <button type="button" onClick={toMenu} className="h-11 flex-1 rounded-md border border-border">
                Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const THRUSTERS = ["REAR", "FL", "FR", "RL", "RR", "YAW L", "YAW R"] as const;
const METERS = ["VAC", "LOAD", "AIR", "SPD"] as const;

function Meter({
  name,
  bind,
}: {
  name: string;
  bind: { fill: (el: HTMLSpanElement | null) => void; val: (el: HTMLSpanElement | null) => void };
}) {
  return (
    <div className="grid min-w-0 grid-cols-[2.15rem_1fr_2.35rem] items-center gap-x-1">
      <span className="truncate text-[9px] leading-none text-muted">{name}</span>
      <span className="h-0.5 overflow-hidden rounded-full bg-surface">
        <span
          ref={bind.fill}
          className="block h-full origin-left bg-primary"
          style={{ transform: "scaleX(0)" }}
        />
      </span>
      <span ref={bind.val} className="truncate text-right font-mono text-[9px] leading-none tabular-nums whitespace-nowrap text-fg">
        0
      </span>
    </div>
  );
}

function HoldButton({ label, onHold }: { label: string; onHold: (down: boolean) => void }) {
  return (
    <button
      type="button"
      className="h-16 w-16 touch-none rounded-full border border-border bg-bg/80 font-display text-xs"
      onPointerDown={(e) => {
        e.preventDefault();
        onHold(true);
      }}
      onPointerUp={() => onHold(false)}
      onPointerLeave={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
    >
      {label}
    </button>
  );
}

function Joystick({
  size = 112,
  onChange,
}: {
  size?: number;
  onChange: (x: number, y: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  function place(x: number, y: number) {
    const el = knob.current;
    if (!el) return;
    el.style.left = `${50 + x * 28}%`;
    el.style.top = `${50 + y * 28}%`;
  }
  function drag(e: ReactPointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const m = Math.hypot(dx, dy);
    const k = m > 1 ? 1 / m : 1;
    const x = Math.max(-1, Math.min(1, dx * k));
    const y = Math.max(-1, Math.min(1, dy * k));
    place(x, y);
    onChange(x, y);
  }
  return (
    <div
      ref={ref}
      className="relative touch-none rounded-full border border-border bg-bg/70"
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e);
      }}
      onPointerUp={() => {
        place(0, 0);
        onChange(0, 0);
      }}
      onPointerCancel={() => {
        place(0, 0);
        onChange(0, 0);
      }}
    >
      <span
        ref={knob}
        className="absolute h-7 w-7 rounded-full bg-fg"
        style={{ left: "50%", top: "50%", transform: "translate(-50%, -50%)" }}
      />
    </div>
  );
}
