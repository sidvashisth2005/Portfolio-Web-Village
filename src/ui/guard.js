// A deterrent against casual inspection: the developer-tools and view-source shortcuts do nothing, the right-click
// menu is off (except in form fields, so pasting still works) and images can't be dragged out. It stops nobody
// determined: every browser can still open its tools from its own menu, and a page's code always reaches the
// browser. Nothing secret is ever sent there anyway: the admin password, the GitHub token and the API keys live only
// in the server functions.
export function guard() {
  addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey, k = e.code;
    const tools = e.key === 'F12'
      || (mod && e.shiftKey && ['KeyI', 'KeyJ', 'KeyC', 'KeyK', 'KeyM'].includes(k)) // Ctrl+Shift+I / J / C / K / M
      || (e.metaKey && e.altKey && ['KeyI', 'KeyJ', 'KeyC', 'KeyU'].includes(k)) // Cmd+Option+I / J / C / U on a Mac
      || (mod && !e.shiftKey && !e.altKey && ['KeyU', 'KeyS'].includes(k)); // view source, save page
    if (tools) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  addEventListener('contextmenu', (e) => {
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
  }, true);
  addEventListener('dragstart', (e) => { if (e.target.tagName === 'IMG') e.preventDefault(); }, true);
}

// The admin's hidden way in: nothing on the page points to it. Type "admin" anywhere on the site (not in a form), or
// press and hold the © line in the footer for two seconds on a phone.
export function secretDoor(href = 'admin') {
  const word = 'admin';
  let typed = '';
  addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, textarea, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
    typed = (typed + (e.key.length === 1 ? e.key.toLowerCase() : ' ')).slice(-word.length);
    if (typed === word) location.href = href;
  });
  const hold = document.getElementById('year')?.parentElement;
  if (hold) {
    let t = 0;
    const stop = () => clearTimeout(t);
    hold.addEventListener('pointerdown', () => { t = setTimeout(() => { location.href = href; }, 2000); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => hold.addEventListener(ev, stop));
  }
}
