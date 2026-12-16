// Only the public listing summary is stored. No account data or credentials are read.
const key = 'hf:favorites:v1';

export function favorites() {
  const entries = JSON.parse(localStorage.getItem(key) || '[]');
  if (!Array.isArray(entries)) throw Error('Could not read favorites.');
  return entries.filter((item) => item && typeof item.title === 'string' && typeof item.url === 'string');
}

export function setFavorite(event, saved) {
  const entries = favorites().filter((item) => item.url !== event.url);
  if (saved) {
    const { url, title, source, start, end, location, format } = event;
    entries.unshift({ url, title, source, start, end, location, format });
  }
  localStorage.setItem(key, JSON.stringify(entries));
  window.dispatchEvent(new Event('favoriteschange'));
}
