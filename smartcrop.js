// Face-aware cropping. Finds faces (browser FaceDetector if present, else MediaPipe face detector),
// then places the photo so every head is fully inside the frame, with as little zoom as possible.
const Smart = (() => {
  const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
  const MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
  let det = null, detP = null;

  function nativeDet() {
    try { if ("FaceDetector" in window) return new window.FaceDetector({ fastMode: false, maxDetectedFaces: 20 }); } catch (e) {}
    return null;
  }
  async function mpDet() {
    const vision = await import(MP + "/vision_bundle.mjs");
    const files = await vision.FilesetResolver.forVisionTasks(MP + "/wasm");
    return vision.FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL, delegate: "CPU" }, runningMode: "IMAGE", minDetectionConfidence: 0.55,
    });
  }
  function getDet() {
    if (!detP) {
      const n = nativeDet();
      detP = n ? Promise.resolve({ kind: "native", d: n })
        : Promise.race([mpDet().then((d) => ({ kind: "mp", d })), new Promise((r) => setTimeout(() => r(null), 25000))])
            .catch((e) => { console.warn("face detector unavailable", e); return null; });
    }
    return detP;
  }
  function iou(a, b) {
    const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]), x1 = Math.min(a[2], b[2]), y1 = Math.min(a[3], b[3]);
    const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
    const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i;
    return u ? i / Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])) : 0;
  }
  // run on a canvas region, return boxes in full-image pixels
  async function runOn(D, cv, rx, ry, rw, rh) {
    const side = D.kind === "mp" ? 640 : 1024;
    const s = Math.min(1, side / Math.max(rw, rh));
    const c = document.createElement("canvas"); c.width = Math.round(rw * s); c.height = Math.round(rh * s);
    c.getContext("2d").drawImage(cv, rx, ry, rw, rh, 0, 0, c.width, c.height);
    const out = [];
    if (D.kind === "native") {
      for (const f of await D.d.detect(c)) { const b = f.boundingBox; out.push([b.x, b.y, b.x + b.width, b.y + b.height]); }
    } else {
      for (const f of D.d.detect(c).detections) {
        const b = f.boundingBox; out.push([b.originX, b.originY, b.originX + b.width, b.originY + b.height]);
      }
    }
    return out.map((b) => [rx + b[0] / s, ry + b[1] / s, rx + b[2] / s, ry + b[3] / s]);
  }
  // all faces in the photo (whole image + overlapping tiles so small faces in group shots are found)
  async function faces(cv) {
    const D = await getDet();
    if (!D) return [];
    const W = cv.width, H = cv.height;
    let boxes = [];
    try {
      boxes = await runOn(D, cv, 0, 0, W, H);
      if (D.kind === "mp") {
        // square tiles at two sizes, 50% overlap (the model works on small square inputs)
        for (const f of [1, 0.55, 0.3]) {
          if (f === 0.3 && boxes.length) break;          // tiny tiles only when nothing found yet
          const T = Math.min(W, H) * f, st = T / 2;
          for (let y = 0; y + T <= H + 1; y += st) for (let x = 0; x + T <= W + 1; x += st) boxes.push(...(await runOn(D, cv, x, y, T, T)));
          if (W - T > 0 && (W - T) % st) for (let y = 0; y + T <= H + 1; y += st) boxes.push(...(await runOn(D, cv, W - T, y, T, T)));
          if (H - T > 0 && (H - T) % st) for (let x = 0; x + T <= W + 1; x += st) boxes.push(...(await runOn(D, cv, x, H - T, T, T)));
        }
      }
    } catch (e) { console.warn(e); return []; }
    // drop tiny / duplicate boxes
    const big = Math.max(...boxes.map((b) => b[2] - b[0]), 0);
    boxes = boxes.filter((b) => b[2] - b[0] > Math.max(big * 0.28, Math.min(W, H) * 0.02));
    boxes.sort((a, b) => (b[2] - b[0]) - (a[2] - a[0]));
    const keep = [];
    for (const b of boxes) if (!keep.some((k) => iou(k, b) > 0.4)) keep.push(b);
    return keep;
  }
  // head box = face grown to include hair, ears and chin
  function heads(fs) {
    return fs.map(([x0, y0, x1, y1]) => { const w = x1 - x0, h = y1 - y0; return [x0 - w * 0.35, y0 - h * 0.65, x1 + w * 0.35, y1 + h * 0.45]; });
  }
  function union(bs) {
    return bs.reduce((u, b) => [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])],
      [Infinity, Infinity, -Infinity, -Infinity]);
  }
  /* Draw src into a w x h box centred at (0,0).
     faceList: faces in src pixels (may be empty). focus: optional single face to zoom on (side spots). */
  function draw(ctx, src, w, h, faceList, opt = {}) {
    const W = src.width, H = src.height;
    const cover = Math.max(w / W, h / H);
    let want = faceList && faceList.length ? union(heads(faceList)) : null;
    if (opt.focus) { const [x0, y0, x1, y1] = heads([opt.focus])[0]; want = [x0 - (x1 - x0) * 0.6, y0 - (y1 - y0) * 0.3, x1 + (x1 - x0) * 0.6, y1 + (y1 - y0) * 0.9]; }
    if (want) want = [Math.max(0, want[0]), Math.max(0, want[1]), Math.min(W, want[2]), Math.min(H, want[3])];
    let s = cover * (opt.zoom || 1);
    if (opt.focus) s = Math.max(cover, Math.min(w / (want[2] - want[0]), h / (want[3] - want[1])));
    let sw = w / s, sh = h / s;
    if (want && (want[2] - want[0] > sw * 0.98 || want[3] - want[1] > sh * 0.98)) {
      // heads don't all fit in a cover crop: show more of the photo, fill the gap with a soft blurred copy
      const s2 = Math.min(w / ((want[2] - want[0]) * 1.06), h / ((want[3] - want[1]) * 1.06), cover);
      const fit = Math.min(w / W, h / H);
      s = Math.max(s2, fit);
      ctx.save(); ctx.filter = "blur(18px) brightness(0.92)";
      ctx.drawImage(src, (W - w / cover) / 2, (H - h / cover) / 2, w / cover, h / cover, -w / 2 - 20, -h / 2 - 20, w + 40, h + 40);
      ctx.restore();
      sw = w / s; sh = h / s;
    }
    // position: keep heads inside, faces around the upper third, otherwise centre
    let cx = want ? (want[0] + want[2]) / 2 : W * 0.5;
    let cy;
    if (want) {
      const fy = (want[1] + want[3]) / 2;
      cy = fy + sh * 0.12;                               // a little headroom above, more body below
      cy = Math.min(cy, want[1] + sh / 2 - sh * 0.04);    // top of heads stays inside
      cy = Math.max(cy, want[3] - sh / 2 + sh * 0.02);    // chins stay inside
    } else cy = H * 0.42;
    const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
    const sx = clamp(cx - sw / 2, Math.min(0, W - sw) , Math.max(0, W - sw));
    const sy = clamp(cy - sh / 2, Math.min(0, H - sh), Math.max(0, H - sh));
    const fx = sw > W ? (W - sw) / 2 : sx, fy = sh > H ? (H - sh) / 2 : sy;
    // map source rect (fx,fy,sw,sh) to dest; parts outside the photo are clipped automatically
    const dx = -w / 2 - 2, dy = -h / 2 - 2, kx = (w + 4) / sw, ky = (h + 4) / sh;
    const ix0 = Math.max(0, fx), iy0 = Math.max(0, fy), ix1 = Math.min(W, fx + sw), iy1 = Math.min(H, fy + sh);
    ctx.drawImage(src, ix0, iy0, ix1 - ix0, iy1 - iy0, dx + (ix0 - fx) * kx, dy + (iy0 - fy) * ky, (ix1 - ix0) * kx, (iy1 - iy0) * ky);
  }
  return { faces, draw, warm: getDet };
})();
