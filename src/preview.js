// 試 · The admin's preview: the page was built from the published content, so in the preview frame its sections are
// rearranged and refilled from the draft before the page starts (see PREVIEW in data.js).
import { site } from './data.js';
import { bindDOM } from './bind.js';
import { BLOCKS, layoutOrder, customBlockHTML, contentHTML, NUMERALS } from './content.js';
import { themeCSS } from './theme.js';

export function previewDOM(preview = true) {
  const main = document.getElementById('main');
  if (main) {
    // keep every section aside, then put back the ones that show, in order
    const els = Object.fromEntries(Object.entries(BLOCKS).map(([k, b]) => [k, document.getElementById(b.el)]));
    document.querySelectorAll('[data-cblock]').forEach((el) => el.remove());
    Object.values(els).forEach((el) => el?.remove());
    const top = document.getElementById('sp-top');
    let after = top;
    for (const k of layoutOrder(site)) {
      let el = els[k];
      if (k.startsWith('cb:')) {
        const b = (site.customBlocks || []).find((x) => `cb:${x.id}` === k);
        if (!b) continue;
        const t = document.createElement('template');
        t.innerHTML = customBlockHTML(b).trim();
        el = t.content.firstElementChild;
      }
      if (!el) continue;
      after.after(el);
      after = el;
    }
    Object.entries(contentHTML()).forEach(([id, html]) => { const el = document.getElementById(id); if (el) el.innerHTML = html; });
    const st = document.getElementById('lvl-stage');
    if (st) st.dataset.numerals = NUMERALS.join(',');
    // the announcement
    document.getElementById('ann')?.remove();
    const bn = site.banner || {};
    if (bn.on && bn.text) {
      const a = document.createElement('a');
      a.className = 'ann'; a.id = 'ann'; a.href = bn.link || '#contact';
      a.innerHTML = '<i class="live-dot" aria-hidden="true"></i><span></span>';
      a.querySelector('span').textContent = bn.text;
      if (bn.label) { const b = document.createElement('b'); b.textContent = `${bn.label} ↗`; a.append(b); }
      main.before(a);
    }
  }
  bindDOM(site);
  document.getElementById('sv-theme')?.remove();
  document.head.insertAdjacentHTML('beforeend', themeCSS(site.theme));
  if (preview) document.documentElement.classList.add('is-preview');
}
