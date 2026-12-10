// Phones: the main links collapse into a round menu button with a dropdown.
const nav = document.querySelector('.hf-nav');
const button = nav?.querySelector('.hf-menu');
if (nav && button) {
  const set = open => { nav.classList.toggle('open', open); button.setAttribute('aria-expanded', String(open)); button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); };
  button.addEventListener('click', () => set(!nav.classList.contains('open')));
  nav.querySelectorAll('.hf-links a').forEach(a => a.addEventListener('click', () => set(false)));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); button.focus(); } });
  document.addEventListener('click', e => { if (!nav.contains(e.target)) set(false); });
}
