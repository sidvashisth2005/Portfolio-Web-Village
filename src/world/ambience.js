// 音 · The village's sound: wind in the valley, birds, crickets at dusk, a temple bell now and then, and the crowd's
// roar in the stadium. All of it synthesized with Web Audio (no files to download), off until the visitor turns it on,
// and the choice is remembered. setPlace() moves the mix with the camera: birds over the village, the crowd in the
// bowl, the wind on the cliff.
const KEY = 'sv-world-sound';

export function createAmbience() {
  let ctx = null, master = null, on = false, duckK = 1;
  const layers = {}; // name → gain node
  const timers = [];
  let mix = { wind: 0.5, birds: 0.7, crickets: 0.25, crowd: 0, bell: 1 };

  const remembered = () => { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } };
  const remember = (v) => { try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* private mode */ } };

  function noiseBuffer(kind) {
    const n = ctx.sampleRate * 4, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0, b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else { b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0527; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12; }
    }
    return b;
  }
  const layer = (name) => { const g = ctx.createGain(); g.gain.value = 0; g.connect(master); layers[name] = g; return g; };
  const loopNoise = (kind) => { const s = ctx.createBufferSource(); s.buffer = noiseBuffer(kind); s.loop = true; s.start(); return s; };
  const later = (fn, min, max) => { const t = setTimeout(() => { if (on) fn(); later(fn, min, max); }, min + Math.random() * (max - min)); timers.push(t); };

  function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);

    // wind: brown noise through a slowly wandering band-pass, breathing in gusts
    const wind = layer('wind'), wsrc = loopNoise('brown'), wbp = ctx.createBiquadFilter();
    wbp.type = 'bandpass'; wbp.frequency.value = 420; wbp.Q.value = 0.7;
    const gust = ctx.createGain(); gust.gain.value = 0.55;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.07; lfoG.gain.value = 0.35; lfo.connect(lfoG).connect(gust.gain); lfo.start();
    const lfo2 = ctx.createOscillator(), lfo2G = ctx.createGain(); lfo2.frequency.value = 0.045; lfo2G.gain.value = 220; lfo2.connect(lfo2G).connect(wbp.frequency); lfo2.start();
    wsrc.connect(wbp).connect(gust).connect(wind);

    // crickets: a high tone pulsed in trains
    const crickets = layer('crickets');
    const cr = ctx.createOscillator(); cr.frequency.value = 4400;
    const crAm = ctx.createGain(); crAm.gain.value = 0.5;
    const pulse = ctx.createOscillator(); pulse.type = 'square'; pulse.frequency.value = 28;
    const pulseG = ctx.createGain(); pulseG.gain.value = 0.05;
    const train = ctx.createOscillator(); train.type = 'square'; train.frequency.value = 0.9;
    const trainG = ctx.createGain(); trainG.gain.value = 0.5;
    pulse.connect(pulseG); train.connect(trainG);
    const both = ctx.createGain(); both.gain.value = 0;
    pulseG.connect(both.gain); trainG.connect(crAm.gain);
    cr.connect(both).connect(crAm).connect(crickets);
    [cr, pulse, train].forEach((o) => o.start());

    // the crowd in the stadium: pink noise, voice band, swelling
    const crowd = layer('crowd'), csrc = loopNoise('pink'), cbp = ctx.createBiquadFilter();
    cbp.type = 'bandpass'; cbp.frequency.value = 700; cbp.Q.value = 0.6;
    const swell = ctx.createGain(); swell.gain.value = 0.8;
    const sl = ctx.createOscillator(), slG = ctx.createGain(); sl.frequency.value = 0.11; slG.gain.value = 0.3; sl.connect(slG).connect(swell.gain); sl.start();
    csrc.connect(cbp).connect(swell).connect(crowd);

    layer('birds'); layer('bell');
    later(bird, 1800, 6500);
    later(bell, 14000, 30000);
    return true;
  }

  // a bird: two to five quick chirps, each a fast falling-then-rising sweep
  function bird() {
    const t0 = ctx.currentTime, n = 2 + Math.floor(Math.random() * 4), base = 2400 + Math.random() * 2200, pan = ctx.createStereoPanner?.();
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(layers.birds); }
    for (let i = 0; i < n; i++) {
      const t = t0 + i * (0.09 + Math.random() * 0.06), o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(base * 1.25, t);
      o.frequency.exponentialRampToValueAtTime(base * 0.8, t + 0.05);
      o.frequency.exponentialRampToValueAtTime(base * 1.1, t + 0.08);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(pan || layers.birds); o.start(t); o.stop(t + 0.1);
    }
  }
  // the temple bell: inharmonic partials with a long tail
  function bell() {
    const t = ctx.currentTime, f = 196;
    [[1, 0.5, 7], [2.76, 0.22, 4], [5.4, 0.12, 2.5], [8.93, 0.06, 1.5], [0.5, 0.18, 9]].forEach(([m, a, d]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f * m;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * 0.16, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(layers.bell); o.start(t); o.stop(t + d);
    });
  }

  function apply(fade = 1.5) {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const k in layers) layers[k].gain.setTargetAtTime(mix[k] ?? 0, t, fade / 3);
    master.gain.setTargetAtTime(on ? 0.8 * duckK : 0, t, 0.4);
  }

  async function set(v) {
    on = v; remember(v);
    if (v && !ctx && !build()) { on = false; return false; }
    if (v) await ctx.resume().catch(() => {});
    apply();
    if (!v) { timers.forEach(clearTimeout); timers.length = 0; } else if (!timers.length) { later(bird, 1500, 6000); later(bell, 12000, 28000); }
    return on;
  }

  // the mix for a place on the journey
  const PLACES = {
    gate: { wind: 0.45, birds: 0.8, crickets: 0.2, crowd: 0 },
    village: { wind: 0.35, birds: 0.9, crickets: 0.3, crowd: 0 },
    cliff: { wind: 0.85, birds: 0.35, crickets: 0.1, crowd: 0 },
    shrine: { wind: 0.4, birds: 0.6, crickets: 0.45, crowd: 0 },
    stadium: { wind: 0.25, birds: 0.1, crickets: 0, crowd: 0.9 },
    indoors: { wind: 0.12, birds: 0.15, crickets: 0.15, crowd: 0 },
  };
  let place = 'gate';
  return {
    get on() { return on; },
    remembered,
    toggle: () => set(!on),
    set,
    setPlace(p) { if (p === place || !PLACES[p]) return; place = p; mix = { ...mix, ...PLACES[p] }; apply(2.5); },
    duck(d) { duckK = d ? 0.25 : 1; apply(); },
  };
}
