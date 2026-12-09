// The repository as the admin sees it: read a file, store an upload, and commit a set of files to the branch in one
// commit (git data API: blobs → tree → commit → move the branch). Vercel deploys every commit to main by itself.
import { adminEnv } from './auth.js';

async function gh(path, { method = 'GET', body, raw = false } = {}) {
  const res = await fetch(`${adminEnv.githubApi}/repos/${adminEnv.repo}${path}`, {
    method,
    headers: {
      Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'sv-portfolio-admin',
      Authorization: `Bearer ${adminEnv.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (raw && res.ok) return Buffer.from(await res.arrayBuffer());
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 200) }; }
  if (!res.ok) throw Object.assign(new Error(`GitHub ${res.status}: ${data?.message || 'error'}`), { status: res.status, gh: true });
  return data;
}

export async function head() {
  const ref = await gh(`/git/ref/heads/${encodeURIComponent(adminEnv.branch)}`);
  return ref.object.sha;
}

// a file's text and its blob sha, at a commit (or the branch)
export async function readFile(path, ref = adminEnv.branch) {
  const f = await gh(`/contents/${path}?ref=${encodeURIComponent(ref)}`);
  if (f.content !== undefined && f.encoding === 'base64' && f.content) return { text: Buffer.from(f.content, 'base64').toString('utf8'), sha: f.sha };
  // over 1 MB the contents API leaves the body out: fetch the blob
  const b = await gh(`/git/blobs/${f.sha}`);
  return { text: Buffer.from(b.content, 'base64').toString('utf8'), sha: f.sha };
}

export async function blob(buf) {
  const b = await gh('/git/blobs', { method: 'POST', body: { content: Buffer.from(buf).toString('base64'), encoding: 'base64' } });
  return b.sha;
}

// files: [{ path, text } | { path, sha }]; one commit on top of the branch. Retries once if the branch moved.
export async function commit(files, message) {
  for (let attempt = 0; ; attempt++) {
    const parent = await head();
    const pc = await gh(`/git/commits/${parent}`);
    const tree = await gh('/git/trees', {
      method: 'POST',
      body: { base_tree: pc.tree.sha, tree: await Promise.all(files.map(async (f) => ({ path: f.path, mode: '100644', type: 'blob', sha: f.sha || await blob(Buffer.from(f.text, 'utf8')) }))) },
    });
    const c = await gh('/git/commits', { method: 'POST', body: { message, tree: tree.sha, parents: [parent] } });
    try {
      await gh(`/git/refs/heads/${encodeURIComponent(adminEnv.branch)}`, { method: 'PATCH', body: { sha: c.sha, force: false } });
      return { sha: c.sha, url: c.html_url };
    } catch (err) {
      if (attempt >= 1 || err.status !== 422) throw err; // someone else pushed in between: build on theirs
    }
  }
}

export async function history(path, n = 30) {
  const list = await gh(`/commits?path=${encodeURIComponent(path)}&sha=${encodeURIComponent(adminEnv.branch)}&per_page=${n}`);
  return list.map((c) => ({ sha: c.sha, message: c.commit.message.split('\n')[0], date: c.commit.author?.date, author: c.commit.author?.name, url: c.html_url }));
}

// how a commit's deployment is going: Vercel reports it to GitHub as a deployment with statuses
export async function deployState(sha) {
  const deps = await gh(`/deployments?sha=${sha}&per_page=10`);
  const dep = deps.find((d) => /production/i.test(d.environment)) || deps[0];
  if (!dep) return { state: 'waiting' };
  const st = await gh(`/deployments/${dep.id}/statuses?per_page=1`);
  const s = st[0];
  return { state: s ? s.state : 'queued', url: s?.environment_url || s?.target_url || null, environment: dep.environment };
}

// a file's bytes as they are on the branch now (the uploads a publish committed, before the rebuild serves them)
export async function rawFile(path) {
  return gh(`/contents/${path}?ref=${encodeURIComponent(adminEnv.branch)}`, { raw: true });
}

// the content as it is on the branch right now: what visitors see the moment a publish lands
export async function liveText(path) {
  return (await readFile(path)).text;
}
