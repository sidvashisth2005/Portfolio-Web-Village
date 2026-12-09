// 鍵 · The admin's session: a signed cookie, no database. The signing key is derived from ADMIN_PASSWORD (and
// ADMIN_SECRET when set), so changing the password signs every browser out.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const COOKIE = 'sv_admin';
const DAYS = 7;
const e = (k) => (process.env[k] || '').trim();

export const adminEnv = {
  get password() { return e('ADMIN_PASSWORD'); },
  get secret() { return e('ADMIN_SECRET'); },
  get token() { return e('ADMIN_GITHUB_TOKEN') || e('GITHUB_TOKEN'); },
  get repo() { return e('ADMIN_REPO') || 'sidvashisth2005/Portfolio-Web-Village'; },
  get branch() { return e('ADMIN_BRANCH') || 'main'; },
  get githubApi() { return e('GITHUB_API_BASE') || 'https://api.github.com'; },
  // no token and not on Vercel: `npm run dev` / `vite preview` read and write the files on this computer
  get local() { return !this.token && !process.env.VERCEL; },
};

const key = () => createHash('sha256').update(`sv-admin|${adminEnv.secret}|${adminEnv.password}`).digest();
const sign = (s) => createHmac('sha256', key()).update(s).digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

export function passwordOk(given) {
  if (!adminEnv.password) return false;
  // compare digests, so the time taken says nothing about the length either
  const h = (s) => createHash('sha256').update(String(s)).digest();
  return timingSafeEqual(h(given), h(adminEnv.password));
}

export function sessionCookie(req) {
  const exp = Date.now() + DAYS * 864e5;
  const body = `${exp}.${randomBytes(12).toString('base64url')}`;
  const secure = new URL(req.url).protocol === 'https:' || process.env.VERCEL ? '; Secure' : '';
  return `${COOKIE}=${body}.${sign(body)}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${DAYS * 86400}${secure}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=0`;

export function signedIn(req) {
  if (!adminEnv.password) return false;
  const c = (req.headers.get('cookie') || '').split(/;\s*/).find((x) => x.startsWith(`${COOKIE}=`));
  if (!c) return false;
  const [exp, nonce, sig] = c.slice(COOKIE.length + 1).split('.');
  if (!exp || !nonce || !sig || !(+exp > Date.now())) return false;
  return same(sig, sign(`${exp}.${nonce}`));
}
