// Full-screen preview: tap a result to open. Swipe = next/previous, pinch / double-tap = zoom.
const Viewer = (() => {
  let list = [], idx = 0, scale = 1, tx = 0, ty = 0;
  const el = document.createElement("div");
  el.id = "viewer"; el.className = "hide";
  el.innerHTML = `
    <div class="vtop">
      <button class="vbtn" data-a="close" aria-label="إغلاق">✕</button>
      <span class="vcount"></span>
      <button class="vbtn" data-a="share">⬆️ مشاركة / حفظ</button>
    </div>
    <div class="vstage"><img alt=""></div>
    <button class="vnav vprev" data-a="prev" aria-label="السابقة">›</button>
    <button class="vnav vnext" data-a="next" aria-label="التالية">‹</button>`;
  const img = el.querySelector("img"), stage = el.querySelector(".vstage"), count = el.querySelector(".vcount");

  function apply() { img.style.transform = `translate(${tx}px,${ty}px) scale(${scale})`; }
  function reset() { scale = 1; tx = ty = 0; apply(); }
  function show(i) {
    if (!list.length) return;
    idx = (i + list.length) % list.length;
    img.src = list[idx].url; reset();
    count.textContent = `${idx + 1} من ${list.length}`;
  }
  function open(items, i) {
    list = items; el.classList.remove("hide"); document.body.style.overflow = "hidden"; show(i);
    history.pushState({ viewer: 1 }, "");
  }
  function close(fromPop) {
    if (el.classList.contains("hide")) return;
    el.classList.add("hide"); document.body.style.overflow = "";
    if (!fromPop && history.state && history.state.viewer) history.back();
  }
  async function share() {
    const r = list[idx];
    const f = new File([r.blob], r.name, { type: "image/jpeg" });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a"); a.href = r.url; a.download = r.name; a.click();
  }
  el.addEventListener("click", (e) => {
    const a = e.target.closest("[data-a]"); if (!a) return;
    ({ close: () => close(), share, prev: () => show(idx - 1), next: () => show(idx + 1) })[a.dataset.a]();
  });
  window.addEventListener("popstate", () => close(true));
  document.addEventListener("keydown", (e) => {
    if (el.classList.contains("hide")) return;
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft") show(idx + 1);
    if (e.key === "ArrowRight") show(idx - 1);
  });

  // touch: pinch zoom, pan when zoomed, swipe when not zoomed, double-tap zoom
  const pts = new Map(); let start = null, lastTap = 0;
  stage.addEventListener("pointerdown", (e) => {
    stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.values()];
    start = { scale, tx, ty, p: p.map((q) => ({ ...q })), d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
  });
  stage.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.values()];
    if (p.length > 1 && start.d) {
      scale = Math.min(5, Math.max(1, start.scale * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / start.d));
    } else if (scale > 1) {
      tx = start.tx + p[0].x - start.p[0].x; ty = start.ty + p[0].y - start.p[0].y;
    } else {
      tx = p[0].x - start.p[0].x; ty = 0;
    }
    apply();
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    const wasSingle = pts.size === 1;
    const p0 = start && start.p[0], p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (wasSingle && start && start.p.length === 1) {
      const dx = p.x - p0.x, dy = p.y - p0.y;
      if (start.scale === 1 && scale === 1 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { show(dx < 0 ? idx + 1 : idx - 1); start = null; return; }
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
        const now = Date.now();
        if (now - lastTap < 300) { if (scale > 1) reset(); else { scale = 2.5; apply(); } }
        lastTap = now;
      }
      if (scale === 1) { tx = ty = 0; apply(); }
    }
    start = null;
    if (pts.size) { const q = [...pts.values()]; start = { scale, tx, ty, p: q.map((x) => ({ ...x })), d: 0 }; }
  };
  stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);

  document.addEventListener("DOMContentLoaded", () => document.body.append(el));
  if (document.body) document.body.append(el);
  return { open, close };
})();
