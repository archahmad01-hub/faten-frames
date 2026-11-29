// Upload finished photos straight into a Google Drive folder (scope drive.file).
// One-time: sign in with Google + pick the "Faten Photos / Ready" folder. Token lasts ~1 hour.
const GD = (() => {
  const C = window.FATEN_CFG || {};
  const SCOPE = "https://www.googleapis.com/auth/drive.file";
  const enabled = !!(C.CLIENT_ID && C.API_KEY);
  let tokenClient = null, pending = null;

  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector(`script[src="${src}"]`)) return res();
      const s = document.createElement("script"); s.src = src; s.async = true;
      s.onload = res; s.onerror = rej; document.head.append(s);
    });
  }
  function ls(k, v) {
    try { if (v === undefined) return JSON.parse(localStorage.getItem("gd_" + k)); localStorage.setItem("gd_" + k, JSON.stringify(v)); } catch (e) { return null; }
  }
  const token = () => { const t = ls("token"); return t && t.exp > Date.now() + 60000 ? t.v : null; };
  const folder = () => ls("folder");
  const linked = () => !!ls("linked");

  async function init() {
    if (!enabled) return false;
    await loadScript("https://accounts.google.com/gsi/client");
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: C.CLIENT_ID, scope: SCOPE,
      callback: (r) => {
        const p = pending; pending = null;
        if (r && r.access_token) { ls("token", { v: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 }); ls("linked", true); p && p.res(r.access_token); }
        else p && p.rej(new Error((r && r.error) || "sign-in failed"));
      },
      error_callback: (e) => { const p = pending; pending = null; p && p.rej(new Error(e.type || "popup closed")); },
    });
    return true;
  }
  // Must be called from a tap (opens Google's window).
  function signIn() {
    return new Promise((res, rej) => { pending = { res, rej }; tokenClient.requestAccessToken({ prompt: linked() ? "" : "consent" }); });
  }
  async function pickFolder(tok) {
    await loadScript("https://apis.google.com/js/api.js");
    await new Promise((r) => gapi.load("picker", r));
    return new Promise((res) => {
      const view = new google.picker.DocsView(google.picker.ViewId.FOLDERS)
        .setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes("application/vnd.google-apps.folder");
      const b = new google.picker.PickerBuilder().addView(view).setOAuthToken(tok).setDeveloperKey(C.API_KEY)
        .setTitle("اختار فولدر Faten Photos ← Ready")
        .setCallback((d) => {
          if (d.action === google.picker.Action.PICKED) { const f = { id: d.docs[0].id, name: d.docs[0].name }; ls("folder", f); res(f); }
          else if (d.action === google.picker.Action.CANCEL) res(null);
        });
      if (C.APP_ID) b.setAppId(C.APP_ID);
      b.build().setVisible(true);
    });
  }
  async function upload(tok, folderId, name, blob) {
    const meta = { name, parents: [folderId], mimeType: "image/jpeg" };
    const fd = new FormData();
    fd.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
    fd.append("file", blob);
    const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
      method: "POST", headers: { Authorization: "Bearer " + tok }, body: fd,
    });
    if (r.status === 401) { ls("token", null); throw new Error("expired"); }
    if (!r.ok) throw new Error("upload " + r.status);
    return (await r.json()).id;
  }
  return { enabled, init, signIn, pickFolder, upload, token, folder, linked };
})();
