// /signin: sign in, create account, password reset and the signed-in view, backed by Supabase Auth.
import { config, createProfile, current, ensureProfile, markHeader, recover, save, setPassword, signIn, signOut, signUp, USERNAME, usernameAvailable } from './account.js?v=2';

const $ = id => document.getElementById(id);
let mode = 'in';

function status(text, kind = '') {
  $('auth-status').textContent = text;
  $('auth-status').className = `auth-status ${kind}`;
}

function show(view) {
  for (const id of ['view-form', 'view-reset', 'view-account', 'view-username']) $(id).hidden = id !== view;
  if (view === 'view-account') {
    $('auth-title').textContent = 'You are signed in';
    $('auth-sub').textContent = 'Saved hackathons and reminders are coming next.';
  } else if (view === 'view-username') {
    $('auth-title').textContent = 'Choose your username';
    $('auth-sub').textContent = 'You need one to save hackathons and add friends. It is public to signed-in people.';
  } else if (view === 'view-reset') {
    $('auth-title').textContent = 'Choose a new password';
    $('auth-sub').textContent = 'Use at least 8 characters.';
  }
  markHeader();
}

function setMode(next) {
  mode = next;
  const up = mode === 'up';
  $('tab-in').setAttribute('aria-selected', String(!up));
  $('tab-up').setAttribute('aria-selected', String(up));
  $('auth-form').setAttribute('aria-labelledby', up ? 'tab-up' : 'tab-in');
  document.querySelectorAll('.auth-only-up').forEach(el => { el.hidden = !up; });
  $('auth-password').autocomplete = up ? 'new-password' : 'current-password';
  $('auth-submit').textContent = up ? 'Create account' : 'Sign in';
  $('auth-forgot').hidden = up;
  $('auth-title').textContent = up ? 'Create your Hackfinder account' : 'Sign in to Hackfinder';
  status('');
}

async function busy(button, work) {
  const label = button.textContent;
  button.disabled = true; button.textContent = 'Please wait…';
  try { await work(); } catch (e) { status(e.message, 'error'); } finally { button.disabled = false; button.textContent = label; }
}

function accountView(s) {
  $('account-email').textContent = s.user?.email || '';
  $('account-username').textContent = s.username ? '@' + s.username : '';
  show('view-account');
}

// Every account needs a username: create it from the sign-up form, or ask for one.
async function afterSignIn(s, welcome = '') {
  let p = null;
  try { p = await ensureProfile(); } catch (e) { status(e.message, 'error'); }
  if (!p) { show('view-username'); $('pick-username').focus(); return; }
  const next = new URLSearchParams(location.search).get('next');
  if (next && /^\/[a-z]/.test(next)) { location.href = next; return; }
  accountView({ ...s, username: p.username });
  if (welcome) status(welcome, 'ok');
}

const cleanName = v => v.trim().toLowerCase();
async function checkName(name) {
  if (!USERNAME.test(name)) throw new Error('Usernames are 3 to 20 characters: lowercase letters, numbers and _.');
  if (!(await usernameAvailable(name))) throw new Error(`@${name} is taken. Try another.`);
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
  const email = $('auth-email').value.trim(), password = $('auth-password').value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return status('Enter a valid email address.', 'error');
  if (password.length < 8) return status('The password needs at least 8 characters.', 'error');
  busy($('auth-submit'), async () => {
    if (mode === 'up') {
      const username = cleanName($('auth-username').value);
      await checkName(username);
      const data = await signUp(email, password, username);
      if (data.access_token) { await afterSignIn(save(data)); return; }
      $('auth-password').value = '';
      status(`Almost done: we sent a confirmation link to ${email}. Open it to finish creating your account.`, 'ok');
    } else {
      status('');
      await afterSignIn(await signIn(email, password));
    }
  });
});

$('auth-forgot').addEventListener('click', () => {
  const email = $('auth-email').value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $('auth-email').focus(); return status('Enter your email above first, then click Forgot password.', 'error'); }
  busy($('auth-forgot'), async () => {
    await recover(email);
    status(`If an account exists for ${email}, a reset link is on its way.`, 'ok');
  });
});

$('view-username').addEventListener('submit', e => {
  e.preventDefault();
  const name = cleanName($('pick-username').value);
  busy(e.submitter || $('view-username').querySelector('button'), async () => {
    await checkName(name);
    await createProfile(name);
    status('');
    await afterSignIn(await current());
  });
});

$('view-reset').addEventListener('submit', e => {
  e.preventDefault();
  const password = $('reset-password').value;
  if (password.length < 8) return status('The password needs at least 8 characters.', 'error');
  busy(e.submitter || $('view-reset').querySelector('button'), async () => {
    const s = await current();
    if (!s) throw new Error('This reset link has expired. Request a new one.');
    await setPassword(password, s.access_token);
    accountView(s);
    status('Password updated.', 'ok');
  });
});

$('auth-signout').addEventListener('click', () => busy($('auth-signout'), async () => {
  await signOut();
  show('view-form'); setMode('in');
  status('You are signed out.', 'ok');
}));

async function start() {
  // Links from Supabase emails come back as #access_token=…&type=signup|recovery, or #error=…
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.has('access_token') || hash.has('error')) history.replaceState(null, '', location.pathname + location.search);
  if (hash.has('error')) status(hash.get('error_description') || 'That link is invalid or has expired.', 'error');
  if (hash.has('access_token')) {
    const s = save(Object.fromEntries(hash));
    if (hash.get('type') === 'recovery') { show('view-reset'); return; }
    const me = await fetch(`${(await config()).url}/auth/v1/user`, { headers: { apikey: (await config()).key, Authorization: `Bearer ${s.access_token}` } })
      .then(r => r.ok ? r.json() : null).catch(() => null);
    const full = me ? save({ ...s, user: me }) : s;
    await afterSignIn(full, 'Your email is confirmed. Welcome to Hackfinder.');
    return;
  }
  const { url, key } = await config();
  if (!url || !key) {
    status('Sign-in is not available right now.', 'error');
    $('auth-submit').disabled = true;
    return;
  }
  const s = await current();
  if (s) await afterSignIn(s);
  else if (new URLSearchParams(location.search).get('mode') === 'signup') setMode('up');
}

start();
