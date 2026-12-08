// 修行中 · Now training: what Siddhant is building, live from GitHub, cached at the edge for 30 minutes.
// - repos: the latest public repos he pushed to (the study's desk shows these)
// - calendar: the contribution graph (the library's live board draws it): GraphQL when a token is set, otherwise the
//   public contributions page, which needs no token
// - latest: his most recent public push, with its commit message
import { env } from './_lib/env.js';
import { json } from './_lib/http.js';

const DAYS = 26 * 7; // half a year of squares on the board

export async function GET() {
  const h = { Accept: 'application/vnd.github+json', 'User-Agent': 'sv-portfolio', 'X-GitHub-Api-Version': '2022-11-28' };
  if (env.githubToken) h.Authorization = `Bearer ${env.githubToken}`;
  const login = env.githubUser, u = encodeURIComponent(login);
  const get = (path) => fetch(`${env.githubApi}${path}`, { headers: h, signal: AbortSignal.timeout(6000) });
  try {
    const [ur, rr, er, cal] = await Promise.all([
      get(`/users/${u}`),
      get(`/users/${u}/repos?sort=pushed&per_page=12&type=owner`),
      get(`/users/${u}/events/public?per_page=30`).catch(() => null),
      calendar(login, h).catch((e) => { console.error('calendar', e?.message); return null; }),
    ]);
    // a failed upstream is not an error for the page: it just hides the feed (and keeps the console clean)
    if (!ur.ok || !rr.ok) return json({ ok: false, error: `github ${ur.status}/${rr.status}` }, 200, { 'Cache-Control': 'public, s-maxage=300' });
    const user = await ur.json();
    const all = (await rr.json()).filter((r) => !r.fork && !r.archived && !r.private);
    const repos = all.slice(0, 4).map((r) => ({ name: r.name, description: r.description || '', language: r.language || '', stars: r.stargazers_count, pushedAt: r.pushed_at, url: r.html_url }));
    let latest = null;
    if (er?.ok) {
      const ev = (await er.json()).find((e) => e.type === 'PushEvent' || e.type === 'CreateEvent' || e.type === 'PullRequestEvent');
      if (ev) {
        const commits = ev.payload?.commits || [];
        const msg = ev.type === 'PushEvent' ? commits[commits.length - 1]?.message : ev.type === 'PullRequestEvent' ? ev.payload?.pull_request?.title : `Created ${ev.payload?.ref_type || 'repository'} ${ev.payload?.ref || ''}`.trim();
        latest = { repo: ev.repo.name.split('/').pop(), message: (msg || '').split('\n')[0].slice(0, 120), at: ev.created_at, commits: commits.length || 0, url: `https://github.com/${ev.repo.name}` };
      }
    }
    if (!latest && all[0]) latest = { repo: all[0].name, message: all[0].description || '', at: all[0].pushed_at, commits: 0, url: all[0].html_url };
    const languages = [...all.reduce((m, r) => (r.language ? m.set(r.language, (m.get(r.language) || 0) + 1) : m), new Map())]
      .sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name]) => name);
    return json({ ok: true, user: user.login, publicRepos: user.public_repos, followers: user.followers, repos, latest, languages, calendar: cal }, 200, {
      'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=86400',
    });
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: 'github unreachable' }, 200, { 'Cache-Control': 'public, s-maxage=120' });
  }
}

// ---------- the contribution graph ----------
async function calendar(login, h) {
  let days = null, total = null;
  if (env.githubToken) {
    const q = 'query($l:String!){user(login:$l){contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}}}}';
    const r = await fetch(`${env.githubApi}/graphql`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q, variables: { l: login } }), signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const c = (await r.json())?.data?.user?.contributionsCollection?.contributionCalendar;
      if (c) {
        const L = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
        days = c.weeks.flatMap((w) => w.contributionDays).map((d) => ({ d: d.date, c: d.contributionCount, l: L[d.contributionLevel] ?? 0 }));
        total = c.totalContributions;
      }
    }
  }
  if (!days) {
    const r = await fetch(`https://github.com/users/${encodeURIComponent(login)}/contributions`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; sv-portfolio)', Accept: 'text/html' }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`contributions page ${r.status}`);
    ({ days, total } = parseContributions(await r.text()));
  }
  if (!days?.length) return null;
  return summarise(days, total);
}

// The public contributions page: one <td> per day (data-date, data-level, an id) and a <tool-tip for=id> that says
// "N contributions on …" (or "No contributions on …"). Attribute order isn't fixed, so each tag is read as a whole.
export function parseContributions(html) {
  const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const tips = new Map();
  for (const m of html.matchAll(/<tool-tip\b([^>]*)>([^<]*)<\/tool-tip>/g)) {
    const a = attrs(m[1]), t = m[2].trim();
    const n = /^no contributions/i.test(t) ? 0 : +(t.match(/^([\d,]+)\s+contribution/i)?.[1] || '').replace(/,/g, '');
    if (a.for && Number.isFinite(n)) tips.set(a.for, n);
  }
  const days = [];
  for (const m of html.matchAll(/<td\b([^>]*\bdata-date="[^"]+"[^>]*)>/g)) {
    const a = attrs(m[1]);
    const l = +a['data-level'] || 0;
    const c = tips.has(a.id) ? tips.get(a.id) : (a['data-count'] != null ? +a['data-count'] : null);
    days.push({ d: a['data-date'], c, l });
  }
  days.sort((x, y) => (x.d < y.d ? -1 : 1));
  const head = html.match(/([\d,]+)\s+contributions?\s+in\s+the\s+last\s+year/i);
  const total = head ? +head[1].replace(/,/g, '') : days.every((x) => x.c != null) ? days.reduce((s, x) => s + x.c, 0) : null;
  return { days, total };
}

export function summarise(days, total) {
  const has = (x) => (x.c != null ? x.c > 0 : x.l > 0);
  // today may not have started yet where he is: a streak still counts if it ended yesterday
  let streak = 0, i = days.length - 1;
  if (i >= 0 && !has(days[i])) i--;
  for (; i >= 0 && has(days[i]); i--) streak++;
  let longest = 0, run = 0;
  for (const x of days) { run = has(x) ? run + 1 : 0; longest = Math.max(longest, run); }
  const last = days.slice(-DAYS);
  const week = days.slice(-7).reduce((s, x) => s + (x.c || 0), 0);
  const active = days.filter(has).length;
  const best = days.reduce((b, x) => ((x.c || 0) > (b?.c || 0) ? x : b), null);
  return { total, streak, longest, week, active, best: best?.c ? { d: best.d, c: best.c } : null, days: last.map((x) => [x.d, x.c ?? -1, x.l]) };
}
