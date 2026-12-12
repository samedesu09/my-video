// My Video — 動画を少しずつ読み込むための見張り役（Service Worker）
// stream/<id>?s=<size>&m=<mime> へのリクエストに、あなたのログインの鍵をつけてドライブから取ってくる
const DRIVE = "https://www.googleapis.com/drive/v3/files/";
let TOKEN = null;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("message", e => { if (e.data && e.data.token) TOKEN = e.data.token; if (e.data && e.data.logout) TOKEN = null; });

function askClients() {
  return self.clients.matchAll({ type: "window" }).then(cs => new Promise(ok => {
    if (!cs.length) return ok(null);
    let left = cs.length, done = false;
    cs.forEach(c => {
      const ch = new MessageChannel();
      ch.port1.onmessage = ev => { left--; if (!done && ev.data) { done = true; ok(ev.data); } else if (!left && !done) ok(null); };
      c.postMessage("tok?", [ch.port2]);
    });
    setTimeout(() => { if (!done) ok(null); }, 8000);
  }));
}

async function stream(id, size, mime, req) {
  const range = req.headers.get("range") || "bytes=0-";
  for (let k = 0; k < 2; k++) {
    if (!TOKEN) TOKEN = await askClients();
    if (!TOKEN) return new Response("login required", { status: 401 });
    const r = await fetch(DRIVE + encodeURIComponent(id) + "?alt=media", { headers: { Authorization: "Bearer " + TOKEN, Range: range } });
    if (r.status === 401 && k === 0) { TOKEN = null; continue; }
    if (!r.ok) return new Response("drive " + r.status, { status: r.status });
    const h = new Headers();
    h.set("Content-Type", mime || r.headers.get("content-type") || "video/mp4");
    h.set("Accept-Ranges", "bytes");
    const len = +r.headers.get("content-length") || 0;
    if (len) h.set("Content-Length", String(len));
    if (r.status === 206) {
      let cr = r.headers.get("content-range");
      if (!cr && size) { const m = /bytes=(\d+)-/.exec(range); const st = m ? +m[1] : 0; cr = "bytes " + st + "-" + (st + (len || size - st) - 1) + "/" + size; }
      if (cr) h.set("Content-Range", cr);
    }
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  }
  return new Response("login required", { status: 401 });
}

self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  const m = /\/stream\/([\w-]+)$/.exec(u.pathname);
  if (!m || u.origin !== self.location.origin) return;
  e.respondWith(stream(m[1], +u.searchParams.get("s") || 0, u.searchParams.get("m") || "", e.request));
});
