// Floating binary digits and code snippets in neon green, drawn on a <canvas data-codefield>.
// data-codefield="hero": animated (drifts upward), dims behind the headline, pauses when off screen or the tab is hidden.
//   Inside a [data-pin] scroll scene it also flies forward as the pin scrolls: items part outward past the camera.
// data-codefield="ambient": one quiet static frame (the landing page's backdrop below the hero), redrawn only on resize.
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

  function draw(dt) {
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    const scale = mode === 'hero' ? 1 : .36;
    const z = Math.min(1, fly / .85), e = z * z; // fly-through amount, eased in
    const cx = w / 2, cy = h * .48;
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
      ctx.globalAlpha = a;
      ctx.font = `${p.code ? 500 : 400} ${size.toFixed(1)}px "JetBrains Mono", Consolas, monospace`;
      ctx.fillStyle = p.color;
      if (p.depth > .86 && mode === 'hero') { ctx.shadowColor = '#60f400'; ctx.shadowBlur = 10; } else ctx.shadowBlur = 0;
      ctx.fillText(p.text, x, y);
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  }

  // Pin progress: 0 when the scene's top meets the viewport top, 1 when its bottom meets the viewport bottom.
  const sceneOn = () => pin && !reduce.matches && document.documentElement.classList.contains('hf-scene');
  function progress() {
    if (!sceneOn()) return 0;
    const r = pin.getBoundingClientRect(), d = r.height - innerHeight;
    return d > 0 ? Math.min(1, Math.max(0, -r.top / d)) : 0;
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

document.querySelectorAll('canvas[data-codefield]').forEach(setup);
