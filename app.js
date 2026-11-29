/* Faten frames: everything runs on this device (phone or PC). Nothing is uploaded. */
"use strict";

const NAME_AR = "د. فاتن عرفة";
const NAME_LAT = "DR. FATEN ARFA";
const FONTS = [
  { fam: "FAmiri", file: "fonts/Amiri-Bold.ttf" },
  { fam: "FPlex", file: "fonts/IBMPlexSansArabic-Bold.ttf" },
  { fam: "FTajawal", file: "fonts/Tajawal-Bold.ttf" },
  { fam: "FLalezar", file: "fonts/Lalezar-Regular.ttf" },
];
const LAT_FONT = { fam: "FInter", file: "fonts/Inter-Light.otf" };
const MAX_SIDE = 2048;

const $ = (id) => document.getElementById(id);
let FRAMES = [];
let results = [];            // {name, blob, url}
let dirHandle = null;

// ------------------------------------------------------------------ small helpers
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
function status(t) { $("status").textContent = t; }
function loadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
const imgCache = {};
function asset(path) { return imgCache[path] || (imgCache[path] = loadImg(path)); }

// IndexedDB just for keeping the chosen PC folder between visits
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("faten", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result); r.onerror = rej;
  });
}
async function kvGet(k) { try { const db = await idb(); return await new Promise((res) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); } catch (e) { return null; } }
async function kvSet(k, v) { try { const db = await idb(); db.transaction("kv", "readwrite").objectStore("kv").put(v, k); } catch (e) {} }

// ------------------------------------------------------------------ photo retouch (gentle)
function retouch(cv) {
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  const { width: W, height: H } = cv;
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  const hist = new Uint32Array(256);
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) {          // sample every 4th pixel
    const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
    hist[l]++;
    if (l > 38 && l < 217) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++; }
  }
  const tot = hist.reduce((a, b) => a + b, 0);
  const pct = (p) => { let c = 0; for (let v = 0; v < 256; v++) { c += hist[v]; if (c >= tot * p) return v; } return 255; };
  let lo = Math.min(pct(0.004), 15), hi = Math.max(pct(0.996), 230);
  const med = (pct(0.5) - lo) / Math.max(1, hi - lo);
  let gamma = med > 0.05 && med < 0.95 ? Math.log(0.47) / Math.log(med) : 1;
  gamma = Math.min(1.25, Math.max(0.75, gamma));
  // gentle white balance (limited) like the PC version
  const m = n ? [sr / n, sg / n, sb / n] : [1, 1, 1], mean = (m[0] + m[1] + m[2]) / 3;
  const gain = m.map((v) => 1 + (Math.min(1.12, Math.max(0.88, mean / Math.max(v, 1))) - 1) * 0.6);
  const lut = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
  for (let c = 0; c < 3; c++) for (let v = 0; v < 256; v++) {
    const x = Math.min(1, Math.max(0, (v * gain[c] - lo) / Math.max(1, hi - lo)));
    lut[c][v] = Math.pow(x, gamma) * 255;
  }
  for (let i = 0; i < d.length; i += 4) {
    let r = lut[0][d[i]], g = lut[1][d[i + 1]], b = lut[2][d[i + 2]];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = mx ? (mx - mn) / mx : 0;
    const k = 0.10 * (1 - s) * 2 * s;                 // vibrance: boost dull colours a little
    const l = (r + g + b) / 3;
    d[i] = r + (r - l) * k; d[i + 1] = g + (g - l) * k; d[i + 2] = b + (b - l) * k;
  }
  ctx.putImageData(img, 0, 0);
  // light sharpen (unsharp mask): blend with a blurred copy, skip tiny differences (noise)
  const bl = document.createElement("canvas"); bl.width = W; bl.height = H;
  const bc = bl.getContext("2d", { willReadFrequently: true });
  bc.filter = "blur(" + Math.max(1, Math.round(Math.max(W, H) / 1400)) + "px)";
  bc.drawImage(cv, 0, 0);
  const bd = bc.getImageData(0, 0, W, H).data;
  if (bd.length === d.length) {
    for (let i = 0; i < d.length; i++) {
      if ((i & 3) === 3) continue;
      const diff = d[i] - bd[i];
      if (diff > 3 || diff < -3) d[i] = d[i] + diff * 0.6;
    }
    ctx.putImageData(img, 0, 0);
  }
  return cv;
}

async function readPhoto(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch (e) { const u = URL.createObjectURL(file); bmp = await loadImg(u); }
  const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas");
  cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
  cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
  return retouch(cv);
}

// ------------------------------------------------------------------ framing
// draw src cropped to cover a w x h box centred at 0,0; (fx,fy) = focus point, z = extra zoom
function drawCover(ctx, src, w, h, fx = 0.5, fy = 0.42, z = 1) {
  const s = Math.max(w / src.width, h / src.height) * z;
  const sw = w / s, sh = h / s;
  const sx = Math.min(Math.max(fx * src.width - sw / 2, 0), src.width - sw);
  const sy = Math.min(Math.max(fy * src.height - sh / 2, 0), src.height - sh);
  ctx.drawImage(src, sx, sy, sw, sh, -w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
}

function nameBlock(nm, fontFam) {
  // Arabic name sized so its letters are nm.h tall, Latin line under it
  const c = document.createElement("canvas"), x = c.getContext("2d");
  const fit = (font, px, txt) => { x.font = `${px}px ${font}`; const m = x.measureText(txt); return m.actualBoundingBoxAscent + m.actualBoundingBoxDescent; };
  let px = nm.h * 1.6; px *= nm.h / Math.max(1, fit(fontFam, px, NAME_AR));
  const arFont = `${px}px ${fontFam}`;
  x.font = arFont; x.direction = "rtl";
  const ma = x.measureText(NAME_AR);
  const arW = ma.width, arH = ma.actualBoundingBoxAscent + ma.actualBoundingBoxDescent;
  const lh = nm.h * 0.30;
  let lpx = lh * 1.4; lpx *= lh / Math.max(1, fit(LAT_FONT.fam, lpx, "DFA"));
  x.font = `${lpx}px ${LAT_FONT.fam}`; x.direction = "ltr";
  const track = lpx * 0.45;
  const adv = [...NAME_LAT].map((ch) => x.measureText(ch).width + track);
  const latW = adv.reduce((a, b) => a + b, 0) - track;
  const gap = nm.h * 0.22;
  const W = Math.ceil(Math.max(arW, latW)) + 8, H = Math.ceil(arH + gap + lh) + 8;
  c.width = W; c.height = H;
  x.fillStyle = nm.ink;
  x.font = arFont; x.direction = "rtl"; x.textAlign = "center"; x.textBaseline = "alphabetic";
  x.fillText(NAME_AR, W / 2, 4 + ma.actualBoundingBoxAscent);
  x.font = `${lpx}px ${LAT_FONT.fam}`; x.direction = "ltr"; x.textAlign = "left"; x.globalAlpha = 200 / 255;
  let lx = (W - latW) / 2; const ly = 4 + arH + gap + lh;
  [...NAME_LAT].forEach((ch, i) => { x.fillText(ch, lx, ly); lx += adv[i]; });
  return c;
}

async function frameIt(photo, fr, fontFam, faces = []) {
  const base = `frames/${fr.id}/`;
  const [bg, shade] = await Promise.all([asset(base + "bg.jpg"), asset(base + "shade.png")]);
  const cv = document.createElement("canvas"); cv.width = fr.w; cv.height = fr.h;
  const ctx = cv.getContext("2d");
  ctx.drawImage(bg, 0, 0);
  const tmp = document.createElement("canvas"); tmp.width = fr.w; tmp.height = fr.h;
  const t = tmp.getContext("2d");
  const zooms = [[0.32, 0.36, 1.8], [0.68, 0.36, 1.8], [0.5, 0.3, 2.2], [0.25, 0.4, 1.5]];
  let other = 0;
  for (let i = 0; i < fr.spots.length; i++) {
    const s = fr.spots[i];
    const mask = await asset(base + `spot${i}.png`);
    t.globalCompositeOperation = "source-over";
    t.clearRect(0, 0, fr.w, fr.h);
    t.save(); t.translate(s.cx, s.cy); t.rotate(s.ang * Math.PI / 180);
    if (fr.spots.length === 1 || i === fr.main) Smart.draw(t, photo, s.w, s.h, faces);
    else if (faces.length) Smart.draw(t, photo, s.w, s.h, faces, { focus: faces[other++ % faces.length] });
    else { const z = zooms[other++ % zooms.length]; drawCover(t, photo, s.w, s.h, z[0], z[1], z[2]); }
    t.restore();
    t.globalCompositeOperation = "destination-in";
    t.drawImage(mask, s.mask.x, s.mask.y);
    // keep only the spot area (destination-in with a smaller image clears outside it too)
    ctx.drawImage(tmp, 0, 0);
  }
  ctx.drawImage(shade, 0, 0);
  if (fr.top) ctx.drawImage(await asset(base + "top.png"), 0, 0);
  if (fr.scrim) ctx.drawImage(await asset(base + "scrim.png"), 0, 0);
  // name
  const nm = fr.name;
  let blk = nameBlock(nm, fontFam);
  let w = blk.width, h = blk.height;
  if (w > nm.maxw) { h = h * nm.maxw / w; w = nm.maxw; }
  ctx.save(); ctx.translate(nm.cx, nm.cy); ctx.rotate((nm.ang || 0) * Math.PI / 180);
  ctx.drawImage(blk, -w / 2, -h / 2, w, h); ctx.restore();
  return new Promise((res) => cv.toBlob(res, "image/jpeg", 0.92));
}

// ------------------------------------------------------------------ saving
async function ensureDir(interactive) {
  if (!dirHandle) return false;
  try {
    let p = await dirHandle.queryPermission({ mode: "readwrite" });
    if (p !== "granted" && interactive) p = await dirHandle.requestPermission({ mode: "readwrite" });
    return p === "granted";
  } catch (e) { return false; }
}
async function uniqueName(name) {
  const dot = name.lastIndexOf("."), stem = name.slice(0, dot), ext = name.slice(dot);
  let n = 1, cand = name;
  while (true) {
    try { await dirHandle.getFileHandle(cand); n++; cand = `${stem}_${n}${ext}`; } catch (e) { return cand; }
  }
}
async function saveToDir(r) {
  const nm = await uniqueName(r.name);
  const fh = await dirHandle.getFileHandle(nm, { create: true });
  const w = await fh.createWritable(); await w.write(r.blob); await w.close();
  return nm;
}

// ------------------------------------------------------------------ UI
function addResult(r, savedAs) {
  const div = document.createElement("div"); div.className = "res";
  const img = document.createElement("img"); img.src = r.url; img.alt = r.name;
  img.style.cursor = "zoom-in";
  img.onclick = () => { const all = [...results].reverse(); Viewer.open(all, all.indexOf(r)); };
  const meta = document.createElement("div"); meta.className = "meta";
  const left = document.createElement("span");
  left.innerHTML = savedAs ? '<span class="ok">✓ اتحفظت</span>' : r.label;
  const a = document.createElement("a"); a.href = r.url; a.download = r.name; a.textContent = "تنزيل";
  meta.append(left, a); div.append(img, meta);
  $("out").prepend(div);
}

async function run(files) {
  if (!files.length) return;
  $("pick").disabled = true; $("shareAll").disabled = true;
  results = [];
  const canDir = await ensureDir(true);
  const choice = $("frame").value;
  let k = store.get("next", 0);
  await Promise.all([...FONTS, LAT_FONT].map((f) => document.fonts.load(`40px ${f.fam}`, NAME_AR + NAME_LAT).catch(() => {})));
  let i = 0;
  for (const f of files) {
    i++;
    status(`جاري الشغل على صورة ${i} من ${files.length} ...`);
    try {
      const photo = await readPhoto(f);
      const faces = await Smart.faces(photo).catch(() => []);
      let fr;
      if (choice === "auto") {
        // next frame in rotation whose photo spot has the same shape as the photo (portrait / landscape)
        const pa = photo.width / photo.height;
        const diff = (f) => { const m = f.spots[f.main || 0] || f.spots[0]; return Math.abs(Math.log(Math.min(pa, 2.2) / (m.w / m.h))); };
        let j = 0; while (j < FRAMES.length && diff(FRAMES[(k + j) % FRAMES.length]) > 0.33) j++;
        if (j === FRAMES.length) { let best = 0; for (let q = 1; q < FRAMES.length; q++) if (diff(FRAMES[(k + q) % FRAMES.length]) < diff(FRAMES[(k + best) % FRAMES.length])) best = q; j = best; }
        fr = FRAMES[(k + j) % FRAMES.length];
        if (j) { const a = (k + j) % FRAMES.length, b = k % FRAMES.length; [FRAMES[a], FRAMES[b]] = [FRAMES[b], FRAMES[a]]; }
      } else fr = FRAMES.find((x) => x.id === choice);
      const font = FONTS[(k + Math.floor(k / FONTS.length)) % FONTS.length].fam;
      if (choice === "auto") k++;
      const blob = await frameIt(photo, fr, font, faces);
      const stem = (f.name || "photo").replace(/\.[^.]+$/, "").replace(/[^\w؀-ۿ -]/g, "") || "photo";
      const r = { name: `${stem}_framed.jpg`, blob, url: URL.createObjectURL(blob), label: fr.label };
      let saved = null;
      if (canDir) { try { saved = await saveToDir(r); } catch (e) { saved = null; } }
      if (!saved && GD.enabled && !dirHandle && GD.token() && GD.folder()) {
        try { await GD.upload(GD.token(), GD.folder().id, r.name, blob); saved = "drive"; } catch (e) { saved = null; }
      }
      r.saved = !!saved;
      results.push(r);
      addResult(r, saved);
    } catch (e) {
      console.error(e);
      status(`[X] ${f.name}: ${e.message || e}`);
    }
  }
  store.set("next", k);
  $("pick").disabled = false;
  $("shareAll").disabled = !results.length;
  const left = results.filter((r) => !r.saved).length;
  $("saveNow").classList.toggle("hide", !(left && (dirHandle || (GD.enabled && GD.linked()))));
  status(!left ? `خلصنا: ${results.length} صورة اتحفظت لوحدها ✓` :
         dirHandle || (GD.enabled && GD.linked()) ? `خلصنا: ${results.length} صورة. دوس "احفظهم دلوقتي" مرة واحدة.` :
         window.showDirectoryPicker ? `خلصنا: ${results.length} صورة. اختار فولدر الحفظ عشان تتحفظ لوحدها، أو اضغط "تنزيل" تحت كل صورة.` :
         `خلصنا: ${results.length} صورة. اضغط "حفظ الصور في Drive".`);
}

// One tap: save whatever couldn't be saved automatically (permission / sign-in needs a tap).
async function saveNow() {
  const todo = results.filter((r) => !r.saved);
  let ok = 0;
  if (dirHandle) {
    if (!(await ensureDir(true))) return status("لازم تسمح بالحفظ في الفولدر.");
    for (const r of todo) { try { await saveToDir(r); r.saved = true; ok++; } catch (e) {} }
  } else if (GD.enabled) {
    let tok = GD.token();
    try { if (!tok) tok = await GD.signIn(); } catch (e) { return status("الدخول على جوجل ما كملش. جرب تاني."); }
    let f = GD.folder() || (await GD.pickFolder(tok));
    if (!f) return status("لازم تختار فولدر Ready.");
    for (const r of todo) { try { await GD.upload(tok, f.id, r.name, r.blob); r.saved = true; ok++; } catch (e) {} }
  }
  $("saveNow").classList.toggle("hide", results.every((r) => r.saved));
  status(`اتحفظ ${ok} صورة ✓`);
}

async function linkDrive() {
  try {
    const tok = await GD.signIn();
    const f = await GD.pickFolder(tok);
    showDriveState();
    status(f ? "تمام ✓ من دلوقتي الصور هتترفع على Drive لوحدها." : "لازم تختار فولدر Ready.");
  } catch (e) { status("الدخول على جوجل ما كملش. جرب تاني."); }
}
function showDriveState() {
  const f = GD.folder();
  $("driveState").textContent = f ? "بيرفع على Drive في: " + f.name : "لسه ما ربطتش Drive";
}

async function shareAll() {
  const files = results.map((r) => new File([r.blob], r.name, { type: "image/jpeg" }));
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title: "د. فاتن سوشيال ميديا" }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  // fallback: download each
  for (const r of results) { const a = document.createElement("a"); a.href = r.url; a.download = r.name; a.click(); await new Promise((s) => setTimeout(s, 300)); }
}

async function init() {
  for (const f of [...FONTS, LAT_FONT]) {
    try { const ff = new FontFace(f.fam, `url(${f.file})`); await ff.load(); document.fonts.add(ff); } catch (e) { console.warn(f, e); }
  }
  FRAMES = await (await fetch("frames.json")).json();
  const sel = $("frame");
  for (const fr of FRAMES) { const o = document.createElement("option"); o.value = fr.id; o.textContent = fr.label; sel.append(o); }
  sel.value = store.get("frame", "auto");
  sel.onchange = () => store.set("frame", sel.value);

  $("pick").onclick = async () => {
    // ask for the needed permission inside this tap, so saving afterwards is automatic
    try {
      if (dirHandle && !(await ensureDir(false))) await ensureDir(true);
      else if (!dirHandle && GD.enabled && GD.linked() && GD.folder() && !GD.token()) await GD.signIn();
    } catch (e) {}
    $("files").click();
  };
  $("saveNow").onclick = saveNow;
  $("files").onchange = (e) => { const fs = [...e.target.files]; e.target.value = ""; run(fs); };
  $("shareAll").onclick = shareAll;

  if (window.showDirectoryPicker) {          // PC (Chrome / Edge): save straight into a folder
    $("pcSave").classList.remove("hide");
    dirHandle = await kvGet("dir");
    if (dirHandle) $("folderState").textContent = "الحفظ في: " + dirHandle.name;
    $("chooseFolder").onclick = async () => {
      try {
        dirHandle = await window.showDirectoryPicker({ id: "faten-ready", mode: "readwrite" });
        await kvSet("dir", dirHandle);
        $("folderState").textContent = "الحفظ في: " + dirHandle.name;
      } catch (e) {}
    };
  } else {
    $("phoneSave").classList.remove("hide");
    if (await GD.init().catch(() => false)) {
      $("driveAuto").classList.remove("hide");
      $("linkDrive").onclick = linkDrive;
      showDriveState();
    }
  }
  Smart.warm();                               // start loading the face finder in the background
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  status("جاهز.");
}
init();
