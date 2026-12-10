// Supabase Auth over its REST API (no SDK, so nothing loads from another site).
// The session lives in localStorage; /api/auth-config supplies the project URL and publishable key.
const KEY = 'hf-auth';
let configPromise;

export function config() {
  configPromise ||= fetch('/api/auth-config').then(r => r.ok ? r.json() : {}).catch(() => ({}));
  return configPromise;
}

export function session() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}

export function save(data) {
  if (!data || !data.access_token) return null;
  const s = { access_token: data.access_token, refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
    user: data.user ? { id: data.user.id, email: data.user.email, username: data.user.user_metadata?.username || '' } : session()?.user || null,
    username: session()?.username || '' };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
  return s;
}

export function clear() { savedCache = null; try { localStorage.removeItem(KEY); } catch {} }

function message(body, status) {
  const text = body && (body.msg || body.error_description || body.message || body.error);
  if (status === 429) return 'Too many attempts. Wait a minute and try again.';
  return text ? String(text) : `Something went wrong (${status}). Try again.`;
}

export async function call(path, { method = 'POST', body, token, query = '' } = {}) {
  const { url, key } = await config();
  if (!url || !key) throw new Error('Sign-in is not configured yet.');
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${url}/auth/v1/${path}${query}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(message(data, r.status));
  return data;
}

const back = () => `?redirect_to=${encodeURIComponent(location.origin + '/signin')}`;

export const signUp = (email, password, username) => call('signup', { body: { email, password, data: { username } }, query: back() });
export const signIn = async (email, password) => save(await call('token', { body: { email, password }, query: '?grant_type=password' }));
export const recover = email => call('recover', { body: { email }, query: back() });
export const setPassword = (password, token) => call('user', { method: 'PUT', body: { password }, token });

export async function signOut() {
  const s = session();
  clear();
  if (s) await call('logout', { token: s.access_token }).catch(() => {});
}

// Keeps the stored session fresh; returns null when it can no longer be renewed.
export async function current() {
  const s = session();
  if (!s) return null;
  if (s.expires_at - 60 > Date.now() / 1000) return s;
  try { return save(await call('token', { body: { refresh_token: s.refresh_token }, query: '?grant_type=refresh_token' })); }
  catch { clear(); return null; }
}

// ---- Data (Supabase REST, guarded by the row-level security rules in supabase/schema.sql) ----
export const USERNAME = /^[a-z0-9_]{3,20}$/;

export async function rest(path, { method = 'GET', body, prefer } = {}) {
  const [{ url, key }, s] = await Promise.all([config(), current()]);
  if (!url || !key) throw new Error('Accounts are not configured yet.');
  const headers = { apikey: key, Authorization: `Bearer ${s ? s.access_token : key}`, 'Content-Type': 'application/json' };
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${url}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 204) return null;
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    if (data?.code === '23505') throw new Error('That username is taken.');
    throw new Error(data?.message || `Something went wrong (${r.status}). Try again.`);
  }
  return data;
}

export const usernameAvailable = name => rest('rpc/username_available', { method: 'POST', body: { name } });

// The signed-in person's profile, or null when they have not picked a username yet.
export async function myProfile() {
  const s = await current();
  if (!s) return null;
  const rows = await rest(`profiles?id=eq.${s.user.id}&select=id,username`);
  const p = rows?.[0] || null;
  setCachedName(p?.username || '');
  return p;
}

export async function createProfile(username) {
  const s = await current();
  const rows = await rest('profiles', { method: 'POST', body: { id: s.user.id, username }, prefer: 'return=representation' });
  setCachedName(username);
  return rows?.[0];
}

// On a first sign-in, use the username chosen on the sign-up form; null when it has to be picked again.
export async function ensureProfile() {
  const p = await myProfile();
  if (p) return p;
  const s = session(), wanted = (s?.user?.username || '').toLowerCase();
  if (USERNAME.test(wanted)) { try { return await createProfile(wanted); } catch {} }
  return null;
}

function setCachedName(name) {
  const s = session();
  if (!s) return;
  s.username = name;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
  markHeader();
}

// Saved hackathons. Event urls are the ids; a copy of title, dates and place is stored with them.
let savedCache = null;
export async function savedUrls() {
  if (!session()) return new Set();
  savedCache ||= rest('saved_events?select=event_url').then(rows => new Set((rows || []).map(r => r.event_url))).catch(() => new Set());
  return savedCache;
}
export async function saveEvent(e) {
  await rest('saved_events', { method: 'POST', prefer: 'resolution=ignore-duplicates', body: {
    event_url: e.url, title: String(e.title || '').slice(0, 300), start_at: e.start || null, end_at: e.end || null,
    place: (e.location || (e.format === 'online' ? 'Online' : '') || '').slice(0, 300) || null, format: e.format || null } });
  (await savedUrls()).add(e.url);
}
export async function unsaveEvent(url) {
  const s = await current();
  await rest(`saved_events?user_id=eq.${s.user.id}&event_url=eq.${encodeURIComponent(url)}`, { method: 'DELETE' });
  (await savedUrls()).delete(url);
}
export const savedBy = userId => rest(`saved_events?user_id=eq.${userId}&select=event_url,title,start_at,end_at,place,format,saved_at&order=start_at.asc.nullslast`);

// Friends.
export const findPeople = q => rest(`profiles?username=ilike.${encodeURIComponent(q.replace(/[%_*]/g, m => '\\' + m))}*&select=id,username&limit=8`);
export const friendships = () => rest('friendships?select=requester,addressee,status,created_at');
export const profilesById = ids => ids.length ? rest(`profiles?id=in.(${ids.join(',')})&select=id,username`) : Promise.resolve([]);
export const requestFriend = id => rest('friendships', { method: 'POST', body: { addressee: id } });
export const acceptFriend = id => rest(`friendships?requester=eq.${id}`, { method: 'PATCH', body: { status: 'accepted' } });
export async function removeFriend(id) {
  const me = (await current()).user.id;
  await rest(`friendships?or=(and(requester.eq.${me},addressee.eq.${id}),and(requester.eq.${id},addressee.eq.${me}))`, { method: 'DELETE' });
}

// Header button: "Sign in" when signed out, "Profile" (to /profile) when signed in.
export function markHeader() {
  const s = session();
  document.querySelectorAll('a[data-account], a[href="/signin"]').forEach(a => {
    if (!a.dataset.account) { a.dataset.account = a.textContent; }
    a.textContent = s ? 'Profile' : a.dataset.account;
    a.href = s ? '/profile' : '/signin';
  });
}

markHeader();

// A signed-in account without a username is sent to pick one before using the rest of the site.
if (session() && !session().username && location.pathname !== '/signin') {
  myProfile().then(p => { if (!p) location.href = `/signin?next=${encodeURIComponent(location.pathname + location.search)}`; }).catch(() => {});
}
