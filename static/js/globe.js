// Continent outlines on the hero eclipse: a hollow globe drawn as neon-green coastlines over the black sphere.
// Only the hemisphere facing the viewer is drawn (orthographic projection, back face culled), so nothing shows
// through from the far side; the sphere's own black body stays the fill. Lines fade toward the limb for depth.
// Data: Natural Earth 1:50m land (public domain) via world-atlas (ISC), simplified by scratch tooling into
// static/geo/land.json: rings of [lon*10, lat*10, ...] integers, Antarctica and tiny islets dropped.
// The canvas only covers the part of the sphere that is on screen. It spins once every 240 s, renders at most
// ~30 fps, pauses when the hero is off screen or the tab is hidden, and prefers-reduced-motion gets one still frame.
const canvas = document.querySelector('.eclipse-globe');
const eclipse = canvas && canvas.closest('.eclipse');
const sphere = eclipse && eclipse.querySelector('.eclipse-sphere');
const zone = eclipse && eclipse.closest('.eclipse-zone');

const TILT = -25 * Math.PI / 180;      // view centre sits 25° south, so the visible cap shows ~15°N to 65°N
const START = 15 * Math.PI / 180;      // open on Europe and Africa
const SPEED = 2 * Math.PI / 240000;    // radians per ms
const DEPTH = [0.14, 0.32, 0.55];      // cos(angle from view centre) bucket edges
const ALPHA = [0.16, 0.3, 0.46, 0.62];
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

if (canvas && sphere && zone) {
  if (document.readyState === 'complete') init(); else addEventListener('load', init, { once: true });
}

async function init() {
  let raw;
  try {
    const res = await fetch('/static/geo/land.json?v=1');
    if (!res.ok) return;
    raw = await res.json();
  } catch { return; }
  const rings = raw.map((r) => {
    const n = r.length / 2, lam = new Float32Array(n), cphi = new Float32Array(n), sphi = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const phi = r[2 * i + 1] / 10 * Math.PI / 180;
      lam[i] = r[2 * i] / 10 * Math.PI / 180; cphi[i] = Math.cos(phi); sphi[i] = Math.sin(phi);
    }
    return { lam, cphi, sphi, n };
  });

  const ctx = canvas.getContext('2d');
  let geo = null, angle = START, raf = 0, last = 0, onScreen = true;

  function measure() {
    // Layout sizes (offset*) ignore the eclipse's entrance and scroll transforms, which also apply to the canvas.
    const W = eclipse.offsetWidth, c = W / 2, R = sphere.offsetWidth / 2 - 1;
    const zw = zone.clientWidth, zh = zone.clientHeight, top = eclipse.offsetTop;
    const x0 = Math.max(c - zw / 2, c - R), x1 = Math.min(c + zw / 2, c + R);
    const y0 = Math.max(-top, c - R), y1 = Math.min(zh - top, c + R);
    if (x1 - x0 < 2 || y1 - y0 < 2) { geo = null; canvas.width = canvas.height = 0; return; }
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const s = canvas.style;
    s.left = x0 + 'px'; s.top = y0 + 'px'; s.width = (x1 - x0) + 'px'; s.height = (y1 - y0) + 'px';
    canvas.width = Math.round((x1 - x0) * dpr); canvas.height = Math.round((y1 - y0) * dpr);
    geo = { cx: (c - x0) * dpr, cy: (c - y0) * dpr, R: R * dpr, dpr, w: canvas.width, h: canvas.height };
  }

  function bucket(z) { return z < DEPTH[0] ? 0 : z < DEPTH[1] ? 1 : z < DEPTH[2] ? 2 : 3; }

  function draw() {
    if (!geo) return;
    const { cx, cy, R, dpr, w, h } = geo, sp = Math.sin(TILT), cp = Math.cos(TILT);
    const paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    for (const ring of rings) {
      const { lam, cphi, sphi, n } = ring;
      let px = 0, py = 0, pz = -1, open = -1;   // previous point; open = bucket whose path ends at it
      for (let i = 0; i < n; i++) {
        const d = lam[i] - angle, cd = Math.cos(d);
        const z = sp * sphi[i] + cp * cphi[i] * cd;
        const x = cx + R * cphi[i] * Math.sin(d), y = cy - R * (cp * sphi[i] - sp * cphi[i] * cd);
        if (i > 0 && (z > 0 || pz > 0)) {
          let ax = px, ay = py, bx = x, by = y;
          if (pz <= 0) { const t = pz / (pz - z); ax = px + (x - px) * t; ay = py + (y - py) * t; open = -1; }
          else if (z <= 0) { const t = pz / (pz - z); bx = px + (x - px) * t; by = py + (y - py) * t; }
          // Skip segments wholly outside the canvas (most of the front disc is below the fold)
          if ((ay > h + 4 && by > h + 4) || (ay < -4 && by < -4) || (ax < -4 && bx < -4) || (ax > w + 4 && bx > w + 4)) {
            open = -1;
          } else {
            const b = bucket(Math.max(z, pz, 0));
            const p = paths[b];
            if (open !== b) p.moveTo(ax, ay);
            p.lineTo(bx, by);
            open = z > 0 ? b : -1;
          }
        } else open = -1;
        px = x; py = y; pz = z;
      }
    }
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (let b = 0; b < 4; b++) {   // a soft glow pass, then the crisp line
      ctx.strokeStyle = `rgba(96,244,0,${ALPHA[b] * 0.22})`; ctx.lineWidth = 3.6 * dpr; ctx.stroke(paths[b]);
      ctx.strokeStyle = `rgba(125,255,42,${ALPHA[b]})`; ctx.lineWidth = 1.1 * dpr; ctx.stroke(paths[b]);
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = now - last;
    if (dt < 32) return;
    last = now;
    angle += Math.min(dt, 100) * SPEED;
    draw();
  }
  function play() {
    if (raf || reduce.matches || !onScreen || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; }

  measure(); draw();
  canvas.classList.add('on');
  new ResizeObserver(() => { measure(); draw(); }).observe(zone);
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; onScreen ? play() : stop(); }).observe(zone);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));
  reduce.addEventListener('change', () => { stop(); play(); });
  play();
}
