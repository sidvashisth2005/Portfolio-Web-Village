// Section markup built from data.js. The build prerenders it into index.html, so the content is in the HTML
// for first paint and for search engines; main.js only fills containers that are still empty (dev server).
import { gallery, moves, stats, dojos, awards, leadership, episodes, site } from './data.js';
import { esc as e, rich } from './bind.js';

export const NUMERALS = ['壱', '弐', '参', '肆', '伍', '陸', '漆', '捌', '玖', '拾', '拾壱', '拾弐'];

// the 2D site's sections, in page order: the id of each one's outermost element, and its place in the menu
export const BLOCKS = {
  about: { el: 'about', href: '#about' },
  duality: { el: 'sp-duality', href: '#duality' },
  numbers: { el: 'sp-numbers', href: '#numbers' },
  moves: { el: 'sp-moves', href: '#moves' },
  training: { el: 'training', href: '#training' },
  flashbacks: { el: 'sp-flashbacks', href: '#flashbacks' },
  onair: { el: 'sp-onair', href: '#onair' },
};
export const DEFAULT_ORDER = Object.keys(BLOCKS);

// the sections that show, in their order (custom blocks are 'cb:<id>')
export function layoutOrder(s = site) {
  const hidden = new Set(s.layout?.hidden || []);
  const known = new Set([...DEFAULT_ORDER, ...(s.customBlocks || []).map((b) => `cb:${b.id}`)]);
  const order = (s.layout?.order || DEFAULT_ORDER).filter((k) => known.has(k));
  // a section the order forgot still shows, at the end
  [...known].forEach((k) => { if (!order.includes(k)) order.push(k); });
  return order.filter((k) => !hidden.has(k));
}

// a custom block: a themed card with a kicker, a title, some text, an optional photo and an optional button
export function customBlockHTML(b) {
  const id = `cb-${b.id}`;
  const btn = b.button?.label && b.button?.href ? `<a class="pill pill--red pill--lg magnetic" href="${e(b.button.href)}"${/^https?:/.test(b.button.href) ? ' target="_blank" rel="noopener"' : ''}>${e(b.button.label)}</a>` : '';
  return `
    <section class="cblock${b.image ? ' cblock--img' : ''}${b.image && b.imageSide === 'left' ? ' cblock--left' : ''}" id="${id}" aria-labelledby="${id}-h" data-cblock>
      <div class="cblock__in">
        <div class="cblock__txt">
          ${b.kicker ? `<p class="label label--red">${rich(b.kicker, site)}</p>` : ''}
          <h2 class="h2" id="${id}-h">${rich(b.title || '', site)}</h2>
          ${b.text ? `<p class="cblock__body">${rich(b.text, site)}</p>` : ''}
          ${btn}
        </div>
        ${b.image ? `<figure class="cblock__fig"><img data-src="${e(b.image)}" alt="${e(b.alt || '')}" /></figure>` : ''}
      </div>
    </section>`;
}

export function menuHTML(s = site) {
  const items = [{ href: '#top', label: 'Opening', jp: '開幕' }];
  for (const k of layoutOrder(s)) {
    if (k.startsWith('cb:')) {
      const b = (s.customBlocks || []).find((x) => `cb:${x.id}` === k);
      if (b?.menu) items.push({ href: `#cb-${b.id}`, label: b.menu, jp: b.menuJp || '' });
    } else if (s.sections?.[k]?.menu) items.push({ href: BLOCKS[k].href, label: s.sections[k].menu, jp: s.sections[k].jp || '' });
  }
  items.push({ href: '#contact', label: 'Contact', jp: 'つづく' });
  return items.map((it, i) => `
      <a class="menu__item" href="${it.href}"><span class="menu__idx">${String(i + 1).padStart(2, '0')}</span><span class="menu__label">${e(it.label)}</span><span class="menu__jp" aria-hidden="true">${e(it.jp)}</span><span class="menu__line"></span></a>`).join('') + '\n    ';
}

export function moveInfoHTML(i) {
  const m = moves[i];
  return `
    <h3>${e(m.title)}</h3>
    <p class="label label--red">${e(m.kanji)} · ${e(m.kanjiMeaning)} · ${e(m.technique)}</p>
    <ul>${(m.bullets || []).map((b) => `<li>${e(b)}</li>`).join('')}</ul>
    <div class="tags">${(m.tags || []).map((t) => `<span>${e(t)}</span>`).join('')}</div>
    ${m.github ? `<a class="pill pill--red" href="${e(m.github)}" target="_blank" rel="noopener">Open case file ↗</a>` : ''}`;
}

export function contentHTML() {
  const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
  const sp = site.specialCard || {};
  const init = e(site.profile?.initials || 'SV');
  // the experience screen: stages in date order
  const stages = [...dojos].reverse();
  return {
    'menu-list': menuHTML(),
    'stats-track': stats.map((s, i) => `
    <article class="tcard" data-rarity="${e(s.rarity)}" data-count="${+s.value || 0}"${s.from !== undefined && s.from !== null && s.from !== '' ? ` data-from="${+s.from}"` : ''} data-suffix="${e(s.suffix)}" data-bar="${+s.bar || 0}">
      <div class="tcard__tilt">
        <div class="tcard__inner">
          <div class="tcard__face tcard__front">
            <div class="tcard__top"><span class="tcard__rarity">${e(s.rarity)}</span><span>No. ${String(i + 1).padStart(3, '0')} / ${String(stats.length).padStart(3, '0')}</span></div>
            <div class="tcard__art">
              <span class="tcard__kanji" aria-hidden="true">${e(s.kanji)}</span>
              <span class="tcard__num">${fmt(s.from ?? s.value)}<small>${e(s.suffix)}</small></span>
              <span class="tcard__meaning">${e(s.kanji)} · ${e(s.meaning)}</span>
            </div>
            <div class="tcard__type"><span>Type · ${e(s.type)}</span><span>Power ${Math.round((+s.bar || 0) * 100)}</span></div>
            <p class="tcard__label">${e(s.label)}</p>
            <div class="tcard__meter" aria-hidden="true"><i></i></div>
            <div class="tcard__foot"><span>${e(site.profile?.first)} ${e((site.profile?.last || '').charAt(0))}.</span><span class="stars" aria-label="${+s.stars || 0} of 5 stars">${'★'.repeat(Math.max(0, Math.min(5, +s.stars || 0)))}${'☆'.repeat(5 - Math.max(0, Math.min(5, +s.stars || 0)))}</span></div>
            <span class="tcard__glint" aria-hidden="true"></span>
          </div>
          <div class="tcard__face tcard__back" aria-hidden="true"><span class="seal seal--md"><span>${init}</span></span><span class="label">Tournament arc · 2026</span></div>
        </div>
      </div>
    </article>`).join('') + (sp.off ? '' : `
    <article class="tcard tcard--sp" data-rarity="SP" data-special="1">
      <div class="tcard__tilt">
        <div class="tcard__inner">
          <div class="tcard__face tcard__front">
            <div class="tcard__top"><span class="tcard__rarity">SP</span><span>No. 000 · Secret</span></div>
            <div class="tcard__art tcard__art--photo">
              <span class="tcard__kanji" aria-hidden="true">主</span>
              <img data-src="${e(sp.image || 'img/maincharacter.webp')}" alt="${e(sp.alt)}" width="900" height="681" />
              <span class="tcard__meaning">主 · ${e(sp.meaning)}</span>
            </div>
            <div class="tcard__type"><span>Type · ${e(sp.type)}</span><span>Power ∞</span></div>
            <p class="tcard__label">${e(sp.label)}</p>
            <div class="tcard__meter" aria-hidden="true"><i></i></div>
            <div class="tcard__foot"><span>${e(site.profile?.first)} ${e((site.profile?.last || '').charAt(0))}.</span><span class="stars">Secret card</span></div>
            <span class="tcard__glint" aria-hidden="true"></span>
          </div>
          <div class="tcard__face tcard__back" aria-hidden="true"><span class="seal seal--md"><span>${init}</span></span><span class="label">Tournament arc · 2026</span></div>
        </div>
      </div>
    </article>`),
    'lvl-stage': stages.map((d, i) => `
    <article class="lvl__card${i === 0 ? ' is-on' : ''}" data-i="${i}" aria-hidden="${i !== 0}">
      <p class="lvl__ep"><span>Stage ${String(i + 1).padStart(2, '0')}</span><span>${e(d.period)}</span><span>${e(d.where)}</span></p>
      <h3 class="lvl__co">${e(d.name || String(d.company || '').replace(/ Pvt\. Ltd\./, ''))}</h3>
      <p class="lvl__role">${e(d.role)}</p>
      ${d.classChange ? `<p class="lvl__class"><span>Growth</span>${e(d.classChange)}</p>` : ''}
      <p class="lvl__metric"><b>${e(d.metric)}</b><span>${e(d.metricLabel)}</span></p>
      <ul class="lvl__notes">${((d.brief && d.brief.length ? d.brief : d.notes) || []).map((n) => `<li>${e(n)}</li>`).join('')}</ul>
    </article>`).join(''),
    'lvl-skills': stages.map((d, i) => `
    <ul class="lvl__skills${i === 0 ? ' is-on' : ''}" data-i="${i}">${(d.skills || []).map((s) => `<li>${e(s)}</li>`).join('')}</ul>`).join(''),
    'lvl-track': stages.map((d, i) => `
    <li><button type="button" data-i="${i}"${i === 0 ? ' aria-current="step"' : ''}><span class="lvl__dot">${NUMERALS[i] || i + 1}</span><span class="lvl__tn">${e(d.short || d.company)}</span><span class="lvl__ty">${e(String(d.period || '').replace(/.*(\d{4})$/, '$1'))}</span></button></li>`).join(''),
    'awards': awards.map((a) => `
    <li class="award"><div class="award__top"><span class="award__title">${e(a.title)}</span><span class="award__scope">${e(a.scope)}</span></div><p>${e(a.desc)}</p></li>`).join(''),
    'leadership': leadership.map((l, i) => { const [t, ...r] = String(l).split(':'); return `<li><span class="quests__n">${String(i + 1).padStart(2, '0')}</span><div><b>${e(t)}</b>${r.length ? `<span>${e(r.join(':').trim().replace(/^./, (c) => c.toUpperCase()))}</span>` : ''}</div></li>`; }).join(''),
    'moves-nav': moves.map((m, i) => `
    <button class="move-pill${i === 0 ? ' is-active' : ''}" type="button" role="tab" aria-selected="${i === 0}" data-index="${i}">
      <span class="kj" aria-hidden="true">${e(m.kanji)}</span><span class="roll" data-roll>${e(m.label)}</span>
    </button>`).join(''),
    'player-eps': episodes.map((ep) => `<li><span>${e(ep.ep)}</span><span>${e(ep.title)}</span></li>`).join(''),
    'vortex-fallback': gallery.map((g) => `<img src="${e(g.src)}" alt="${e(g.caption)}" loading="lazy" />`).join(''),
    'moves-info': moves.length ? moveInfoHTML(0) : '',
  };
}
