// Floating binary digits and code snippets in neon green, drawn on a <canvas data-codefield>.
// data-codefield="hero": animated (drifts upward), dims behind the headline, pauses when off screen or the tab is hidden.
//   Inside a [data-pin] scroll scene it also flies forward as the pin scrolls: items part outward past the camera.
// data-codefield="ambient": the landing page's fixed backdrop below the hero. With the scroll scene on (html.hf-scene)
//   it keeps the hero's fly-through going for the whole page: scrolling moves a camera through the field (down is
//   forward, up is back), the field brightens while it moves and drifts slowly when idle. Elsewhere it is one quiet
//   static frame, redrawn only on resize.
// prefers-reduced-motion: every canvas gets a single static frame, no animation and no fly-through.
const GREENS = ['#60f400', '#7dff2a', '#3fae00', '#2f8a00', '#b4ff7a'];
const SNIPPETS = ['git push origin main', 'npm run dev', 'const team = [you];', 'if (idea) ship();', 'await deploy();',
  'fn main() {}', '</>', '{ }', 'def hack():', 'SELECT * FROM ideas;', 'while (awake) build();', 'git commit -m "wip"',
  'import { prize } from "demo";', 'return 0;', '0x60F400', 'docker compose up', 'for (;;) learn();', '#!/bin/hack',
  'make demo', 'pip install idea', 'cargo run --release', 'let sleep = null;', '// TODO: win', 'ssh team@hackfinder'];
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const cssScroll = !!(window.CSS && CSS.supports('animation-timeline: view()'));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = list => list[Math.floor(Math.random() * list.length)];
const bits = () => Array.from({length: Math.ceil(rand(1, 9))}, () => (Math.random() < .5 ? '0' : '1')).join('');

function setup(canvas) {
  const mode = canvas.dataset.codefield === 'hero' ? 'hero' : 'ambient';
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const pin = mode === 'hero' ? canvas.closest('[data-pin]') : null;
  let w = 0, h = 0, dpr = 1, items = [], running = false, visible = true, last = 0, prev = 0, raf = 0;
  let target = 0, fly = 0, past = false;

  function make(y) {
    const depth = Math.random() ** 1.6; // most items far away and faint
    const code = Math.random() < (mode === 'hero' ? .22 : .28);
    return {
      code, text: code ? pick(SNIPPETS) : bits(), depth,
      x: rand(-40, w), y: y ?? rand(0, h),
      size: code ? 10 + depth * 5 : 11 + depth * 9,
      speed: (6 + depth * 22) * (code ? .7 : 1),
      sway: rand(0, Math.PI * 2), swayAmp: rand(2, 10),
      color: depth > .82 ? pick(['#7dff2a', '#b4ff7a', '#60f400']) : pick(GREENS),
      alpha: (code ? .08 : .06) + depth * (code ? .24 : .27),
      flip: rand(.4, 2.5),
    };
  }

  // The hero keeps its text readable: items fade inside an ellipse around the copy. While flying, the ellipse
  // moves to the centre and widens, so the field opens up like a frame around the manifesto.
  function calm(x, y, e) {
    if (mode !== 'hero') return 1;
    const dx = (x - w / 2) / (Math.max(w * .36, 230) * (1 + e * .45)), dy = (y - h * (.36 + .14 * e)) / (h * (.3 + .1 * e));
    const d = Math.sqrt(dx * dx + dy * dy);
    const nav = e < .5 && y < 90 ? .4 + .6 * (y / 90) : 1; // keep the nav bar clean too
    return (d >= 1 ? 1 : .18 * (1 - e) + (.82 + .18 * e) * d ** (2 + 2 * e)) * nav;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = Math.max(1, rect.width); h = Math.max(1, rect.height);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(220, (w * h) / (mode === 'hero' ? 10500 : 12000)));
    items = Array.from({length: count}, () => make());
    draw(0);
  }

  // Performance: font changes are slow (the string is parsed every time), so sizes are rounded to whole pixels and
  // items are drawn grouped by font, setting it only when it changes. shadowBlur is the slowest thing canvas can do,
  // so the near items' glow is drawn once into a quarter-size canvas and stretched over the scene, which softens it.
  const glow = mode === 'hero' ? document.createElement('canvas') : null, gctx = glow?.getContext('2d');
  const drawn = [];
  const fontOf = (code, px) => `${code ? 500 : 400} ${px}px "JetBrains Mono", Consolas, monospace`;
  function draw(dt) {
    ctx.clearRect(0, 0, w, h);
    const scale = mode === 'hero' ? 1 : .36;
    const z = Math.min(1, fly / .85), e = z * z; // fly-through amount, eased in
    const cx = w / 2, cy = h * .48;
    drawn.length = 0;
    for (const p of items) {
      if (dt) {
        p.y -= p.speed * dt * (1 + e * 1.5);
        p.sway += dt * .6;
        if (!p.code && (p.flip -= dt) < 0) { p.text = bits(); p.flip = rand(.6, 3); }
        if (p.y < -30) Object.assign(p, make(h + rand(10, 60)));
      }
      let x = p.x + Math.sin(p.sway) * p.swayAmp, y = p.y, size = p.size;
      if (e > 0) { // nearer items rush outward and grow faster: a camera moving forward through the field
        const s = 1 + e * (.7 + p.depth * 3.4);
        x = cx + (x - cx) * s; y = cy + (y - cy) * s;
        size *= 1 + e * (.4 + p.depth * 2.2);
        if (x < -400 || x > w + 40 || y < -60 || y > h + 60) continue;
      }
      const edge = Math.min(1, (h - p.y) / 120, (p.y + 30) / 140); // fade in at the bottom, out at the top
      const a = Math.min(.95, p.alpha * scale * (1 + e * .9) * Math.max(0, edge) * calm(x, y, e));
      if (a < .01) continue;
      p.dx = x; p.dy = y; p.da = a; p.px = Math.max(6, Math.round(size)); p.key = (p.code ? 1000 : 0) + p.px;
      drawn.push(p);
    }
    drawn.sort((a, b) => a.key - b.key);
    if (gctx && w > 760) { // the glow layer: near items only, at quarter resolution (skipped on phones, where the
      // full-screen blend costs more than the glow adds; near items already use the brightest greens)
      const gw = Math.max(1, Math.round(w / 4)), gh = Math.max(1, Math.round(h / 4));
      if (glow.width !== gw || glow.height !== gh) { glow.width = gw; glow.height = gh; }
      gctx.setTransform(1, 0, 0, 1, 0, 0); gctx.clearRect(0, 0, gw, gh);
      gctx.setTransform(gw / w, 0, 0, gh / h, 0, 0); gctx.textBaseline = 'middle'; gctx.fillStyle = '#60f400';
      let font = '', any = false;
      for (const p of drawn) {
        if (p.depth <= .86) continue;
        const f = fontOf(p.code, p.px);
        if (f !== font) { gctx.font = f; font = f; }
        gctx.globalAlpha = Math.min(1, p.da * 1.6); gctx.fillText(p.text, p.dx, p.dy); any = true;
      }
      if (any) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = .6;
        ctx.imageSmoothingEnabled = true; ctx.drawImage(glow, 0, 0, w, h);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.textBaseline = 'middle';
    let font = '';
    for (const p of drawn) {
      const f = fontOf(p.code, p.px);
      if (f !== font) { ctx.font = f; font = f; }
      ctx.globalAlpha = p.da; ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.dx, p.dy);
    }
    ctx.globalAlpha = 1;
  }

  // Pin progress: 0 when the scene's top meets the viewport top, 1 when its bottom meets the viewport bottom.
  // The scene's position is measured on resize only; reading it every frame would force a layout pass each frame.
  const sceneOn = () => pin && !reduce.matches && document.documentElement.classList.contains('hf-scene');
  let pinTop = 0, pinH = 0;
  function measurePin() { if (!pin) return; const r = pin.getBoundingClientRect(); pinTop = r.top + scrollY; pinH = r.height; }
  if (pin) new ResizeObserver(measurePin).observe(pin);
  function progress() {
    if (!sceneOn()) return 0;
    const d = pinH - innerHeight;
    return d > 0 ? Math.min(1, Math.max(0, (scrollY - pinTop) / d)) : 0;
  }
  function track() {
    const p = progress();
    if (p === target) return;
    target = p;
    if (!cssScroll && pin) pin.style.setProperty('--p', p.toFixed(4)); // browsers without scroll-driven animations
    if ((p > .2) !== past) { past = p > .2; pin?.classList.toggle('is-past', past); } // hide faded hero links from focus
  }

  // The single animation loop: reads scroll, writes --p, eases the fly-through and draws.
  function frame(time) {
    raf = 0;
    if (!running) return;
    const step = prev ? Math.min(.1, (time - prev) / 1000) : 0;
    prev = time;
    track();
    const before = fly;
    fly = step ? fly + (target - fly) * (1 - Math.pow(.0004, step)) : target;
    if (Math.abs(target - fly) < .0005) fly = target;
    const moving = Math.abs(fly - before) > .0001;
    if (moving || !last || time - last >= 33) { // about 30 frames a second when idle, every frame while flying
      draw(last ? Math.min(.1, (time - last) / 1000) : 0);
      last = time;
    }
    raf = requestAnimationFrame(frame);
  }
  function update() {
    const animate = mode === 'hero' && !reduce.matches && visible && !document.hidden;
    if (animate && !running) { running = true; last = 0; prev = 0; raf = requestAnimationFrame(frame); }
    else if (!animate && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
    if (reduce.matches && pin) { fly = target = 0; past = false; pin.classList.remove('is-past'); pin.style.removeProperty('--p'); draw(0); }
  }

  let timer = 0;
  new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(resize, 120); }).observe(canvas);
  if (mode === 'hero') new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); }).observe(canvas);
  document.addEventListener('visibilitychange', update);
  reduce.addEventListener?.('change', update);
  resize();
  (document.fonts?.ready || Promise.resolve()).then(() => draw(0));
  update();
}

// Whole-page fly-through for the fixed ambient canvas. Each item sits at a depth z (ZMIN near .. ZFAR far) and is
// projected from the screen centre, so lowering z spreads it outward and grows it, like moving forward through it.
function setupPage(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const pin = document.querySelector('[data-pin]');
  const ZMIN = .12, ZFAR = 1;
  let w = 0, h = 0, dpr = 1, items = [], raf = 0, running = false, prev = 0, last = 0;
  let lastY = scrollY, owed = 0, speed = 0, blank = false;

  function make(z, fromEdge) {
    const code = Math.random() < .26;
    let X = rand(-1.15, 1.15), Y = rand(-1.15, 1.15);
    if (fromEdge) { const a = rand(0, Math.PI * 2); X = Math.cos(a) * 1.1 * z; Y = Math.sin(a) * 1.1 * z; } // just off screen
    return {
      code, text: code ? pick(SNIPPETS) : bits(), X, Y, z,
      base: code ? rand(10, 12.5) : rand(11, 16), color: pick(GREENS),
      alpha: (code ? .1 : .08) + Math.random() * (code ? .22 : .24),
      flip: rand(.4, 2.5), fresh: 0,
    };
  }
  const sx = p => w / 2 + p.X * (w / 2) / p.z, sy = p => h / 2 + p.Y * (h / 2) / p.z;
  const offscreen = p => { const x = sx(p), y = sy(p); return x < -360 || x > w + 60 || y < -60 || y > h + 60; };
  // The pinned hero scene covers the whole viewport until its last screen scrolls away; nothing to draw until then.
  // Its end is measured on resize only, so the per-frame check is plain arithmetic with no forced layout.
  let pinEnd = 0;
  const measurePin = () => { if (pin) { const r = pin.getBoundingClientRect(); pinEnd = r.bottom + scrollY; } };
  if (pin) new ResizeObserver(measurePin).observe(pin);
  measurePin();
  const covered = () => !!pin && pinEnd - scrollY >= innerHeight - 1;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = Math.max(1, rect.width); h = Math.max(1, rect.height);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(150, (w * h) / 13000));
    items = Array.from({length: count}, () => Object.assign(make(rand(ZMIN + .1, ZFAR)), {fresh: 1}));
    blank = false;
    draw();
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    const glow = Math.min(.5, speed * .9); // brighter while the camera moves
    for (const p of items) {
      const x = sx(p), y = sy(p);
      if (x < -360 || x > w + 40 || y < -40 || y > h + 40) continue;
      const far = Math.min(1, (ZFAR - p.z) / .22), near = Math.min(1, (p.z - ZMIN) / .1); // fade in far, out at the camera
      const a = Math.min(.9, p.alpha * (.42 + glow) * Math.max(0, far) * Math.max(0, near) * p.fresh);
      if (a < .01) continue;
      const size = Math.min(56, p.base * Math.pow(.55 / p.z, .85));
      ctx.globalAlpha = a;
      ctx.font = `${p.code ? 500 : 400} ${size.toFixed(1)}px "JetBrains Mono", Consolas, monospace`;
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  function frame(time) {
    raf = 0;
    if (!running) return;
    const dt = prev ? Math.min(.1, (time - prev) / 1000) : 0;
    prev = time;
    const y = scrollY, dy = y - lastY;
    lastY = y;
    const hidden = covered();
    // Scrolling one screen moves the camera about .4 of the field's depth; a jump (anchor link) is capped.
    owed = hidden ? 0 : Math.max(-1.2, Math.min(1.2, owed + dy / (h * 2.4)));
    const take = dt ? owed * (1 - Math.pow(.002, dt)) : 0; // ease the travel in over a few frames
    owed -= take;
    const move = take + dt * .01; // plus a slow forward drift
    speed += ((dt ? Math.abs(take) / dt : 0) - speed) * Math.min(1, dt * 6);
    for (const p of items) {
      p.z -= move;
      p.fresh = Math.min(1, p.fresh + dt * 1.6);
      if (!p.code && (p.flip -= dt) < 0) { p.text = bits(); p.flip = rand(.6, 3); }
      if (p.z < ZMIN || (move > 0 && offscreen(p))) Object.assign(p, make(rand(.85, ZFAR)));
      else if (p.z > ZFAR + .05) Object.assign(p, make(rand(.35, .6), true));
    }
    if (hidden) {
      if (!blank) { ctx.clearRect(0, 0, w, h); blank = true; }
    } else if (Math.abs(take) > .0004 || !last || time - last >= 33) { // every frame while moving, ~30 fps idle
      blank = false;
      draw();
      last = time;
    }
    raf = requestAnimationFrame(frame);
  }
  function update() {
    const animate = !reduce.matches && !document.hidden;
    if (animate && !running) { running = true; prev = 0; last = 0; lastY = scrollY; owed = 0; raf = requestAnimationFrame(frame); }
    else if (!animate && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  }

  let timer = 0;
  new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(resize, 120); }).observe(canvas);
  document.addEventListener('visibilitychange', update);
  reduce.addEventListener?.('change', update);
  resize();
  (document.fonts?.ready || Promise.resolve()).then(() => { if (!covered()) draw(); });
  update();
}

const pageScroll = () => !reduce.matches && document.documentElement.classList.contains('hf-scene');
document.querySelectorAll('canvas[data-codefield]').forEach(c =>
  (c.dataset.codefield === 'ambient' && pageScroll() ? setupPage : setup)(c));
