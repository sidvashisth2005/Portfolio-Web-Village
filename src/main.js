import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { gallery, moves, profile, site, PREVIEW, LIVE } from './data.js';
import { contentHTML, moveInfoHTML, NUMERALS } from './content.js';
import { hasWebGL, isMobile } from './env.js';
import { rollify, stripReveal, magnetic } from './ui/textfx.js';
import { initPodcast } from './ui/podcast.js';
import { createLoader } from './ui/loader.js';
import { initServices } from './ui/services.js';
import { secretDoor } from './ui/guard.js';

gsap.registerPlugin(ScrollTrigger);

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const webgl = hasWebGL();
const mobile = isMobile();
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
if (!webgl) document.documentElement.classList.add('no-webgl');

// Shared scene state. Scroll code drives these from the start; each WebGL scene adopts its object when it is built.
const S = {
  bgInvert: { value: 0 },
  orbit: { progress: 0 },
  duality: { targetWarp: 0, targetCurve: 0 },
  moves: { target: 0 },
  vortex: { progress: 0 },
};
const gl = {};
// Give the browser a turn between setup steps, so no single task blocks input for long
const yieldNow = () => (globalThis.scheduler?.yield ? scheduler.yield() : new Promise((r) => setTimeout(r, 0)));
const GL_IMG = (src) => src.replace('img/gallery/', 'img/gallery/gl/');

/* ---------------- Content ---------------- */
// Prerendered into index.html at build time; filled here only if a container is still empty (dev).
function renderContent() {
  Object.entries(contentHTML()).forEach(([id, html]) => { const el = $(`#${id}`); if (el && !el.childElementCount) el.innerHTML = html; });
  const st = $('#lvl-stage'); if (st) st.dataset.numerals = NUMERALS.join(',');
}

function setMoveInfo(i) {
  const m = moves[i];
  $('#moves-info').innerHTML = moveInfoHTML(i);
  $('#moves-kanji').textContent = m.kanji;
  $('#moves-count').textContent = `${String(i + 1).padStart(2, '0')} / ${String(moves.length).padStart(2, '0')}`;
  $$('.move-pill').forEach((p, j) => {
    p.classList.toggle('is-active', j === i);
    p.setAttribute('aria-selected', String(j === i));
  });
  if (!reduce) gsap.fromTo('#moves-info > *', { y: 18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, stagger: 0.05, ease: 'power3.out' });
}

/* ---------------- Loading ---------------- */
function createManager(onProgress) {
  const items = new Set();
  let total = 0, done = 0;
  return {
    start(k) { if (!items.has(k)) { items.add(k); total++; } },
    done() { done++; onProgress(done / Math.max(total, 1)); },
  };
}

function loadImage(src, manager) {
  return new Promise((res) => {
    manager?.start(src);
    const im = new Image();
    im.onload = () => { manager?.done(); res(im); };
    im.onerror = () => { manager?.done(); res(null); };
    im.src = src;
  });
}

// A refresh always starts fresh: loader first, then the top of the page (no restored scroll, no hash jump)
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
// (a link from the village to one section, like ./?site=2d#flashbacks, still lands there once the page is ready)
const deepLink = /^#[\w-]+$/.test(location.hash) ? location.hash : '';
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
window.scrollTo(0, 0);
window.addEventListener('beforeunload', () => window.scrollTo(0, 0));

async function boot() {
  await yieldNow();
  // the admin's preview frame: rearrange and refill the page from the unsaved draft first
  if (PREVIEW || LIVE.on) (await import('./preview.js')).previewDOM(PREVIEW);
  renderContent();
  $$('.menu__label').forEach((el) => {
    const t = el.textContent;
    el.innerHTML = `<span class="first">${t.charAt(0)}</span>${t.slice(1)}`;
  });
  await yieldNow();

  // The loader's intro is pure CSS, so it is already on screen. Only the essentials gate the reveal:
  // fonts and the hero portrait. Three.js and the 3D scenes load behind it and start on first interaction.
  const loader = createLoader($('#preloader'));
  const manager = createManager((p) => loader.setProgress(p));
  const tick = () => loader.tick();
  gsap.ticker.add(tick);

  manager.start('fonts');
  const fontsReady = Promise.all([
    document.fonts.ready,
    document.fonts.load('900 100px "Big Shoulders Display"'),
    document.fonts.load('500 20px "Azeret Mono"'),
  ]).catch(() => {}).then(() => manager.done());
  await Promise.all([fontsReady, loadImage(mobile ? 'img/hero-ink-m.webp' : 'img/hero-ink.webp', manager)]);
  loader.setProgress(1);
  await loader.ready();
  gsap.ticker.remove(tick);
  await start(loader);
}

/* ---------------- WebGL: loads in the background, starts on intent ---------------- */
let scenesPromise = null;
const scenes = () => (scenesPromise ||= import('./gl/scenes.js'));
const idle = (fn, timeout = 600) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout }) : setTimeout(fn, 1));
const nextTask = () => new Promise((r) => setTimeout(r, 0));

// Builds one scene off the critical path: create it in its own task, compile its shaders in parallel,
// draw one frame, then fade its canvas in.
async function build(key, make) {
  if (gl[key] !== undefined) return;
  gl[key] = null;
  try {
    const m = await make();
    if (!m) return;
    await nextTask();
    await m.compile?.().catch(() => {});
    await nextTask();
    m.render(performance.now() / 1000);
    gl[key] = m;
    document.documentElement.classList.add(`gl-${key}`);
  } catch (e) {
    console.warn('scene', key, e);
  }
}

function enhance() {
  if (!webgl || enhance.done) return;
  enhance.done = true;
  try {
    const c = document.createElement('canvas');
    if (!(c.getContext('webgl2') || c.getContext('webgl'))) throw new Error('no context');
  } catch {
    document.documentElement.classList.add('no-webgl');
    return;
  }
  const orbitSrc = gallery.slice(0, mobile ? 10 : 16).map((g) => GL_IMG(g.src));
  let orbitTex = null;
  const orbitTextures = async () => (orbitTex ||= scenes().then((G) => Promise.all(orbitSrc.map((src) => G.loadTexture(src)))).then((t) => t.filter(Boolean)));
  (async () => {
    const G = await scenes();
    await build('bg', () => G.createBackground($('#bg-canvas'), S.bgInvert));
    await build('hero', async () => {
      const t = await G.loadTexture('img/hero-cutout.webp');
      if (!t) return null;
      const h = G.createHero($('#hero-canvas'), t, t.image, { auto: !reduce });
      h.uniforms.uReveal.value = 1;
      return h;
    });
    await build('orbit', async () => G.createOrbit($('#orbit-canvas'), await orbitTextures(), S.orbit));
    // The scenes further down build when you get within a couple of screens of them.
    const later = {
      '.duality': () => build('duality', () => G.createDuality($('#duality-canvas'), (site.duality?.words || ['Strategist', 'Builder']).map((w) => String(w).toUpperCase()), S.duality)),
      '.moves': () => build('moves', async () => G.createMoves($('#moves-canvas'), moves, await Promise.all(moves.map((m) => loadImage(m.image))), S.moves)),
      '.vortex': () => build('vortex', async () => G.createVortex($('#vortex-canvas'), await orbitTextures(), await G.loadTexture('img/dealwithit.webp'), S.vortex)),
    };
    // While the visitor is still at the top, every scene further down is built too, one at a time in idle moments,
    // so scrolling only reveals what is already there. A section you scroll toward early jumps the queue.
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (!en.isIntersecting) return;
      io.unobserve(en.target);
      const key = Object.keys(later).find((sel) => en.target.matches(sel));
      later[key]();
    }), { rootMargin: '220% 0px 220% 0px' });
    // (a section hidden in the admin isn't on the page, so its scene is never built)
    Object.keys(later).forEach((sel) => { if ($(sel)) io.observe($(sel)); else delete later[sel]; });
    for (const make of Object.values(later)) { await new Promise((r) => idle(r, 1200)); await make(); }
  })();
}

/* ---------------- Start ---------------- */
async function start(loader) {
  // Smooth scroll
  let lenis = null;
  if (!reduce) {
    lenis = new Lenis({ lerp: 0.08, smoothWheel: true, syncTouch: false });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
  }
  window.lenis = lenis;
  const scrollTo = (target, immediate = false) => {
    // the hero is pinned, so its element offset lands at the end of the pin; home is always 0
    if (target === $('#top')) target = 0;
    if (lenis) lenis.scrollTo(target, { immediate, duration: 1.4, force: true });
    else (typeof target === 'number' ? window.scrollTo(0, target) : target.scrollIntoView());
  };
  const podcast = initPodcast();

  // Reveal: the loader plays its cut; as its curtain lifts, the hero animates in underneath.
  const pre = $('#preloader');
  const heroIn = gsap.timeline({ paused: true })
    .from('.hero__name span', { yPercent: 110, duration: 1.1, stagger: 0.08, ease: 'expo.out' }, 0.25)
    .from('.hero__copy .label, .hero__lede, .hero__ctas, .hero__rank', { y: 30, autoAlpha: 0, duration: 0.8, stagger: 0.06, ease: 'power3.out' }, 0.35)
    .from('.marquee', { yPercent: 6, duration: 1.2, ease: 'expo.out' }, 0.2)
    .from('.hero__fallback', { yPercent: 25, duration: 1.6, ease: 'expo.out' }, 0);
  lenis?.scrollTo(0, { immediate: true, force: true });
  if (reduce) heroIn.progress(1);

  await yieldNow();
  await setupScroll({ scrollTo, lenis });
  await yieldNow();
  setupMenu(scrollTo);
  await yieldNow();
  setupMisc();
  await yieldNow();

  loader.finish(() => { if (!reduce) heroIn.play(); }).then(() => {
    pre.remove();
    // the scrollbar gutter is reserved while loading, so nothing moved and no full refresh is needed
    document.body.classList.remove('is-loading');
    const deep = deepLink && ($(`#sp-${deepLink.slice(1)}`) || $(deepLink));
    if (deep) requestAnimationFrame(() => { ScrollTrigger.refresh(); scrollTo(deep, true); });
    gsap.ticker.lagSmoothing(0);
    // below-the-fold images load once the hero has painted: near ones as you approach, the rest in idle time
    const lazy = $$('img[data-src]');
    const load = (img) => { if (img.dataset.src) { img.src = img.dataset.src; img.removeAttribute('data-src'); } };
    const iio = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { iio.unobserve(e.target); load(e.target); } }), { rootMargin: '150% 0px' });
    lazy.forEach((img) => iio.observe(img));
    // and then all the rest at once, at low priority, so nothing below the fold is still loading when it arrives
    idle(() => lazy.forEach((img) => { img.fetchPriority = 'low'; load(img); }), 800);
    idle(() => { const a = $('#player-audio'); if (a && a.preload === 'none') a.preload = 'metadata'; }, 3000);
    // fetch the 3D chunk into cache at low priority, now that the page itself is done
    const chunk = document.querySelector('meta[name="scenes-chunk"]')?.content;
    if (webgl && chunk) { const l = document.createElement('link'); l.rel = 'prefetch'; l.href = chunk; document.head.append(l); }
    // letter-roll hover effects are pure polish, so they're built in idle time
    idle(() => $$('[data-roll]').forEach((el) => rollify(el)), 2000);
    // WebGL starts the moment someone moves, touches, scrolls or types (or after a few quiet seconds).
    const go = () => { ['pointermove', 'pointerdown', 'touchstart', 'wheel', 'keydown', 'scroll'].forEach((t) => window.removeEventListener(t, go)); clearTimeout(timer); enhance(); };
    ['pointermove', 'pointerdown', 'touchstart', 'wheel', 'keydown', 'scroll'].forEach((t) => window.addEventListener(t, go, { passive: true }));
    const timer = setTimeout(go, 1500); // (or as soon as the page is quiet: the scenes are ready before you reach them)
  });

  // Looping CSS animations pause off screen
  const lio = new IntersectionObserver((entries) => entries.forEach((en) => en.target.classList.toggle('is-live', en.isIntersecting)));
  $$('[data-live]').forEach((el) => lio.observe(el));

  // Render loop: each scene draws only while its section is on screen (tracked by IntersectionObserver,
  // so nothing measures layout per frame).
  const visible = new Set();
  const watch = { hero: '#top .hero__sticky', orbit: '#top .hero__sticky', duality: '.duality__sticky', moves: '.moves__sticky', vortex: '.vortex__sticky', onair: '.onair__sticky' };
  const vio = new IntersectionObserver((entries) => entries.forEach((en) => {
    Object.entries(watch).forEach(([k, sel]) => { if (en.target === $(sel)) { if (en.isIntersecting) visible.add(k); else visible.delete(k); } });
  }), { rootMargin: '50px 0px' });
  new Set(Object.values(watch)).forEach((sel) => { if ($(sel)) vio.observe($(sel)); });
  let frames = 0, last = performance.now(), fps = 0;
  gsap.ticker.add((time) => {
    gl.bg?.render(time);
    for (const k of visible) gl[k]?.render(time);
    if (visible.has('onair')) podcast.render(time);
    if (visible.has('duality') && gl.duality) updateLadders(S.duality);
    frames++;
    const now = performance.now();
    if (now - last > 500) { fps = Math.round((frames * 1000) / (now - last)); frames = 0; last = now; const j = $('#judge'); if (j) j.textContent = `${fps} FPS · ${webgl ? 'WebGL' : 'no WebGL'} · ${mobile ? 'mobile' : 'desktop'} tier`; }
  });
}

/* ---------------- Scroll choreography ---------------- */
async function setupScroll({ scrollTo }) {
  const H = () => window.innerHeight;

  // HERO: pin, card zooms out, world inverts to crimson, strip reveal, photo orbit
  if (!reduce) {
    const welcome = $('#welcome');
    const strip = $('#welcome-strip');
    const tl = gsap.timeline({
      scrollTrigger: { trigger: '#top', pinSpacer: '#sp-top', start: 'top top', end: () => `+=${mobile ? 2200 : 3600}`, pin: true, scrub: mobile ? 0.3 : 0.6, anticipatePin: 1, invalidateOnRefresh: true },
    });
    tl.to('#hero-card', { scale: 0.44, borderRadius: 18, boxShadow: '0 30px 100px rgba(0,0,0,.95), 0 0 0 1px rgba(224,24,45,.5)', ease: 'power1.inOut', duration: 0.2 }, 0)
      .to('.hero__copy, .hero__rank, .hero__hint', { autoAlpha: 0, duration: 0.08 }, 0.02);
    if (webgl) tl.to(S.bgInvert, { value: 1, duration: 0.14, ease: 'power1.inOut' }, 0.1);
    tl.to('#hero-card', { autoAlpha: 0, scale: 0.36, duration: 0.07 }, 0.2)
      .to(welcome, { opacity: 1, duration: 0.04 }, 0.22)
      .fromTo(strip.querySelector('.strip-reveal__bar'), { left: '0%', width: '0%' }, { width: '100%', duration: 0.05, ease: 'power2.inOut' }, 0.24)
      .set(strip.querySelector('.strip-reveal__text'), { opacity: 1 }, 0.29)
      .to(strip.querySelector('.strip-reveal__bar'), { left: '100%', width: '0%', duration: 0.05, ease: 'power2.inOut' }, 0.29)
      .fromTo('.welcome__name', { scale: 0.6, autoAlpha: 0, filter: 'blur(14px)' }, { scale: 1, autoAlpha: 1, filter: 'blur(0px)', duration: 0.08, ease: 'power3.out' }, 0.27)
      .fromTo('.welcome__jp', { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: 0.05 }, 0.32);
    if (webgl) tl.fromTo(S.orbit, { progress: 0 }, { progress: 1, duration: 0.6, ease: 'none' }, 0.3);
    tl.to(welcome, { opacity: 0, duration: 0.06 }, 0.9);
    if (webgl) tl.to(S.bgInvert, { value: 0, duration: 0.1 }, 0.88);
  }

  await yieldNow();
  // ABOUT: lanyards swing with scroll, headline words rise, spots open on hover / tap / focus
  if (!reduce && $('#about')) {
    gsap.timeline({ scrollTrigger: { trigger: '#about', start: 'top 85%', end: 'bottom 15%', scrub: 1 } })
      .fromTo(['#lanyard-left', '#lanyard-right'], { y: -260, rotate: (i) => (i ? 14 : -14) }, { y: 0, rotate: 0, ease: 'power2.out', duration: 0.4 })
      .to('#lanyard-left', { rotate: 8, duration: 0.3 }, 0.4).to('#lanyard-right', { rotate: -10, duration: 0.3 }, 0.4)
      .to(['#lanyard-left', '#lanyard-right'], { y: -120, rotate: 0, duration: 0.3 }, 0.7);
    gsap.from('.spot-head .line', { yPercent: 60, autoAlpha: 0, duration: 1, stagger: 0.08, ease: 'expo.out', scrollTrigger: { trigger: '.spot-head', start: 'top 80%' } });
  }
  const spots = $$('.spot');
  const cardSize = () => (window.innerWidth >= 900 ? { w: '26rem', h: '18rem' } : { w: `${Math.min(window.innerWidth * 0.78, 310)}px`, h: `${Math.min(window.innerWidth * 0.78, 310) * 0.72}px` });
  const openSpot = (s) => {
    spots.forEach((o) => o !== s && closeSpot(o));
    s.classList.add('is-active');
    const c = cardSize();
    gsap.to(s.querySelector('.spot__card'), { width: c.w, height: c.h, duration: reduce ? 0 : 0.6, ease: 'power3.out', overwrite: 'auto' });
  };
  const closeSpot = (s) => {
    s.classList.remove('is-active');
    gsap.to(s.querySelector('.spot__card'), { width: 0, height: 0, duration: reduce ? 0 : 0.35, ease: 'power3.out', overwrite: 'auto' });
  };
  // No pin: the headline keeps scrolling, and whichever square is passing the middle of the screen
  // pops its photo out. Only one is open at a time.
  let autoSpot = -1;
  if (!reduce) {
    const pick = () => {
      const mid = window.innerHeight * 0.5;
      let best = -1, bd = window.innerHeight * 0.16;
      spots.forEach((sp, i) => {
        const r = sp.getBoundingClientRect();
        const d = Math.abs(r.top + r.height / 2 - mid);
        if (d < bd) { bd = d; best = i; }
      });
      if (best === autoSpot) return;
      autoSpot = best;
      if (best < 0) spots.forEach(closeSpot); else openSpot(spots[best]);
    };
    if (spots.length) ScrollTrigger.create({ trigger: '.spot-head', start: 'top bottom', end: 'bottom top', onUpdate: pick, onLeave: () => { autoSpot = -1; spots.forEach(closeSpot); }, onLeaveBack: () => { autoSpot = -1; spots.forEach(closeSpot); } });
  }
  spots.forEach((s) => {
    s.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && openSpot(s));
    s.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && closeSpot(s));
    s.addEventListener('focus', () => openSpot(s));
    s.addEventListener('blur', () => closeSpot(s));
    s.addEventListener('click', () => (s.classList.contains('is-active') ? closeSpot(s) : openSpot(s)));
  });

  await yieldNow();
  // TWO SIDES: pinned. The word bends as you arrive, then one deliberate flip from STRATEGIST to BUILDER.
  const dual = $('#duality-sticky');
  let dualST = null;
  const setSide = (b, warped) => {
    dual.classList.toggle('is-b', b);
    dual.classList.toggle('show-a', !b && warped);
    dual.classList.toggle('show-b', b);
  };
  if (!dual) { /* hidden */ } else if (webgl && !reduce) {
    dualST = ScrollTrigger.create({
      trigger: '#duality', pinSpacer: '#sp-duality', start: 'top top', end: () => `+=${mobile ? 1300 : 1700}`, pin: true, anticipatePin: 1, invalidateOnRefresh: true,
      onUpdate: (self) => {
        const p = self.progress;
        const st = S.duality;
        st.targetWarp = Math.min(1, p / 0.15);
        // flips soon after STRATEGIST is fully bent
        const b = p > 0.32;
        st.targetCurve = b ? 1 : 0;
        setSide(b, st.targetWarp > 0.6);
      },
      onLeaveBack: () => { S.duality.targetWarp = 0; S.duality.targetCurve = 0; setSide(false, false); },
    });
  } else if (webgl) {
    S.duality.targetWarp = 0.75;
    setSide(false, true);
    dual.classList.add('show-b');
  }
  $$('[data-ladder]').forEach((btn) => btn.addEventListener('click', (e) => {
    if (!dualST) return;
    const r = btn.getBoundingClientRect();
    const toB = (e.clientY - r.top) / r.height >= 0.5;
    scrollTo(dualST.start + (dualST.end - dualST.start) * (toB ? 0.62 : 0.22));
  }));

  await yieldNow();
  // BATTLE STATS: pinned horizontal run; each card flips from its back, counts up and fills its meter
  const cardsEls = $$('.tcard');
  const setCard = (card, p) => {
    if (card.dataset.special) {
      card.querySelector('.tcard__inner').style.transform = `rotateY(${180 - 180 * p}deg)`;
      card.querySelector('.tcard__meter i').style.width = `${100 * Math.min(1, Math.max(0, (p - 0.5) / 0.5))}%`;
      return;
    }
    const target = +card.dataset.count;
    const from = +(card.dataset.from || 0);
    const suffix = card.dataset.suffix;
    card.querySelector('.tcard__inner').style.transform = `rotateY(${180 - 180 * p}deg)`;
    // counts up from 0, or down from `data-from` (the research card drops 100% → 0%)
    const v = Math.round(from + (target - from) * Math.min(1, Math.max(0, (p - 0.45) / 0.55)));
    card.querySelector('.tcard__num').innerHTML = `${v.toLocaleString('en-IN')}<small>${suffix}</small>`;
    card.querySelector('.tcard__meter i').style.width = `${+card.dataset.bar * 100 * Math.min(1, Math.max(0, (p - 0.5) / 0.5))}%`;
  };
  if (!cardsEls.length) { /* hidden */ } else if (!reduce) {
    const track = $('#stats-track');
    const last = cardsEls[cardsEls.length - 1];
    const dist = () => last.offsetLeft + last.offsetWidth / 2 - window.innerWidth / 2;
    const update = () => {
          const mid = window.innerWidth / 2;
          let best = 0, bd = Infinity;
          cardsEls.forEach((c, i) => {
            const r = c.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const d = Math.abs(cx - mid);
            if (d < bd) { bd = d; best = i; }
            // flip as the card travels from the right edge to just right of centre
            const p = Math.min(1, Math.max(0, (window.innerWidth * 0.98 - cx) / (window.innerWidth * 0.34)));
            setCard(c, p);
            c.style.transform = `translateY(${(1 - p) * 40}px) scale(${0.86 + p * 0.14})`;
          });
          $('#stats-idx').textContent = String(best + 1).padStart(2, '0');
          // the heading steps back as the first card slides underneath it
          const head = $('.stats__head');
          const firstLeft = cardsEls[0].getBoundingClientRect().left;
          const hr = head.getBoundingClientRect().right;
          head.style.opacity = window.innerWidth <= 760 ? 1 : Math.min(1, Math.max(0.08, (firstLeft - hr + 60) / 240));
    };
    gsap.to(track, {
      x: () => -dist(), ease: 'none', onUpdate: update,
      scrollTrigger: { trigger: '#numbers', pinSpacer: '#sp-numbers', start: 'top top', end: () => `+=${dist() * 1.15}`, pin: true, anticipatePin: 1, scrub: 0.6, invalidateOnRefresh: true },
    });
    gsap.to('#stats-bgtype', { xPercent: -30, ease: 'none', scrollTrigger: { trigger: '#numbers', start: 'top top', end: () => `+=${dist() * 1.15}`, scrub: 1, invalidateOnRefresh: true } });
    cardsEls.forEach((c) => setCard(c, 0));
  } else {
    cardsEls.forEach((c) => setCard(c, 1));
  }
  // Tilt that follows the pointer
  if (window.matchMedia('(hover: hover)').matches) {
    cardsEls.forEach((c) => {
      const tilt = c.querySelector('.tcard__tilt');
      c.addEventListener('pointermove', (e) => {
        const r = c.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        if (!reduce) tilt.style.transform = `rotateX(${(0.5 - y) * 14}deg) rotateY(${(x - 0.5) * 18}deg)`;
      });
      c.addEventListener('pointerleave', () => { tilt.style.transform = ''; });
    });
  }

  await yieldNow();
  // MOVES: pinned, scroll walks through the four techniques
  let active = 0;
  const n = moves.length;
  let movesST = null;
  if (!reduce && $('#moves') && n > 1) {
    movesST = ScrollTrigger.create({
      trigger: '#moves', pinSpacer: '#sp-moves', start: 'top top', end: () => `+=${(mobile ? 700 : 950) * (n - 1)}`, pin: true, anticipatePin: 1, scrub: true, invalidateOnRefresh: true,
      onUpdate: (self) => {
        const t = self.progress * (n - 1);
        S.moves.target = t;
        const idx = Math.round(t);
        if (idx !== active) { active = idx; setMoveInfo(idx); }
      },
    });
    gsap.from(['.moves__left', '.moves__nav'], { y: 40, autoAlpha: 0, duration: 0.9, stagger: 0.12, ease: 'power3.out', scrollTrigger: { trigger: '#moves', start: 'top 70%' } });
  }
  $$('.move-pill').forEach((p) => p.addEventListener('click', () => {
    const i = +p.dataset.index;
    if (movesST) scrollTo(movesST.start + (movesST.end - movesST.start) * (i / (n - 1)));
    else { S.moves.target = i; active = i; setMoveInfo(i); }
  }));

  await yieldNow();
  // TRAINING: the level-up screen pins here (created in page order so later pins measure correctly)
  if ($('#lvl') && document.querySelector('.lvl__card')) setupLevel(scrollTo);
  $$('.award, .quests li').forEach((el) => gsap.from(el, { y: 40, autoAlpha: 0, duration: 0.8, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 90%' } }));

  await yieldNow();
  // VORTEX: pinned spiral, header lifts away, counter climbs
  const counter = $('#vortex-count');
  // the closing card lays itself over the podcast when the podcast is the last section before it
  const pull = () => document.querySelectorAll('.stack-pull').forEach((el) => (el.style.marginTop = !reduce && $('#main').lastElementChild?.id === 'sp-onair' ? `${-window.innerHeight}px` : '0px'));
  pull();
  ScrollTrigger.addEventListener('refreshInit', pull);
  if (!reduce && $('#flashbacks')) {
    // The spiral in three acts: it gathers behind the title as the section arrives, turns through the archive, then
    // ends: the whole helix rises away and Siddhant, left alone in the middle, steps forward out of it. Only then
    // does the pin let go and the podcast follow on below, in the page's own flow (nothing slides over the spiral).
    let enter = 0, inPin = 0;
    const SPIN = mobile ? 1800 : 3200; // the turning
    const END = mobile ? 800 : 1100; // the ending
    const cl = gsap.utils.clamp(0, 1);
    const gather = () => { S.vortex.vis = Math.max(enter * 0.55, inPin); };
    S.vortex.vis = 0;
    ScrollTrigger.create({
      trigger: '#sp-flashbacks', start: 'top 45%', end: 'top top', invalidateOnRefresh: true,
      onUpdate: (self) => { enter = self.progress; gather(); },
      onLeaveBack: () => { enter = 0; inPin = 0; gather(); },
    });
    ScrollTrigger.create({
      trigger: '#flashbacks', pinSpacer: '#sp-flashbacks', start: 'top top', end: () => `+=${SPIN + END}`, pin: true, anticipatePin: 1, scrub: true, invalidateOnRefresh: true,
      onUpdate: (self) => {
        const s = self.scroll() - self.start;
        const p = cl(s / SPIN), end = cl((s - SPIN) / END);
        S.vortex.progress = p;
        S.vortex.end = end;
        counter.textContent = Math.round(p * 6199).toLocaleString('en-IN');
        // the title holds while the spiral comes together behind it, then lifts away
        const h = cl((p - 0.05) / 0.09), head = $('#vortex-head');
        head.style.opacity = 1 - h;
        head.style.transform = `translateX(-50%) translateY(${-h * 90}px)`;
        inPin = 0.55 + 0.45 * cl(p / 0.1);
        gather();
      },
    });
    gsap.fromTo('#vortex-head > *', { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, ease: 'none', immediateRender: false, scrollTrigger: { trigger: '#sp-flashbacks', start: 'top 35%', end: 'top top', scrub: 0.4 } });
  } else if (webgl && $('#flashbacks')) S.vortex.progress = 0.3;

  await yieldNow();
  // ON AIR: the corner cut-outs, the title and the player come in while the section scrolls up into view (so there's
  // never an empty frame or a shrunken card on the way in), then the section holds while you read or press play
  if (!reduce && $('#onair')) {
    gsap.timeline({ scrollTrigger: { trigger: '#onair', start: 'top bottom', end: 'top 35%', scrub: 0.4, invalidateOnRefresh: true } })
      .fromTo('#corner-l', { xPercent: -45, autoAlpha: 0 }, { xPercent: 0, autoAlpha: 1, duration: 0.5, ease: 'power3.out' }, 0.1)
      .fromTo('#corner-r', { xPercent: 45, autoAlpha: 0 }, { xPercent: 0, autoAlpha: 1, duration: 0.5, ease: 'power3.out' }, 0.1)
      .fromTo('.onair__title', { y: 50, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.4 }, 0)
      .fromTo('#player', { scale: 0.86, y: 60, autoAlpha: 0 }, { scale: 1, y: 0, autoAlpha: 1, duration: 0.6, ease: 'power2.out' }, 0.25);
    ScrollTrigger.create({ trigger: '#onair', pinSpacer: '#sp-onair', start: 'top top', end: () => `+=${(mobile ? 500 : 800) + window.innerHeight}`, pin: true, anticipatePin: 1, invalidateOnRefresh: true });
    // on the way out the closing card slides up over the podcast, which settles back into the dark beneath it
    gsap.fromTo('#onair .onair__sticky', { opacity: 1, scale: 1 }, { opacity: 0.3, scale: 0.94, ease: 'none', immediateRender: false,
      scrollTrigger: { trigger: '#contact', start: 'top bottom', end: 'top top', scrub: true, invalidateOnRefresh: true } });
  }

  // CUSTOM BLOCKS (added in the admin): the card rises in as it arrives
  if (!reduce) document.querySelectorAll('[data-cblock]').forEach((el) => gsap.from(el.querySelectorAll('.cblock__txt > *, .cblock__fig'), { y: 50, autoAlpha: 0, duration: 0.9, stagger: 0.08, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 75%' } }));
  // sections can be reordered in the admin: measure the pins in page order, whatever order they were made in
  ScrollTrigger.sort();

  await yieldNow();
  // FOOTER: strip reveals, character rises, header logo steps aside
  ScrollTrigger.create({
    trigger: '#contact', start: 'top 70%', once: true,
    onEnter: () => {
      if (reduce) { $$('.footer [data-strip] .strip-reveal__text').forEach((t) => (t.style.opacity = 1)); return; }
      $$('.footer [data-strip]').forEach((el, i) => stripReveal(el, { delay: 0.15 + i * 0.18 }));
      gsap.from('#footer-char', { yPercent: 40, autoAlpha: 0, duration: 1.2, ease: 'expo.out' });
    },
  });
  // the wordmark tucks into the seal once you leave the top of the page
  ScrollTrigger.create({ start: 160, end: 'max', onToggle: (self) => $('#header').classList.toggle('is-compact', self.isActive) });
  ScrollTrigger.create({
    trigger: '#contact', start: 'top 40%',
    onEnter: () => gsap.to('#header-logo', { autoAlpha: 0, y: -20, duration: 0.3 }),
    onLeaveBack: () => gsap.to('#header-logo', { autoAlpha: 1, y: 0, duration: 0.3 }),
  });

  // fonts and late images can still move things: measure again once the page has fully loaded (it may already have)
  if (document.readyState === 'complete') requestAnimationFrame(() => ScrollTrigger.refresh());
  else window.addEventListener('load', () => ScrollTrigger.refresh(), { once: true });
  // ...and so can content that arrives later (the live GitHub list in the trophy room adds a few hundred pixels):
  // every pin below it would otherwise start that much too early, so the spiral would pin over the section before it
  // and the podcast would let go before the closing card had covered it. Whenever the page's height changes outside
  // a refresh, measure again.
  if (window.ResizeObserver) {
    const page = $('#main');
    let refreshing = false, known = page.offsetHeight, t = 0;
    ScrollTrigger.addEventListener('refreshInit', () => { refreshing = true; });
    ScrollTrigger.addEventListener('refresh', () => { refreshing = false; known = page.offsetHeight; });
    new ResizeObserver(() => {
      if (refreshing || Math.abs(page.offsetHeight - known) < 2) return;
      clearTimeout(t);
      t = setTimeout(() => ScrollTrigger.refresh(), 150);
    }).observe(page);
  }
}

/* ---------------- Experience ---------------- */
// Pinned. Each internship is a stage: one card at a time, the old one fully out before the new one comes in (never
// two on screen at once), the stage number and the skills it used beside it, and a track of all four below.
function setupLevel(scrollTo) {
  const cards = $$('.lvl__card'), trackBtns = $$('#lvl-track button'), sets = $$('.lvl__skills');
  const numerals = $('#lvl-stage').dataset.numerals.split(',');
  const n = cards.length;
  const num = $('#lvl-num'), kanji = $('#lvl-kanji');
  let cur = -1;

  const go = (i, animate = true) => {
    if (i === cur) return;
    const dir = i > cur ? 1 : -1, from = cur;
    cur = i;
    num.textContent = String(i + 1).padStart(2, '0');
    kanji.textContent = numerals[i];
    trackBtns.forEach((b, j) => { if (j === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); b.classList.toggle('is-done', j < i); });
    $('#lvl').style.setProperty('--stage', i / Math.max(1, n - 1));
    cards.forEach((c, j) => { c.classList.toggle('is-on', j === i); c.setAttribute('aria-hidden', j !== i); });
    sets.forEach((u, j) => u.classList.toggle('is-on', j === i));
    gsap.killTweensOf([...cards, num.parentElement, kanji]);
    if (!animate || reduce) { cards.forEach((c, j) => gsap.set(c, { autoAlpha: j === i ? 1 : 0, x: 0 })); return; }
    // every other card is already gone; the one leaving slides out quickly, then the new one settles in
    cards.forEach((c, j) => { if (j !== i && j !== from) gsap.set(c, { autoAlpha: 0 }); });
    const out = from >= 0 ? 0.28 : 0;
    if (from >= 0) gsap.to(cards[from], { autoAlpha: 0, x: -40 * dir, duration: out, ease: 'power2.in' });
    gsap.fromTo(cards[i], { autoAlpha: 0, x: 40 * dir }, { autoAlpha: 1, x: 0, duration: 0.6, delay: out, ease: 'expo.out' });
    gsap.fromTo([num.parentElement, kanji], { yPercent: 20 * dir, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.6, delay: out * 0.5, ease: 'expo.out' });
  };
  go(0, false);

  if (reduce) { $('#lvl').classList.add('is-static'); return; }
  const st = ScrollTrigger.create({
    trigger: '#lvl', pinSpacer: '#sp-lvl', start: 'top top', end: () => `+=${(mobile ? 650 : 800) * n}`, pin: true, anticipatePin: 1, invalidateOnRefresh: true,
    onUpdate: (self) => {
      $('#lvl').style.setProperty('--p', self.progress);
      go(Math.min(n - 1, Math.floor(self.progress * n * 0.999 + 0.0001)));
    },
  });
  trackBtns.forEach((b) => b.addEventListener('click', () => scrollTo(st.start + ((+b.dataset.i + 0.5) / n) * (st.end - st.start))));
}

/* ---------------- Menu + circular transitions ---------------- */
function setupMenu(scrollTo) {
  const btn = $('#menu-btn'), menu = $('#menu');
  let open = false;
  const items = $$('.menu__item');
  const tl = gsap.timeline({ paused: true })
    .set(menu, { visibility: 'visible', contentVisibility: 'visible' })
    .to('.menu__bg', { clipPath: 'circle(150% at calc(100% - 56px) 42px)', duration: 0.8, ease: 'expo.inOut' })
    .to(items, { y: 0, opacity: 1, duration: 0.6, stagger: 0.05, ease: 'power3.out' }, 0.35)
    .to('.menu__side', { opacity: 1, duration: 0.5 }, 0.5);
  const toggle = (state = !open) => {
    open = state;
    document.body.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    menu.setAttribute('aria-hidden', String(!open));
    if (open) { window.lenis?.stop(); tl.timeScale(1).play(); items[0]?.focus({ preventScroll: true }); } else { window.lenis?.start(); tl.timeScale(1.6).reverse(); }
  };
  btn.addEventListener('click', () => toggle());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { toggle(false); btn.focus(); } });

  const overlay = $('#transition');
  const circleTo = (href, x, y) => {
    const target = $(href);
    if (!target) return;
    if (reduce) { toggle(false); scrollTo(target, true); return; }
    gsap.timeline()
      .set(overlay, { clipPath: `circle(0% at ${x}px ${y}px)` })
      .to(overlay, { clipPath: `circle(150% at ${x}px ${y}px)`, duration: 0.65, ease: 'expo.inOut' })
      .add(() => { if (open) toggle(false); scrollTo(target, true); })
      .to(overlay, { clipPath: `circle(0% at ${window.innerWidth / 2}px ${window.innerHeight / 2}px)`, duration: 0.7, ease: 'expo.inOut', delay: 0.1 });
  };
  items.forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); circleTo(a.getAttribute('href'), e.clientX || window.innerWidth / 2, e.clientY || window.innerHeight / 2); }));
  $$('a[href^="#"]:not(.menu__item):not([data-scroll-open])').forEach((a) => a.addEventListener('click', (e) => {
    const href = a.getAttribute('href');
    if (href.length < 2) return;
    e.preventDefault();
    if (href === '#top' || href === '#contact') circleTo(href, e.clientX, e.clientY);
    else scrollTo($(href));
  }));
}

/* ---------------- Small delights ---------------- */
function setupMisc() {
  // Live IST clock
  const clock = $('#clock');
  const tickClock = () => {
    try { clock.textContent = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { /* ignore */ }
  };
  tickClock();
  setInterval(tickClock, 1000);

  // Copyright year stays current without a rebuild
  const year = $('#year');
  if (year) year.textContent = new Date().getFullYear();

  // Copy email
  const copyBtn = $('#copy-mail'), copyState = $('#copy-state');
  copyBtn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(profile.email); copyState.textContent = 'Copied'; } catch { copyState.textContent = 'Select it'; }
    setTimeout(() => (copyState.textContent = 'Copy'), 2000);
  });

  // Signed in to the admin in this browser: a ✎ button that opens the editor at the section you're looking at
  let isAdmin = false;
  try { isAdmin = localStorage.getItem('sv-admin') === '1'; } catch { /* storage blocked */ }
  if (isAdmin && !PREVIEW) {
    const fab = document.createElement('a');
    fab.className = 'edit-fab'; fab.href = 'admin'; fab.innerHTML = '<span aria-hidden="true">✎</span> Edit site';
    const AREA = { top: 'intro', about: 'about', duality: 'sides', numbers: 'stats', moves: 'projects', training: 'experience', lvl: 'experience', flashbacks: 'gallery', onair: 'podcast', contact: 'footer' };
    fab.addEventListener('click', () => {
      const mid = window.innerHeight / 2;
      const sec = [...document.querySelectorAll('#main > [id], #main > .pin-spacer > [id], #contact')].find((el) => { const r = el.getBoundingClientRect(); return r.top <= mid && r.bottom >= mid; });
      const id = sec?.id || 'top';
      fab.href = `admin#${id.startsWith('cb-') ? 'layout' : AREA[id] || 'intro'}`;
    });
    document.body.append(fab);
  }

  // Magnetic buttons
  if (!reduce && window.matchMedia('(hover: hover)').matches) $$('.magnetic').forEach((el) => magnetic(el));

  // Cursor: a tiny crimson diamond with the SV seal as a hairline frame trailing it.
  // Over anything clickable the frame draws itself into a single stroke, 一.
  const cursor = $('#cursor'), label = $('#cursor-label');
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches && !reduce) {
    document.documentElement.classList.add('has-cursor');
    const dot = cursor.querySelector('.cursor__dot'), frame = cursor.querySelector('.cursor__frame');
    const pos = { x: -100, y: -100 }, cur = { x: -100, y: -100 };
    const labels = [['.spot', 'View'], ['.move-pill', 'Pick'], ['.ladder', 'Switch'], ['.footer__cta, .hero__ctas .pill--red, a[href^="mailto"]', 'Say hi'], ['a[download]', 'Save'], ['a[target="_blank"]', 'Open'], ['[data-cursor]', '']];
    const lightSel = '.duality__sticky:not(.is-b), .footer__card';
    window.addEventListener('pointermove', (e) => {
      pos.x = e.clientX; pos.y = e.clientY; cursor.style.opacity = 1;
      dot.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
    }, { passive: true });
    document.addEventListener('pointerleave', () => (cursor.style.opacity = 0));
    window.addEventListener('pointerdown', () => cursor.classList.add('is-down'));
    window.addEventListener('pointerup', () => cursor.classList.remove('is-down'));
    document.addEventListener('pointerover', (e) => {
      const t = e.target;
      if (t.closest('input, textarea, select')) { cursor.classList.add('is-text'); return; }
      cursor.classList.remove('is-text');
      const hit = t.closest('a, button, label, [role="button"], .spot, .ladder, [data-cursor]');
      cursor.classList.toggle('is-hover', !!hit);
      let text = '';
      if (hit) { const m = labels.find(([sel]) => hit.matches(sel)); text = hit.dataset.cursor || (m ? m[1] : ''); }
      label.textContent = text;
      cursor.classList.toggle('has-label', !!text);
      cursor.classList.toggle('is-light', !!t.closest(lightSel));
    });
    gsap.ticker.add(() => {
      cur.x += (pos.x - cur.x) * 0.22; cur.y += (pos.y - cur.y) * 0.22;
      frame.style.transform = `translate(${cur.x}px, ${cur.y}px)`;
    });
  }

  // Konami reward: pixel "deal with it" shades drop down the screen
  const dealWithIt = () => {
    if (document.querySelector('.shades')) return;
    const px = [
      '1111111111111111111111',
      '1111111111111111111111',
      '0111111110001111111100',
      '0110011110001100111100',
      '0011001100000110011000',
      '0001111000000011110000',
    ];
    const cell = Math.max(6, Math.min(16, Math.round(window.innerWidth / 70)));
    const rects = px.flatMap((row, y) => [...row].map((c, x) => (c === '1' ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : ''))).join('');
    const el = document.createElement('div');
    el.className = 'shades';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<svg viewBox="0 0 22 6" width="${22 * cell}" height="${6 * cell}" shape-rendering="crispEdges"><g fill="#060608">${rects}</g><g fill="#fff" opacity=".8"><rect x="3" y="3" width="1" height="1"/><rect x="14" y="3" width="1" height="1"/></g></svg><span>Deal with it.</span>`;
    document.body.appendChild(el);
    gsap.timeline({ onComplete: () => el.remove() })
      .fromTo(el, { y: -window.innerHeight * 0.6, rotation: -8 }, { y: 0, rotation: 0, duration: 1.1, ease: 'steps(12)' })
      .fromTo(el.querySelector('span'), { autoAlpha: 0, scale: 0.6 }, { autoAlpha: 1, scale: 1, duration: 0.3, ease: 'back.out(3)' })
      .to(el, { y: window.innerHeight, rotation: 12, duration: 0.7, ease: 'power2.in' }, '+=1.6');
  };

  // Toast helper
  const toast = (msg, ms = 3200) => { const t = $('#toast'); t.textContent = msg; t.classList.add('is-on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('is-on'), ms); };
  // arriving from the end of the 3D village: this site is the surprise it promised at the start
  if (new URLSearchParams(location.search).get('from') === 'world') {
    setTimeout(() => toast('Part 2 · the full portfolio', 4500), 1200);
    const q = location.search.replace(/[?&]from=world/, '').replace(/^&/, '?');
    history.replaceState(history.state, '', location.pathname + q + location.hash);
  }

  // Konami code: standing ovation
  const code = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let k = 0;
  document.addEventListener('keydown', (e) => {
    k = e.key === code[k] || e.key.toLowerCase() === code[k] ? k + 1 : 0;
    if (k === code.length) {
      k = 0;
      toast('Deal with it. 6,200 → 1. You found the secret.');
      dealWithIt();
      if (reduce) return;
      for (let i = 0; i < 80; i++) {
        const c = document.createElement('span');
        c.className = 'confetti';
        c.style.left = `${Math.random() * 100}vw`;
        c.style.background = i % 6 === 0 ? '#FFD60A' : '#E0182D';
        document.body.appendChild(c);
        gsap.to(c, { y: window.innerHeight + 40, x: (Math.random() - 0.5) * 200, rotation: Math.random() * 720, duration: 1.6 + Math.random() * 1.4, ease: 'power1.in', onComplete: () => c.remove() });
      }
    }
    // Judge mode: a live tech overlay for hackathon judges
    if (e.key.toLowerCase() === 'j' && !e.target.closest('input, textarea')) {
      let j = $('#judge');
      if (j) { j.remove(); return; }
      j = document.createElement('div');
      j.id = 'judge';
      j.setAttribute('role', 'status');
      j.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:150;font:500 11px/1.4 "Azeret Mono",monospace;letter-spacing:.08em;background:rgba(6,6,8,.85);border:1px solid #E0182D;color:#F4F2EE;padding:8px 12px;border-radius:8px;text-transform:uppercase';
      j.textContent = 'Judge mode';
      document.body.appendChild(j);
    }
  });

  // the hidden way into the admin panel
  secretDoor();
}

/* ---------------- Tick ladders for the Two sides section ---------------- */
const LADDER_BARS = 36;
let ladderBars = null;
function updateLadders(st) {
  if (!ladderBars) {
    ladderBars = $$('[data-ladder]').map((el) => {
      el.innerHTML = '<i></i>'.repeat(LADDER_BARS);
      return [...el.children];
    });
  }
  const centre = Math.max(0.12, Math.min(0.88, 0.25 + st.curve * 0.5 - st.mouse.y * 0.07)) * (LADDER_BARS - 1);
  ladderBars.forEach((bars) => bars.forEach((b, i) => {
    const d = Math.abs(i - centre);
    b.style.width = `${d <= 1.5 ? 26 : d <= 2.5 ? 22 : d <= 3.5 ? 18 : 14}px`;
  }));
}

boot();

// backend features (AI clone, contact, live counters) boot on their own, independent of WebGL
initServices();
