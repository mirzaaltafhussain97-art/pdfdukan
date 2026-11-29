/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  // ── Architecture ─────────────────────────────────────────────────────────
  // This is a mostly-static site (homepage, scanner, all tool pages live in
  // /public as plain HTML/CSS/JS). Next.js owns only the /app routes:
  //   /forgot-password   (auth UI)
  //   /api/auth/*        (serverless auth routes)
  // Everything in /public is served by Next at its own path automatically:
  //   /scanner.html, /tools/merge-pdf.html, /css/style.css, /js/app.js, ...
  //
  // Local dev: a single `npm run dev` now serves the WHOLE site on :3000.

  // Serve the internal static homepage at the site root "/" (the app router has no
  // root page, so without this "/" would 404 — that was the deploy bug).
  async rewrites() {
    return [
      { source: '/', destination: '/site-root-internal.html' },
    ];
  },

  // Canonical host: every canonical/og:url/sitemap entry uses the bare apex
  // domain, so www must 301 to non-www or Google treats them as two sites.
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'www.pdfdukan.com' }],
        destination: 'https://pdfdukan.com/:path*',
        permanent: true,
      },
      // Consolidate the duplicate public-file homepage on the canonical root.
      {
        source: '/index.html',
        destination: '/',
        permanent: true,
      },
      {
        source: '/home.html',
        destination: '/',
        permanent: true,
      },
      {
        source: '/site-root-internal.html',
        destination: '/',
        permanent: true,
      },
      // Preserve useful legacy URLs found in Google crawl reports.
      {
        source: '/about',
        destination: '/about.html',
        permanent: true,
      },
      {
        source: '/image-resize',
        destination: '/tools/image-compress-resize.html',
        permanent: true,
      },
      { source: '/ocr', destination: '/tools/ocr-image-to-text.html', permanent: true },
      { source: '/tools/ocr.html', destination: '/tools/ocr-image-to-text.html', permanent: true },
      { source: '/merge-pdf', destination: '/tools/merge-pdf.html', permanent: true },
      { source: '/split-pdf', destination: '/tools/extract-pdf-pages.html', permanent: true },
      { source: '/compress-pdf', destination: '/tools/compress-pdf-reduce-file-size.html', permanent: true },
      { source: '/image-to-pdf', destination: '/tools/image-to-pdf-converter.html', permanent: true },
      { source: '/pdf-to-jpg', destination: '/tools/pdf-to-image-converter.html', permanent: true },
      { source: '/pdf-to-word', destination: '/tools/pdf-to-word-converter.html', permanent: true },
      { source: '/tools/pdf-to-word.html', destination: '/tools/pdf-to-word-converter.html', permanent: true },
      { source: '/word-to-pdf', destination: '/tools/word-to-pdf-converter.html', permanent: true },
      { source: '/tools/word-to-pdf.html', destination: '/tools/word-to-pdf-converter.html', permanent: true },
      { source: '/pdf-to-excel', destination: '/tools.html', permanent: true },
      { source: '/tools/pdf-to-excel.html', destination: '/tools.html', permanent: true },
      { source: '/pdf-to-ppt', destination: '/tools.html', permanent: true },
      { source: '/tools/pdf-to-ppt.html', destination: '/tools.html', permanent: true },
      { source: '/rotate-pdf', destination: '/tools/organize-pdf-pages-online.html', permanent: true },
      { source: '/reorder-pdf', destination: '/tools/organize-pdf-pages-online.html', permanent: true },
      { source: '/unlock-pdf', destination: '/tools/unlock-pdf-without-password.html', permanent: true },
      { source: '/smart-scan', destination: '/scanner.html', permanent: true },
      { source: '/tools/img-to-pdf.html', destination: '/tools/image-to-pdf-converter.html', permanent: true },
      { source: '/tools/split-pdf.html', destination: '/tools/extract-pdf-pages.html', permanent: true },
      { source: '/tools/compress.html', destination: '/tools/image-compress-resize.html', permanent: true },
      { source: '/tools/crop-pdf.html', destination: '/tools/crop-pdf-online.html', permanent: true },
      { source: '/crop-pdf', destination: '/tools/crop-pdf-online.html', permanent: true },
      { source: '/tools/pdf-to-img.html', destination: '/tools/pdf-to-image-converter.html', permanent: true },
      { source: '/tools/compress-pdf.html', destination: '/tools/compress-pdf-reduce-file-size.html', permanent: true },
      { source: '/tools/pdf-organizer.html', destination: '/tools/organize-pdf-pages-online.html', permanent: true },
      { source: '/tools/watermark.html', destination: '/tools/add-watermark-to-pdf-online.html', permanent: true },
      { source: '/watermark-pdf', destination: '/tools/add-watermark-to-pdf-online.html', permanent: true },
      { source: '/tools/unlock-pdf.html', destination: '/tools/unlock-pdf-without-password.html', permanent: true },
      { source: '/pdf-to-image', destination: '/tools/pdf-to-image-converter.html', permanent: true },
      { source: '/image-compressor', destination: '/tools/image-compress-resize.html', permanent: true },
      { source: '/searchable-pdf', destination: '/tools/searchable-pdf-converter-online.html', permanent: true },
      { source: '/html-to-pdf', destination: '/tools/html-to-pdf-converter-online.html', permanent: true },
      { source: '/islamic-inheritance', destination: '/tools.html', permanent: true },
      { source: '/tools/inheritance-calc-advanced.html', destination: '/tools.html', permanent: true },
      { source: '/blog/islamic-inheritance-calculator-guide.html', destination: '/blog/index.html', permanent: true },
      // Keyword-URL renames and retired tool URLs (were only in public/.htaccess, which Next.js ignores).
      { source: '/tools/fill-sign.html', destination: '/tools/pdf-editor.html', permanent: true },
      { source: '/fill-sign', destination: '/tools/pdf-editor.html', permanent: true },
      { source: '/sign-pdf', destination: '/tools/pdf-editor.html', permanent: true },
      { source: '/delete-pages', destination: '/tools/delete-pages-from-pdf.html', permanent: true },
      { source: '/remove-pdf-pages', destination: '/tools/delete-pages-from-pdf.html', permanent: true },
      { source: '/tools/pdf-metadata.html', destination: '/tools/pdf-metadata-editor.html', permanent: true },
      { source: '/pdf-metadata', destination: '/tools/pdf-metadata-editor.html', permanent: true },
      { source: '/tools/searchable-pdf.html', destination: '/tools/searchable-pdf-converter-online.html', permanent: true },
      { source: '/tools/html-to-pdf.html', destination: '/tools/html-to-pdf-converter-online.html', permanent: true },
      { source: '/tools/page-numbers.html', destination: '/tools/add-page-numbers-to-pdf-online.html', permanent: true },
      { source: '/page-numbers', destination: '/tools/add-page-numbers-to-pdf-online.html', permanent: true },
      { source: '/blog/jpg-to-pdf-guide.html', destination: '/blog/jpg-to-pdf-without-losing-quality.html', permanent: true },
      { source: '/blog/pdf-to-word-guide.html', destination: '/blog/pdf-to-word-without-losing-formatting.html', permanent: true },
      { source: '/blog/compress-images-guide.html', destination: '/blog/compress-images-without-losing-quality.html', permanent: true },
      { source: '/blog/pdf-to-jpg-guide.html', destination: '/blog/pdf-to-jpg-high-quality.html', permanent: true },
      { source: '/blog/pdf-workflows.html', destination: '/blog/merge-split-organize-pdf-right-order.html', permanent: true },
      { source: '/blog/scan-cnic-documents-pdf-pakistan.html', destination: '/blog/scan-cnic-documents-pdf-safely.html', permanent: true },
      // Friendly extensionless hub URLs shared by users and search engines.
      {
        source: '/tools',
        destination: '/tools.html',
        permanent: true,
      },
      {
        source: '/blog',
        destination: '/blog/index.html',
        permanent: true,
      },
      // Duplicate blog pages — canonical is the -guide version
      {
        source: '/blog/going-paperless.html',
        destination: '/blog/going-paperless-guide.html',
        permanent: true,
      },
      {
        source: '/blog/document-digitization-best-practices.html',
        destination: '/blog/document-digitization-guide.html',
        permanent: true,
      },
      {
        source: '/blog/image-compression-guide.html',
        destination: '/blog/compress-images-without-losing-quality.html',
        permanent: true,
      },
      {
        source: '/blog/maximizing-pdf-workflows.html',
        destination: '/blog/merge-split-organize-pdf-right-order.html',
        permanent: true,
      },
      {
        source: '/blog/document-scanning-tips.html',
        destination: '/blog/scan-documents-phone.html',
        permanent: true,
      },
      // Closely overlapping page-management tools now live in one organizer.
      ...['rotate-pdf', 'reorder-pdf', 'delete-pages'].map(t => ({
        source: `/tools/${t}.html`,
        destination: '/tools/organize-pdf-pages-online.html',
        permanent: true,
      })),
      // Keep the more complete faraid implementation as the single calculator.
      {
        source: '/tools/inheritance-calc.html',
        destination: '/tools.html',
        permanent: true,
      },
      // Retired AI tools (API-dependent, removed 2026-06-16) -> tools hub.
      // Deleted files no longer exist on disk, so these paths reach Next.js
      // and these redirects fire (the static layer is bypassed once gone).
      ...[
        'ai-detector', 'ai-humanizer', 'ai-pdf-chat', 'ai-pdf-summarizer',
        'ai-summarize', 'assignment-writer', 'cover-letter-generator',
        'essay-writer', 'mcq-generator', 'notes-generator',
        'research-summarizer', 'resume-analyzer',
        // Off-topic tools and converters retired after the indexing audit.
        'age-calc', 'bmi-calc', 'discount-calc', 'qr-generator',
        'barcode-generator', 'excel-to-pdf', 'ppt-to-pdf',
      ].map(t => ({
        source: `/tools/${t}.html`,
        destination: '/tools.html',
        permanent: true,
      })),
    ];
  },

  // Security + caching headers.
  async headers() {
    // CSP shipped in Report-Only mode first: it does NOT block anything, it only
    // reports violations. The site has pervasive inline scripts/handlers, WASM
    // (OpenCV/Tesseract), blob workers, Google Drive + GA + (future) AdSense, so a
    // strict enforced CSP would risk breaking tools on a site that deploys straight
    // to live. Verify the browser console shows no real violations, then rename the
    // key to 'Content-Security-Policy' to enforce.
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://www.google-analytics.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.googleadservices.com https://adservice.google.com https://*.google.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://cdn.zetaoffice.net https://apis.google.com https://accounts.google.com blob:",
      "worker-src 'self' blob:",
      "child-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
      "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com data:",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: data:",
      "connect-src 'self' https://www.google-analytics.com https://*.google-analytics.com https://*.googleapis.com https://*.google.com https://pagead2.googlesyndication.com https://cdn.jsdelivr.net https://cdn.zetaoffice.net blob: data:",
      "frame-src 'self' https://accounts.google.com https://*.google.com https://googleads.g.doubleclick.net https://*.googlesyndication.com https://www.youtube-nocookie.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');

    const securityHeaders = [
      { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), interest-cohort=()' },
      { key: 'X-DNS-Prefetch-Control', value: 'on' },
      { key: 'Content-Security-Policy-Report-Only', value: csp },
    ];

    return [
      {
        // Apply security headers site-wide.
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        // API routes must never be cached by the browser.
        source: '/api/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate' },
          { key: 'Pragma', value: 'no-cache' },
        ],
      },
      // Versioned static assets — immutable 1-year cache.
      // All /js/*.js and /css/*.css files include ?v=... query strings,
      // so changing the version instantly busts the cache.
      {
        source: '/js/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/css/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        // Homepage points agents at its Markdown version and llms.txt (RFC 8288).
        source: '/',
        headers: [
          { key: 'Link', value: '</index.md>; rel="alternate"; type="text/markdown", </llms.txt>; rel="describedby"; type="text/plain"' },
          { key: 'Vary', value: 'Accept' },
        ],
      },
      {
        source: '/index.md',
        headers: [{ key: 'Content-Type', value: 'text/markdown; charset=utf-8' }],
      },
      {
        // Scanner corner-detection models: large files that rarely change.
        source: '/models/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=2592000, stale-while-revalidate=604800' }],
      },
      {
        source: '/images/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/:file(favicon.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/:file(apple-touch-icon.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      // CamMaster app: the service worker must always be re-checked so updates reach installed apps.
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [
          { key: 'Content-Type', value: 'application/manifest+json; charset=utf-8' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        source: '/icons/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }],
      },
      {
        source: '/_next/static/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      // HTML pages — short cache so content updates reach users within an hour.
      {
        source: '/:path(.*\\.html)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=3600, must-revalidate' }],
      },
    ];
  },
};

module.exports = nextConfig;
