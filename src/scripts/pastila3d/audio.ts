// Звук игры на WebAudio, без файлов: мягкий эмбиент-фон, шаги, шум дождя и звуки станков.
// Контекст создаётся лениво по первому жесту пользователя (кнопка «Войти во двор»).

export interface AudioHandle {
  start: () => void;
  update: (dt: number, opts: { rain: number; night: boolean }) => void;
  sfx: (kind: 'step' | 'ok' | 'err' | 'coin' | 'win') => void;
  snapshot: () => { ok: boolean; state: string; music: boolean; rain: boolean };
}

export function createAudio(): AudioHandle {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let musicBus: GainNode | null = null;
  let rainGain: GainNode | null = null;
  let musicStarted = false;
  let rainLevel = 0;

  function ensure(): AudioContext | null {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
      } catch {
        return null;
      }
      master = ctx.createGain();
      master.gain.value = 0.34;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  }

  function buildMusic(c: AudioContext) {
    musicStarted = true;
    musicBus = c.createGain();
    const now = c.currentTime;
    musicBus.gain.setValueAtTime(0.0001, now);
    musicBus.gain.exponentialRampToValueAtTime(0.11, now + 3.5);
    musicBus.connect(master!);

    // мягкий мажорный аккорд (A) с лёгким расщеплением
    const chord = [110, 164.81, 220, 277.18, 329.63];
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 780;
    filter.Q.value = 0.4;
    filter.connect(musicBus);

    chord.forEach((f, i) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = i < 2 ? 'sine' : 'triangle';
      osc.frequency.value = f;
      osc.detune.value = (i % 2 === 0 ? -1 : 1) * (3 + i);
      g.gain.value = i < 2 ? 0.5 : 0.28;
      osc.connect(g);
      g.connect(filter);
      osc.start(now);
      // медленное дыхание громкости
      const lfo = c.createOscillator();
      const lfoGain = c.createGain();
      lfo.frequency.value = 0.05 + i * 0.017;
      lfoGain.gain.value = g.gain.value * 0.5;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      lfo.start(now);
    });

    // плавное «покачивание» фильтра
    const fLfo = c.createOscillator();
    const fGain = c.createGain();
    fLfo.frequency.value = 0.03;
    fGain.gain.value = 240;
    fLfo.connect(fGain);
    fGain.connect(filter.frequency);
    fLfo.start(now);
  }

  function buildRain(c: AudioContext) {
    const len = Math.floor(c.sampleRate * 2);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.value = 1400;
    bp.Q.value = 0.6;
    rainGain = c.createGain();
    rainGain.gain.value = 0;
    src.connect(bp);
    bp.connect(rainGain);
    rainGain.connect(master!);
    src.start();
  }

  function start() {
    const c = ensure();
    if (!c) return;
    if (!musicStarted) buildMusic(c);
    if (!rainGain) buildRain(c);
  }

  function tone(c: AudioContext, freq: number, at: number, dur: number, type: OscillatorType, vol: number) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(master!);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  function sfx(kind: 'step' | 'ok' | 'err' | 'coin' | 'win') {
    if (!ctx || ctx.state !== 'running' || !master) return;
    const t = ctx.currentTime;
    if (kind === 'step') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(130, t);
      osc.frequency.exponentialRampToValueAtTime(58, t + 0.09);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.13);
    } else if (kind === 'ok') {
      tone(ctx, 523.25, t, 0.12, 'sine', 0.09);
      tone(ctx, 783.99, t + 0.07, 0.16, 'sine', 0.07);
    } else if (kind === 'err') {
      tone(ctx, 196, t, 0.16, 'square', 0.05);
      tone(ctx, 165, t + 0.05, 0.18, 'square', 0.04);
    } else if (kind === 'coin') {
      tone(ctx, 880, t, 0.09, 'triangle', 0.07);
      tone(ctx, 1318.5, t + 0.06, 0.12, 'triangle', 0.06);
    } else if (kind === 'win') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ctx!, f, t + i * 0.12, 0.4, 'sine', 0.1));
    }
  }

  function update(dt: number, opts: { rain: number; night: boolean }) {
    if (!ctx) return;
    rainLevel += (opts.rain - rainLevel) * Math.min(1, dt * 2.5);
    if (rainGain && ctx.state === 'running') {
      rainGain.gain.setTargetAtTime(0.05 * rainLevel, ctx.currentTime, 0.2);
    }
    // ночью фон чуть тише и мягче
    if (musicBus && ctx.state === 'running') {
      const base = opts.night ? 0.085 : 0.11;
      musicBus.gain.setTargetAtTime(base, ctx.currentTime, 1.5);
    }
  }

  return {
    start,
    update,
    sfx,
    snapshot: () => ({
      ok: !!ctx,
      state: ctx ? ctx.state : 'none',
      music: musicStarted,
      rain: rainLevel > 0.02,
    }),
  };
}
