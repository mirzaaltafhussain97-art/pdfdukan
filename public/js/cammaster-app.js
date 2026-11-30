/* CamMaster app (installable web app).
   Adds the app manifest and icons to every page, registers the service worker
   (offline + instant open), and offers "Install CamMaster" where it helps:
   Chrome / Edge / Android get a one-tap install button; iPhone / iPad
   Safari get a short "Share → Add to Home Screen" hint.
   The installed app is this same website, so every site update reaches it
   on its next open with internet. */
(function () {
  'use strict';
  var d = document, html = d.documentElement, ls = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  // ── head tags ───────────────────────────────────────────────────
  function tag(sel, make) { var el = d.head.querySelector(sel); if (!el) { el = make(); d.head.appendChild(el); } return el; }
  function link(rel, href, extra) { var l = tag('link[rel="' + rel + '"]', function () { var x = d.createElement('link'); x.rel = rel; return x; }); l.href = href; if (extra) for (var k in extra) l.setAttribute(k, extra[k]); return l; }
  function meta(name, content) { tag('meta[name="' + name + '"]', function () { var m = d.createElement('meta'); m.name = name; return m; }).content = content; }
  link('manifest', '/manifest.webmanifest');
  link('apple-touch-icon', '/icons/cammaster-apple-180.png', { sizes: '180x180' });
  meta('apple-mobile-web-app-capable', 'yes');
  meta('mobile-web-app-capable', 'yes');
  meta('apple-mobile-web-app-title', 'CamMaster');
  meta('apple-mobile-web-app-status-bar-style', 'black-translucent');
  if (!d.head.querySelector('meta[name="theme-color"]')) meta('theme-color', '#ff6333');

  // ── running as the installed app? ───────────────────────────────
  var inApp = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if (/[?&]source=app\b/.test(location.search)) { try { sessionStorage.setItem('cm_app', '1'); } catch (e) {} }
  try { if (sessionStorage.getItem('cm_app') === '1') inApp = true; } catch (e) {}
  if (inApp) html.classList.add('cm-app');

  // ── service worker ──────────────────────────────────────────────
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    var reg = function () { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {}); };
    if (d.readyState === 'complete') setTimeout(reg, 1500); else addEventListener('load', function () { setTimeout(reg, 1500); });
  }

  // ── install offer ───────────────────────────────────────────────
  var path = location.pathname, OFFER = /^\/($|index\.html|scanner\.html|photo-scanner\.html|tools\.html)/.test(path);
  // "Not now" hides the offer for this visit only; the menu's install card
  // stays available. An installed app is remembered for good.
  var DISMISS = 'cm_install_dismissed', snoozed = +(ls.get(DISMISS) || 0) > Date.now(), installed = snoozed && +(ls.get(DISMISS) || 0) > Date.now() + 365 * 864e5;
  try { if (sessionStorage.getItem('cm_install_later') === '1') snoozed = true; } catch (e) {}
  var ua = navigator.userAgent || '', iOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var safari = iOS && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  var deferred = null, chip = null;

  function style() {
    if (d.getElementById('cmAppStyle')) return;
    var s = d.createElement('style'); s.id = 'cmAppStyle';
    s.textContent =
      '.cm-install{position:fixed;right:16px;bottom:20px;z-index:900;display:flex;align-items:center;gap:10px;padding:8px 8px 8px 10px;border-radius:14px;' +
      'background:var(--card,#1a1a1a);color:var(--text,#f0f0f0);border:1px solid var(--border,#333);box-shadow:0 10px 30px rgba(0,0,0,.35);font:500 13px/1.3 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:calc(100vw - 32px)}' +
      '.cm-install img{width:36px;height:36px;border-radius:9px;flex:none}' +
      '.cm-install b{display:block;font-size:13.5px}.cm-install small{color:var(--text-3,#a0a0a0);font-size:12px}' +
      '.cm-install .cm-go{min-height:36px;padding:0 14px;border:0;border-radius:9px;background:var(--primary-fill,#cc4418);color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer;white-space:nowrap}' +
      '.cm-install .cm-x{width:32px;height:32px;min-height:0;border:0;background:none;color:var(--text-3,#a0a0a0);font-size:18px;cursor:pointer;border-radius:8px}' +
      '.cm-install .cm-x:hover{background:var(--card-2,#222)}' +
      '@media(max-width:900px){.cm-install{left:12px;right:12px;bottom:calc(92px + env(safe-area-inset-bottom,0px))}}' +
      '.cm-app .cm-install,.scan-editor-open .cm-install{display:none!important}' +
      '.cm-app-get{display:none;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--border,#333);border-radius:16px;background:var(--card,#1a1a1a);color:var(--text,#f0f0f0)}' +
      '.cm-app-get[hidden]{display:none!important}.cm-app-get img{width:40px;height:40px;border-radius:10px;flex:none}.cm-app-get div{flex:1;min-width:0}' +
      '.cm-app-get b{display:block;font-size:14.5px}.cm-app-get small{display:block;font-size:12.5px;color:var(--text-3,#a0a0a0);line-height:1.35}' +
      '.cm-app-get button{min-height:40px;padding:0 16px;border:0;border-radius:10px;background:var(--primary-fill,#cc4418);color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer;white-space:nowrap}' +
      '@media(max-width:1000px){.cm-app-get{display:flex}}' +
      '.cm-menu-install{display:block;width:100%;text-align:left;border:0;background:none;font-family:inherit;cursor:pointer;color:inherit}.cm-menu-install[hidden]{display:none}' +
      // inside the installed app the page header is not needed for the scanner screens
      '.cm-app body{overscroll-behavior-y:contain}';
    d.head.appendChild(s);
  }
  function close(snooze) { if (chip) { chip.remove(); chip = null; } if (snooze) { snoozed = true; try { sessionStorage.setItem('cm_install_later', '1'); } catch (e) {} } }
  function show(kind) {
    if (chip || inApp || snoozed || !OFFER) return;
    // never on top of the cookie notice: wait until it is answered
    var cookie = d.getElementById('cmCookieBanner');
    if (cookie) { var mo = new MutationObserver(function () { if (!d.body.contains(cookie)) { mo.disconnect(); setTimeout(function () { show(kind); }, 800); } }); mo.observe(d.body, { childList: true, subtree: true }); return; }
    style();
    chip = d.createElement('div'); chip.className = 'cm-install'; chip.setAttribute('role', 'dialog'); chip.setAttribute('aria-label', 'Install the CamMaster app');
    chip.innerHTML = '<img src="/icons/cammaster-192.png" alt="" width="36" height="36">' +
      '<div><b>Get the CamMaster app</b><small>' + (kind === 'ios' ? 'Tap <span aria-label="Share">Share ⎋</span> then “Add to Home Screen”' : 'Scan &amp; all PDF tools, works offline') + '</small></div>' +
      (kind === 'ios' ? '' : '<button type="button" class="cm-go">Install</button>') +
      '<button type="button" class="cm-x" aria-label="Not now">×</button>';
    chip.querySelector('.cm-x').onclick = function () { close(true); };
    var go = chip.querySelector('.cm-go');
    if (go) go.onclick = function () {
      if (!deferred) return;
      deferred.prompt();
      deferred.userChoice.then(function (c) { if (window.gtag) gtag('event', 'app_install_prompt', { outcome: c && c.outcome }); close(c && c.outcome !== 'accepted'); });
      deferred = null;
    };
    d.body.appendChild(chip);
  }
  addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; setTimeout(function () { show('prompt'); }, 2500); });
  addEventListener('appinstalled', function () { close(false); installed = true; ls.set(DISMISS, String(Date.now() + 3650 * 864e5)); syncEntries(); if (window.gtag) gtag('event', 'app_installed'); });
  // Chrome (Android) can tell whether the app is on this phone; an install
  // remembered here but since removed must not hide the offer for years.
  if (navigator.getInstalledRelatedApps && !inApp) {
    navigator.getInstalledRelatedApps().then(function (apps) {
      var has = !!(apps && apps.length);
      if (!has && installed) { installed = false; snoozed = false; ls.set(DISMISS, '0'); }
      if (has) installed = true;
      syncEntries();
    }).catch(function () {});
  }
  if (safari && !inApp) setTimeout(function () { show('ios'); }, 4000);


  // ── animated CamMaster logo for every "Processing…" moment ──────
  // The site's loaders (#brandLoader, the scanner's busy badge, the tools'
  // processing overlay) show the CamMaster logo scanning instead of a ring.
  var LOGO = '<svg class="cm-anim" viewBox="0 0 100 100" aria-hidden="true" focusable="false">' +
    '<defs><linearGradient id="cmG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6333"/><stop offset="1" stop-color="#ff9055"/></linearGradient>' +
    '<linearGradient id="cmS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".7" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient>' +
    '<clipPath id="cmC"><rect x="16" y="16" width="68" height="68" rx="4"/></clipPath></defs>' +
    '<rect width="100" height="100" rx="23" fill="url(#cmG)"/>' +
    '<g class="cm-br" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".9">' +
    '<path d="M15 31V15h16"/><path d="M69 15h16v16"/><path d="M85 69v16H69"/><path d="M31 85H15V69"/></g>' +
    '<g class="cm-doc"><rect x="32" y="24" width="32" height="42" rx="5" fill="#fff" fill-opacity=".96"/><path d="M54 24l10 10H54z" fill="#ffb08f"/>' +
    '<rect class="cm-l1" x="38" y="40" width="16" height="3.6" rx="1.8" fill="#ff7a4a"/><rect class="cm-l2" x="38" y="47" width="20" height="3.6" rx="1.8" fill="#ff7a4a"/>' +
    '<rect class="cm-l3" x="38" y="54" width="12" height="3.6" rx="1.8" fill="#ff7a4a"/></g>' +
    '<g clip-path="url(#cmC)"><rect class="cm-scan" x="16" y="0" width="68" height="16" fill="url(#cmS)"/></g>' +
    '<g class="cm-tg"><circle cx="69" cy="69" r="15" fill="#ff5a26"/><circle cx="69" cy="69" r="8" fill="none" stroke="#fff" stroke-width="3.2"/><circle cx="69" cy="69" r="3" fill="#fff"/>' +
    '<path d="M69 51v6M69 81v6M51 69h6M81 69h6" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></g></svg>';
  // each copy gets its own gradient ids (a hidden copy must not break a visible one)
  var nLogo = 0;
  function logo() { var k = 'cm' + (++nLogo); return LOGO.replace(/cm([GSC])\b/g, k + '$1'); }
  function loaderStyle() {
    if (d.getElementById('cmLoaderStyle')) return;
    var s = d.createElement('style'); s.id = 'cmLoaderStyle';
    s.textContent =
      '.cm-anim{display:block;width:100%;height:100%;filter:drop-shadow(0 6px 18px rgba(255,99,51,.35))}' +
      '.cm-anim .cm-scan{animation:cmScan 1.6s cubic-bezier(.45,.05,.55,.95) infinite}' +
      '@keyframes cmScan{0%{transform:translateY(4px);opacity:0}12%{opacity:1}50%{transform:translateY(70px);opacity:1}62%{opacity:0}100%{transform:translateY(70px);opacity:0}}' +
      '.cm-anim .cm-br{transform-origin:50px 50px;animation:cmBr 1.6s ease-in-out infinite}' +
      '@keyframes cmBr{0%,100%{transform:scale(1)}50%{transform:scale(.94)}}' +
      '.cm-anim .cm-tg{transform-origin:69px 69px;animation:cmTg 3.2s linear infinite}' +
      '@keyframes cmTg{to{transform:rotate(360deg)}}' +
      '.cm-anim .cm-l1,.cm-anim .cm-l2,.cm-anim .cm-l3{transform-box:fill-box;transform-origin:left center;animation:cmLn 1.6s ease-out infinite}' +
      '.cm-anim .cm-l2{animation-delay:.15s}.cm-anim .cm-l3{animation-delay:.3s}' +
      '@keyframes cmLn{0%,20%{transform:scaleX(.15);opacity:.4}55%,100%{transform:scaleX(1);opacity:1}}' +
      '.brand-loader-ring.cm-logo-ring{width:96px;height:96px}' +
      '.brand-loader-ring.cm-logo-ring::before,.brand-loader-ring.cm-logo-ring::after{display:none}' +
      '.brand-loader-ring.cm-logo-ring .brand-loader-glow{inset:-14px}' +
      '.brand-loader-ring.cm-logo-ring .brand-loader-icon{inset:6px}' +
      '.cm-mini{display:inline-block;width:28px;height:28px;vertical-align:middle}' +
      '.scan-stage-spinner.cm-has-logo,.spinner.cm-has-logo{display:block;border:0!important;border-radius:0!important;background:none!important;animation:none!important;width:72px!important;height:72px!important}' +
      '.scan-stage-spinner.cm-has-logo{width:84px!important;height:84px!important}' +
      '.processing-overlay .spinner.cm-has-logo{width:88px!important;height:88px!important}' +
      '.scan-stage-busy #scanBusyText{font-weight:600;font-size:14px;color:var(--text,#222);letter-spacing:.2px}' +
      '@media(max-width:600px){.scan-stage-spinner.cm-has-logo{width:68px!important;height:68px!important}}' +
      '@media (prefers-reduced-motion:reduce){.cm-anim *{animation:none!important}}';
    d.head.appendChild(s);
  }
  function upgrade(root) {
    var rings = (root.querySelectorAll ? root : d).querySelectorAll('.brand-loader-ring:not(.cm-logo-ring),.scan-stage-spinner:not(.cm-has-logo),.spinner:not(.cm-has-logo)');
    if (!rings.length) return;
    loaderStyle();
    [].forEach.call(rings, function (el) {
      if (el.classList.contains('brand-loader-ring')) {
        el.classList.add('cm-logo-ring');
        var icon = el.querySelector('.brand-loader-icon'); if (icon) icon.innerHTML = logo();
      } else { el.classList.add('cm-has-logo'); el.innerHTML = logo(); }
    });
  }
  function startLoaders() {
    upgrade(d);
    // loaders added later (tool pages build theirs on first use): one cheap
    // check per frame, only when elements were added
    var queued = false;
    new MutationObserver(function (list) {
      if (queued) return;
      for (var i = 0; i < list.length; i++) for (var j = 0; j < list[i].addedNodes.length; j++) if (list[i].addedNodes[j].nodeType === 1) {
        queued = true; (window.requestAnimationFrame || setTimeout)(function () { queued = false; upgrade(d); }); return;
      }
    }).observe(d.body, { childList: true, subtree: true });
  }
  if (d.body) startLoaders(); else d.addEventListener('DOMContentLoaded', startLoaders);
  window.CamMasterLogo = logo;

  // Let any page offer the install from its own button or menu link.
  /* Install from a button or menu item, whatever the browser allows right
     now: its own install dialog when it offers one; otherwise the steps for
     this browser (it keeps quiet for a while after a "not now", and on an
     iPhone only Share > Add to Home Screen installs). */
  function say(msg) { if (typeof window.toast === 'function') window.toast(msg, 'info', 9000); else { var t = d.createElement('div'); t.className = 'cm-install'; t.setAttribute('role', 'status'); t.textContent = msg; style(); d.body.appendChild(t); setTimeout(function () { t.remove(); }, 9000); } }
  function installNow() {
    if (deferred) { var e = deferred; deferred = null; close(false); e.prompt();
      e.userChoice.then(function (c) { if (window.gtag) gtag('event', 'app_install_prompt', { outcome: c && c.outcome }); syncEntries(); }); return true; }
    if (installed) { say('CamMaster is already installed on this device. Open it from your home screen or app list.'); return false; }
    if (iOS) { say(safari ? 'Tap Share (the square with the arrow) at the bottom, then “Add to Home Screen”.' : 'On iPhone, open pdfdukan.com in Safari, tap Share, then “Add to Home Screen”.'); return false; }
    var mobile = /Android|Mobi/i.test(ua);
    if (!mobile && /Firefox\//.test(ua)) { say('Firefox on a computer cannot install web apps. Open pdfdukan.com in Chrome or Edge to install CamMaster.'); return false; }
    say(mobile ? 'Tap the browser menu ⋮ (top right), then “Install app” or “Add to Home screen”.' : 'Click the install icon at the right end of the address bar, or open the browser menu ⋮ and choose “Install CamMaster”.');
    return false;
  }
  window.CamMasterApp = {
    canInstall: function () { return !!deferred; },
    install: installNow,
    get installed() { return installed; },
    inApp: inApp
  };

  // Install card in the CamMaster menu (home page, scanner) and the phone
  // search field: shown/wired on any page that has them.
  function bindMenu() {
    var search = d.getElementById('cmSearch');
    if (search && !search._cm) { search._cm = 1; search.addEventListener('click', function () {
      if (typeof window.toggleMobileNav !== 'function') return;
      window.toggleMobileNav(); setTimeout(function () { var i = d.querySelector('#mobileNavDrawer .mnd-search input'); if (i) i.focus(); }, 80); }); }
    var btn = d.getElementById('cmSideInstall'); if (btn) btn.onclick = installNow;
    if (inApp) return;
    // phones: an install card on the start screens and an item in the menu
    var main = d.querySelector('.cm-main .scanner-upload');
    if (main && !d.getElementById('cmAppGet')) { style();
      var card = d.createElement('div'); card.className = 'cm-app-get'; card.id = 'cmAppGet';
      card.innerHTML = '<img src="/icons/cammaster-192.png" alt="" width="40" height="40"><div><b>CamMaster app</b><small id="cmAppGetText">Scan and all PDF tools in one app, works offline</small></div><button type="button" id="cmAppGetBtn">Install</button>';
      main.parentNode.insertBefore(card, main.nextSibling); d.getElementById('cmAppGetBtn').onclick = installNow; }
    var drawer = d.getElementById('mobileNavDrawer');
    if (drawer && !d.getElementById('cmMenuInstall')) { style();
      var item = d.createElement('button'); item.type = 'button'; item.className = 'mnd-link cm-menu-install'; item.id = 'cmMenuInstall'; item.textContent = '📲 Install the CamMaster app';
      item.onclick = function () { if (typeof window.toggleMobileNav === 'function' && drawer.classList.contains('open')) window.toggleMobileNav(); installNow(); };
      var first = drawer.querySelector('.mnd-link'); if (first && first.nextSibling) drawer.insertBefore(item, first.nextSibling); else drawer.appendChild(item); }
    syncEntries();
    addEventListener('beforeinstallprompt', function () { setTimeout(syncEntries, 0); });
  }
  function syncEntries() {
    var side = d.getElementById('cmSideApp'); if (side) side.hidden = inApp || installed;
    var item = d.getElementById('cmMenuInstall'); if (item) item.hidden = inApp || installed;
    var card = d.getElementById('cmAppGet'); if (card) { card.hidden = inApp; var t = d.getElementById('cmAppGetText'), b = d.getElementById('cmAppGetBtn');
      if (installed) { if (t) t.textContent = 'Installed on this device — open it from your home screen'; if (b) b.hidden = true; }
      else { if (t) t.textContent = 'Scan and all PDF tools in one app, works offline'; if (b) b.hidden = false; } }
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', bindMenu); else bindMenu();
})();
