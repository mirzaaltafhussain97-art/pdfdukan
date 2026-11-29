/* CamMaster / PDFdukan service worker.
   - Pages (HTML): network first, so every site update shows up on the next
     open; the saved copy is used only when there is no internet.
   - Versioned files (?v=...), images, fonts, models and the PDF/AI libraries:
     cache first (a new version has a new URL, so it is fetched fresh).
   - Never cached: /api/*, sign-in, analytics, anything that is not a GET.
   Bump VERSION only when this file's own logic changes. */
const VERSION = 'cm-20261129a';
const PAGES = VERSION + '-pages', FILES = VERSION + '-files';
const START = ['/scanner.html', '/tools.html', '/'];
const EXTRA = ['/js/vendor/jspdf.umd.min.js', '/icons/cammaster-192.png', '/manifest.webmanifest'];
const CDN = /^https:\/\/(cdn\.jsdelivr\.net\/npm\/onnxruntime-web@|cdnjs\.cloudflare\.com\/ajax\/libs\/|unpkg\.com\/)/;
const OFFLINE = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline – CamMaster</title>' +
  '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0f0f0f;color:#f0f0f0;font:15px/1.5 system-ui,sans-serif;text-align:center;padding:24px">' +
  '<div><img src="/icons/cammaster-192.png" width="72" height="72" alt="" style="border-radius:18px"><h1 style="font-size:20px;margin:16px 0 6px">You are offline</h1>' +
  '<p style="color:#a0a0a0;margin:0 0 18px">This page has not been saved on this device yet. Open it once with internet and it will work offline next time.</p>' +
  '<a href="/scanner.html" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#cc4418;color:#fff;text-decoration:none;font-weight:700">Open the scanner</a> ' +
  '<a href="/tools.html" style="display:inline-block;padding:10px 18px;border-radius:10px;color:#ff8a5c;text-decoration:none;font-weight:700">All tools</a></div></body></html>';
const NEVER = /\/api\/|\/forgot-password|googletagmanager|google-analytics|gstatic|googleapis|firebase|googlesyndication|doubleclick|apis\.google\.com|dropbox/;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const pages = await caches.open(PAGES), files = await caches.open(FILES);
    for (const url of START) {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) continue;
        await pages.put(url, res.clone());
        // the scanner's own scripts and styles, so it opens offline after install
        if (url === '/scanner.html') {
          const html = await res.text(), want = new Set(EXTRA);
          for (const m of html.matchAll(/(?:src|href)="(\/?(?:js|css)\/[^"]+)"/g)) want.add(m[1].startsWith('/') ? m[1] : '/' + m[1]);
          await Promise.all([...want].map(u => fetch(u).then(r => r.ok && files.put(u, r)).catch(() => {})));
        }
      } catch (_) {}
    }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (!k.startsWith(VERSION)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trim(name, max) {
  const c = await caches.open(name), keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || NEVER.test(req.url)) return;
  const url = new URL(req.url), same = url.origin === self.location.origin;
  if (!same && !CDN.test(req.url)) return;

  // Pages: always try the network first so updates are seen at once.
  if (req.mode === 'navigate' || (same && (req.headers.get('accept') || '').includes('text/html'))) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && same) { const c = await caches.open(PAGES); c.put(url.pathname, res.clone()); trim(PAGES, 80); }
        return res;
      } catch (_) {
        const c = await caches.open(PAGES);
        return (await c.match(url.pathname)) || (await c.match(req, { ignoreSearch: true })) || new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  // Files: from the phone if saved, else from the network (and save it).
  // Unversioned same-site files are refreshed in the background.
  event.respondWith((async () => {
    const c = await caches.open(FILES), hit = await c.match(req);
    const versioned = !same || url.search.includes('v=') || /^\/(images|icons|fonts)\//.test(url.pathname) || url.pathname.startsWith('/js/vendor/');
    const refresh = () => fetch(req).then(res => {
      if (res && (res.ok || res.type === 'opaque')) { c.put(req, res.clone()); trim(FILES, 300); }
      return res;
    });
    if (hit) { if (!versioned) event.waitUntil(refresh().catch(() => {})); return hit; }
    try { return await refresh(); } catch (e) { return hit || Response.error(); }
  })());
});
