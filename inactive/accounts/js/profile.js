// /profile: the signed-in person's saved hackathons and friends.
import { acceptFriend, current, ensureProfile, findPeople, friendships, markHeader, profilesById, removeFriend, requestFriend, savedBy, signOut, unsaveEvent } from './account.js?v=5';
import { esc, safeURL } from './shared.js';

const $ = id => document.getElementById(id);
let me = null, people = new Map(), links = [];

const md = v => v ? new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : 'TBA';
const dates = r => !r.start_at ? 'TBA' : r.end_at && md(r.end_at) !== md(r.start_at) ? `${md(r.start_at)} - ${md(r.end_at)}` : md(r.start_at);
const past = r => Date.parse(r.end_at || r.start_at) < Date.now();

function eventItem(r, removable) {
  return `<li class="pf-item${past(r) ? ' pf-past' : ''}"><div class="pf-main"><a href="${esc(safeURL(r.event_url))}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a>
    <span class="pf-muted mono">${esc(dates(r))}${r.place ? ' · ' + esc(r.place) : ''}${past(r) ? ' · ENDED' : ''}</span></div>
    ${removable ? `<button class="pf-btn" type="button" data-unsave="${esc(r.event_url)}">Remove</button>` : ''}</li>`;
}

async function loadSaved() {
  const rows = await savedBy(me.id);
  $('saved-count').textContent = rows.length ? `· ${rows.length}` : '';
  $('saved-list').innerHTML = rows.length ? rows.map(r => eventItem(r, true)).join('')
    : '<li class="pf-empty">Nothing saved yet. Open a hackathon on the <a href="/hackathons">Hackathons</a> page and press Save.</li>';
}

const person = (id, buttons) => `<li class="pf-item"><span class="pf-main mono">@${esc(people.get(id) || '…')}</span><span class="pf-btns">${buttons}</span></li>`;
const btn = (label, attr, id, primary = false) => `<button class="pf-btn${primary ? ' pf-primary' : ''}" type="button" data-${attr}="${esc(id)}">${label}</button>`;

async function loadFriends() {
  links = await friendships();
  const other = l => l.requester === me.id ? l.addressee : l.requester;
  const missing = links.map(other).filter(id => !people.has(id));
  for (const p of await profilesById([...new Set(missing)])) people.set(p.id, p.username);
  const incoming = links.filter(l => l.status === 'pending' && l.addressee === me.id);
  const outgoing = links.filter(l => l.status === 'pending' && l.requester === me.id);
  const friends = links.filter(l => l.status === 'accepted').map(other).sort((a, b) => (people.get(a) || '').localeCompare(people.get(b) || ''));
  $('requests-title').hidden = !(incoming.length + outgoing.length);
  $('request-list').innerHTML = incoming.map(l => person(l.requester, btn('Accept', 'accept', l.requester, true) + btn('Decline', 'remove', l.requester))).join('')
    + outgoing.map(l => person(l.addressee, `<span class="pf-muted mono">SENT</span>${btn('Cancel', 'remove', l.addressee)}`)).join('');
  $('friend-list').innerHTML = friends.length ? friends.map(id => person(id, btn('View saved', 'view', id) + btn('Remove', 'remove', id))).join('')
    : '<li class="pf-empty">No friends yet. Search for a username above.</li>';
}

function relation(id) {
  const l = links.find(x => x.requester === id || x.addressee === id);
  if (!l) return btn('Add friend', 'add', id, true);
  if (l.status === 'accepted') return '<span class="pf-muted mono">FRIENDS</span>';
  return l.requester === me.id ? '<span class="pf-muted mono">SENT</span>' : btn('Accept', 'accept', id, true);
}

let searchSeq = 0;
async function search() {
  const q = $('friend-q').value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  const id = ++searchSeq;
  if (q.length < 2) { $('search-results').innerHTML = ''; return; }
  const rows = (await findPeople(q)).filter(p => p.id !== me.id);
  if (id !== searchSeq) return;
  rows.forEach(p => people.set(p.id, p.username));
  $('search-results').innerHTML = rows.length ? rows.map(p => person(p.id, relation(p.id))).join('') : `<li class="pf-empty">No one called @${esc(q)}…</li>`;
}

function note(text, kind = '') { $('friends-status').textContent = text; $('friends-status').className = `auth-status ${kind}`; }

async function act(button, work, done) {
  button.disabled = true; note('');
  try { await work(); if (done) note(done, 'ok'); await loadFriends(); await search(); }
  catch (e) { note(e.message, 'error'); }
  finally { button.disabled = false; }
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.unsave) { b.disabled = true; try { await unsaveEvent(b.dataset.unsave); await loadSaved(); } catch (err) { b.disabled = false; alert(err.message); } }
  else if (b.dataset.add) act(b, () => requestFriend(b.dataset.add), `Friend request sent to @${people.get(b.dataset.add)}.`);
  else if (b.dataset.accept) act(b, () => acceptFriend(b.dataset.accept), `You and @${people.get(b.dataset.accept)} are now friends.`);
  else if (b.dataset.remove) act(b, () => removeFriend(b.dataset.remove));
  else if (b.dataset.view) {
    const rows = await savedBy(b.dataset.view).catch(() => []);
    $('friend-saved-title').textContent = `@${people.get(b.dataset.view)} SAVED · ${rows.length}`;
    $('friend-saved-list').innerHTML = rows.length ? rows.map(r => eventItem(r, false)).join('') : '<li class="pf-empty">Nothing saved yet.</li>';
    $('friend-saved').hidden = false; $('friend-saved').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});
$('friend-saved-close').addEventListener('click', () => { $('friend-saved').hidden = true; });
let timer;
$('friend-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => search().catch(err => note(err.message, 'error')), 250); });
$('friend-search').addEventListener('submit', e => { e.preventDefault(); search().catch(err => note(err.message, 'error')); });
$('pf-signout').addEventListener('click', async () => { await signOut(); location.href = '/'; });

// Everything else on Hackfinder works without an account; this page only explains what one adds.
function signedOut() {
  $('pf-name').textContent = 'Your profile';
  $('pf-email').textContent = '';
  document.querySelector('.pf-grid').innerHTML = `<section class="pf-card pf-signedout"><h2 class="q-label">NO ACCOUNT NEEDED TO BROWSE</h2>
    <p>Search, filter and open every hackathon without signing in. An account adds two things: saving hackathons to come back to, and seeing what your friends saved.</p>
    <p class="pf-btns"><a class="pf-btn pf-primary" href="/signin?next=/profile">Sign in</a><a class="pf-btn" href="/signin?mode=signup">Create account</a><a class="pf-link" href="/hackathons">Browse hackathons</a></p></section>`;
  $('pf-signout').hidden = true;
}

(async function start() {
  const s = await current();
  if (!s) { signedOut(); return; }
  const p = await ensureProfile().catch(() => null);
  if (!p) { $('pf-name').textContent = 'Your profile'; note('Your profile could not be loaded. Try again in a moment.', 'error'); return; }
  me = { id: s.user.id, username: p.username };
  $('pf-name').textContent = s.user.name || '@' + p.username;
  $('pf-email').textContent = `@${p.username} · ${s.user.email || ''}`;
  markHeader();
  await Promise.all([loadSaved(), loadFriends()]).catch(e => note(e.message, 'error'));
})();
