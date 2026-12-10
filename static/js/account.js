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
    user: data.user ? { id: data.user.id, email: data.user.email, name: data.user.user_metadata?.name || '' } : session()?.user || null };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
  return s;
}

export function clear() { try { localStorage.removeItem(KEY); } catch {} }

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

export const signUp = (email, password, name) => call('signup', { body: { email, password, data: name ? { name } : {} }, query: back() });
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

// Header button: "Sign in" when signed out, "Account" when signed in.
export function markHeader() {
  const s = session();
  document.querySelectorAll('a[href="/signin"]').forEach(a => {
    if (!a.dataset.signinLabel) a.dataset.signinLabel = a.textContent;
    a.textContent = s ? 'Account' : a.dataset.signinLabel;
  });
}

markHeader();
