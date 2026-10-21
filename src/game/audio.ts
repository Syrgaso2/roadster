export type AudioBus = {
  unlock: () => void;
  setMuted: (m: boolean) => void;
  update: (speed: number, throttle: number, boosting: boolean, lifting: boolean, suction?: boolean, running?: boolean) => void;
  play: (kind: "land" | "crash" | "success" | "fail") => void;
  suction: (on: boolean) => void;
};

export function createAudio(): AudioBus {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let motor: OscillatorNode | null = null;
  let motorGain: GainNode | null = null;
  let noiseBuf: AudioBuffer | null = null;
  let hiss: AudioBufferSourceNode | null = null;
  let hissGain: GainNode | null = null;
  let suckGain: GainNode | null = null;
  let sub: OscillatorNode | null = null;
  let subGain: GainNode | null = null;
  let muted = false;

  function ensure() {
    if (ctx) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);

    motor = ctx.createOscillator();
    motor.type = "triangle";
    motor.frequency.value = 52;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 240;
    motorGain = ctx.createGain();
    motorGain.gain.value = 0;
    motor.connect(filter);
    filter.connect(motorGain);
    motorGain.connect(master);
    motor.start();

    sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.value = 38;
    subGain = ctx.createGain();
    subGain.gain.value = 0;
    sub.connect(subGain);
    subGain.connect(master);
    sub.start();

    const n = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
    const data = n.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuf = n;

    hiss = ctx.createBufferSource();
    hiss.buffer = n;
    hiss.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = "bandpass";
    hp.frequency.value = 1800;
    hp.Q.value = 0.6;
    hissGain = ctx.createGain();
    hissGain.gain.value = 0;
    hiss.connect(hp);
    hp.connect(hissGain);
    hissGain.connect(master);
    hiss.start();

    const suck = ctx.createOscillator();
    suck.type = "sine";
    suck.frequency.value = 58;
    suckGain = ctx.createGain();
    suckGain.gain.value = 0;
    suck.connect(suckGain);
    suckGain.connect(master);
    suck.start();
  }

  function burst(freq: number, dur: number, type: OscillatorType, gain: number) {
    if (!ctx || !master || muted) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.4), ctx.currentTime + dur);
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g);
    g.connect(master);
    o.start();
    o.stop(ctx.currentTime + dur + 0.02);
  }

  function noiseHit(dur: number, gain: number, freq: number) {
    if (!ctx || !master || !noiseBuf || muted) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start();
    src.stop(ctx.currentTime + dur + 0.02);
  }

  return {
    unlock() {
      ensure();
      if (ctx && ctx.state === "suspended") void ctx.resume();
    },
    setMuted(m: boolean) {
      muted = m;
      if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.7, ctx.currentTime, 0.03);
    },
    update(speed, throttle, boosting, lifting, suction, running = true) {
      if (!ctx || !motor || !motorGain || !hissGain || !suckGain || !sub || !subGain) return;
      if (muted || !running) {
        motorGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        subGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        hissGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        suckGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        return;
      }
      const spd = Math.abs(speed);
      const targetF = 48 + Math.min(90, spd * 1.1) + (throttle > 0 ? 10 : 0);
      motor.frequency.setTargetAtTime(targetF, ctx.currentTime, 0.08);
      sub.frequency.setTargetAtTime(32 + Math.min(40, spd * 0.45), ctx.currentTime, 0.08);
      const vol = Math.min(0.07, 0.008 + spd * 0.0007 + (throttle > 0 ? 0.02 : 0));
      motorGain.gain.setTargetAtTime(vol, ctx.currentTime, 0.08);
      subGain.gain.setTargetAtTime(Math.min(0.09, 0.02 + spd * 0.001), ctx.currentTime, 0.08);
      const hissV = boosting || lifting ? 0.16 : Math.min(0.035, spd * 0.0006);
      hissGain.gain.setTargetAtTime(hissV, ctx.currentTime, 0.06);
      suckGain.gain.setTargetAtTime(suction ? 0.04 : 0, ctx.currentTime, 0.08);
    },
    play(kind) {
      ensure();
      if (ctx && ctx.state === "suspended") void ctx.resume();
      if (kind === "land") {
        noiseHit(0.18, 0.35, 240);
        burst(90, 0.12, "sine", 0.2);
      } else if (kind === "crash") {
        noiseHit(0.45, 0.5, 180);
        burst(70, 0.3, "triangle", 0.25);
      } else if (kind === "success") {
        burst(523, 0.12, "sine", 0.15);
        setTimeout(() => burst(784, 0.18, "sine", 0.14), 110);
      } else {
        burst(196, 0.22, "sine", 0.12);
      }
    },
    suction(on: boolean) {
      ensure();
      if (ctx && ctx.state === "suspended") void ctx.resume();
      if (on) burst(220, 0.07, "sine", 0.07);
      else burst(110, 0.09, "triangle", 0.06);
    },
  };
}
