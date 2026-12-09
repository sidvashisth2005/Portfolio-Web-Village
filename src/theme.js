// the theme's colours (content/site.json → theme), over the defaults in styles.css
export function themeCSS(theme = {}) {
  const ok = (c) => /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(c || '');
  const vars = [['--crimson', theme.crimson], ['--crimson-hot', theme.crimsonHot], ['--ki', theme.ki]].filter(([, v]) => ok(v)).map(([k, v]) => `${k}:${v}`);
  return vars.length ? `<style id="sv-theme">html:root{${vars.join(';')}}</style>` : '';
}
