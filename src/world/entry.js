// The village's entry: the styles first, then the content as published (src/live.js) if the deployed build doesn't
// have it yet, then the village itself, which lays out whatever the content holds (wdata.js).
import './world.css';
import '../fonts.css';
import './fonts.css';
import { fetchLive } from '../live.js';

fetchLive().then(async (l) => {
  if (l) (await import('../data.js')).applyLive(l);
  await import('./main.js');
});
