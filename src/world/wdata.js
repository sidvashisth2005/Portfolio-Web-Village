// The village lays out whatever content/site.json holds: one plaque per stat, one scroll per project, one stage stone
// per internship and one framed photograph per gallery photo marked for the grove. Add one in the admin and the
// village makes room for it; remove one and the rest close up. The helpers here are the one place those positions
// are worked out, so the 3D objects (places.js) and the camera shots on them (main.js) always agree.
import { stats as S, moves as M, dojos as D, gallery as G } from '../data.js';
import { CAP3D as CAP } from '../schema.js';

// how many each place can hold before it would crowd (the admin enforces the same limits)
export { CAP };

export const stats = S.slice(0, CAP.stats);
export const moves = M.slice(0, CAP.moves);
export const dojos = D.slice(0, CAP.dojos);
// the grove hangs the photos marked for it (grove: true); with none marked, the first ten
const marked = G.filter((g) => g.grove);
export const gallery = (marked.length ? marked : G.slice(0, 10)).slice(0, CAP.grove);

export const NUM = ['壱', '弐', '参', '肆', '伍', '陸', '漆', '捌', '玖', '拾'];

// the plaque rack is 30 wide: six plaques sit 5 apart; more share the width and hang a little smaller
export const rack = (() => {
  const n = Math.max(1, stats.length), sp = Math.min(5, 29 / n);
  return { n, sp, scale: Math.min(1, sp / 5), x: (i) => (i - (n - 1) / 2) * sp };
})();

// the library's back wall holds the scrolls: four sit 10 apart, more share the wall
export const shelf = (() => {
  const n = Math.max(1, moves.length), sp = Math.min(10, 40 / n);
  return { n, sp, scale: Math.min(1, sp / 10), x: (i) => (i - (n - 1) / 2) * sp };
})();

// the stage stones stand on an arc behind the training posts; more stones widen the arc and step back from the posts
export const arc = (() => {
  const n = Math.max(1, dojos.length);
  const step = n > 1 ? Math.min(0.25, 1 / (n - 1)) : 0;
  const r = 22 + Math.max(0, n - 4) * 2;
  return { n, r, scale: n > 4 ? Math.min(1, (r * step) / (22 * 0.25)) : 1, ang: (i) => Math.PI * (0.995 + (i - (n - 1) / 2) * step) };
})();

// the grove: a half ring of frames round the memorial stone; more photos widen the ring
export const ring = (() => {
  const n = Math.max(1, gallery.length);
  const span = Math.min(1.05, 0.7 * Math.max(1, (n - 1) / 9));
  const r = 20 + Math.max(0, n - 10) * 0.8;
  const gap = n > 1 ? (r * span) / (n - 1) : 99;
  return { n, r, scale: Math.min(1, gap / ((20 * 0.7) / 9)), ang: (c) => Math.PI * (1.5 - span / 2 + (n > 1 ? c / (n - 1) : 0.5) * span) };
})();

// the grove's camera stops: the frames in runs of three or four
export const PHOTO_SHOTS = (() => {
  const n = gallery.length, k = Math.max(1, Math.round(n / 3.4)), out = [];
  let at = 0;
  for (let g = 0; g < k; g++) {
    const size = Math.floor(n / k) + (g >= k - (n % k) ? 1 : 0);
    out.push(Array.from({ length: size }, (_, j) => at + j));
    at += size;
  }
  return out.filter((g) => g.length);
})();

// the plaque rack's two close-ups split the row in half
export const HALF = Math.ceil(stats.length / 2);
