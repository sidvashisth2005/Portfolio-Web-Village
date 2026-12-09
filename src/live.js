// 即 · Publish shows at once. The pages are built from the content as it was at the last deploy; a publish from the
// admin lands in the repository straight away and the rebuild follows about a minute later. In between, the pages
// fetch the content as published (api/admin?a=live, cached for seconds at the edge) and use it instead, so a visitor
// sees the change the moment it is published. Once the rebuild is live the two match and nothing is swapped.
/* global __SITE_BASE__ */
const BUILT = typeof __SITE_BASE__ === 'string' ? __SITE_BASE__ : '';

export function fetchLive() {
  if (/[?&]preview=1\b/.test(location.search)) return Promise.resolve(null);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 1500);
  return fetch('/api/admin?a=live', { signal: ctl.signal })
    .then((r) => (r.status === 200 ? r.json() : null))
    .then((j) => (j?.ok && j.site && j.base && j.base !== BUILT ? j : null))
    .catch(() => null)
    .finally(() => clearTimeout(t));
}
