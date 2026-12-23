// 폰 알림 보내기: GitHub 예약 실행이 10분마다 부름. 30분 안에 시작할 일이 있으면 5분 전까지 기다렸다가 보냄.
//  열쇠는 저장소 비밀값 PUSH_KEYS ({v: 서명 열쇠, e: 주소 푸는 열쇠}). 받을 주소는 잠겨 있어서 이 열쇠로만 풀림
import { webcrypto as wc, hkdfSync, createCipheriv, randomBytes } from 'node:crypto';
const s = wc.subtle, un = x => Buffer.from(x, 'base64url'), b = x => Buffer.from(x).toString('base64url'), P = { namedCurve: 'P-256' };
const API = 'AIzaSyBXmowUpl-iZOQyg_eNjuHGyp__ykgv8IM', DB = process.env.PUSH_DB || 'https://lumera-3af22-default-rtdb.asia-southeast1.firebasedatabase.app';
// ── 시각표 (침략은 src/invade.js times 와 같은 식) ──
const rngOf = q => { let t = q % 2147483646 + 1; return () => (t = (t * 16807) % 2147483647) / 2147483647; };
export const times = day => { const r = rngOf(+day.replace(/-/g, '') * 31 + 7); r(); r(); const m = () => 15 + ((r() * 31) | 0), h = (a, c) => (a + ((r() * (c - a + 1)) | 0)) * 60 + m(); return r() < 0.5 ? [h(16, 22)] : [h(12, 15), h(18, 22)]; };
export const FB = [17, 19, 21], LEAD = 5, WAIT = 30;
export function next(now) { // 다음에 보낼 일. at = 시작 시각(ms)
  const day = new Date(now + 9 * 3600e3).toISOString().slice(0, 10), z = Date.parse(day + 'T00:00:00+09:00');
  return [...times(day).map(m => ({ k: 'i', at: z + m * 6e4, t: '⚔ 마을 침략', b: '몬스터가 마을로 몰려와! 세계수를 지키러 가자' })), ...FB.map(h => ({ k: 'b', at: z + h * 3600e3, t: '👑 필드 보스', b: '들판·숲·협곡·묘지에 보스가 나타나' }))].filter(e => e.at - now > -3 * 6e4 && e.at - now < WAIT * 6e4).sort((x, y) => x.at - y.at)[0] || null; }
// ── 받을 주소 풀기 ──
export async function open(tok, jwk) { const [pk, iv, c] = tok.split('.').map(un), k = await s.importKey('jwk', jwk, { name: 'ECDH', ...P }, false, ['deriveBits']), pub = await s.importKey('raw', pk, { name: 'ECDH', ...P }, false, []), a = await s.importKey('raw', await s.deriveBits({ name: 'ECDH', public: pub }, k, 256), 'AES-GCM', false, ['decrypt']); return JSON.parse(Buffer.from(await s.decrypt({ name: 'AES-GCM', iv }, a, c)).toString()); }
// ── 웹 푸시 (RFC 8291 내용 잠그기 + RFC 8292 서명) ──
export async function seal(sub, body) { const k = await s.generateKey({ name: 'ECDH', ...P }, true, ['deriveBits']), as = Buffer.from(await s.exportKey('raw', k.publicKey)), ua = un(sub.p), sh = Buffer.from(await s.deriveBits({ name: 'ECDH', public: await s.importKey('raw', ua, { name: 'ECDH', ...P }, false, []) }, k.privateKey, 256)), salt = randomBytes(16);
  const ikm = Buffer.from(hkdfSync('sha256', sh, un(sub.a), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32)), cek = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16)), no = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12)), c = createCipheriv('aes-128-gcm', cek, no), rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, c.update(Buffer.concat([Buffer.from(body), Buffer.from([2])])), c.final(), c.getAuthTag()]); }
async function sign(url, jwk) { const k = await s.importKey('jwk', jwk, { name: 'ECDSA', ...P }, false, ['sign']), pub = b(Buffer.concat([Buffer.from([4]), un(jwk.x), un(jwk.y)])), h = b(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b(JSON.stringify({ aud: new URL(url).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: 'https://lumera-game.github.io/lumera/' })); return `vapid t=${h}.${b(await s.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, Buffer.from(h)))}, k=${pub}`; }
const OK = /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//; // 진짜 푸시 서버로만 보냄
export async function push(sub, msg, keys, any) { if (!any && !OK.test(sub.u)) return 0; const r = await fetch(sub.u, { method: 'POST', headers: { TTL: '600', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: await sign(sub.u, keys.v) }, body: await seal(sub, JSON.stringify(msg)), signal: AbortSignal.timeout(15000) }); return r.status; }
// ── 받을 사람 목록: 손님으로 잠깐 들어가 읽고 바로 계정을 지움 ──
async function list(keys) { const A = p => `https://identitytoolkit.googleapis.com/v1/accounts:${p}?key=${API}`, J = { 'content-type': 'application/json' }, u = await (await fetch(A('signUp'), { method: 'POST', headers: J, body: '{"returnSecureToken":true}' })).json(); if (!u.idToken) throw new Error('손님 로그인 실패 (Firebase에서 익명 로그인을 켜야 함): ' + (u.error?.message || ''));
  try { const r = await fetch(`${DB}/meta.json?auth=${u.idToken}`), m = await r.json(); if (!r.ok) throw new Error('목록 읽기 실패 ' + r.status); const out = new Map(); for (const q of Object.values(m || {})) for (const t of Object.values(q?.p || {})) try { const o = await open(t, keys.e); out.set(o.u, o); } catch { } return [...out.values()]; }
  finally { await fetch(A('delete'), { method: 'POST', headers: J, body: JSON.stringify({ idToken: u.idToken }) }).catch(() => 0); } }
// 늦게 시작한 차례: 앞 차례가 보낼 때까지 기다렸다가 끝났으면 이미 보낸 것
async function sent(t) { try { const r = await (await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/push.yml/runs?per_page=10`, { headers: { authorization: 'Bearer ' + process.env.GH_TOKEN } })).json(); return r.workflow_runs.some(q => String(q.id) !== process.env.GITHUB_RUN_ID && q.conclusion === 'success' && Date.parse(q.run_started_at) < t + 18e4 && Date.parse(q.updated_at) >= t - 5e3); } catch { return false; } }
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const test = process.env.PUSH_TEST === 'true', e = test ? { k: 'ib', at: Date.now() + 3e5, t: '루메라', b: '알림이 잘 연결됐어!' } : next(Date.now()); if (!e) { console.log('30분 안에 보낼 일 없음'); process.exit(0); }
  if (!process.env.PUSH_KEYS) { console.log('비밀값 PUSH_KEYS 가 아직 없음'); process.exit(0); } const keys = JSON.parse(process.env.PUSH_KEYS), w = e.at - LEAD * 6e4 - Date.now(); if (w > 0) { console.log(Math.round(w / 1000) + '초 기다림'); await new Promise(r => setTimeout(r, w)); }
  else if (!test && await sent(e.at - LEAD * 6e4)) { console.log('앞 차례가 이미 보냄'); process.exit(0); }
  const L = (await list(keys)).filter(q => [...e.k].some(c => (q.k || '').includes(c))), left = Math.round((e.at - Date.now()) / 6e4), R = await Promise.all(L.map(q => push(q, { t: e.t, b: test ? e.b : (left > 0 ? `${left}분 뒤 ` : '지금 ') + e.b, g: e.k + e.at, s: e.at }, keys).catch(() => 0))); const n = {}; for (const r of R) n[r] = (n[r] || 0) + 1; console.log('받을 기기', L.length, '결과', JSON.stringify(n)); }
