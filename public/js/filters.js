/* ================================================================
   CamMaster — Professional Document Filter Engine
   Browser-local document enhancement pipelines:
   • Magic Color (Smart Clean): High-Dynamic-Range document normalization +
     unsharp masking + deep-black tone curve (0..12) + pure white paper (255)
   • B&W: Adaptive Gaussian Thresholding (handles shadows, keeps faint handwriting)
   • B&W Soft: High-contrast anti-aliased grayscale document (CamScanner B&W 2)
   • No Shadow: Multi-scale background leveling preserving color stamps & signatures
   • Enhance: Auto-level color balance + contrast stretch
   • Lighten, Grayscale, Eco: Tuned for document readability
================================================================ */

const FILTERS = [
  { id: 'magicpro',  name: 'Smart Clean', icon: '🌟' },
  { id: 'enhance',   name: 'Enhance',     icon: '✨' },
  { id: 'noshadow',  name: 'No Shadow',   icon: '🔆' },
  { id: 'bw',        name: 'B&W',         icon: '⬛' },
  { id: 'bwsoft',    name: 'B&W Soft',    icon: '🌫️' },
  { id: 'grayscale', name: 'Grayscale',   icon: '🔲' },
  { id: 'invert',    name: 'Invert',      icon: '◐' },
  { id: 'lighten',   name: 'Lighten',     icon: '☀️'  },
  { id: 'eco',       name: 'Eco',         icon: '🌿' },
  { id: 'original',  name: 'Original',    icon: '📷' },
];

/* ── MAIN ENTRY ──────────────────────────────────────────────── */
function applyFilterToContext(ctx, w, h, filterId, adjustments = {}) {
  const { brightness = 0, contrast = 0, sharpness = 0, saturation = 0 } = adjustments;

  if (filterId === 'original') {
    if (brightness !== 0 || contrast !== 0 || saturation !== 0) {
      const id2 = ctx.getImageData(0, 0, w, h);
      _applyAdjustments(id2.data, brightness, contrast, saturation);
      ctx.putImageData(id2, 0, 0);
    }
    if (sharpness > 0) _applySharpen(ctx, w, h, sharpness);
    return;
  }

  // ── OpenCV Paths (direct WebAssembly execution) ──
  if (window.cvReady && typeof cv !== 'undefined' && cv.Mat) {
    let cvHandled = false;
    try {
      switch (filterId) {
        case 'magicpro':
          _applyMagicProCV(ctx, w, h);
          cvHandled = true;
          break;
        case 'bw':
          _applyBWCV(ctx, w, h);
          cvHandled = true;
          break;
        case 'bwsoft':
          _applyBWSoftCV(ctx, w, h);
          cvHandled = true;
          break;
        case 'noshadow':
          _applyNoShadowCV(ctx, w, h);
          cvHandled = true;
          break;
        case 'enhance':
          _applyEnhanceCV(ctx, w, h);
          cvHandled = true;
          break;
        case 'grayscale':
          _applyGrayscaleCV(ctx, w, h);
          cvHandled = true;
          break;
      }
    } catch (e) {
      console.warn('OpenCV filter execution failed, falling back to JS:', e);
      cvHandled = false;
    }

    if (cvHandled) {
      if (brightness !== 0 || contrast !== 0 || saturation !== 0) {
        const id2 = ctx.getImageData(0, 0, w, h);
        _applyAdjustments(id2.data, brightness, contrast, saturation);
        ctx.putImageData(id2, 0, 0);
      }
      if (sharpness > 0) _applySharpen(ctx, w, h, sharpness);
      return;
    }
  }

  // ── Pure-JS Fallback Path ──
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  let info;

  switch (filterId) {
    case 'enhance':   _applyEnhance(data, w, h); break;
    case 'magicpro':  _applyMagicPro(data, w, h); break;
    case 'lighten':   _applyLighten(data, w, h); break;
    case 'noshadow':  _applyNoShadow(data, w, h); break;
    case 'bw':        _applyBW(data, w, h); break;
    case 'bwsoft':    _applyBWSoft(data, w, h); break;
    case 'grayscale': _applyGrayscale(data, w, h); break;
    case 'invert':    _applyInvert(data); break;
    case 'eco':       _applyEco(data, w, h); break;
    case 'handwriting': info = _applyRemoveHandwriting(data, w, h); break;
  }

  if (brightness !== 0 || contrast !== 0 || saturation !== 0) {
    _applyAdjustments(data, brightness, contrast, saturation);
  }

  ctx.putImageData(imageData, 0, 0);

  if (sharpness > 0) _applySharpen(ctx, w, h, sharpness);
  return info;
}

/* ═══════════════════════════════════════════════════════════════
   1. MAGIC COLOR (MAGIC PRO) — OPENCV PIPELINE
   Browser-local document enhancement:
   • 100% pure snow-white paper (255)
   • Crisp deep black text (0..12) with unsharp masking on ink strokes
   • Facial photos and halftone stamps retain clear midtone gradients
   • Blue ink signatures and official red stamps pop with vibrant color
═══════════════════════════════════════════════════════════════ */
function _applyMagicProCV(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  _applyMagicPro(img.data, w, h);
  ctx.putImageData(img, 0, 0);
}

/* ═══════════════════════════════════════════════════════════════
   2. B&W (BINARY SCAN) — OPENCV ADAPTIVE GAUSSIAN THRESHOLD
   CamScanner's crisp 1-bit scan:
   • Removes paper grain & shadows completely.
   • Deep shadows on the page NEVER turn black.
   • Faint ballpoint pen and pencil handwriting stay solid black.
═══════════════════════════════════════════════════════════════ */
function _applyBWCV(ctx, w, h) {
  let src, gray, blur, dst;
  try {
    src  = cv.imread(ctx.canvas);
    gray = new cv.Mat();
    blur = new cv.Mat();
    dst  = new cv.Mat();

    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(3, 3), 0);

    let blockSize = Math.round(Math.min(w, h) / 30);
    if (blockSize % 2 === 0) blockSize++;
    blockSize = Math.max(15, Math.min(51, blockSize));

    cv.adaptiveThreshold(
      blur, dst, 255,
      cv.ADAPTIVE_THRESH_GAUSSIAN_C,
      cv.THRESH_BINARY,
      blockSize,
      10
    );

    cv.imshow(ctx.canvas, dst);
  } finally {
    [src, gray, blur, dst].forEach(m => {
      if (m && m.delete) try { m.delete(); } catch(e) {}
    });
  }
}

/* ═══════════════════════════════════════════════════════════════
   3. B&W SOFT (SMOOTH GRAYSCALE DOCUMENT) — OPENCV PIPELINE
   Matches CamScanner "B&W 2":
   Flattens background to pure white while preserving smooth anti-aliased
   edges on font strokes so high-DPI scans look sharp without pixelation.
═══════════════════════════════════════════════════════════════ */
function _applyBWSoftCV(ctx, w, h) {
  let src, gray, ds, dilated, kDil, bgSmall, bgUp;
  try {
    src  = cv.imread(ctx.canvas);
    gray = new cv.Mat();
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

    const scale = 4;
    const bW = Math.max(8, Math.round(w / scale));
    const bH = Math.max(8, Math.round(h / scale));
    ds = new cv.Mat();
    cv.resize(gray, ds, new cv.Size(bW, bH), 0, 0, cv.INTER_AREA);

    dilated = new cv.Mat();
    kDil = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(15, 15));
    cv.dilate(ds, dilated, kDil);

    bgSmall = new cv.Mat();
    cv.GaussianBlur(dilated, bgSmall, new cv.Size(31, 31), 0);

    bgUp = new cv.Mat();
    cv.resize(bgSmall, bgUp, new cv.Size(w, h), 0, 0, cv.INTER_LINEAR);

    const grayData = gray.data;
    const bgData   = bgUp.data;
    const img = ctx.getImageData(0, 0, w, h);
    const d   = img.data;

    for (let px = 0, i = 0; px < w * h; px++, i += 4) {
      const bg = Math.max(bgData[px], 25);
      const lumaIn = (grayData[px] / bg) * 255;

      let lumaOut;
      if (lumaIn >= 205) {
        lumaOut = 255;
      } else if (lumaIn <= 100) {
        lumaOut = (lumaIn / 100) * 12;
      } else {
        const t = (lumaIn - 100) / (205 - 100);
        lumaOut = 12 + t * t * (3 - 2 * t) * (255 - 12);
      }

      const v = _clamp(lumaOut);
      d[i] = d[i+1] = d[i+2] = v;
    }
    ctx.putImageData(img, 0, 0);
  } finally {
    [src, gray, ds, dilated, kDil, bgSmall, bgUp].forEach(m => {
      if (m && m.delete) try { m.delete(); } catch(e) {}
    });
  }
}

/* ═══════════════════════════════════════════════════════════════
   4. NO SHADOW — OPENCV PIPELINE
   Eliminates shadows from hands, phones, and uneven room lighting
   while preserving natural document colors.
═══════════════════════════════════════════════════════════════ */
/* Enhance, Lighten and Eco share the paper-light correction: shadows and
   creases go first, then each filter applies its own tone. */
function _fieldTone(data, w, h, mode) {
  if (_scanPhotoFrame(data, w, h)) return false;
  const field = _paperField(data, w, h), ar = Math.max(w, h) / Math.max(1, Math.min(w, h));
  if (!field || field.covered > 0.55 || (mode !== 'eco' && ar > 1.45 && ar < 1.75 && field.tinted2 > 0.2)) return false;
  _applyPaperTone(data, w, h, field, mode); return true;
}
/* No Shadow: same light correction as Smart Clean, natural tones kept. */
function _noShadowField(data, w, h) {
  if (_scanPhotoFrame(data, w, h)) return false;
  const field = _paperField(data, w, h);
  const ar = Math.max(w, h) / Math.max(1, Math.min(w, h));
  if (!field || field.covered > 0.55 || (ar > 1.45 && ar < 1.75 && field.tinted2 > 0.2)) return false;   // ID cards keep their colours
  _applyPaperTone(data, w, h, field, 'soft'); return true;
}
function _applyNoShadowCV(ctx, w, h) {
  { const im = ctx.getImageData(0, 0, w, h); if (_noShadowField(im.data, w, h)) { ctx.putImageData(im, 0, 0); return; } }
  let src, gray, ds, dilated, kDil, bgSmall, bgUp;
  try {
    src  = cv.imread(ctx.canvas);
    gray = new cv.Mat();
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

    const scale = 4;
    const bW = Math.max(8, Math.round(w / scale));
    const bH = Math.max(8, Math.round(h / scale));
    ds = new cv.Mat();
    cv.resize(gray, ds, new cv.Size(bW, bH), 0, 0, cv.INTER_AREA);

    dilated = new cv.Mat();
    kDil = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(15, 15));
    cv.dilate(ds, dilated, kDil);

    bgSmall = new cv.Mat();
    cv.GaussianBlur(dilated, bgSmall, new cv.Size(31, 31), 0);

    bgUp = new cv.Mat();
    cv.resize(bgSmall, bgUp, new cv.Size(w, h), 0, 0, cv.INTER_LINEAR);

    const bgData = bgUp.data;
    const img = ctx.getImageData(0, 0, w, h);
    const d   = img.data;

    for (let px = 0, i = 0; px < w * h; px++, i += 4) {
      const bgVal = Math.max(bgData[px], 32);
      const gain  = Math.min(2.5, 235 / bgVal);

      let r = d[i]     * gain;
      let g = d[i + 1] * gain;
      let b = d[i + 2] * gain;

      const luma   = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      if (chroma < 30 && luma > 195) {
        const t = (luma - 195) / (255 - 195);
        const f = t * t * (3 - 2 * t);
        r = r + (255 - r) * f;
        g = g + (255 - g) * f;
        b = b + (255 - b) * f;
      }

      d[i]   = _clamp(r);
      d[i+1] = _clamp(g);
      d[i+2] = _clamp(b);
    }
    ctx.putImageData(img, 0, 0);
  } finally {
    [src, gray, ds, dilated, kDil, bgSmall, bgUp].forEach(m => {
      if (m && m.delete) try { m.delete(); } catch(e) {}
    });
  }
}

/* ═══════════════════════════════════════════════════════════════
   5. ENHANCE — OPENCV PIPELINE
   Balances illumination, auto-levels yellow paper tint, and boosts text clarity.
═══════════════════════════════════════════════════════════════ */
function _applyEnhanceCV(ctx, w, h) {
  { const im = ctx.getImageData(0, 0, w, h); if (_fieldTone(im.data, w, h, 'enhance')) { ctx.putImageData(im, 0, 0); return; } }
  const imgData = ctx.getImageData(0, 0, w, h);
  _applyEnhance(imgData.data, w, h);
  ctx.putImageData(imgData, 0, 0);
}

/* ═══════════════════════════════════════════════════════════════
   6. GRAYSCALE — OPENCV PIPELINE
   Plain luminance grayscale; preserves the original illumination.
═══════════════════════════════════════════════════════════════ */
function _applyGrayscaleCV(ctx, w, h) {
  const imageData = ctx.getImageData(0, 0, w, h);
  _applyGrayscale(imageData.data, w, h);
  ctx.putImageData(imageData, 0, 0);
}

function _applyEnhance(data, w, h) {
  if (_fieldTone(data, w, h, 'enhance')) return;
  const rBg = Math.max(50, Math.round(Math.min(w, h) / 6));
  const bgMap = _buildLocalMean(data, w, h, rBg);
  for (let i = 0, px = 0; i < data.length; i += 4, px++) {
    const f = Math.min(2.4, 230 / Math.max(bgMap[px], 35));
    data[i]   = _clamp(data[i]   * f);
    data[i+1] = _clamp(data[i+1] * f);
    data[i+2] = _clamp(data[i+2] * f);
  }

  // Per-channel auto-levels (eliminates yellow/aged paper tint)
  const total  = data.length / 4;
  const cutoff = Math.ceil(total * 0.008);
  for (let ch = 0; ch < 3; ch++) {
    const hist = new Int32Array(256);
    for (let i = ch; i < data.length; i += 4) hist[data[i]]++;
    let black = 0, cum = 0;
    for (let v = 0; v < 256; v++) { cum += hist[v]; if (cum >= cutoff) { black = v; break; } }
    let white = 255; cum = 0;
    for (let v = 255; v >= 0; v--) { cum += hist[v]; if (cum >= cutoff) { white = v; break; } }
    const scale = 255 / Math.max(1, white - black);
    for (let i = ch; i < data.length; i += 4) {
      data[i] = _clamp((data[i] - black) * scale);
    }
  }

  // Subtle contrast stretch
  for (let i = 0; i < data.length; i += 4) {
    data[i]   = _clamp((data[i]   - 128) * 1.15 + 134);
    data[i+1] = _clamp((data[i+1] - 128) * 1.15 + 134);
    data[i+2] = _clamp((data[i+2] - 128) * 1.15 + 134);
  }
}

function _fastDilate(src, w, h, r) {
  const tmp = new Uint8Array(w * h);
  const dst = new Uint8Array(w * h);

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const xMin = Math.max(0, x - r);
      const xMax = Math.min(w - 1, x + r);
      let m = 0;
      for (let k = xMin; k <= xMax; k++) {
        const v = src[row + k];
        if (v > m) m = v;
      }
      tmp[row + x] = m;
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      const yMin = Math.max(0, y - r);
      const yMax = Math.min(h - 1, y + r);
      let m = 0;
      for (let k = yMin; k <= yMax; k++) {
        const v = tmp[k * w + x];
        if (v > m) m = v;
      }
      dst[y * w + x] = m;
    }
  }
  return dst;
}

function _fastBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h);
  const dst = new Uint8Array(w * h);

  // Horizontal moving average
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0, count = 0;
    for (let x = 0; x < Math.min(w, r); x++) { sum += src[row + x]; count++; }
    for (let x = 0; x < w; x++) {
      const addX = x + r;
      const subX = x - r - 1;
      if (addX < w) { sum += src[row + addX]; count++; }
      if (subX >= 0) { sum -= src[row + subX]; count--; }
      tmp[row + x] = sum / count;
    }
  }

  // Vertical moving average
  for (let x = 0; x < w; x++) {
    let sum = 0, count = 0;
    for (let y = 0; y < Math.min(h, r); y++) { sum += tmp[y * w + x]; count++; }
    for (let y = 0; y < h; y++) {
      const addY = y + r;
      const subY = y - r - 1;
      if (addY < h) { sum += tmp[addY * w + x]; count++; }
      if (subY >= 0) { sum -= tmp[subY * w + x]; count--; }
      dst[y * w + x] = Math.round(sum / count);
    }
  }
  return dst;
}

/* Background-normalized Magic Color. Estimate paper per channel at a small
   working size, interpolate it smoothly, and preserve low-contrast ink. */
function _bilinearSample(bgMap, sW, sH, fx, fy) {
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, sW - 1), y1 = Math.min(y0 + 1, sH - 1);
  const dx = fx - x0, dy = fy - y0;
  return bgMap[y0*sW+x0]*(1-dx)*(1-dy) + bgMap[y0*sW+x1]*dx*(1-dy) +
         bgMap[y1*sW+x0]*(1-dx)*dy + bgMap[y1*sW+x1]*dx*dy;
}

/* Illumination correction with separate treatment for ink and continuous tones.
   The paper field uses a bounded resolution so export and preview agree. */
function _scanPhotoFrame(data,w,h){
  // PDF generators often place a gray photograph on a white page. That white
  // surround must not be used as the photograph's illumination reference.
  const s=Math.min(1,320/Math.max(w,h)),sw=Math.max(1,Math.round(w*s)),sh=Math.max(1,Math.round(h*s));
  if(sw<80||sh<80)return null;
  const mask=new Uint8Array(sw*sh);
  for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){const i=(Math.min(h-1,Math.floor((y+.5)*h/sh))*w+Math.min(w-1,Math.floor((x+.5)*w/sw)))*4;mask[y*sw+x]=Math.min(data[i],data[i+1],data[i+2])<242?1:0;}
  const pw=Math.max(2,Math.round(sw*.025)),ph=Math.max(2,Math.round(sh*.025));
  let whiteCorners=0;for(const[a,b]of [[0,0],[sw-pw,0],[0,sh-ph],[sw-pw,sh-ph]]){let dark=0;for(let y=b;y<b+ph;y++)for(let x=a;x<a+pw;x++)dark+=mask[y*sw+x];if(dark/(pw*ph)<=.02)whiteCorners++;}if(whiteCorners<3)return null;
  const row=y=>{let n=0;for(let x=0;x<sw;x++)n+=mask[y*sw+x];return n/sw;};
  let top=0,bottom=sh-1;while(top<sh*.20&&row(top)<.55)top++;while(bottom>sh*.80&&row(bottom)<.55)bottom--;
  if(top>=sh*.20||bottom<=sh*.80)return null;
  const col=x=>{let n=0;for(let y=top;y<=bottom;y++)n+=mask[y*sw+x];return n/(bottom-top+1);};
  let left=0,right=sw-1;while(left<sw*.20&&col(left)<.55)left++;while(right>sw*.80&&col(right)<.55)right--;
  if(left>=sw*.20||right<=sw*.80||[left,sw-1-right,top,sh-1-bottom].filter(n=>n>=2).length<2)return null;
  // Only the illumination region changes; every pixel outside it is retained.
  // Keep white frame samples out so dilation cannot turn a gray photo edge black.
  const x=Math.max(0,Math.ceil(left/sw*w)),y=Math.max(0,Math.ceil(top/sh*h)),x2=Math.min(w,Math.floor((right+1)/sw*w)),y2=Math.min(h,Math.floor((bottom+1)/sh*h));
  return {x,y,width:x2-x,height:y2-y};
}
/* ═══════════════════════════════════════════════════════════════
   PAPER FIELD — the light falling on the sheet, estimated per channel.
   A sheet photographed by phone is paper × illumination. Shadows of the
   hand or phone, creases and a warm lamp all live in the illumination,
   so dividing the photo by it gives flat white paper.
   • Morphological closing (dilate then erode) removes text and thin
     strokes but keeps shadow and crease edges where they are.
   • Printed dark blocks (sharp, strong edges) and coloured areas
     (highlighter, wide marker strokes, photos) are NOT light: the field
     under them is filled in from the paper around them, so they keep
     their own tones and never produce a colour halo.
═══════════════════════════════════════════════════════════════ */
function _boxBlurF(src, w, h, r) {
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const row = y * w; let sum = 0, cnt = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) { sum += src[row + x]; cnt++; }
    tmp[row] = sum / cnt;
    for (let x = 1; x < w; x++) { if (x + r < w) { sum += src[row + x + r]; cnt++; } if (x - r - 1 >= 0) { sum -= src[row + x - r - 1]; cnt--; } tmp[row + x] = sum / cnt; } }
  for (let x = 0; x < w; x++) { let sum = 0, cnt = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) { sum += tmp[y * w + x]; cnt++; }
    dst[x] = sum / cnt;
    for (let y = 1; y < h; y++) { if (y + r < h) { sum += tmp[(y + r) * w + x]; cnt++; } if (y - r - 1 >= 0) { sum -= tmp[(y - r - 1) * w + x]; cnt--; } dst[y * w + x] = sum / cnt; } }
  return dst;
}
function _fastErode(src, w, h, r) {
  const inv = new Uint8Array(src.length); for (let i = 0; i < src.length; i++) inv[i] = 255 - src[i];
  const d = _fastDilate(inv, w, h, r); for (let i = 0; i < d.length; i++) d[i] = 255 - d[i]; return d;
}
/* Pale printed fills: answer boxes, light panels and pale drawings are only a
   little darker or more tinted than the paper, so the light field would take
   them for light falling on the sheet and turn them white. A fill is a patch
   darker or more tinted than the paper around it, ringed by a sharp step with
   paper just outside. Shadows fade in over many pixels and run off the page;
   white blobs and glare are not paper, so they never count as the ring.
   Returns { mask, panel } (0/1 maps at the field's resolution; panel marks
   the flat fills whose text gets the ink curve), or null. */
function _paleFills(close, lum, sw, sh, lumRef) {
  const n = sw * sh, R = close[0], G = close[1], B = close[2];
  const T = Math.max(7, lumRef * 0.06), T2 = T * T;
  // 1) sharp steps (a ramp over many pixels is light, not print)
  const E = new Uint8Array(n);
  const d2 = (a, b) => { const r = R[a] - R[b], g = G[a] - G[b], c = B[a] - B[b]; return r * r + g * g + c * c; };
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const p = y * sw + x;
    if (x >= 4 && x + 5 < sw) { const m = d2(p - 1, p + 2); if (m >= T2 && m >= 0.5625 * d2(p - 4, p + 5)) E[p] = 1; }
    if (y >= 4 && y + 5 < sh) { const m = d2(p - sw, p + 2 * sw); if (m >= T2 && m >= 0.5625 * d2(p - 4 * sw, p + 5 * sw)) E[p] = 1; }
  }
  const grow = src => { const o = new Uint8Array(n); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const p = y * sw + x; if (!src[p]) continue;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(sh - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(sw - 1, x + 1); xx++) o[yy * sw + xx] = 1; } return o; };
  const Ed = grow(E), near = grow(Ed);
  // 2) local paper level: the most common tone of each cell of a 10x10 grid
  //    (white blobs and glare left out), smoothed over neighbouring cells
  const lh = new Uint32Array(256); for (let p = 0; p < n; p++) lh[Math.min(255, lum[p] | 0)]++;
  let cap = 255; for (let v = 0, acc8 = 0; v < 256; v++) { acc8 += lh[v]; if (acc8 >= n * 0.8) { cap = v + 1; break; } }
  const ch = Math.max(1, Math.floor(sh / 10)), cw = Math.max(1, Math.floor(sw / 10)), gy = Math.ceil(sh / ch), gx = Math.ceil(sw / cw);
  const Gc = [new Float32Array(gx * gy), new Float32Array(gx * gy), new Float32Array(gx * gy)];
  const hist = new Float32Array(88), hr = new Uint32Array(256), hg = new Uint32Array(256), hb = new Uint32Array(256);
  const med = a => { const t = Float32Array.from(a); t.sort(); return t[t.length >> 1]; };   // numeric order
  const hmed = (hh, cnt) => { for (let v = 0, c = 0; v < 256; v++) { c += hh[v]; if (c * 2 > cnt) return v; } return 255; };
  for (let i = 0; i < gy; i++) for (let j = 0; j < gx; j++) {
    const y0 = i * ch, y1 = Math.min(sh, y0 + ch), x0 = j * cw, x1 = Math.min(sw, x0 + cw); let tot = 0, kept = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { tot++; if (lum[y * sw + x] <= cap) kept++; }
    const useCap = kept >= tot * 0.3; hist.fill(0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const l = lum[y * sw + x]; if (useCap && l > cap) continue; hist[1 + Math.min(85, Math.max(0, Math.floor(l / 3)))]++; }
    let best = 1, bv = -1; for (let b = 1; b <= 86; b++) { const v = hist[b - 1] + 2 * hist[b] + hist[b + 1]; if (v > bv) { bv = v; best = b; } }
    const mode = (best - 1) * 3 + 1.5; let cnt = 0; hr.fill(0); hg.fill(0); hb.fill(0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const p = y * sw + x, l = lum[p]; if ((useCap && l > cap) || Math.abs(l - mode) > 4.5) continue; hr[R[p]]++; hg[G[p]]++; hb[B[p]]++; cnt++; }
    const c0 = i * gx + j; if (cnt) { Gc[0][c0] = hmed(hr, cnt); Gc[1][c0] = hmed(hg, cnt); Gc[2][c0] = hmed(hb, cnt); } else Gc[0][c0] = Gc[1][c0] = Gc[2][c0] = mode;
  }
  const Gs = Gc.map(g => { const o = new Float32Array(gx * gy); for (let i = 0; i < gy; i++) for (let j = 0; j < gx; j++) { const v = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) v.push(g[Math.min(gy - 1, Math.max(0, i + a)) * gx + Math.min(gx - 1, Math.max(0, j + b))]);
      o[i * gx + j] = med(v); } return o; });
  const PL = new Float32Array(n), PR = new Float32Array(n), PG = new Float32Array(n), PB = new Float32Array(n);
  const [G0, G1, G2] = Gs;
  for (let y = 0; y < sh; y++) { const fy = Math.min(gy - 1, Math.max(0, (y + 0.5) / ch - 0.5)), i0 = Math.floor(fy), i1 = Math.min(gy - 1, i0 + 1), dy = fy - i0;
    for (let x = 0; x < sw; x++) { const fx = Math.min(gx - 1, Math.max(0, (x + 0.5) / cw - 0.5)), j0 = Math.floor(fx), j1 = Math.min(gx - 1, j0 + 1), dx = fx - j0, p = y * sw + x;
      const a = i0 * gx + j0, b = i0 * gx + j1, c = i1 * gx + j0, d = i1 * gx + j1, wa = (1 - dx) * (1 - dy), wb = dx * (1 - dy), wc = (1 - dx) * dy, wd = dx * dy;
      const r = G0[a] * wa + G0[b] * wb + G0[c] * wc + G0[d] * wd, g = G1[a] * wa + G1[b] * wb + G1[c] * wc + G1[d] * wd, bl = G2[a] * wa + G2[b] * wb + G2[c] * wc + G2[d] * wd;
      PR[p] = r; PG[p] = g; PB[p] = bl; PL[p] = .299 * r + .587 * g + .114 * bl; } }
  // 3) candidates: darker or more tinted than the paper here, edges excluded
  const cand = new Uint8Array(n), CD = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const rel = 1 - lum[p] / Math.max(1, PL[p]), s = Math.max(1, R[p] + G[p] + B[p]), ps = Math.max(1, PR[p] + PG[p] + PB[p]);
    const u = R[p] / s - PR[p] / ps, v = G[p] / s - PG[p] / ps, cd = CD[p] = Math.sqrt(u * u + v * v);
    if (!Ed[p] && (rel >= 0.06 || (cd >= 0.02 && rel >= -0.02))) cand[p] = 1; }
  // 4) proposals: candidate patches (their rim must be mostly a sharp step) and
  //    patches fully enclosed by steps (a box or panel, whatever its shading);
  //    either way the ring just outside must be paper and clearly lighter.
  const comp = new Int32Array(n), dist = new Int32Array(n).fill(-1), stamp = new Int32Array(n), acc = new Uint8Array(n);
  let sid = 0, kept = 0;
  const propose = (set, needRim) => {
    const lab = new Int32Array(n); let id = 0;
    for (let p0 = 0; p0 < n; p0++) {
      if (!set[p0] || lab[p0]) continue;
      id++; let ct = 0, h = 0; comp[ct++] = p0; lab[p0] = id; let minx = sw, maxx = 0, miny = sh, maxy = 0;
      while (h < ct) { const p = comp[h++], x = p % sw, y = (p - x) / sw; if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
        if (x > 0 && !lab[p - 1] && set[p - 1]) { lab[p - 1] = id; comp[ct++] = p - 1; } if (x < sw - 1 && !lab[p + 1] && set[p + 1]) { lab[p + 1] = id; comp[ct++] = p + 1; }
        if (y > 0 && !lab[p - sw] && set[p - sw]) { lab[p - sw] = id; comp[ct++] = p - sw; } if (y < sh - 1 && !lab[p + sw] && set[p + sw]) { lab[p + sw] = id; comp[ct++] = p + sw; } }
      if (ct < 6 || ct > n * 0.3 || minx < 2 || miny < 2 || maxx > sw - 3 || maxy > sh - 3) continue;
      let sharpFrac = 1;
      if (needRim) { let rim = 0, sharp = 0;
        for (let i = 0; i < ct; i++) { const p = comp[i], x = p % sw;
          if ((x > 0 && lab[p - 1] !== id) || (x < sw - 1 && lab[p + 1] !== id) || lab[p - sw] !== id || lab[p + sw] !== id) { rim++; if (near[p]) sharp++; } }
        sharpFrac = rim ? sharp / rim : 0;
        if (sharpFrac < 0.6) continue; }
      const cr = new Float32Array(ct), cg = new Float32Array(ct), cb = new Float32Array(ct), cc = new Float32Array(ct);
      for (let i = 0; i < ct; i++) { const p = comp[i]; cr[i] = R[p]; cg[i] = G[p]; cb[i] = B[p]; cc[i] = CD[p]; }
      const ir = med(cr), ig = med(cg), ib = med(cb);
      // a large grey patch with a soft side is the shadow of a fold, not print
      if (sharpFrac < 0.8 && ct > n * 0.015 && med(cc) < 0.012) continue;
      // ring 4..6 px outside (city-block distance), by breadth-first growth
      sid++; let qt = ct, qh = 0, ring = 0, good = 0; for (let i = 0; i < ct; i++) { stamp[comp[i]] = sid; dist[comp[i]] = 0; }
      const q = new Int32Array(ct + (maxx - minx + maxy - miny + 30) * 14); q.set(comp.subarray(0, ct));
      const visit = (t, dd) => {
        if (stamp[t] === sid) return; stamp[t] = sid; dist[t] = dd; if (qt < q.length) q[qt++] = t;
        if (dd >= 4) { ring++; const dr = R[t] - ir, dg = G[t] - ig, db = B[t] - ib;
          if (dr + dg + db >= T && dr * dr + dg * dg + db * db >= T2 && Math.abs(lum[t] - PL[t]) <= 0.08 * PL[t]) good++; } };
      while (qh < qt) { const p = q[qh++], x = p % sw, dd = dist[p] + 1; if (dd > 6) continue;
        if (x > 0) visit(p - 1, dd); if (x < sw - 1) visit(p + 1, dd); if (p >= sw) visit(p - sw, dd); if (p < n - sw) visit(p + sw, dd); }
      // an open side (a beaker's top) is fine only when paper clearly surrounds the rest
      if (!ring || good < ring * (sharpFrac < 0.8 ? 0.8 : 0.6)) continue;
      for (let i = 0; i < ct; i++) acc[comp[i]] = 1; kept += ct;
    }
  };
  propose(cand, true);
  const open = new Uint8Array(n); for (let p = 0; p < n; p++) open[p] = Ed[p] ? 0 : 1;
  propose(open, false);
  if (!kept) return null;
  // 5) small holes inside a fill (big printed digits, a logo) belong to it
  { const seen = new Uint8Array(n), st = new Int32Array(n);
    const flood = (p0, mark) => { let ct = 0, h = 0; st[ct++] = p0; seen[p0] = mark;
      while (h < ct) { const p = st[h++], x = p % sw;
        if (x > 0 && !acc[p - 1] && !seen[p - 1]) { seen[p - 1] = mark; st[ct++] = p - 1; } if (x < sw - 1 && !acc[p + 1] && !seen[p + 1]) { seen[p + 1] = mark; st[ct++] = p + 1; }
        if (p >= sw && !acc[p - sw] && !seen[p - sw]) { seen[p - sw] = mark; st[ct++] = p - sw; } if (p < n - sw && !acc[p + sw] && !seen[p + sw]) { seen[p + sw] = mark; st[ct++] = p + sw; } }
      return ct; };
    for (let x = 0; x < sw; x++) { if (!acc[x] && !seen[x]) flood(x, 1); const b = n - sw + x; if (!acc[b] && !seen[b]) flood(b, 1); }
    for (let y = 0; y < sh; y++) { const a = y * sw, b = a + sw - 1; if (!acc[a] && !seen[a]) flood(a, 1); if (!acc[b] && !seen[b]) flood(b, 1); }
    for (let p0 = 0; p0 < n; p0++) if (!acc[p0] && !seen[p0]) { const ct = flood(p0, 2); if (ct <= n * 0.015) for (let i = 0; i < ct; i++) acc[st[i]] = 3; } }
  // 6) flat patches (a box, a panel, a shaded cell, even under uneven light)
  //    get crisp text on them; patches whose tone varies (a photo, a drawing)
  //    keep all their shades.
  const res = grow(grow(acc)), pan = new Uint8Array(n);
  { const seen = new Uint8Array(n), st = new Int32Array(n);
    for (let p0 = 0; p0 < n; p0++) {
      if (!acc[p0] || seen[p0]) continue;
      let ct = 0, h = 0; st[ct++] = p0; seen[p0] = 1;
      while (h < ct) { const p = st[h++], x = p % sw;
        if (x > 0 && acc[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; st[ct++] = p - 1; } if (x < sw - 1 && acc[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; st[ct++] = p + 1; }
        if (p >= sw && acc[p - sw] && !seen[p - sw]) { seen[p - sw] = 1; st[ct++] = p - sw; } if (p < n - sw && acc[p + sw] && !seen[p + sw]) { seen[p + sw] = 1; st[ct++] = p + sw; } }
      // plane fit of the tone over the patch (holes left out), robust spread of the residual
      let S = 0, Sx = 0, Sy = 0, Sxx = 0, Syy = 0, Sxy = 0, Sl = 0, Sxl = 0, Syl = 0;
      for (let i = 0; i < ct; i++) { const p = st[i]; if (acc[p] === 3) continue; const x = p % sw, y = (p - x) / sw, l = lum[p];
        S++; Sx += x; Sy += y; Sxx += x * x; Syy += y * y; Sxy += x * y; Sl += l; Sxl += x * l; Syl += y * l; }
      if (S < 6) continue;
      const mx = Sx / S, my = Sy / S, ml = Sl / S, cxx = Sxx / S - mx * mx, cyy = Syy / S - my * my, cxy = Sxy / S - mx * my, cxl = Sxl / S - mx * ml, cyl = Syl / S - my * ml;
      const det = cxx * cyy - cxy * cxy, gx2 = det > 1e-6 ? (cxl * cyy - cyl * cxy) / det : 0, gy2 = det > 1e-6 ? (cyl * cxx - cxl * cxy) / det : 0;
      const resid = new Float32Array(S); let k = 0;
      for (let i = 0; i < ct; i++) { const p = st[i]; if (acc[p] === 3) continue; const x = p % sw, y = (p - x) / sw; resid[k++] = lum[p] - (ml + gx2 * (x - mx) + gy2 * (y - my)); }
      resid.sort(); const flat = resid[Math.floor(S * 0.85)] - resid[Math.floor(S * 0.15)] <= 0.06 * Math.max(1, ml);
      if (flat) for (let i = 0; i < ct; i++) pan[st[i]] = 1; } }
  const panel = grow(grow(pan));
  return { mask: res, panel };
}
function _paperField(data, w, h) {
  const scale = Math.min(1, 448 / Math.max(w, h)), sw = Math.max(1, Math.round(w * scale)), sh = Math.max(1, Math.round(h * scale)), n = sw * sh;
  if (sw < 24 || sh < 24) return null;
  const ch = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)];
  for (let sy = 0; sy < sh; sy++) for (let sx = 0; sx < sw; sx++) {
    const x0 = Math.floor(sx * w / sw), x1 = Math.max(x0 + 1, Math.floor((sx + 1) * w / sw)), y0 = Math.floor(sy * h / sh), y1 = Math.max(y0 + 1, Math.floor((sy + 1) * h / sh));
    let r = 0, g = 0, b = 0, c = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; c++; }
    const p = sy * sw + sx; ch[0][p] = r / c; ch[1][p] = g / c; ch[2][p] = b / c;
  }
  const rad = Math.max(3, Math.round(Math.min(sw, sh) * 0.012));
  const close = ch.map(c => _fastErode(_fastDilate(c, sw, sh, rad), sw, sh, rad));
  const lum = new Float32Array(n);
  for (let p = 0; p < n; p++) lum[p] = .299 * close[0][p] + .587 * close[1][p] + .114 * close[2][p];

  // Paper colour: median chroma of the brighter half of the closed image.
  const order = Array.from({ length: Math.min(n, 6000) }, (_, i) => Math.floor(i * n / Math.min(n, 6000))).sort((a, b) => lum[b] - lum[a]).slice(0, Math.max(50, Math.min(n, 6000) >> 1));
  const med = k => { const v = order.map(p => close[k][p] / Math.max(1, close[0][p] + close[1][p] + close[2][p])).sort((a, b) => a - b); return v[v.length >> 1]; };
  const pr = med(0), pg = med(1), pb = 1 - pr - pg, pmax = Math.max(pr, pg, pb), pmin = Math.min(pr, pg, pb), paperSat = (pmax - pmin) / Math.max(1e-6, pmax);

  // 1) coloured areas: chroma far from the paper's
  const mask = new Float32Array(n), D = new Float32Array(n); let tinted = 0, tinted2 = 0;
  for (let p = 0; p < n; p++) { const s = Math.max(1, close[0][p] + close[1][p] + close[2][p]), d = D[p] = Math.hypot(close[0][p] / s - pr, close[1][p] / s - pg);
    if (d > 0.018) tinted++; if (d > 0.009) tinted2++;
    if (d > 0.045) mask[p] = Math.min(1, (d - 0.045) / 0.035); }
  // A large printed colour area (a book cover's blue, a certificate's tinted
  // ground): one big cool-toned region with a sharp border against the white
  // paper. A light cast is warm, or fades slowly, so it does not qualify.
  let colourBlock = false;
  if (tinted > n * 0.15) {
    const lab = new Uint8Array(n), q = new Int32Array(n), pb = 1 - pr - pg; let best = 0, bAb = 0, bRim = 0, bDb = 0, bDr = 0, bL = 0; const paperL = lum[order[Math.floor(order.length * 0.2)]] || 255;
    for (let p0 = 0; p0 < n; p0++) { if (lab[p0] || D[p0] <= 0.018) continue;
      let h = 0, t = 0, rim = 0, ab = 0, sdb = 0, sdr = 0, sl = 0; q[t++] = p0; lab[p0] = 1;
      while (h < t) { const p = q[h++], x = p % sw, y = (p - x) / sw; let edge = false;
        const ss = Math.max(1, close[0][p] + close[1][p] + close[2][p]); sdr += close[0][p] / ss - pr; sdb += close[2][p] / ss - pb; sl += lum[p];
        if (x > 0) { if (D[p - 1] > 0.018) { if (!lab[p - 1]) { lab[p - 1] = 1; q[t++] = p - 1; } } else edge = true; }
        if (x < sw - 1) { if (D[p + 1] > 0.018) { if (!lab[p + 1]) { lab[p + 1] = 1; q[t++] = p + 1; } } else edge = true; }
        if (y > 0) { if (D[p - sw] > 0.018) { if (!lab[p - sw]) { lab[p - sw] = 1; q[t++] = p - sw; } } else edge = true; }
        if (y < sh - 1) { if (D[p + sw] > 0.018) { if (!lab[p + sw]) { lab[p + sw] = 1; q[t++] = p + sw; } } else edge = true; }
        if (edge) { rim++; let a = false;
          for (let k = 1; k <= 3 && !a; k++) a = (x - k >= 0 && D[p - k] < 0.009) || (x + k < sw && D[p + k] < 0.009) || (y - k >= 0 && D[p - k * sw] < 0.009) || (y + k < sh && D[p + k * sw] < 0.009);
          if (a) ab++; } }
      if (t > best) { best = t; bAb = ab; bRim = rim; bDb = sdb / t; bDr = sdr / t; bL = sl / t; } }
    // pale (a printed ground, not a dark frame or panel), cool, sharp-edged
    colourBlock = best >= n * 0.10 && bRim > 0 && bAb >= bRim * 0.25 && bDb >= 0.02 && bDr <= -0.015 && bL >= paperL * 0.6;
    _paperField.lastBlock = { big: best / n, abr: bRim ? bAb / bRim : 0, db: bDb, dr: bDr, light: bL / paperL };
  }
  // 2) printed dark blocks: a strong step within 2 px (a shadow's edge is a ramp).
  //    Seed the dark side, then grow through pixels about as dark as the seed.
  const dark = new Uint8Array(n), limit = new Float32Array(n), queue = new Int32Array(n); let qh = 0, qt = 0;
  // Only something clearly darker than the page as a whole can be a printed
  // block. Without this, paper next to a white patch (correction fluid, a
  // glare spot) is taken for a dark block and the page is left grey.
  const lumRef = (() => { const v = Float32Array.from(order.map(p => lum[p])).sort(); return v.length ? v[Math.floor(v.length * 0.25)] : 255; })();
  const seed = (p, bright) => { if (!dark[p] && lum[p] < lumRef * 0.74) { dark[p] = 1; limit[p] = Math.min(bright * 0.8, lum[p] * 1.3 + 6); queue[qt++] = p; } };
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const p = y * sw + x, a = lum[p];
    if (x + 2 < sw) { const b = lum[p + 2]; if (a < b * 0.66) seed(p, b); else if (b < a * 0.66) seed(p + 2, a); }
    if (y + 2 < sh) { const b = lum[p + 2 * sw]; if (a < b * 0.66) seed(p, b); else if (b < a * 0.66) seed(p + 2 * sw, a); } }
  while (qh < qt) { const p = queue[qh++], x = p % sw, lim = limit[p];
    const visit = q => { if (!dark[q] && lum[q] <= lim) { dark[q] = 1; limit[q] = lim; queue[qt++] = q; } };
    if (x > 0) visit(p - 1); if (x < sw - 1) visit(p + 1); if (p >= sw) visit(p - sw); if (p < n - sw) visit(p + sw); }
  let darkCount = 0, colourCount = 0;
  for (let p = 0; p < n; p++) { if (mask[p] > 0.5) colourCount++; if (dark[p]) { darkCount++; mask[p] = 1; } }
  const covered = (darkCount + colourCount) / n;
  // 3) pale printed fills (answer boxes, light panels, pale drawings)
  const fills = _paleFills(close, lum, sw, sh, lumRef);
  if (fills) for (let p = 0; p < n; p++) if (fills.mask[p]) mask[p] = 1;

  // Fill the field under masked areas from the surrounding paper.
  const valid = new Float32Array(n); let anyValid = 0;
  for (let p = 0; p < n; p++) { valid[p] = mask[p] < 0.5 ? 1 : 0; anyValid += valid[p]; }
  const maps = close.map(c => Float32Array.from(c));
  if (anyValid > n * 0.05 && anyValid < n) {
    const filled = Uint8Array.from(valid);
    for (const R of [rad, rad * 3, rad * 8, Math.max(sw, sh)]) {
      let missing = 0; for (let p = 0; p < n; p++) if (!filled[p]) { missing = 1; break; }
      if (!missing) break;
      const wv = new Float32Array(n); for (let p = 0; p < n; p++) wv[p] = filled[p];
      const wB = _boxBlurF(wv, sw, sh, R), blurred = maps.map(m => { const a = new Float32Array(n); for (let p = 0; p < n; p++) a[p] = filled[p] ? m[p] : 0; return _boxBlurF(a, sw, sh, R); });
      for (let p = 0; p < n; p++) if (!filled[p] && wB[p] > 0.04) { for (let k = 0; k < 3; k++) maps[k][p] = blurred[k][p] / wB[p]; filled[p] = 2; }
      for (let p = 0; p < n; p++) if (filled[p] === 2) filled[p] = 1;
    }
  }
  const soft = _boxBlurF(mask, sw, sh, 2);
  for (let k = 0; k < 3; k++) maps[k] = _boxBlurF(maps[k], sw, sh, 1);
  // flat printed panels: their own level relative to the paper, for the ink curve
  let panel = null, level = null;
  if (fills) {
    const pm = new Float32Array(n); let any = 0; for (let p = 0; p < n; p++) if (fills.panel[p]) { pm[p] = 1; any = 1; }
    if (any) {
      panel = _boxBlurF(pm, sw, sh, 1); level = new Float32Array(n);
      for (let p = 0; p < n; p++) { const fl = .299 * maps[0][p] + .587 * maps[1][p] + .114 * maps[2][p]; level[p] = Math.max(0.2, Math.min(1, lum[p] / Math.max(24, fl))); }
      level = _boxBlurF(level, sw, sh, 1);
    }
  }
  // A warm or cool light cast lies on the yellow–blue axis and is removed;
  // any other tint (a green card, a pink form) is the paper's own colour.
  const onAxis = (pr >= pg - 0.004 && pg >= pb - 0.004) || (pb >= pg - 0.004 && pg >= pr - 0.004);
  const st = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const keepHue = onAxis ? st(0.26, 0.38, paperSat) : st(0.06, 0.14, paperSat);
  return { sw, sh, maps, mask: soft, panel, level, covered, tinted: tinted / n, tinted2: tinted2 / n, keepHue, paper: [pr * 3, pg * 3, pb * 3], colourBlock };
}

/* MAGIC PRO — flat white paper, dark crisp ink, colours kept.
   mode 'magic': paper is pushed to pure white (creases and shadows vanish).
   mode 'soft' : same light correction, gentle tone (No Shadow). */
function _applyPaperTone(data, w, h, field, mode) {
  const { sw, sh, maps, mask, keepHue, paper, panel, level } = field;
  const eco = mode === 'eco', magic = mode === 'magic' || eco;
  const P = { soft: [0.03, 0.985, 1.0, 1.05], enhance: [0.07, 0.94, 1.15, 1.2], lighten: [0.0, 0.93, 0.78, 1.0] }[mode] || [0.07, 0.92, 1.6, 1.22];
  const black = P[0], white = P[1], gamma = P[2], satBoost = P[3];
  const kx = (sw - 1) / Math.max(1, w - 1), ky = (sh - 1) / Math.max(1, h - 1);
  const rowR = new Float32Array(w), rowG = new Float32Array(w), rowB = new Float32Array(w), rowM = new Float32Array(w), rowP = new Float32Array(w), rowV = new Float32Array(w);
  for (let y = 0; y < h; y++) {
    const fy = y * ky, y0 = Math.floor(fy), y1 = Math.min(y0 + 1, sh - 1), dy = fy - y0;
    for (let x = 0; x < w; x++) { const fx = x * kx, x0 = Math.floor(fx), x1 = Math.min(x0 + 1, sw - 1), dx = fx - x0;
      const a = y0 * sw + x0, b = y0 * sw + x1, c = y1 * sw + x0, d = y1 * sw + x1, wa = (1 - dx) * (1 - dy), wb = dx * (1 - dy), wc = (1 - dx) * dy, wd = dx * dy;
      rowR[x] = maps[0][a] * wa + maps[0][b] * wb + maps[0][c] * wc + maps[0][d] * wd;
      rowG[x] = maps[1][a] * wa + maps[1][b] * wb + maps[1][c] * wc + maps[1][d] * wd;
      rowB[x] = maps[2][a] * wa + maps[2][b] * wb + maps[2][c] * wc + maps[2][d] * wd;
      rowM[x] = mask[a] * wa + mask[b] * wb + mask[c] * wc + mask[d] * wd;
      if (panel) { rowP[x] = panel[a] * wa + panel[b] * wb + panel[c] * wc + panel[d] * wd; rowV[x] = level[a] * wa + level[b] * wb + level[c] * wc + level[d] * wd; } }
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      let br = Math.max(24, rowR[x]), bg = Math.max(24, rowG[x]), bb = Math.max(24, rowB[x]);
      if (keepHue > 0) {                                          // the paper's own tint is kept
        const kr = 1 + (paper[0] - 1) * keepHue, kg = 1 + (paper[1] - 1) * keepHue, kb = 1 + (paper[2] - 1) * keepHue;
        const kl = .299 * kr + .587 * kg + .114 * kb; br *= kl / kr; bg *= kl / kg; bb *= kl / kb; }
      const nr = Math.min(1.6, data[i] / br), ng = Math.min(1.6, data[i + 1] / bg), nb = Math.min(1.6, data[i + 2] / bb);
      const L = .299 * nr + .587 * ng + .114 * nb, m = rowM[x];
      // paper/ink curve
      const cmax = nr > ng ? (nr > nb ? nr : nb) : (ng > nb ? ng : nb), cmin = nr < ng ? (nr < nb ? nr : nb) : (ng < nb ? ng : nb);
      // clearly coloured pixel (highlighter, stamp, coloured pen) keeps its own tone
      let tint = (cmax - cmin - 0.10) / 0.12; tint = tint < 0 ? 0 : tint > 1 ? 1 : tint;
      let t, L2;
      if (magic) {
        // Ink curve: how far below the paper is this pixel? Faint marks left by
        // creases and noise (under ~10 %) become white; real strokes, even
        // light pencil, are deepened towards black.
        const d = L >= 1 ? 0 : 1 - L; let wk = (d - 0.08) / 0.12; wk = wk < 0 ? 0 : wk > 1 ? 1 : wk; wk = wk * wk * (3 - 2 * wk);
        const dk = d * 2.4, Lk = 1 - wk * (dk > 1 ? 1 : dk), Lc = L > 1 ? 1 : L;
        L2 = Lk + (Lc - Lk) * tint; t = L2;
      } else { t = (L - black) / (white - black); t = t < 0 ? 0 : t > 1 ? 1 : t; L2 = gamma === 1 ? t : Math.pow(t, gamma); t = L2; }
      const s = L > 1e-4 ? L2 / L : 0;
      let fade = magic ? 1 - t * t * t * t * t * t : 1; if (tint > fade) fade = tint;
      const sb = satBoost * fade + (1 - fade) * keepHue;
      let r = L2 + (nr * s - L2) * sb, g = L2 + (ng * s - L2) * sb, b = L2 + (nb * s - L2) * sb;
      if (m > 0.01) {                                             // photos, highlighter, printed blocks: natural tones
        const e = magic ? 1.04 : 1.0; let pr = Math.min(1, nr * e), pg = Math.min(1, ng * e), pb = Math.min(1, nb * e);
        if (magic && !eco) {                                      // colour scan look: richer tone, livelier colour
          const mx = pr > pg ? (pr > pb ? pr : pb) : (pg > pb ? pg : pb), mn = pr < pg ? (pr < pb ? pr : pb) : (pg < pb ? pg : pb);
          const Lm = .299 * pr + .587 * pg + .114 * pb, Lt = Lm > 0 ? Math.pow(Lm, 1.12) : 0, k = Lm > 1e-4 ? Lt / Lm : 0;
          const v = 1 + 0.45 * (1 - (mx > 1e-3 ? (mx - mn) / mx : 0));
          pr = Lt + (pr * k - Lt) * v; pg = Lt + (pg * k - Lt) * v; pb = Lt + (pb * k - Lt) * v; }
        const pw = panel ? rowP[x] : 0;
        if (magic && pw > 0.01) {                                 // text on a flat panel: as crisp as on paper
          const q = L / Math.max(0.05, rowV[x]);
          if (q < 0.92) { const d = 1 - q; let wk = (d - 0.08) / 0.12; wk = wk < 0 ? 0 : wk > 1 ? 1 : wk; wk = wk * wk * (3 - 2 * wk);
            const f = 1 - wk * (d * 2.4 > 1 ? 1 : d * 2.4), s2 = 1 + ((q > 1e-3 ? f / q : 0) - 1) * pw;
            pr *= s2; pg *= s2; pb *= s2; } }
        r += (pr - r) * m; g += (pg - g) * m; b += (pb - b) * m; }
      if (eco) { const y = 1 - (1 - (.299 * r + .587 * g + .114 * b)) * 0.55; r = g = b = y; }   // grey ink, less toner
      data[i] = r <= 0 ? 0 : r >= 1 ? 255 : (r * 255 + .5) | 0;
      data[i + 1] = g <= 0 ? 0 : g >= 1 ? 255 : (g * 255 + .5) | 0;
      data[i + 2] = b <= 0 ? 0 : b >= 1 ? 255 : (b * 255 + .5) | 0;
    }
  }
}

function _applyMagicPro(data,w,h){
  // A grey photograph on a white PDF page, a colour card, or an image that
  // is mostly picture: keep the tone-preserving treatment.
  if(_scanPhotoFrame(data,w,h)||_isColourCard(data,w,h)){_applyMagicProLegacy(data,w,h);return;}
  const field=_paperField(data,w,h);
  // An ID-card-shaped scan with a tinted security background keeps its colours.
  // A card's security print leaves fine faint texture all over it; a printed
  // page under warm light is tinted too, but its paper is smooth.
  const ar=Math.max(w,h)/Math.max(1,Math.min(w,h)),idCard=field&&ar>1.45&&ar<1.75&&field.tinted2>0.2&&_faintShare(data,w,h,field)>0.055;
  // A book cover or certificate printed in a broad colour keeps it, as a
  // colour scan (the paper-flattening below would turn that colour white).
  if(field&&field.colourBlock&&!idCard){_applyMagicProLegacy(data,w,h);_colourScanTone(data,w,h);return;}
  if(!field||idCard||field.covered>0.55||field.tinted>0.25){_applyMagicProLegacy(data,w,h);return;}
  _applyPaperTone(data,w,h,field,'magic');
}
/* Colour scan look for a printed cover or certificate: the lightest paper
   becomes white, the darkest print near black, colours a little livelier
   (a washed-out photo of a blue cover comes back blue, not grey). */
function _colourScanTone(data,w,h){
  const n=w*h,step=Math.max(1,Math.floor(n/60000)),Ls=[];
  for(let p=0;p<n;p+=step){const i=p*4;Ls.push(.299*data[i]+.587*data[i+1]+.114*data[i+2]);}
  Ls.sort((a,b)=>a-b);const lo=Ls[Math.floor(Ls.length*.005)],hiL=Ls[Math.floor(Ls.length*.95)];
  // white point per channel from the lightest paper (keeps white white, removes a cast)
  let sr=0,sg=0,sb=0,c=0;for(let p=0;p<n;p+=step){const i=p*4,L=.299*data[i]+.587*data[i+1]+.114*data[i+2];if(L>=hiL){sr+=data[i];sg+=data[i+1];sb+=data[i+2];c++;}}
  if(!c||hiL-lo<40)return;
  const wr=sr/c,wg=sg/c,wb=sb/c,b0=Math.max(0,lo-4),lut=k=>{const a=new Float32Array(256),wp=[wr,wg,wb][k];for(let v=0;v<256;v++){let t=(v-b0)/Math.max(30,wp-b0);t=t<0?0:t>1?1:t;a[v]=t;}return a;};
  const R=lut(0),G=lut(1),B=lut(2),sat=1.25;
  for(let i=0;i<data.length;i+=4){let r=R[data[i]],g=G[data[i+1]],b=B[data[i+2]];const L=.299*r+.587*g+.114*b,k=sat*(1-Math.pow(L,6)*.6);
    r=L+(r-L)*k;g=L+(g-L)*k;b=L+(b-L)*k;
    data[i]=r<=0?0:r>=1?255:(r*255+.5)|0;data[i+1]=g<=0?0:g>=1?255:(g*255+.5)|0;data[i+2]=b<=0?0:b>=1?255:(b*255+.5)|0;}
}
/* Share of the open paper that is faintly marked (6-30 % darker than the
   paper level), measured on ~1100 px blocks so preview and export agree. */
function _faintShare(data,w,h,field){
  const {sw,sh,maps,mask}=field,bs=Math.max(1,Math.round(Math.max(w,h)/1100)),kx=(sw-1)/Math.max(1,w-1),ky=(sh-1)/Math.max(1,h-1);let faint=0,tot=0;
  for(let y=0;y+bs<=h;y+=bs*2){const q0=Math.round((y+bs/2)*ky)*sw;
    for(let x=0;x+bs<=w;x+=bs*2){const q=q0+Math.round((x+bs/2)*kx);if(mask[q]>0.3)continue;
      let L=0;for(let yy=y;yy<y+bs;yy++)for(let xx=x,i=(yy*w+x)*4;xx<x+bs;xx++,i+=4)L+=.299*data[i]+.587*data[i+1]+.114*data[i+2];
      const d=1-L/(bs*bs)/Math.max(24,.299*maps[0][q]+.587*maps[1][q]+.114*maps[2][q]);tot++;if(d>0.07&&d<=0.3)faint++;}}
  return tot?faint/tot:0;
}
/* Broad, varied colour across the sheet (security card, certificate art). */
function _isColourCard(data,w,h){
  const s=Math.min(1,200/Math.max(w,h)),sw=Math.max(1,Math.round(w*s)),sh=Math.max(1,Math.round(h*s)),n=sw*sh;let colored=0;const cr=new Float32Array(n),cg=new Float32Array(n);
  for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){const i=(Math.min(h-1,Math.floor((y+.5)*h/sh))*w+Math.min(w-1,Math.floor((x+.5)*w/sw)))*4,r=data[i],g=data[i+1],b=data[i+2],hi=Math.max(r,g,b),lo=Math.min(r,g,b),p=y*sw+x,sum=Math.max(1,r+g+b);
    cr[p]=r/sum;cg[p]=g/sum;if(hi>60&&(hi-lo)/Math.max(1,hi)>.10)colored++;}
  // chroma spread of the middle 70 %: one light cast gives one chroma, card art gives many
  const spread=a=>{const v=Array.from(a).sort((p,q)=>p-q);return v[Math.floor(n*.85)]-v[Math.floor(n*.15)];};
  _isColourCard.last={colored:colored/n,spread:spread(cr)+spread(cg)};
  return colored/n>.45&&spread(cr)+spread(cg)>.045;
}
function _applyMagicProLegacy(data,w,h,isolated=false){
  const frame=!isolated&&_scanPhotoFrame(data,w,h);
  if(frame){
    const pixels=new Uint8ClampedArray(frame.width*frame.height*4);
    for(let y=0;y<frame.height;y++){const start=((y+frame.y)*w+frame.x)*4;pixels.set(data.subarray(start,start+frame.width*4),y*frame.width*4);}
    _applyMagicProLegacy(pixels,frame.width,frame.height,true);
    for(let y=0;y<frame.height;y++)data.set(pixels.subarray(y*frame.width*4,(y+1)*frame.width*4),((y+frame.y)*w+frame.x)*4);
    return;
  }
  const scale=Math.min(1,384/Math.max(w,h)),sw=Math.max(1,Math.round(w*scale)),sh=Math.max(1,Math.round(h*scale)),n=sw*sh;
  const channels=[new Uint8Array(n),new Uint8Array(n),new Uint8Array(n)],gray=new Uint8Array(n);
  for(let sy=0;sy<sh;sy++)for(let sx=0;sx<sw;sx++){
    const x0=Math.floor(sx*w/sw),x1=Math.max(x0+1,Math.floor((sx+1)*w/sw)),y0=Math.floor(sy*h/sh),y1=Math.max(y0+1,Math.floor((sy+1)*h/sh)),sum=[0,0,0];let count=0;
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=(y*w+x)*4;for(let k=0;k<3;k++)sum[k]+=data[i+k];count++;}
    const p=sy*sw+sx;for(let k=0;k<3;k++)channels[k][p]=Math.round(sum[k]/count);gray[p]=Math.round(.299*channels[0][p]+.587*channels[1][p]+.114*channels[2][p]);
  }
  const radius=Math.max(2,Math.round(Math.min(sw,sh)*.022)),blur=Math.max(2,Math.round(Math.min(sw,sh)*.026));
  const maps=channels.map(ch=>_fastBlur(_fastDilate(ch,sw,sh,radius),sw,sh,blur));
  const bgGray=new Uint8Array(n),darkMask=new Uint8Array(n);let colored=0,sr=0,sg=0,srr=0,sgg=0;
  for(let p=0;p<n;p++){
    const r=maps[0][p],g=maps[1][p],b=maps[2][p],hi=Math.max(r,g,b),lo=Math.min(r,g,b);bgGray[p]=.299*r+.587*g+.114*b;
    darkMask[p]=gray[p]<bgGray[p]*.83?255:0;
    if((hi-lo)/Math.max(1,hi)>.055)colored++;
    const rg=g-r,gb=g-b;sr+=rg;sg+=gb;srr+=rg*rg;sgg+=gb*gb;
  }
  // Broad varied colour belongs to the document (e.g. a security card), while
  // a uniform warm light cast on plain paper can still be corrected.
  // Trim colour outliers so a thin red table edge cannot classify an entire
  // warm-lit white page as a coloured card.
  const spread=channel=>{
    const hist=new Uint32Array(511);for(let p=0;p<n;p++)hist[maps[1][p]-maps[channel][p]+255]++;
    let count=0,sum=0,squares=0,position=0;
    for(let v=0;v<hist.length;v++){const end=position+hist[v],take=Math.max(0,Math.min(end,n*.85)-Math.max(position,n*.15));position=end;count+=take;sum+=(v-255)*take;squares+=(v-255)**2*take;}
    return count?Math.max(0,squares/count-(sum/count)**2):0;
  };
  const colorVariance=spread(0)+spread(2);
  const colorDocument=colored/n>.30&&colorVariance>8;
  const sortedPaper=Uint8Array.from(bgGray).sort();
  const photoPaper=Math.max(70,sortedPaper[Math.min(n-1,Math.floor(n*.90))]);
  const colorMask=new Uint8Array(n);
  if(colorVariance>8)for(let p=0;p<n;p++){
    const hi=Math.max(channels[0][p],channels[1][p],channels[2][p]),lo=Math.min(channels[0][p],channels[1][p],channels[2][p]);
    colorMask[p]=(hi-lo)/Math.max(1,hi)>.055?255:0;
  }
  const colorDensity=_fastBlur(colorMask,sw,sh,Math.max(4,radius));
  const density=_fastBlur(darkMask,sw,sh,Math.max(4,Math.round(Math.min(sw,sh)*.035)));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const fx=x/Math.max(1,w-1)*(sw-1),fy=y/Math.max(1,h-1)*(sh-1),i=(y*w+x)*4;
    const r=data[i],g=data[i+1],b=data[i+2];
    const br=Math.max(40,_bilinearSample(maps[0],sw,sh,fx,fy)),bg=Math.max(40,_bilinearSample(maps[1],sw,sh,fx,fy)),bb=Math.max(40,_bilinearSample(maps[2],sw,sh,fx,fy));
    const paper=Math.max(40,_bilinearSample(bgGray,sw,sh,fx,fy)),lum=.299*r+.587*g+.114*b;
    const nr=Math.min(1.15,r/br),ng=Math.min(1.15,g/bg),nb=Math.min(1.15,b/bb),nl=.299*nr+.587*ng+.114*nb;
    const tone=255*Math.pow(Math.min(1,nl),1.85)/Math.max(.001,nl);
    // Large connected tonal areas are usually photographs, seals or card art;
    // avoid posterizing them through a paper/ink curve.
    const localDensity=_bilinearSample(density,sw,sh,fx,fy)/255;
    const photo=Math.max(0,Math.min(1,(localDensity-.23)/.34));
    const localColor=_bilinearSample(colorDensity,sw,sh,fx,fy)/255;
    const protection=Math.max(photo,colorDocument ? .88 : 0,Math.max(0,Math.min(1,(localColor-.35)/.45)));
    // A photographic area must share one exposure gain. Dividing each pixel
    // by its own local maximum flattens facial shading and smooth gradients.
    const gain=Math.min(2.4,250/photoPaper),normalizedLum=Math.min(1,lum*gain/255),photoLum=255*Math.pow(normalizedLum,.96);
    const photoGain=photoLum/Math.max(1,lum);
    data[i]=_clamp(Math.min(255,nr*tone)*(1-protection)+Math.min(255,r*photoGain)*protection);
    data[i+1]=_clamp(Math.min(255,ng*tone)*(1-protection)+Math.min(255,g*photoGain)*protection);
    data[i+2]=_clamp(Math.min(255,nb*tone)*(1-protection)+Math.min(255,b*photoGain)*protection);
  }
}


/* ── 3. LIGHTEN (JS) ─────────────────────────────────────────── */
function _applyLighten(data, w, h) {
  if (_fieldTone(data, w, h, 'lighten')) return;
  const r  = Math.max(40, Math.round(Math.min(w, h) / 6));
  const bg = _buildLocalMean(data, w, h, r);
  for (let i = 0, px = 0; i < data.length; i += 4, px++) {
    const f = Math.min(2.0, 200 / Math.max(bg[px], 40));
    data[i]   = _clamp(data[i]   * f);
    data[i+1] = _clamp(data[i+1] * f);
    data[i+2] = _clamp(data[i+2] * f);
  }
  for (let i = 0; i < data.length; i += 4) {
    data[i]   = _clamp(255 * Math.pow(data[i]   / 255, 0.55));
    data[i+1] = _clamp(255 * Math.pow(data[i+1] / 255, 0.55));
    data[i+2] = _clamp(255 * Math.pow(data[i+2] / 255, 0.55));
  }
}

/* ── 4. NO SHADOW (JS Fallback) ──────────────────────────────── */
function _applyNoShadow(data, w, h) {
  if (_noShadowField(data, w, h)) return;
  const scale = 4;
  const sW = Math.max(8, Math.floor(w / scale));
  const sH = Math.max(8, Math.floor(h / scale));
  const sTotal = sW * sH;

  const sR = new Uint8Array(sTotal);
  const sG = new Uint8Array(sTotal);
  const sB = new Uint8Array(sTotal);

  for (let sy = 0; sy < sH; sy++) {
    const srcY = Math.min(h - 1, sy * scale);
    const rowOffset = srcY * w;
    const sRowOffset = sy * sW;
    for (let sx = 0; sx < sW; sx++) {
      const srcX = Math.min(w - 1, sx * scale);
      const idx = (rowOffset + srcX) * 4;
      const sIdx = sRowOffset + sx;
      sR[sIdx] = data[idx];
      sG[sIdx] = data[idx + 1];
      sB[sIdx] = data[idx + 2];
    }
  }

  const dR = _fastDilate(sR, sW, sH, 4);
  const dG = _fastDilate(sG, sW, sH, 4);
  const dB = _fastDilate(sB, sW, sH, 4);

  const bR = _fastBlur(dR, sW, sH, 6);
  const bG = _fastBlur(dG, sW, sH, 6);
  const bB = _fastBlur(dB, sW, sH, 6);

  for (let y = 0; y < h; y++) {
    const sy = Math.min(sH - 1, Math.floor(y / scale));
    const sRowOffset = sy * sW;
    const rowOffset = y * w;

    for (let x = 0; x < w; x++) {
      const sx = Math.min(sW - 1, Math.floor(x / scale));
      const sIdx = sRowOffset + sx;
      const idx = (rowOffset + x) * 4;

      const rIn = data[idx];
      const gIn = data[idx + 1];
      const bIn = data[idx + 2];

      const bgR = Math.max(bR[sIdx], 30);
      const bgG = Math.max(bG[sIdx], 30);
      const bgB = Math.max(bB[sIdx], 30);

      const rNorm = Math.min(255, (rIn / bgR) * 240);
      const gNorm = Math.min(255, (gIn / bgG) * 240);
      const bNorm = Math.min(255, (bIn / bgB) * 240);

      data[idx]     = _clamp(rNorm);
      data[idx + 1] = _clamp(gNorm);
      data[idx + 2] = _clamp(bNorm);
    }
  }
}

/* ── 5. B&W (CamScanner Adaptive Scan) ───────────────────────── */
function _applyBW(data, w, h) {
  const scale = 4;
  const sW = Math.max(8, Math.floor(w / scale));
  const sH = Math.max(8, Math.floor(h / scale));
  const sTotal = sW * sH;
  const sGray = new Uint8Array(sTotal);

  for (let sy = 0; sy < sH; sy++) {
    const srcY = Math.min(h - 1, sy * scale);
    const rowOffset = srcY * w;
    const sRowOffset = sy * sW;
    for (let sx = 0; sx < sW; sx++) {
      const srcX = Math.min(w - 1, sx * scale);
      const idx = (rowOffset + srcX) * 4;
      sGray[sRowOffset + sx] = Math.round(0.299 * data[idx] + 0.587 * data[idx+1] + 0.114 * data[idx+2]);
    }
  }

  const dGray = _fastDilate(sGray, sW, sH, 4);
  const bGray = _fastBlur(dGray, sW, sH, 6);

  for (let y = 0; y < h; y++) {
    const sy = Math.min(sH - 1, Math.floor(y / scale));
    const sRowOffset = sy * sW;
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(sW - 1, Math.floor(x / scale));
      const sIdx = sRowOffset + sx;
      const idx = (rowOffset + x) * 4;

      const bg = Math.max(bGray[sIdx], 25);
      const lum = 0.299 * data[idx] + 0.587 * data[idx+1] + 0.114 * data[idx+2];
      const thresh = bg * 0.72;
      const v = lum < thresh ? 0 : 255;
      data[idx] = data[idx+1] = data[idx+2] = v;
    }
  }
}

/* ── 6. B&W SOFT (CamScanner B&W 2 — Smooth Grayscale Document) ─ */
function _applyBWSoft(data, w, h) {
  const scale = 4;
  const sW = Math.max(8, Math.floor(w / scale));
  const sH = Math.max(8, Math.floor(h / scale));
  const sTotal = sW * sH;
  const sGray = new Uint8Array(sTotal);

  for (let sy = 0; sy < sH; sy++) {
    const srcY = Math.min(h - 1, sy * scale);
    const rowOffset = srcY * w;
    const sRowOffset = sy * sW;
    for (let sx = 0; sx < sW; sx++) {
      const srcX = Math.min(w - 1, sx * scale);
      const idx = (rowOffset + srcX) * 4;
      sGray[sRowOffset + sx] = Math.round(0.299 * data[idx] + 0.587 * data[idx+1] + 0.114 * data[idx+2]);
    }
  }

  const dGray = _fastDilate(sGray, sW, sH, 4);
  const bGray = _fastBlur(dGray, sW, sH, 6);

  for (let y = 0; y < h; y++) {
    const sy = Math.min(sH - 1, Math.floor(y / scale));
    const sRowOffset = sy * sW;
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(sW - 1, Math.floor(x / scale));
      const sIdx = sRowOffset + sx;
      const idx = (rowOffset + x) * 4;

      const bg = Math.max(bGray[sIdx], 25);
      const lum = 0.299 * data[idx] + 0.587 * data[idx+1] + 0.114 * data[idx+2];
      const lumaIn = (lum / bg) * 255;

      let lumaOut;
      if (lumaIn >= 198) {
        lumaOut = 255;
      } else if (lumaIn <= 110) {
        lumaOut = (lumaIn / 110) * 10;
      } else {
        const t = (lumaIn - 110) / (198 - 110);
        lumaOut = 10 + t * t * (3 - 2 * t) * (255 - 10);
      }
      const v = _clamp(lumaOut);
      data[idx] = data[idx+1] = data[idx+2] = v;
    }
  }
}

/* ── 7. GRAYSCALE (JS Fallback) ──────────────────────────────── */
function _applyGrayscale(data, w, h) {
  for (let i = 0; i < data.length; i += 4) {
    const value = _clamp(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    data[i] = data[i + 1] = data[i + 2] = value;
  }
}

// Invert each color channel; preserve transparency and the original dimensions.
function _applyInvert(data) {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255 - data[i];
    data[i + 1] = 255 - data[i + 1];
    data[i + 2] = 255 - data[i + 2];
  }
}

/* ── REMOVE HANDWRITING (JS) ─────────────────────────────────────
   A blank copy of a ruled page (notebook, register, graph paper), the way a
   scanning app makes one: everything but the ruling goes, and the ruling is
   redrawn clean along the lines found in the photo, so it stays whole where
   words crossed it and straight where the dewarp straightened the page.
   Other pages are left as a clean Smart Clean scan: on a printed page, writing
   cannot be told apart from print safely, and printed text must never be
   lost. Returns 'ruling', 'table' (a printed form or table: left alone) or
   'none'. */
function _applyRemoveHandwriting(data, w, h) {
  const SL = typeof ScanLines !== 'undefined' ? ScanLines : null;
  const photo = new Uint8ClampedArray(data);
  _applyMagicPro(data, w, h);                                   // the clean colour scan is the base
  if (!SL || w < 80 || h < 80) return 'none';
  const n = w * h;
  // 1) the ruling, found on a small copy of the photo
  const s = Math.min(1, 600 / w), lw = Math.max(40, Math.round(w * s)), lh = Math.max(40, Math.round(h * s));
  const g = new Float32Array(lw * lh), c = new Float32Array(lw * lh), k = new Float32Array(lw * lh);
  for (let y = 0; y < h; y++) { const row = Math.min(lh - 1, Math.floor(y * s)) * lw;
    for (let x = 0; x < w; x++) { const q = row + Math.min(lw - 1, Math.floor(x * s)), i = (y * w + x) * 4, r = photo[i], gg = photo[i + 1], b = photo[i + 2];
      const mx = r > gg ? (r > b ? r : b) : (gg > b ? gg : b), mn = r < gg ? (r < b ? r : b) : (gg < b ? gg : b);
      g[q] += .299 * r + .587 * gg + .114 * b; c[q] += mx ? (mx - mn) / mx : 0; k[q]++; } }
  for (let q = 0; q < g.length; q++) { g[q] /= Math.max(1, k[q]); c[q] /= Math.max(1, k[q]); }
  const found = SL.find(g, lw, lh, { chroma: c, minShare: 0.3 });
  const fam = (list, v) => {
    const L = list.map(l => ({ v, pts: l.pts.map(p => [p[0] / s, p[1] / s]), thick: l.thick / s, len: l.len }));
    const long = L.filter(l => l.len >= 0.5), pos = long.map(l => l.pts.reduce((a, p) => a + p[1], 0) / l.pts.length).sort((a, b) => a - b), gaps = [];
    for (let i = 1; i < pos.length; i++) gaps.push(pos[i] - pos[i - 1]);
    const med = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1] || 0;
    const periodic = long.length >= 4 && med > 0 && gaps.filter(d => Math.abs(d - med) <= med * 0.3).length >= gaps.length * 0.6;
    const along = v ? h : w, across = v ? w : h, tile = along / 12;
    for (let i = L.length - 1; i >= 0; i--) { const l = L[i], m = l.pts.reduce((a, p) => a + p[1], 0) / l.pts.length;
      if (m < across * 0.025 || m > across * 0.975 || (v && !periodic && l.len < 0.5)) L.splice(i, 1); }
    for (const l of L) {
      const a0 = l.pts[0][0], a1 = l.pts[l.pts.length - 1][0];
      l.from = periodic && l.len >= 0.5 ? 0 : Math.max(0, a0 - tile / 2); l.to = periodic && l.len >= 0.5 ? along - 1 : Math.min(along - 1, a1 + tile / 2);
    }
    // how much of the sheet the long lines cover, across and along
    const kept = L.filter(l => l.len >= 0.5), kp = kept.map(l => l.pts.reduce((a, p) => a + p[1], 0) / l.pts.length).sort((a, b) => a - b);
    return { L, periodic, long: long.length, lo: pos.length ? pos[0] : 0, hi: pos.length ? pos[pos.length - 1] : 0, gap: med,
      cover: kp.length > 1 ? (kp[kp.length - 1] - kp[0]) / across : 0, span: kept.length ? kept.reduce((a, l) => a + l.len, 0) / kept.length : 0 };
  };
  const R = fam(found.rows, false), C = fam(found.cols, true);
  // A ruled page: many evenly spaced lines across most of the sheet (a form
  // with a few table rows does not qualify), or a full grid.
  const ruled = (R.periodic && R.long >= 12 && R.cover * R.span >= 0.5) || (R.periodic && C.periodic && R.long >= 8 && C.long >= 8);
  if (!ruled) return 'none';
  // A printed form or table has columns inside the page, not only margins
  // at its edges, and its printed words must stay: it is left alone. Graph
  // paper, whose columns are spaced like its rows, is ruling.
  const graph = C.periodic && C.long >= 8 && Math.abs(C.gap - R.gap) <= R.gap * 0.25;
  if (!graph) {
    const xs = C.L.filter(l => l.len >= 0.5).map(l => l.pts.reduce((a, p) => a + p[1], 0) / l.pts.length / w).filter(x => x > 0.06 && x < 0.94).sort((a, b) => a - b);
    let inner = 0; for (let i = 0; i < xs.length; i++) if (!i || xs[i] - xs[i - 1] > 0.04) inner++;
    if (inner >= 3) return 'table';
  }
  const med = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
  // least squares c0 + c1 t + c2 t^2, with t the place along the line as a
  // share of the page, counted from the middle
  const fitPoly = (pts, deg, along) => {
    const N = deg + 1, A = new Float64Array(N * N), b = new Float64Array(N);
    for (const [a, c] of pts) { const t = (a - along / 2) / along, pw = [1, t, t * t]; for (let i = 0; i < N; i++) { b[i] += pw[i] * c; for (let j = 0; j < N; j++) A[i * N + j] += pw[i] * pw[j]; } }
    for (let i = 0; i < N; i++) { let piv = i; for (let r = i + 1; r < N; r++) if (Math.abs(A[r * N + i]) > Math.abs(A[piv * N + i])) piv = r; if (Math.abs(A[piv * N + i]) < 1e-9) return null;
      for (let c = 0; c < N; c++) { const t = A[i * N + c]; A[i * N + c] = A[piv * N + c]; A[piv * N + c] = t; } const t = b[i]; b[i] = b[piv]; b[piv] = t;
      for (let r = 0; r < N; r++) if (r !== i) { const f = A[r * N + i] / A[i * N + i]; for (let c = i; c < N; c++) A[r * N + c] -= f * A[i * N + c]; b[r] -= f * b[i]; } }
    const co = [0, 0, 0]; for (let i = 0; i < N; i++) co[i] = b[i] / A[i * N + i]; return co; };
  const valueAt = (co, a, along) => { const t = (a - along / 2) / along; return co[0] + co[1] * t + co[2] * t * t; };
  // a smooth shape for each line, a gentle curve at most; points pulled off
  // the line (a word sitting on it, the curl at the page edge) are left out
  const tol = Math.max(2, 1.5 / s);
  for (const F of [R, C]) for (const l of F.L) {
    const along = l.v ? h : w; let fit = l.pts;
    // a point is judged by the curve through all the others: a stray one at
    // the end of a line cannot hide by bending the curve towards itself
    for (let round = 0; round < 2 && fit.length >= 5; round++) {
      const loo = fit.map((p, i) => { const c = fitPoly(fit.filter((q, j) => j !== i), 2, along); return c ? Math.abs(p[1] - valueAt(c, p[0], along)) : 0; });
      const thr = Math.max(tol * 2, 4 * med(loo)), keep = fit.filter((p, i) => loo[i] <= thr);
      if (keep.length === fit.length || keep.length < 4) break;
      fit = keep;
    }
    l.along = along; l.fit = fit; l.co = fit.length >= 2 ? fitPoly(fit, fit.length >= 5 ? 2 : 1, along) : null;
  }
  // A ruling is printed as one family. Each line takes the shape of its
  // neighbours, so one bent by a word does not stand out, and lines hidden
  // under heavy writing (a bold heading, a scribble) are put back where the
  // ruling's own spacing says they are.
  for (const F of [R, C]) {
    if (!F.periodic) continue;
    const ls = F.L.filter(l => l.len >= 0.5 && l.co).sort((a, b) => a.co[0] - b.co[0]);
    if (ls.length < 4) continue;
    const c1 = ls.map(l => l.co[1]), c2 = ls.map(l => l.co[2]);
    ls.forEach((l, i) => { const lo = Math.max(0, i - 2), hi = Math.min(ls.length, i + 3), k1 = med(c1.slice(lo, hi)), k2 = med(c2.slice(lo, hi));
      l.co = [med(l.fit.map(([a, c]) => { const t = (a - l.along / 2) / l.along; return c - k1 * t - k2 * t * t; })), k1, k2]; });
    ls.sort((a, b) => a.co[0] - b.co[0]);
    const d = []; for (let i = 1; i < ls.length; i++) d.push(ls[i].co[0] - ls[i - 1].co[0]);
    // the spacing changes slowly down a page shot at an angle: follow it
    const g0 = med(d), one = [];
    for (let i = 0; i < d.length; i++) if (d[i] >= g0 * 0.7 && d[i] <= g0 * 1.35) one.push([(ls[i].co[0] + ls[i + 1].co[0]) / 2, d[i]]);
    let gapAt = () => g0;
    if (one.length >= 4) { const mx = one.reduce((a, p) => a + p[0], 0) / one.length, my = one.reduce((a, p) => a + p[1], 0) / one.length;
      let sxy = 0, sxx = 0; for (const [x, y] of one) { sxy += (x - mx) * (y - my); sxx += (x - mx) * (x - mx); }
      const k = sxx ? sxy / sxx : 0; gapAt = y => Math.max(g0 * 0.6, Math.min(g0 * 1.6, my + k * (y - mx))); }
    for (let i = 0; i < d.length; i++) {
      const A = ls[i], B = ls[i + 1], r = d[i] / gapAt((A.co[0] + B.co[0]) / 2), k = Math.round(r);
      if (k < 2 || k > 8 || Math.abs(r - k) > 0.25 + 0.05 * k) continue;
      for (let j = 1; j < k; j++) F.L.push({ v: A.v, along: A.along, pts: [], fit: [], added: true, len: Math.min(A.len, B.len), thick: (A.thick + B.thick) / 2,
        from: Math.min(A.from, B.from), to: Math.max(A.to, B.to), co: [0, 1, 2].map(q => A.co[q] + (B.co[q] - A.co[q]) * j / k) });
    }
  }
  // the two lines of a double margin run side by side: one shape for both
  if (!C.periodic) { const ms = C.L.filter(l => l.co && l.len >= 0.5).sort((a, b) => b.fit.length - a.fit.length);
    for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) { const A = ms[i], B = ms[j];
      if (B.twin || A.twin || Math.abs(A.co[0] - B.co[0]) > w * 0.04) continue; B.twin = true;
      B.co = [med(B.fit.map(([a, c]) => { const t = (a - B.along / 2) / B.along; return c - A.co[1] * t - A.co[2] * t * t; })), A.co[1], A.co[2]]; } }
  // Margins and grid columns are printed square to the ruling. When the rows
  // run level (the page was straightened), a column still leaning in the
  // photo (the page was not shot square) is drawn upright where it crosses
  // the middle of the ruling, as it is on the paper.
  if (R.periodic) { const rl = R.L.filter(l => l.co && l.len >= 0.5);
    if (rl.length >= 4 && Math.abs(med(rl.map(l => l.co[1]))) < w * 0.02) { const mid = (R.lo + R.hi) / 2;
      for (const l of C.L) if (l.co && (C.periodic || l.len >= 0.5)) l.upright = valueAt(l.co, mid, l.along); } }
  // Lines run only across the ruled area: a margin or a grid column stops
  // where the ruling stops (not into the desk or a cover above the page),
  // and a margin runs the whole height of the ruling, as it is printed.
  if (R.periodic) { const lo = R.lo - R.gap * 0.6, hi = R.hi + R.gap * 0.6;
    for (const l of C.L) { if (!C.periodic && l.len >= 0.5) { l.seen = [Math.max(l.from, lo), Math.min(l.to, hi)]; l.from = lo; l.to = hi; } else { l.from = Math.max(l.from, lo); l.to = Math.min(l.to, hi); } } }
  if (C.periodic && R.periodic) for (const l of R.L) { l.from = Math.max(l.from, C.lo - C.gap * 0.6); l.to = Math.min(l.to, C.hi + C.gap * 0.6); }
  // on a regular ruling, short odd lines are page edges or stray strokes
  const lines = R.L.filter(l => !R.periodic || l.len >= 0.5).concat(C.L.filter(l => !C.periodic || l.len >= 0.5)).filter(l => l.to - l.from > 8);
  for (const l of lines) { const co = l.co, along = l.along; l.pos = co ? (a => valueAt(co, a, along)) : (a => SL.at(l, a)); }
  // 2) each line's own thickness and colour, measured on the clean scan
  const Yof = i => .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2];
  for (const l of lines) {
    const S = [], span = Math.ceil(l.thick + 3), [m0, m1] = l.seen || [l.from, l.to];   // measured where it was seen
    for (let j = 0; j < 48; j++) {
      const a = Math.round(m0 + (m1 - m0) * (j + 0.5) / 48), cc = l.pos(a); let cnt = 0, best = 256, bi = -1;
      for (let q = Math.round(cc - span); q <= Math.round(cc + span); q++) {
        const x = l.v ? q : a, y = l.v ? a : q; if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = (y * w + x) * 4, Y = Yof(i); if (Y < 175) cnt++; if (Y < best) { best = Y; bi = i; }
      }
      if (cnt) S.push([cnt, bi]);
    }
    S.sort((a, b) => a[0] - b[0]);
    const typical = S.slice(0, Math.max(1, Math.ceil(S.length * 0.7)));          // crossings by words are the thick ones
    const t = typical.length ? typical[typical.length >> 1][0] : 0;
    l.width = Math.max(1.3, Math.min(l.thick * 1.6 + 2, t || l.thick * 0.8));
    const cr = [], cg = [], cb = []; for (const [, i] of typical) { if (i < 0) continue; cr.push(data[i]); cg.push(data[i + 1]); cb.push(data[i + 2]); }
    const md = a => a.sort((x, y) => x - y)[a.length >> 1];
    l.rgb = cr.length >= 5 ? [md(cr), md(cg), md(cb)] : [110, 115, 125];
    l.weak = S.length < 12 || (l.v && !C.periodic && S.length < 30);           // faint, or a lone down-stroke run
  }
  // a ruling is printed in one width and one colour: words crossing a line
  // must not make that line look thicker or darker than the rest
  for (const F of [R, C]) {
    if (!F.periodic) continue; const m = F.L.filter(l => l.rgb && !l.weak); if (m.length < 3) continue;
    const md = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
    const W = md(m.map(l => l.width)), rgb = [0, 1, 2].map(k => md(m.map(l => l.rgb[k])));
    for (const l of F.L) { l.width = W; l.rgb = rgb; }
    // a margin is drawn with the same pen as the ruling: the shadow of the
    // binding or the second line of a double margin must not fatten it
    if (F === R && !C.periodic) for (const l of C.L) if (l.width) l.width = Math.min(l.width, W * 1.3);
  }
  {
    // measured along the line as photographed, drawn upright (see above)
    for (const l of lines) if (l.upright !== undefined) { const x = l.upright; l.pos = () => x; }
    for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255;
    // crisp, dark ruling (like a fresh printed page), never thinner than 2 px
    // on a 1000 px page, in the ruling's own hue
    const minW = Math.max(1.6, Math.max(w, h) / 380);
    for (const l of lines) {
      if (l.weak && (l.len < 0.5 || l.v)) continue;
      const Y0 = .299 * l.rgb[0] + .587 * l.rgb[1] + .114 * l.rgb[2], f = Y0 > 45 ? 45 / Y0 : 1;
      const half = Math.max(minW, l.width) / 2, lr = l.rgb[0] * f, lg = l.rgb[1] * f, lb = l.rgb[2] * f;
      for (let a = Math.floor(l.from); a <= Math.ceil(l.to); a++) { const cc = l.pos(a);
        for (let q = Math.floor(cc - half - 1); q <= Math.ceil(cc + half + 1); q++) {
          const cov = Math.max(0, Math.min(1, half + 0.5 - Math.abs(q - cc))); if (!cov) continue;
          const x = l.v ? q : a, y = l.v ? a : q; if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const i = (y * w + x) * 4;
          data[i] = Math.min(data[i], data[i] + (lr - data[i]) * cov); data[i + 1] = Math.min(data[i + 1], data[i + 1] + (lg - data[i + 1]) * cov); data[i + 2] = Math.min(data[i + 2], data[i + 2] + (lb - data[i + 2]) * cov);
        } } }
  }
  return 'ruling';
}

/* ── 8. ECO (JS) ─────────────────────────────────────────────── */
function _applyEco(data, w, h) {
  if (_fieldTone(data, w, h, 'eco')) return;
  const r  = Math.max(45, Math.round(Math.min(w, h) / 6));
  const bg = _buildLocalMean(data, w, h, r);
  for (let i = 0, px = 0; i < data.length; i += 4, px++) {
    const f = Math.min(2.0, 215 / Math.max(bg[px], 38));
    data[i]   = _clamp(data[i]   * f);
    data[i+1] = _clamp(data[i+1] * f);
    data[i+2] = _clamp(data[i+2] * f);
  }
  for (let i = 0; i < data.length; i += 4) {
    const g = 0.299 * data[i] + 0.587 * data[i+1] + 0.114 * data[i+2];
    data[i]   = _clamp((data[i]   * 0.4 + g * 0.6) * 1.05 + 5);
    data[i+1] = _clamp((data[i+1] * 0.4 + g * 0.6) * 1.05 + 5);
    data[i+2] = _clamp((data[i+2] * 0.4 + g * 0.6) * 1.05 + 5);
  }
}

/* ── FAST 2-PASS INTEGRAL / BOX MEAN FOR SHADOWS ─────────────── */
function _buildLocalMean(data, w, h, radius) {
  const r = Math.round(radius);
  const gray = new Float32Array(w * h);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    gray[j] = 0.299 * data[i] + 0.587 * data[i+1] + 0.114 * data[i+2];
  }

  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let sum = 0, cnt = 0;
    const row = y * w;
    for (let x = 0; x <= Math.min(r, w - 1); x++) { sum += gray[row + x]; cnt++; }
    tmp[row] = sum / cnt;
    for (let x = 1; x < w; x++) {
      if (x + r < w) { sum += gray[row + x + r]; cnt++; }
      if (x - r - 1 >= 0) { sum -= gray[row + x - r - 1]; cnt--; }
      tmp[row + x] = sum / cnt;
    }
  }

  const map = new Float32Array(w * h);
  for (let x = 0; x < w; x++) {
    let sum = 0, cnt = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) { sum += tmp[y * w + x]; cnt++; }
    map[x] = sum / cnt;
    for (let y = 1; y < h; y++) {
      if (y + r < h) { sum += tmp[(y + r) * w + x]; cnt++; }
      if (y - r - 1 >= 0) { sum -= tmp[(y - r - 1) * w + x]; cnt--; }
      map[y * w + x] = sum / cnt;
    }
  }
  return map;
}

/* ── USER ADJUSTMENTS ────────────────────────────────────────── */
function _applyAdjustments(data, br, ct, sat) {
  const brF  = br * 2.55;
  const ctF  = (ct + 100) / 100;
  const satF = (sat + 100) / 100;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i]   + brF;
    let g = data[i+1] + brF;
    let b = data[i+2] + brF;

    r = (r - 128) * ctF + 128;
    g = (g - 128) * ctF + 128;
    b = (b - 128) * ctF + 128;

    if (sat !== 0) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * satF;
      g = gray + (g - gray) * satF;
      b = gray + (b - gray) * satF;
    }

    data[i]   = _clamp(r);
    data[i+1] = _clamp(g);
    data[i+2] = _clamp(b);
  }
}

/* ── SHARPNESS (Unsharp mask via laplacian) ──────────────────── */
function _applySharpen(ctx, w, h, amount) {
  const imgData = ctx.getImageData(0, 0, w, h);
  const src = imgData.data;
  const copy = new Uint8ClampedArray(src);
  const k = amount * 0.035;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const center = copy[i + c];
        const lap = 5 * center
          - copy[i - 4 + c]
          - copy[i + 4 + c]
          - copy[(y - 1) * w * 4 + x * 4 + c]
          - copy[(y + 1) * w * 4 + x * 4 + c];
        src[i + c] = _clamp(center + k * lap);
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

/* ── THUMBNAIL RENDERING ─────────────────────────────────────── */
function renderFilterThumbnail(canvas, filterId, image) {
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  applyFilterToContext(ctx, canvas.width, canvas.height, filterId);
}

function buildFilterStrip(containerId, image, activeFilter, onSelect) {
  const container = document.getElementById(containerId);
  if (!container || !image) return;

  container.innerHTML = '';
  FILTERS.forEach(f => {
    const card = document.createElement('div');
    card.className = 'filter-card' + (f.id === activeFilter ? ' active' : '');
    card.onclick = () => {
      container.querySelectorAll('.filter-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
      if (onSelect) onSelect(f.id);
    };

    const canvas = document.createElement('canvas');
    canvas.width = 100;
    canvas.height = 70;
    card.appendChild(canvas);

    const label = document.createElement('div');
    label.className = 'fc-label';
    label.textContent = f.name;
    card.appendChild(label);

    container.appendChild(card);

    requestAnimationFrame(() => renderFilterThumbnail(canvas, f.id, image));
  });
}

/* ── HELPERS ─────────────────────────────────────────────────── */
function _clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }

// Expose globally
window.FILTERS = FILTERS;
window.applyFilterToContext = applyFilterToContext;
window.renderFilterThumbnail = renderFilterThumbnail;
window.buildFilterStrip = buildFilterStrip;
