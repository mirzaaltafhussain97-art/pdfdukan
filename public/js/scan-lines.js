/* Ruled lines: the printed lines of a notebook page, a register or a form.
   The page is cut into tiles; in each tile the angle that makes thin dark
   lines line up best is found, and the line crossings in that tile are
   read from the profile. Crossings are then chained from tile to tile, so a
   line may bend (a curled page) or tilt (a page shot at an angle).
   Handwriting does not survive this: its strokes are short and do not line
   up across a tile. Used by the dewarp (to straighten pages by their ruling)
   and by the Remove Handwriting filter (to keep the ruling).
   ScanLines.find(gray, w, h, opts) -> { rows: [line], cols: [line] }
   line = { pts: [[along, across], ...], thick, len }  (in the given w x h) */
(function (root) {
  'use strict';

  // darkness 0..1 relative to the local paper level
  function darkness(g, w, h, chroma) {
    const r = Math.max(4, Math.round(Math.min(w, h) * 0.02)), n = w * h;
    const max1 = (src, horiz) => { const o = new Float32Array(n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = -1;
        if (horiz) { for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) { const v = src[y * w + k]; if (v > m) m = v; } }
        else { for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) { const v = src[k * w + x]; if (v > m) m = v; } }
        o[y * w + x] = m; } return o; };
    const min1 = (src, horiz) => { const o = new Float32Array(n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 1e9;
        if (horiz) { for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) { const v = src[y * w + k]; if (v < m) m = v; } }
        else { for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) { const v = src[k * w + x]; if (v < m) m = v; } }
        o[y * w + x] = m; } return o; };
    const box = src => { const o = new Float32Array(n), t = new Float32Array(n);
      for (let y = 0; y < h; y++) { let s = 0, c = 0; const row = y * w;
        for (let x = -r; x < w; x++) { if (x + r < w) { s += src[row + x + r]; c++; } if (x - r - 1 >= 0) { s -= src[row + x - r - 1]; c--; } if (x >= 0) t[row + x] = s / c; } }
      for (let x = 0; x < w; x++) { let s = 0, c = 0;
        for (let y = -r; y < h; y++) { if (y + r < h) { s += t[(y + r) * w + x]; c++; } if (y - r - 1 >= 0) { s -= t[(y - r - 1) * w + x]; c--; } if (y >= 0) o[y * w + x] = s / c; } }
      return o; };
    const bg = box(min1(min1(max1(max1(g, true), false), true), false));
    const dk = new Float32Array(n);
    for (let p = 0; p < n; p++) { const b = Math.max(1, bg[p]); dk[p] = Math.max(0, Math.min(1, (b - g[p]) / b)); }
    if (chroma) {   // light blue or red ruling shows more in colour than in darkness
      const cbg = box(max1(max1(min1(min1(chroma, true), false), true), false));
      for (let p = 0; p < n; p++) { const v = (chroma[p] - cbg[p] - 0.04) * 1.2; if (v > dk[p]) dk[p] = Math.min(1, v); }
    }
    return dk;
  }

  // Segments per tile: [across centre, angle (tan), strength, thickness, along centre]
  function tileSegments(D, w, h, K, M) {
    const bw = w / K, bh = h / M, segs = [];
    const T = []; for (let a = -14; a <= 14; a += 1) T.push(Math.tan(a * Math.PI / 180));
    for (let k = 0; k < K; k++) {
      const x0 = Math.floor(k * bw), x1 = Math.floor((k + 1) * bw), xc = (x0 + x1 - 1) / 2, nx = x1 - x0, out = [];
      for (let m = 0; m < M; m++) {
        const ylo = Math.floor(m * bh), yhi = Math.floor((m + 1) * bh), pad = Math.floor(bw * 0.3) + 3;
        const ya = Math.max(0, ylo - pad), yb = Math.min(h, yhi + pad), L = yb - ya;
        let best = null;
        for (const t of T) {
          const prof = new Float32Array(L);
          for (let x = x0; x < x1; x++) {
            const off = (x - xc) * t;
            for (let i = 0; i < L; i++) {
              const yy = ya + i + off; if (yy < 0 || yy > h - 1) continue;
              const y0 = Math.floor(yy), f = yy - y0, a = D[y0 * w + x], b = y0 + 1 < h ? D[(y0 + 1) * w + x] : a;
              prof[i] += a + (b - a) * f;
            }
          }
          let sc = 0; for (let i = 0; i < L; i++) prof[i] /= nx;
          for (let i = 3; i < L - 3; i++) { let s7 = 0; for (let j = -3; j <= 3; j++) s7 += prof[i + j]; const hp = prof[i] - s7 / 7; if (hp > 0) sc += hp * hp; }
          if (!best || sc > best.sc) best = { sc, t, prof };
        }
        const { t, prof } = best;
        // crossings: rows that are mostly ink along the tilted row and stand out
        let i = 0;
        while (i < L) {
          let s9 = 0, c9 = 0; for (let j = Math.max(0, i - 4); j <= Math.min(L - 1, i + 4); j++) { s9 += prof[j]; c9++; }
          if (prof[i] >= 0.40 && prof[i] - s9 / c9 >= 0.14) {
            let j = i, sw = 0, sy = 0, mx = 0;
            while (j < L && prof[j] >= 0.40) { sw += prof[j]; sy += prof[j] * j; if (prof[j] > mx) mx = prof[j]; j++; }
            const thick = j - i, yc = ya + sy / sw;
            if (thick <= 4 && yc >= ylo && yc < yhi) out.push([yc, t, mx, thick, xc]);
            i = j;
          } else i++;
        }
      }
      segs.push(out);
    }
    return segs;
  }

  function chain(segs, K, tol) {
    const used = segs.map(() => new Set()), lines = [];
    for (let k0 = 0; k0 < K; k0++) for (let i0 = 0; i0 < segs[k0].length; i0++) {
      if (used[k0].has(i0)) continue;
      used[k0].add(i0); const s0 = segs[k0][i0], pts = [[s0[4], s0[0], s0[3]]];
      let y = s0[0], t = s0[1], xLast = s0[4], miss = 0;
      for (let k = k0 + 1; k < K; k++) {
        if (!segs[k].length) { miss++; if (miss > 2) break; continue; }
        const dx = segs[k][0][4] - xLast; let best = -1, bd = 1e9;
        for (let j = 0; j < segs[k].length; j++) {
          if (used[k].has(j)) continue; const s = segs[k][j], yp = y + dx * (t + s[1]) / 2, d = Math.abs(s[0] - yp);
          if (d <= tol * (1 + miss) && d < bd) { bd = d; best = j; }
        }
        if (best < 0) { miss++; if (miss > 2) break; continue; }
        used[k].add(best); const s = segs[k][best]; pts.push([s[4], s[0], s[3]]); y = s[0]; t = s[1]; xLast = s[4]; miss = 0;
      }
      if (pts.length >= 3) lines.push(pts);
    }
    return lines;
  }

  function findDir(D, w, h, K, M, minShare) {
    const segs = tileSegments(D, w, h, K, M), out = [];
    for (const pts of chain(segs, K, 3)) {
      const th = pts.map(p => p[2]).sort((a, b) => a - b);
      out.push({ pts: pts.map(p => [p[0], p[1]]), thick: th[th.length >> 1], len: pts.length / K });
    }
    return out.filter(l => l.len >= minShare).sort((a, b) => a.pts[0][1] - b.pts[0][1]);
  }

  /* gray: Float32Array (0..255), w x h (about 600 px wide is ideal);
     chroma: optional Float32Array 0..1 (max-min)/max per pixel. */
  function find(gray, w, h, opts) {
    opts = opts || {};
    const dk = darkness(gray, w, h, opts.chroma), n = w * h, D = new Float32Array(n);
    for (let p = 0; p < n; p++) D[p] = dk[p] > 0.10 ? 1 : 0;
    const minShare = opts.minShare || 0.5;
    const rows = findDir(D, w, h, 12, 5, minShare);
    let cols = [];
    if (opts.cols !== false) {
      const T = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) T[x * h + y] = D[y * w + x];
      cols = findDir(T, h, w, 12, 5, minShare);
    }
    return { rows, cols, dk };
  }

  // y (across) of a line at a given x (along), linear between its points,
  // carried on at the end slopes beyond them.
  function at(line, x) {
    const p = line.pts; if (p.length === 1) return p[0][1];
    if (x <= p[0][0]) { const a = p[0], b = p[1]; return a[1] + (x - a[0]) * (b[1] - a[1]) / Math.max(1e-6, b[0] - a[0]); }
    for (let i = 1; i < p.length; i++) if (x <= p[i][0]) { const a = p[i - 1], b = p[i]; return a[1] + (x - a[0]) * (b[1] - a[1]) / Math.max(1e-6, b[0] - a[0]); }
    const a = p[p.length - 2], b = p[p.length - 1]; return b[1] + (x - b[0]) * (b[1] - a[1]) / Math.max(1e-6, b[0] - a[0]);
  }

  root.ScanLines = { find, at, _darkness: darkness };
})(typeof self !== 'undefined' ? self : this);
