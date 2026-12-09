import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// absolute URLs for the canonical and Open Graph tags, as in vite.config.js
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
process.env.VITE_SITE_URL ||= host ? `https://${host}` : 'http://localhost:4173';

// The 3D world (world.html) and the admin panel (admin.html) build in their own pass after the main site, into the same dist/, so the main site's
// chunks and inlined CSS stay exactly as they are.
// the world's own copy (hero, about, monument…) from content/site.json, as the main site does
function prerender() {
  return {
    name: 'prerender-world',
    async transformIndexHtml(html, ctx) {
      if (!ctx.filename.endsWith('world.html')) return html;
      const { renderPage } = await import(`${pathToFileURL(resolve('build/pages.js')).href}?t=${Date.now()}`);
      return renderPage(html, 'world');
    },
  };
}

export default defineConfig({
  base: './',
  define: { __SITE_BASE__: JSON.stringify(createHash('sha1').update(readFileSync(resolve('content/site.json'), 'utf8')).digest('hex').slice(0, 12)) },
  plugins: [prerender()],
  publicDir: false,
  build: {
    emptyOutDir: false,
    chunkSizeWarningLimit: 950,
    rollupOptions: { input: { world: resolve('world.html'), admin: resolve('admin.html') } },
  },
});
