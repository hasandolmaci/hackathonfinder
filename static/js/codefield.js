// Floating binary digits and code snippets in neon green, drawn on a <canvas data-codefield>.
// data-codefield="hero": animated (drifts upward), dims behind the headline, pauses when off screen.
// data-codefield="ambient": one quiet static frame for inner pages, redrawn only on resize.
// prefers-reduced-motion: every canvas gets a single static frame, no animation.
const GREENS = ['#60f400', '#7dff2a', '#3fae00', '#2f8a00', '#b4ff7a'];
const SNIPPETS = ['git push origin main', 'npm run dev', 'const team = [you];', 'if (idea) ship();', 'await deploy();',
  'fn main() {}', '</>', '{ }', 'def hack():', 'SELECT * FROM ideas;', 'while (awake) build();', 'git commit -m "wip"',
  'import { prize } from "demo";', 'return 0;', '0x60F400', 'docker compose up', 'for (;;) learn();', '#!/bin/hack',
  'make demo', 'pip install idea', 'cargo run --release', 'let sleep = null;', '// TODO: win', 'ssh team@hackfinder'];
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const rand = (a, b) => a + Math.random() * (b - a);
const pick = list => list[Math.floor(Math.random() * list.length)];
const bits = () => Array.from({length: Math.ceil(rand(1, 9))}, () => (Math.random() < .5 ? '0' : '1')).join('');

function setup(canvas) {
  const mode = canvas.dataset.codefield === 'hero' ? 'hero' : 'ambient';
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  let w = 0, h = 0, dpr = 1, items = [], running = false, visible = true, last = 0, raf = 0;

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

  // The hero keeps its headline readable: items fade inside an ellipse around the copy.
  function calm(x, y) {
    if (mode !== 'hero') return 1;
    const dx = (x - w / 2) / Math.max(w * .36, 230), dy = (y - h * .36) / (h * .3);
    const d = Math.sqrt(dx * dx + dy * dy);
    const nav = y < 90 ? .4 + .6 * (y / 90) : 1; // keep the nav bar clean too
    return (d >= 1 ? 1 : .18 + .82 * d * d) * nav;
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
    const scale = mode === 'hero' ? 1 : .32;
    for (const p of items) {
      if (dt) {
        p.y -= p.speed * dt;
        p.sway += dt * .6;
        if (!p.code && (p.flip -= dt) < 0) { p.text = bits(); p.flip = rand(.6, 3); }
        if (p.y < -30) Object.assign(p, make(h + rand(10, 60)));
      }
      const x = p.x + Math.sin(p.sway) * p.swayAmp;
      const edge = Math.min(1, (h - p.y) / 120, (p.y + 30) / 140); // fade in at the bottom, out at the top
      const a = p.alpha * scale * Math.max(0, edge) * calm(x, p.y);
      if (a < .01) continue;
      ctx.globalAlpha = a;
      ctx.font = `${p.code ? 500 : 400} ${p.size.toFixed(1)}px "JetBrains Mono", Consolas, monospace`;
      ctx.fillStyle = p.color;
      if (p.depth > .86 && mode === 'hero') { ctx.shadowColor = '#60f400'; ctx.shadowBlur = 10; } else ctx.shadowBlur = 0;
      ctx.fillText(p.text, x, p.y);
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  }

  function frame(time) {
    raf = 0;
    if (!running) return;
    const dt = last ? Math.min(.1, (time - last) / 1000) : 0;
    if (!last || time - last >= 33) { draw(dt); last = time; } // about 30 frames a second is plenty
    raf = requestAnimationFrame(frame);
  }
  function update() {
    const animate = mode === 'hero' && !reduce.matches && visible && !document.hidden;
    if (animate && !running) { running = true; last = 0; raf = requestAnimationFrame(frame); }
    else if (!animate && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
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
