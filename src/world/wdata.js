// The village has a fixed number of places for each list: 6 plaques, 4 project scrolls, 4 training stages and 10
// photographs in the grove. It shows the first ones of each list in content/site.json (the admin marks them ★ 3D).
import { stats as S, moves as M, dojos as D, gallery as G } from '../data.js';

export const SLOTS = { stats: 6, moves: 4, dojos: 4, gallery: 10 };
export const stats = S.slice(0, SLOTS.stats);
export const moves = M.slice(0, SLOTS.moves);
export const dojos = D.slice(0, SLOTS.dojos);
export const gallery = G.slice(0, SLOTS.gallery);
