// All copy and facts live in content/site.json, which the admin panel (/admin) edits and commits. This module hands
// the same names to the 2D site, the 3D world and the AI clone. Edit the JSON (or use the admin), not this file.
import site from '../content/site.json' with { type: 'json' };

export { site };
export const profile = site.profile;
export const linkedinPosts = site.linkedinPosts;
export const gallery = site.gallery;
export const moves = site.moves;
export const stats = site.stats;
export const dojos = site.dojos;
export const awards = site.awards;
export const statNames = site.statNames;
export const leadership = site.leadership;
export const episodes = site.episodes;
export const headline = site.profile.headline;

// Preview: the admin's unsaved draft replaces the content in place before the page boots, so every module that
// imported these names sees the draft (the arrays and objects keep their identity, only their insides change).
export function applyDraft(draft) {
  if (!draft || typeof draft !== 'object') return;
  for (const [k, v] of Object.entries(draft)) {
    const cur = site[k];
    if (Array.isArray(cur) && Array.isArray(v)) cur.splice(0, cur.length, ...v);
    else if (cur && typeof cur === 'object' && v && typeof v === 'object' && !Array.isArray(v)) {
      Object.keys(cur).forEach((key) => { if (!(key in v)) delete cur[key]; });
      Object.assign(cur, v);
    } else site[k] = v;
  }
}

// the admin's preview frame (?preview=1) shows the unsaved draft it keeps in this browser
export const PREVIEW = typeof window !== 'undefined' && /[?&]preview=1\b/.test(window.location.search);
if (PREVIEW) {
  try { applyDraft(JSON.parse(window.localStorage.getItem('sv-admin-draft') || 'null')); } catch { /* no draft */ }
}

// a publish that the deployed build doesn't have yet (src/live.js): the entry applies it before the page starts
export const LIVE = { on: false };
export function applyLive(live) {
  if (!live?.site) return;
  applyDraft(live.site);
  LIVE.on = true;
}
