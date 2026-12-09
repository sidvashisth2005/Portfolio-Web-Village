// 刷 · Page builder: fills content/site.json into index.html and world.html at build time (and on every request under
// `npm run dev`), so the pages ship complete: readable before any script runs and visible to search engines.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const mod = (p, fresh) => import(pathToFileURL(resolve(p)).href + (fresh ? `?t=${Date.now()}` : ''));

export function loadSite() {
  return JSON.parse(readFileSync(resolve('content/site.json'), 'utf8'));
}


export async function renderPage(html, page) {
  const site = loadSite();
  // the content modules read the same objects, so bring them up to date (the dev server keeps them in memory)
  const data = await mod('src/data.js');
  data.applyDraft(site);
  const { bindHTML, elementById, esc } = await mod('src/bind.js');
  const { themeCSS } = await mod('src/theme.js');

  if (page === 'index') {
    const content = await mod('src/content.js', true);
    const { BLOCKS, layoutOrder, customBlockHTML, contentHTML, NUMERALS } = content;
    // 1 · the sections, in the chosen order, without the hidden ones, with the custom blocks where they were put
    const spans = Object.entries(BLOCKS).map(([k, b]) => ({ k, ...elementById(html, b.el) }));
    if (spans.some((s) => s.start == null)) throw new Error(`pages: a section is missing from index.html (${spans.filter((s) => s.start == null).map((s) => s.k)})`);
    const from = Math.min(...spans.map((s) => s.start)), to = Math.max(...spans.map((s) => s.end));
    const piece = Object.fromEntries(spans.map((s) => [s.k, html.slice(s.start, s.end)]));
    const blocks = layoutOrder(site).map((k) => {
      if (!k.startsWith('cb:')) return piece[k];
      const b = (site.customBlocks || []).find((x) => `cb:${x.id}` === k);
      return b ? customBlockHTML(b) : '';
    });
    html = html.slice(0, from) + blocks.join('\n\n    ') + html.slice(to);
    // 2 · the lists (stats cards, stages, awards…) into their empty containers
    for (const [id, inner] of Object.entries(contentHTML())) {
      const re = new RegExp(`(<([a-z]+)\\b[^>]*\\bid="${id}"[^>]*>)(</\\2>)`);
      if (!re.test(html)) {
        if (html.includes(`id="${id}"`)) throw new Error(`pages: #${id} is not empty`);
        continue; // its section is hidden
      }
      html = html.replace(re, (_, open, tag, close) => open + inner + close);
    }
    html = html.replace('id="lvl-stage"', `id="lvl-stage" data-numerals="${NUMERALS.join(',')}"`);
    // 3 · an optional announcement, under the header
    const bn = site.banner || {};
    if (bn.on && bn.text) {
      const ext = /^https?:/.test(bn.link || '');
      html = html.replace('<main id="main">', `<a class="ann" id="ann" href="${esc(bn.link || '#contact')}"${ext ? ' target="_blank" rel="noopener"' : ''}><i class="live-dot" aria-hidden="true"></i><span>${esc(bn.text)}</span>${bn.label ? `<b>${esc(bn.label)} ↗</b>` : ''}</a>\n\n  <main id="main">`);
    }
  }
  // 4 · every data-c binding, then the theme
  html = bindHTML(html, site);
  return html.replace('</head>', `${themeCSS(site.theme)}\n</head>`);
}
