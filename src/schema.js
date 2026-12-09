// 検 · What content/site.json may hold. The admin checks a draft with this before it lets you publish, and the server
// checks it again before it commits anything (it never trusts the browser). Plain text everywhere: the pages escape
// it, so a field can't carry markup or scripts; *word* is the only formatting (the accent colour).

export const MIN = { stats: 2, moves: 1, dojos: 1, gallery: 6 };
// the 3D village shows every stat, project and role, and the photos marked for its grove, up to these
export const CAP3D = { stats: 10, moves: 8, dojos: 8, grove: 16 };
export const MAX = { stats: 10, moves: 8, dojos: 8, gallery: 60, awards: 20, leadership: 20, episodes: 20, linkedinPosts: 12, customBlocks: 10, education: 6 };
export const SECTIONS = ['about', 'duality', 'numbers', 'moves', 'training', 'flashbacks', 'onair'];
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
// a file the site serves: under img/, media/ or uploads/, or the résumé and OG image at the top
export const ASSET = /^(?:(?:img|media|uploads)\/[\w\-./]+|[\w-]+)\.(?:webp|jpe?g|png|gif|avif|svg|pdf|mp3|m4a|ogg|wav)$/i;
const HEX = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i;

export function linkOk(u) {
  if (!u) return true;
  if (/^(?:#[\w-]*|mailto:[^\s<>"]+|tel:\+?[\d\s-]+)$/i.test(u)) return true;
  if (ASSET.test(u)) return true;
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) && !x.username && !x.password && /\./.test(x.hostname); } catch { return false; }
}

// returns a list of problems, each { path, msg }; an empty list means the draft can be published
export function validate(doc) {
  const errs = [];
  const bad = (path, msg) => errs.push({ path, msg });
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return [{ path: '', msg: 'The content must be an object' }];
  const size = JSON.stringify(doc).length;
  if (size > 400_000) bad('', `The content is too large (${Math.round(size / 1000)} KB, the limit is 400 KB)`);

  // every string: no control characters, no markup, a sensible length
  const walk = (v, path, depth = 0) => {
    if (depth > 8) return bad(path, 'Nested too deeply');
    if (typeof v === 'string') {
      if (CTRL.test(v)) bad(path, 'Contains a hidden control character');
      if (/<\s*\/?\s*(script|iframe|object|embed|style|link|meta)\b/i.test(v) || /javascript:/i.test(v)) bad(path, 'Contains markup or a script, which isn’t allowed');
      if (v.length > 4000) bad(path, `Too long (${v.length} characters, the limit is 4000)`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}.${i}`, depth + 1));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (!/^[\w$-]{1,40}$/.test(k)) bad(`${path}.${k}`, 'Bad field name'); walk(x, path ? `${path}.${k}` : k, depth + 1); });
    else if (!(v === null || typeof v === 'number' || typeof v === 'boolean')) bad(path, 'Unsupported value');
  };
  walk(doc, '');

  const p = doc.profile || {};
  if (!p.name || String(p.name).trim().length < 2) bad('profile.name', 'Your name is required');
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(p.email || '')) bad('profile.email', 'Enter a valid email address');
  for (const k of ['linkedin', 'github']) if (p[k] && !linkOk(p[k])) bad(`profile.${k}`, 'Enter a full link, starting with https://');
  for (const k of ['resume', 'avatar']) if (p[k] && !ASSET.test(p[k])) bad(`profile.${k}`, 'Pick an uploaded file');

  // lists: the right shape and enough items for the 3D village
  for (const [k, n] of Object.entries(MAX)) {
    const v = doc[k];
    if (v === undefined) continue;
    if (!Array.isArray(v)) { bad(k, 'Must be a list'); continue; }
    if (v.length > n) bad(k, `At most ${n} items`);
    if (MIN[k] && v.length < MIN[k]) bad(k, `Keep at least ${MIN[k]}`);
  }
  (doc.gallery || []).forEach((g, i) => { if (!ASSET.test(g?.src || '')) bad(`gallery.${i}.src`, 'Upload a photo'); });
  if ((doc.gallery || []).filter((g) => g?.grove).length > CAP3D.grove) bad('gallery', `The 3D grove holds ${CAP3D.grove} photos: untick 3D on some`);
  (doc.moves || []).forEach((m, i) => {
    if (!m?.title) bad(`moves.${i}.title`, 'A project needs a title');
    if (m?.image && !ASSET.test(m.image)) bad(`moves.${i}.image`, 'Upload a photo');
    if (m?.github && !linkOk(m.github)) bad(`moves.${i}.github`, 'Enter a full link, starting with https://');
  });
  (doc.stats || []).forEach((s, i) => {
    if (!Number.isFinite(+s?.value)) bad(`stats.${i}.value`, 'Must be a number');
    if (s?.from !== undefined && s.from !== null && s.from !== '' && !Number.isFinite(+s.from)) bad(`stats.${i}.from`, 'Must be a number');
    if (!(+s?.bar >= 0 && +s?.bar <= 1)) bad(`stats.${i}.bar`, 'Between 0 and 1');
    if (!(Number.isInteger(+s?.stars) && +s.stars >= 0 && +s.stars <= 5)) bad(`stats.${i}.stars`, '0 to 5 stars');
  });
  (doc.dojos || []).forEach((d, i) => { if (!d?.company) bad(`dojos.${i}.company`, 'A stage needs a company'); });
  (doc.linkedinPosts || []).forEach((x, i) => { if (x?.url && !linkOk(x.url)) bad(`linkedinPosts.${i}.url`, 'Enter a full link, starting with https://'); });
  (doc.customBlocks || []).forEach((b, i) => {
    if (!/^[a-z0-9-]{1,24}$/.test(b?.id || '')) bad(`customBlocks.${i}.id`, 'Bad block id');
    if (!b?.title) bad(`customBlocks.${i}.title`, 'A block needs a title');
    if (b?.image && !ASSET.test(b.image)) bad(`customBlocks.${i}.image`, 'Upload a photo');
    if (b?.button?.href && !linkOk(b.button.href)) bad(`customBlocks.${i}.button.href`, 'Enter a full link, starting with https://');
  });
  const lay = doc.layout || {};
  const ids = new Set([...SECTIONS, ...(doc.customBlocks || []).map((b) => `cb:${b.id}`)]);
  (lay.order || []).forEach((k, i) => { if (!ids.has(k)) bad(`layout.order.${i}`, `Unknown section “${k}”`); });
  (lay.hidden || []).forEach((k, i) => { if (!ids.has(k)) bad(`layout.hidden.${i}`, `Unknown section “${k}”`); });
  for (const k of ['crimson', 'crimsonHot', 'ki']) if (doc.theme?.[k] && !HEX.test(doc.theme[k])) bad(`theme.${k}`, 'A colour like #e0182d');
  if (doc.banner?.link && !linkOk(doc.banner.link)) bad('banner.link', 'Enter a full link, or #contact');
  if (doc.sections?.onair?.audio && !ASSET.test(doc.sections.onair.audio)) bad('sections.onair.audio', 'Upload an audio file');
  if (doc.seo?.ogImage && !ASSET.test(doc.seo.ogImage)) bad('seo.ogImage', 'Upload an image');
  return errs;
}

// every file the content points to (so the server can check that uploads it commits are used)
export function assetsIn(doc) {
  const out = new Set();
  const walk = (v) => { if (typeof v === 'string') { if (ASSET.test(v)) out.add(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(doc);
  return out;
}
