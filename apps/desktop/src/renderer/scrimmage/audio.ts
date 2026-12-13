import type { Sound } from "./game.js";

// Short synthesized court sounds. Nothing downloads or plays before tipoff.
export function courtAudio() {
  const ctx = new AudioContext();
  const noise = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  function cheer() {
    const t = ctx.currentTime;
    for (const pitch of [460, 840, 1380]) {
      const wave = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter(),
        gain = ctx.createGain();
      wave.buffer = noise;
      wave.loop = true;
      wave.playbackRate.value = 0.9 + pitch / 4200;
      filter.type = "bandpass";
      filter.Q.value = 3.2;
      filter.frequency.setValueAtTime(pitch * 0.85, t);
      filter.frequency.linearRampToValueAtTime(pitch * 1.18, t + 0.45);
      filter.frequency.linearRampToValueAtTime(pitch, t + 1.62);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.104, t + 0.21);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.85);
      wave.connect(filter).connect(gain).connect(ctx.destination);
      wave.start(t);
      wave.stop(t + 2.9);
    }
  }
  function play(kind: Sound) {
    const t = ctx.currentTime;
    const [pitch, end, duration, level] = {
      bounce: [138, 54, 0.119, 0.16],
      rim: [407, 283, 0.195, 0.082],
      catch: [192, 69, 0.09, 0.1],
      step: [1120, 1600, 0.096, 0.026],
      horn: [158, 155, 1.05, 0.052],
      whistle: [2080, 2320, 0.24, 0.025],
      net: [2700, 600, 0.36, 0.22]
    }[kind] as [number, number, number, number];
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    gain.connect(ctx.destination);
    if (kind === "net") {
      const hiss = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1500;
      hiss.buffer = noise;
      hiss.connect(filter);
      filter.connect(gain);
      hiss.start(t);
    } else {
      const source = ctx.createOscillator();
      if (kind === "horn") source.type = "sawtooth";
      source.frequency.setValueAtTime(pitch, t);
      source.frequency.exponentialRampToValueAtTime(end, t + duration);
      source.connect(gain);
      source.start(t);
      source.stop(t + duration);
    }
  }
  return {
    play,
    cheer,
    suspend: () => void ctx.suspend(),
    resume: () => void ctx.resume(),
    dispose: () => void ctx.close()
  };
}
