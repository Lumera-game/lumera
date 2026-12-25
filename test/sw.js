// 게임 파일을 기기에 저장해 두고, 바뀐 파일만 새로 받음.  ver.json = { v: 버전, h: 첫 화면(index.html) 해시, a: { 파일: 해시 } }
const C = 'lumera-test-files', ROOT = new URL('./', self.location).href, HTML = ROOT + '__html', VER = ROOT + '__ver';
let map = null; // 지금 실행 중인 버전의 목록
const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].slice(0, 6).map(x => x.toString(16).padStart(2, '0')).join('');
const timed = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);
const key = (p, h) => ROOT + p + '?h=' + h, open = () => caches.open(C);
const saved = async () => { const r = await (await open()).match(VER); return r ? r.json() : null; };
async function put(c, k, buf, type) { try { await c.put(k, new Response(buf, { headers: { 'content-type': type || 'application/octet-stream', 'content-length': String(buf.byteLength) } })); return true; } catch (_) { return false; } } // 자리가 없으면 저장만 건너뜀
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// 첫 화면: 버전 표만 먼저 물어보고(아주 작음), 같으면 저장해 둔 것을 바로 엶
async function page(req) {
  const c = await open(), old = await saved(); let now = null;
  try { const r = await timed(fetch(ROOT + 'ver.json?t=' + Date.now(), { cache: 'no-store' }), old ? 3500 : 8000); if (r.ok) now = await r.json(); } catch (_) { }
  const have = await c.match(HTML);
  if (have && old && (!now || now.h === old.h)) { map = old.a; return have; } // 인터넷이 없어도 열림
  try {
    const r = await fetch(now ? ROOT + 'index.html?v=' + now.v : req, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); if (!now) return r; const b = await r.arrayBuffer();
    if (await hex(b) === now.h && await put(c, HTML, b, 'text/html; charset=utf-8')) { await c.put(VER, new Response(JSON.stringify(now))); map = now.a; clean(c, now); } else map = null; // 서버가 아직 바뀌는 중이면 저장하지 않음
    return new Response(b, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  } catch (err) { if (have) { map = old && old.a; return have; } throw err; }
}
async function clean(c, now) { const ok = new Set([HTML, VER, ...Object.entries(now.a).map(([p, h]) => key(p, h))]); for (const k of await c.keys()) if (!ok.has(k.url)) await c.delete(k); }
async function asset(p, req) {
  if (!map) { const s = await saved(); map = s && s.a; } const h = map && map[p]; if (!h) return fetch(req);
  const c = await open(), k = key(p, h), got = await c.match(k); if (got) return got;
  const r = await fetch(k); if (!r.ok || !r.body) return r; const [a, b] = r.body.tee(), type = r.headers.get('content-type'); // 받으면서 바로 게임에 주고, 다 받으면 저장
  const store = new Response(b).arrayBuffer().then(async buf => { if (await hex(buf) === h) await put(c, k, buf, type); }).catch(() => { }); jobs.add(store); store.finally(() => jobs.delete(store));
  return new Response(a, { headers: r.headers });
}
const jobs = new Set();
self.addEventListener('fetch', e => {
  const q = e.request; if (q.method !== 'GET' || !q.url.startsWith(ROOT)) return; const p = q.url.slice(ROOT.length).split(/[?#]/)[0];
  if (q.mode === 'navigate' && (p === '' || p === 'index.html')) return e.respondWith(page(q));
  if (p.startsWith('assets/')) { e.respondWith(asset(p, q)); e.waitUntil(new Promise(r => setTimeout(r, 50)).then(() => Promise.all(jobs))); }
});
// 처음 온 날: 이미 받은 파일을 다시 받지 않고 그대로 저장
async function keep(list) {
  const c = await open(), r = await fetch(ROOT + 'ver.json?t=' + Date.now(), { cache: 'no-store' }), now = await r.json();
  if (!await c.match(HTML)) { const b = await (await fetch(ROOT + 'index.html?v=' + now.v)).arrayBuffer(); if (await hex(b) !== now.h || !await put(c, HTML, b, 'text/html; charset=utf-8')) return; await c.put(VER, new Response(JSON.stringify(now))); map = now.a; }
  for (const p of list) { const h = now.a[p]; if (!h || await c.match(key(p, h))) continue; try { const b = await (await fetch(ROOT + p, { cache: 'force-cache' })).arrayBuffer(); if (await hex(b) === h) await put(c, key(p, h), b, 'application/json'); } catch (_) { } }
}
self.addEventListener('message', e => {
  const d = e.data || {}; if (d.t === 'keep') e.waitUntil(keep(d.l || []).catch(() => { }));
  if (d.t === 'size') e.waitUntil((async () => { const c = await open(); let n = 0; for (const k of await c.keys()) { const r = await c.match(k); n += +(r.headers.get('content-length') || 0); } e.source.postMessage({ t: 'size', n }); })());
  if (d.t === 'clear') e.waitUntil(caches.delete(C).then(() => { map = null; e.source.postMessage({ t: 'cleared' }); }));
});
// 폰 알림
self.addEventListener('push', e => { let d = {}; try { d = e.data.json(); } catch (_) { } e.waitUntil(self.registration.showNotification(d.t || '루메라', { body: d.b || '', icon: ROOT + 'icon192.png', badge: ROOT + 'badge96.png', tag: d.g || 'lumera', timestamp: d.s || Date.now(), vibrate: [120, 60, 120] })); });
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => l.length ? l[0].focus() : self.clients.openWindow(ROOT))); });
