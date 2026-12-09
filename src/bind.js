// 綴 · Bindings: how content/site.json reaches the page's own HTML. An element names the content it shows:
//   data-c="hero.lede"                      its inside is that text (escaped; *word* → red, a line break → <br />)
//   data-c="@name"                          its inside is built by COMPUTED.name (lists and richer markup)
//   data-c-href="mailto:{profile.email}"    an attribute from a template ({path} is replaced, escaped)
// Words like {stats} or {#photos} in any text count the lists (Six / 6). The build fills every binding into the HTML
// (vite.config.js → prerender), so the page ships complete; in the admin's preview the same code runs in the browser.

const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
export const word = (n) => WORDS[n] || String(n);
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const pad2 = (n) => String(n).padStart(2, '0');

export function get(obj, path) {
  return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

// list sizes, for {stats} (a word) and {#stats} (digits)
export function counts(site) {
  return {
    stats: site.stats?.length || 0,
    projects: site.moves?.length || 0,
    stages: site.dojos?.length || 0,
    photos: site.gallery?.length || 0,
    awards: site.awards?.length || 0,
    episodes: site.episodes?.length || 0,
  };
}

// {path} → a value from the content, {name} / {#name} → a count
export function fillTokens(text, site) {
  const n = counts(site);
  return String(text ?? '').replace(/\{(#?)([\w.]+)\}/g, (m, digits, key) => {
    if (key.includes('.')) { const v = get(site, key); return v == null ? '' : String(v); }
    if (key in n) return digits ? String(n[key]) : word(n[key]);
    return m;
  });
}

// plain text → safe HTML: *word* in the accent colour, line breaks kept
export function rich(text, site) {
  return esc(fillTokens(text, site)).replace(/\*([^*\n]+)\*/g, '<span class="red">$1</span>').replace(/\n/g, '<br />');
}

// richer pieces that are more than one text
export const COMPUTED = {
  // the about headline: words rise one by one; [[img|alt]] is a red square that opens a photo
  aboutHead(site) {
    return (site.about?.lines || []).map((line) => `
        <span class="line">${String(line).split(/(\[\[[^\]]+\]\]|\s+)/).filter((t) => t && !/^\s+$/.test(t)).map((t) => {
          const spot = t.match(/^\[\[([^|\]]+)\|?([^\]]*)\]\]$/);
          if (spot) return `<button class="spot" type="button" aria-label="Show photo: ${esc(spot[2] || 'photo')}"><span class="spot__card"><img data-src="${esc(spot[1])}" alt="" /></span></button>`;
          const red = t.match(/^\*(.+)\*$/);
          return `<span class="w${red ? ' red' : ''}">${esc(red ? red[1] : t)}</span>`;
        }).join(' ')}</span>`).join('') + '\n      ';
  },
  // the loader's name, one letter at a time
  plName(site) {
    let i = 0;
    return [site.profile.first, site.profile.last].map((w) => `<span class="pl-word" aria-hidden="true">${[...String(w)].map((ch) => `<span class="pl-ch" style="--i:${i++}">${esc(ch)}</span>`).join('')}</span>`).join(' ');
  },
  marqueeA: (site) => marquee(site.hero?.marqueeA),
  marqueeB: (site) => marquee(site.hero?.marqueeB),
  dualityFallback: (site) => `${esc(site.duality?.words?.[0])}<br /><span>${esc(site.duality?.words?.[1])}</span>`,
  edu(site) {
    const ed = site.education || [];
    const parts = ed.map((e, i) => {
      const t = e.title ? `<strong>${esc(e.title)}</strong>${e.detail ? '<br />' : ''}` : '';
      return i === 0 ? `${t}${esc(e.detail || '')}` : `<span class="muted">${t}${esc(e.detail || '')}</span>`;
    });
    if (site.certifications) parts.push(`<span class="muted">Certifications: ${esc(site.certifications)}</span>`);
    return parts.join('<br />');
  },
  statsBand: (site) => { const t = esc(site.sections?.numbers?.band || ''); return `${t} ✦ ${t} ✦ ${t} ✦`; },
  statsCount: (site) => `Card <span id="stats-idx">01</span> / ${pad2((site.stats?.length || 0) + 1)}`,
  movesCount: (site) => `01 / ${pad2(site.moves?.length || 0)}`,
  stagesOf: (site) => `/ ${pad2(site.dojos?.length || 0)}`,
  firstKanji: (site) => esc(site.moves?.[0]?.kanji || ''),
  worldFacts: (site) => (site.world?.about?.facts || []).map((f) => `<li><b>${esc(f.big)}</b><span>${esc(f.text)}</span></li>`).join(''),
  worldName: (site) => `<span>${esc(site.profile.first)}</span><span>${esc(site.profile.last)}</span>`,
  ldJson(site) {
    const p = site.profile, s = site.seo || {};
    return JSON.stringify({
      '@context': 'https://schema.org', '@type': 'Person', name: p.name, jobTitle: s.jobTitle || p.headline, alumniOf: s.alumniOf, email: `mailto:${p.email}`,
      address: { '@type': 'PostalAddress', addressLocality: (p.location || '').split(',')[0], addressRegion: (p.location || '').split(',')[1]?.trim(), addressCountry: 'IN' },
      sameAs: [p.linkedin, p.github].filter(Boolean), award: s.award,
    }).replace(/</g, '\\u003c');
  },
};
function marquee(text) {
  const run = `${esc(text)} ✦ ${esc(text)} ✦&nbsp;`;
  return `<span>${run}</span><span>${run}</span>`;
}

export const telHref = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;

// the inside of a data-c element
export function valueFor(key, site) {
  if (key.startsWith('@')) { const f = COMPUTED[key.slice(1)]; return f ? f(site) : ''; }
  return rich(get(site, key), site);
}
// an attribute template: {path} filled, escaped; {tel:path} gives a tel: link
export function attrFor(tpl, site) {
  return esc(String(tpl).replace(/\{tel:([\w.]+)\}/g, (_, p) => telHref(get(site, p))).replace(/\{([\w.]+)\}/g, (_, p) => {
    const v = get(site, p);
    return v == null ? '' : String(v);
  }));
}

/* ---------- in the browser (the admin's preview) ---------- */
export function bindDOM(site, root = document) {
  root.querySelectorAll('[data-c]').forEach((el) => { el.innerHTML = valueFor(el.dataset.c, site); });
  root.querySelectorAll('[data-cb]').forEach((el) => {
    for (const a of [...el.attributes]) {
      if (!a.name.startsWith('data-c-')) continue;
      el.setAttribute(a.name.slice(7), attrFor(a.value, site).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'));
    }
  });
}

/* ---------- at build time (strings) ---------- */
// the index just past the element that opens at `start` (same-name tags counted, so nesting is fine)
function elementEnd(html, start) {
  const name = html.slice(start + 1).match(/^[a-z0-9-]+/i)[0];
  const openEnd = html.indexOf('>', start) + 1;
  const re = new RegExp(`<(/?)${name}\\b[^>]*>`, 'gi');
  re.lastIndex = openEnd;
  let depth = 1, m;
  while ((m = re.exec(html))) {
    if (m[1]) depth--; else if (!m[0].endsWith('/>')) depth++;
    if (depth === 0) return { openEnd, closeStart: m.index, end: re.lastIndex };
  }
  throw new Error(`bind: <${name}> at ${start} is never closed`);
}

export function bindHTML(html, site) {
  // attributes first: they don't move element boundaries
  html = html.replace(/<[a-z][a-z0-9-]*\b[^>]*\bdata-cb\b[^>]*>/gi, (tag) => {
    const sets = [...tag.matchAll(/\sdata-c-([a-z-]+)="([^"]*)"/g)];
    for (const [, attr, tpl] of sets) {
      const val = attrFor(tpl.replace(/&amp;/g, '&'), site);
      const re = new RegExp(`(\\s${attr}=")[^"]*(")`);
      tag = re.test(tag) ? tag.replace(re, (_, a, b) => a + val + b) : tag.replace(/(\/?>)$/, ` ${attr}="${val}"$1`);
    }
    return tag;
  });
  // then the insides, from the last to the first so earlier positions stay valid
  const opens = [...html.matchAll(/<[a-z][a-z0-9-]*\b[^>]*\sdata-c="([^"]+)"[^>]*>/gi)].reverse();
  for (const m of opens) {
    const { openEnd, closeStart } = elementEnd(html, m.index);
    html = html.slice(0, openEnd) + valueFor(m[1], site) + html.slice(closeStart);
  }
  return html;
}

// the start and end of the element with this id (for moving whole sections about)
export function elementById(html, id) {
  const m = html.match(new RegExp(`<[a-z][a-z0-9-]*\\b[^>]*\\sid="${id}"[^>]*>`, 'i'));
  if (!m) return null;
  const { end } = elementEnd(html, m.index);
  return { start: m.index, end };
}
