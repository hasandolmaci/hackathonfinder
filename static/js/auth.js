// Sign in / create account screen. Not connected to an auth provider yet (planned: Supabase Auth),
// so the form never sends anything: submitting only explains that accounts are not open.
const $ = id => document.getElementById(id);
let mode = 'in';
function setMode(next) {
  mode = next;
  const up = mode === 'up';
  $('tab-in').setAttribute('aria-selected', String(!up));
  $('tab-up').setAttribute('aria-selected', String(up));
  $('auth-form').setAttribute('aria-labelledby', up ? 'tab-up' : 'tab-in');
  document.querySelectorAll('.auth-only-up').forEach(el => { el.hidden = !up; });
  $('auth-password').autocomplete = up ? 'new-password' : 'current-password';
  $('auth-submit').textContent = up ? 'Create account' : 'Sign in';
  $('auth-title').textContent = up ? 'Create your Hackfinder account' : 'Sign in to Hackfinder';
}
$('tab-in').addEventListener('click', () => setMode('in'));
$('tab-up').addEventListener('click', () => setMode('up'));
document.querySelector('.auth-tabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const next = mode === 'in' ? 'up' : 'in';
  setMode(next); $(next === 'up' ? 'tab-up' : 'tab-in').focus();
});
$('auth-form').addEventListener('submit', e => {
  e.preventDefault();
  $('auth-status').textContent = mode === 'up'
    ? 'Account creation opens soon. Nothing was sent or stored.'
    : 'Sign-in opens soon. Nothing was sent or stored.';
  $('auth-status').classList.add('show');
});
if (new URLSearchParams(location.search).get('mode') === 'signup') setMode('up');
