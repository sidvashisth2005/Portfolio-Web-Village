// 道場 · The admin panel's server. One function, the action in ?a=:
//   GET  me                     who's signed in, and what's set up
//   POST login / logout         a signed, HttpOnly session cookie (5 tries per 15 minutes)
//   GET  load                   content/site.json as it is on the branch, with its version
//   POST upload                 a photo, PDF or audio file (raw body, ≤ 4 MB) → stored in the repo, committed on publish
//   POST publish                validate the draft, commit it (and its uploads) in one commit → Vercel deploys it
//   GET  status?sha=            how that commit's deployment is going
//   GET  history / POST restore the content's last 30 versions, and putting one of them back
//   GET  inbox                  contact messages and counters (when Redis is set up)
// Everything but me and login needs the session; every POST must come from this site's own pages.
import { readFile as readLocal, writeFile, mkdir } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { json, fail, sameOrigin, rateLimit } from './_lib/http.js';
import { adminEnv, passwordOk, sessionCookie, clearCookie, signedIn } from './_lib/auth.js';
import * as repo from './_lib/gh.js';
import { has } from './_lib/env.js';
import { redis } from './_lib/redis.js';
import { validate, assetsIn } from '../src/schema.js';

const SITE = 'content/site.json';
const ASSET_TYPES = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', avif: 'image/avif', pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav' };
const MAX_UPLOAD = 4 * 1024 * 1024;
const MAX_JSON = 600_000;
const TYPES = {
  'image/webp': ['webp', (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'],
  'image/jpeg': ['jpg', (b) => b[0] === 0xff && b[1] === 0xd8],
  'image/png': ['png', (b) => b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG'],
  'image/gif': ['gif', (b) => b.toString('ascii', 0, 4) === 'GIF8'],
  'image/avif': ['avif', (b) => b.toString('ascii', 4, 8) === 'ftyp'],
  'application/pdf': ['pdf', (b) => b.toString('ascii', 0, 4) === '%PDF'],
  'audio/mpeg': ['mp3', (b) => b.toString('ascii', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)],
  'audio/mp4': ['m4a', (b) => b.toString('ascii', 4, 8) === 'ftyp'],
  'audio/x-m4a': ['m4a', (b) => b.toString('ascii', 4, 8) === 'ftyp'],
  'audio/ogg': ['ogg', (b) => b.toString('ascii', 0, 4) === 'OggS'],
  'audio/wav': ['wav', (b) => b.toString('ascii', 0, 4) === 'RIFF'],
};

const setup = () => ({ password: !!adminEnv.password, github: !!adminEnv.token, local: adminEnv.local, repo: adminEnv.repo, branch: adminEnv.branch, inbox: has.redis });
const pretty = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
const version = (text) => createHash('sha1').update(text).digest('hex').slice(0, 12);

export async function GET(req) {
  const a = new URL(req.url).searchParams.get('a');
  if (a === 'me') return json({ ok: true, signedIn: signedIn(req), setup: setup() }, 200, { 'X-Robots-Tag': 'noindex' });
  // public: the content as published, for the pages to pick up a publish before the rebuild lands (src/live.js)
  if (a === 'live') {
    if (adminEnv.local || !adminEnv.token) return new Response(null, { status: 204, headers: { 'Cache-Control': 'public, s-maxage=60' } });
    try {
      const text = await repo.liveText(SITE);
      return json({ ok: true, base: version(text), site: JSON.parse(text) }, 200, { 'Cache-Control': 'public, max-age=0, s-maxage=5, stale-while-revalidate=10' });
    } catch { return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }); }
  }
  // public: a just-uploaded file, served from the repository until the rebuild serves it as a static file
  // (vercel.json sends /uploads/* here only when no such file is deployed yet)
  if (a === 'asset') {
    const name = new URL(req.url).searchParams.get('p') || '';
    const ext = (name.match(/^[a-z0-9-]{1,60}\.([a-z0-9]{2,4})$/) || [])[1];
    const type = ext && ASSET_TYPES[ext];
    if (!type || adminEnv.local || !adminEnv.token) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    try {
      const buf = await repo.rawFile(`public/uploads/${name}`);
      return new Response(buf, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
    } catch { return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, s-maxage=5' } }); }
  }
  if (!signedIn(req)) return fail(401, 'Sign in again');
  try {
    if (a === 'load') {
      if (adminEnv.local) { const text = await readLocal(resolve(SITE), 'utf8'); return json({ ok: true, site: JSON.parse(text), base: version(text), local: true }); }
      if (!adminEnv.token) return fail(503, 'GitHub isn’t connected yet', { setup: setup() });
      const f = await repo.readFile(SITE);
      return json({ ok: true, site: JSON.parse(f.text), base: version(f.text) });
    }
    if (a === 'status') {
      const sha = new URL(req.url).searchParams.get('sha') || '';
      if (!/^[0-9a-f]{40}$/.test(sha)) return fail(400, 'bad sha');
      if (adminEnv.local) return json({ ok: true, state: 'success', local: true });
      return json({ ok: true, ...(await repo.deployState(sha)) });
    }
    if (a === 'history') {
      if (adminEnv.local) return json({ ok: true, list: [], local: true });
      return json({ ok: true, list: await repo.history(SITE) });
    }
    if (a === 'version') {
      const sha = new URL(req.url).searchParams.get('sha') || '';
      if (!/^[0-9a-f]{40}$/.test(sha) || adminEnv.local) return fail(400, 'bad sha');
      return json({ ok: true, site: JSON.parse((await repo.readFile(SITE, sha)).text) });
    }
    if (a === 'inbox') {
      if (!has.redis) return json({ ok: true, off: true, stats: null, inbox: [] });
      const [items, visits, kiai, resume, scrolls] = await redis(['LRANGE', 'inbox', 0, 99], ['GET', 'stat:visits'], ['GET', 'stat:kiai'], ['GET', 'stat:resume'], ['GET', 'stat:scrolls']);
      return json({ ok: true, stats: { visits: +visits || 0, kiai: +kiai || 0, resume: +resume || 0, scrolls: +scrolls || 0 }, inbox: items.map((s) => { try { return JSON.parse(s); } catch { return { text: s }; } }) });
    }
  } catch (e) { return fail(e.gh ? 502 : 500, e.message || 'failed'); }
  return fail(404, 'unknown action');
}

export async function POST(req) {
  const a = new URL(req.url).searchParams.get('a');
  // only this site's own admin page may post here (a form on another site can't send the header, nor the cookie)
  if (!sameOrigin(req) || req.headers.get('x-sv-admin') !== '1') return fail(403, 'forbidden');

  if (a === 'login') {
    if (!adminEnv.password) return fail(503, 'Set ADMIN_PASSWORD on Vercel first', { setup: setup() });
    const rl = await rateLimit(req, 'admin-login', 5, 900);
    if (!rl.ok) return fail(429, 'Too many tries. Wait 15 minutes.', { retryAfter: rl.retryAfter });
    let body = {};
    try { body = JSON.parse((await req.text()).slice(0, 2000) || '{}'); } catch { /* empty */ }
    await new Promise((r) => setTimeout(r, 300 + Math.random() * 200)); // no fast guessing
    if (!passwordOk(body.password || '')) return fail(401, `Wrong password. ${rl.remaining} ${rl.remaining === 1 ? 'try' : 'tries'} left.`);
    return json({ ok: true, setup: setup() }, 200, { 'Set-Cookie': sessionCookie(req) });
  }
  if (a === 'logout') return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
  if (!signedIn(req)) return fail(401, 'Sign in again');

  try {
    if (a === 'upload') {
      const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const t = TYPES[type];
      if (!t) return fail(415, 'Use a photo (WebP, JPEG, PNG, GIF, AVIF), a PDF or an audio file');
      if (+req.headers.get('content-length') > MAX_UPLOAD) return fail(413, 'Files up to 4 MB');
      const buf = Buffer.from(await req.arrayBuffer());
      if (buf.length > MAX_UPLOAD) return fail(413, 'Files up to 4 MB');
      if (!buf.length || !t[1](buf)) return fail(415, 'That file isn’t what its type says');
      const base = (req.headers.get('x-name') || 'file').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'file';
      const path = `uploads/${base}-${randomBytes(3).toString('hex')}.${t[0]}`;
      if (adminEnv.local) {
        const file = resolve('public', path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, buf);
        return json({ ok: true, path, local: true });
      }
      return json({ ok: true, path, sha: await repo.blob(buf) });
    }

    if (a === 'publish' || a === 'restore') {
      const text = await req.text();
      if (text.length > MAX_JSON) return fail(413, 'Too large');
      let body;
      try { body = JSON.parse(text); } catch { return fail(400, 'bad json'); }
      let doc = body.site;
      if (a === 'restore') {
        if (!/^[0-9a-f]{40}$/.test(body.sha || '') || adminEnv.local) return fail(400, 'bad sha');
        doc = JSON.parse((await repo.readFile(SITE, body.sha)).text);
      }
      const errors = validate(doc);
      if (errors.length) return fail(422, 'Fix these first', { errors });
      // someone (another tab, or a code change) published since this draft was loaded
      const cur = adminEnv.local ? await readLocal(resolve(SITE), 'utf8') : (await repo.readFile(SITE)).text;
      if (a === 'publish' && body.base && body.base !== version(cur) && !body.force) return fail(409, 'The site changed since you opened the editor', { current: JSON.parse(cur), base: version(cur) });
      const out = pretty(doc);
      const message = `${a === 'restore' ? 'Admin: restore ' + body.sha.slice(0, 7) : 'Admin: ' + String(body.message || 'update the site').replace(/\s+/g, ' ').slice(0, 120)}\n\nPublished from the admin panel (/admin).`;
      if (adminEnv.local) { await writeFile(resolve(SITE), out); return json({ ok: true, local: true, base: version(out) }); }
      // the uploads this version uses (anything else uploaded and then removed is left out)
      const used = assetsIn(doc);
      const files = [{ path: SITE, text: out }, ...(Array.isArray(body.uploads) ? body.uploads : [])
        .filter((u) => /^uploads\/[a-z0-9-]+\.[a-z0-9]+$/.test(u?.path || '') && /^[0-9a-f]{40}$/.test(u?.sha || '') && used.has(u.path))
        .map((u) => ({ path: `public/${u.path}`, sha: u.sha }))];
      const c = await repo.commit(files, message);
      return json({ ok: true, sha: c.sha, url: c.url, base: version(out) });
    }
  } catch (e) { return fail(e.gh ? 502 : 500, e.message || 'failed'); }
  return fail(404, 'unknown action');
}
