import { applyOps, cleanMeta, parseMapUrl, isGoogle, isShort, placeId, daySignature } from '../public/lib.js';
import { sharePage, gonePage } from './share.js';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
class Oops extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
async function tripId(req) {
  const key = req.headers.get('x-trip-key') || '';
  if (!/^[a-f0-9]{40}$/.test(key)) throw new Oops('連結不完整，請向旅伴要一次完整連結', 403);
  return sha(key);
}
// 資料庫只存金鑰的雜湊，編輯連結無法從資料庫反推
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
async function load(env, id) {
  const row = await env.DB.prepare('SELECT doc, v FROM trips WHERE id = ?').bind(id).first();
  if (!row) throw new Oops('找不到這趟旅程，可能已被刪除', 404);
  return { doc: JSON.parse(row.doc), v: row.v };
}
async function limit(binding, key) { if (binding && !(await binding.limit({ key })).success) throw new Oops('操作太頻繁，請稍等一分鐘', 429); }
async function body(req, max) {
  if (+req.headers.get('content-length') > max) throw new Oops('內容太大', 413);
  const b = await req.arrayBuffer();
  if (b.byteLength > max) throw new Oops('內容太大', 413);
  return b;
}
async function readJson(req) {
  try { return JSON.parse(new TextDecoder().decode(await body(req, 300000))) || {}; } catch (e) { if (e instanceof Oops) throw e; throw new Oops('資料格式不正確'); }
}
const isJpeg = b => { const x = new Uint8Array(b, 0, Math.min(3, b.byteLength)); return x[0] === 255 && x[1] === 216 && x[2] === 255; };
const jpeg = (blob, cache) => new Response(new Uint8Array(blob), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' } });

async function write(env, id, ops) {
  for (let n = 0; n < 6; n++) {
    const cur = await load(env, id);
    let doc; try { doc = applyOps(cur.doc, ops); } catch (e) { throw new Oops(e.message); }
    const text = JSON.stringify(doc);
    if (text.length > 600000) throw new Oops('這趟旅程的內容太多了');
    const r = await env.DB.prepare('UPDATE trips SET doc = ?, v = v + 1, updated = ? WHERE id = ? AND v = ?').bind(text, Date.now(), id, cur.v).run();
    if (r.meta.changes === 1) {
      // 移除已沒有費用在用的收據；留一天讓「復原」還找得到
      const used = JSON.stringify(doc.items.flatMap(i => i.bills.map(b => b.photo)).filter(Boolean));
      await env.DB.prepare('DELETE FROM photos WHERE trip = ? AND created < ? AND id NOT IN (SELECT value FROM json_each(?))').bind(id, Date.now() - 864e5, used).run();
      return { v: cur.v + 1, doc };
    }
  }
  throw new Oops('旅伴正在同時編輯，請再按一次', 409);
}

const ASK = { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'zh-TW,zh;q=0.9' } };
// Google 免金鑰的嵌入地圖頁帶有店名、地址、座標。格式沒有公開保證，讀不到就回 null
export function parseEmbed(html) {
  const m = html.match(/\["0x[0-9a-f]+:0x[0-9a-f]+","(?:[^"\\]|\\.)*",\[(-?[\d.]+),(-?[\d.]+)\],"\d+"\],("(?:[^"\\]|\\.)*"),(\[(?:"(?:[^"\\]|\\.)*",?)*\])/);
  if (!m) return null;
  try {
    const parts = JSON.parse(m[4]), cjk = /[\u4e00-\u9fff]/.test(parts.join(''));
    const place = parts.join(cjk ? '' : ', ').replace(/^(\d{3,6})?(?:台灣|臺灣)/, '$1').replace(/^香港(?=香港|九龍|新界)/, '');
    return { name: JSON.parse(m[3]), place, lat: +m[1], lng: +m[2] };
  } catch { return null; }
}
async function placeDetail(id, get) {
  let url = new URL(`https://www.google.com/maps?cid=${id}&output=embed&hl=zh-TW`);
  for (let hop = 0; hop < 3; hop++) {
    const res = await get(url.href, { ...ASK, redirect: 'manual', signal: AbortSignal.timeout(5000) }), to = res.headers.get('location');
    if (!to) return res.ok ? parseEmbed(await res.text()) : null;
    await res.body?.cancel();
    url = new URL(to, url);
    if (url.protocol !== 'https:' || !isGoogle(url.hostname)) return null;
  }
  return null;
}
// 只跟著 Google 自家網址走，避免被拿來讀取其他網站
export async function resolveMap(href, get = fetch) {
  let url;
  try { url = new URL(href); } catch { return null; }
  const ok = u => u.protocol === 'https:' && (isShort(u.hostname) || isGoogle(u.hostname));
  for (let hop = 0; hop < 6 && ok(url); hop++) {
    const next = url.searchParams.get('continue');
    if (next && (url.hostname.startsWith('consent.') || url.pathname.startsWith('/sorry'))) { try { url = new URL(next); } catch { return null; } continue; }
    const hit = isGoogle(url.hostname) && parseMapUrl(url.href), id = isGoogle(url.hostname) && placeId(url.href);
    if (id || (hit && (hit.name || hit.lat !== null))) return (id && await placeDetail(id, get).catch(() => null)) || (hit && (hit.name || hit.lat !== null) ? hit : null);
    const res = await get(url.href, { ...ASK, redirect: 'manual', signal: AbortSignal.timeout(5000) });
    const to = res.headers.get('location');
    await res.body?.cancel();
    if (!to) return null;
    url = new URL(to, url);
  }
  return null;
}

async function api(req, env, url) {
  const route = req.method + ' ' + url.pathname, ip = req.headers.get('cf-connecting-ip') || 'local';
  if (req.method !== 'GET') await limit(env.WRITE_LIMIT, ip);
  if (route === 'POST /api/trips') {
    await limit(env.CREATE_LIMIT, ip);
    let meta; const input = await readJson(req); try { meta = cleanMeta(input); } catch (e) { throw new Oops(e.message); }
    const key = hex(20);
    await env.DB.prepare('INSERT INTO trips (id, doc, updated) VALUES (?, ?, ?)').bind(await sha(key), JSON.stringify({ meta, people: [], items: [] }), Date.now()).run();
    return json({ key });
  }
  const id = await tripId(req);
  if (route === 'GET /api/trip') {
    const known = Number(url.searchParams.get('v'));
    if (known) {
      const r = await env.DB.prepare('SELECT v FROM trips WHERE id = ?').bind(id).first();
      if (r?.v === known) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    }
    return json(await load(env, id));
  }
  if (route === 'POST /api/ops') return json(await write(env, id, (await readJson(req)).ops));
  if (route === 'DELETE /api/trip') {
    await env.DB.batch(['DELETE FROM shares WHERE trip = ?', 'DELETE FROM photos WHERE trip = ?', 'DELETE FROM trips WHERE id = ?'].map(q => env.DB.prepare(q).bind(id)));
    return json({ ok: true });
  }
  const { doc } = await load(env, id);
  if (route === 'POST /api/resolve') return json({ place: await resolveMap((await readJson(req)).url).catch(() => null) });
  if (route === 'POST /api/photos') {
    const b = await body(req, 900000);
    if (!isJpeg(b)) throw new Oops('照片格式不正確');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM photos WHERE trip = ?').bind(id).first('n');
    if (n >= 150) throw new Oops('每趟旅程最多 150 張收據');
    const pid = hex(16);
    await env.DB.prepare('INSERT INTO photos (id, trip, body, created) VALUES (?, ?, ?, ?)').bind(pid, id, b, Date.now()).run();
    return json({ id: pid });
  }
  if (url.pathname === '/api/share') {
    const day = Number(url.searchParams.get('day') ?? NaN);
    if (!Number.isInteger(day) || day < 0 || day >= doc.meta.days) throw new Oops('找不到這一天');
    if (req.method === 'DELETE') { await env.DB.prepare('DELETE FROM shares WHERE trip = ? AND day = ?').bind(id, day).run(); return json({ ok: true }); }
    if (req.method === 'POST') {
      // 內容＝前 4 bytes 記第一張圖長度，後面接兩張 JPEG
      const b = await body(req, 1800000);
      const n = b.byteLength > 8 ? new DataView(b).getUint32(0) : 0, card = b.slice(4, 4 + n), long = b.slice(4 + n);
      if (!n || !isJpeg(card) || !isJpeg(long)) throw new Oops('預覽圖產生失敗，請再試一次');
      const show = Number(url.searchParams.get('notes')) & 3, ver = Date.now();
      const token = await env.DB.prepare('INSERT INTO shares (token, trip, day, notes, sig, card, long, ver) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (trip, day) DO UPDATE SET notes = excluded.notes, sig = excluded.sig, card = excluded.card, long = excluded.long, ver = excluded.ver RETURNING token')
        .bind(hex(10), id, day, show, await sha(daySignature(doc, day, show)), card, long, ver).first('token');
      return json({ token, ver });
    }
  }
  throw new Oops('找不到', 404);
}

async function share(env, url) {
  const [, token, file] = url.pathname.match(/^\/s\/([a-f0-9]{20})(?:\/(card|day)\.jpg)?$/) || [];
  if (file) {
    const b = token && await env.DB.prepare(`SELECT ${file === 'card' ? 'card' : 'long'} AS b FROM shares WHERE token = ?`).bind(token).first('b');
    return b ? jpeg(b, 'public, max-age=300') : new Response('找不到', { status: 404 });
  }
  const s = token && await env.DB.prepare('SELECT s.day, s.notes, s.sig, s.ver, t.doc FROM shares s JOIN trips t ON t.id = s.trip WHERE s.token = ?').bind(token).first();
  const doc = s && JSON.parse(s.doc), ok = s && s.day < doc.meta.days;
  const html = ok ? sharePage({ doc, day: s.day, show: s.notes, token, ver: s.ver, origin: url.origin, fresh: s.sig === await sha(daySignature(doc, s.day, s.notes)) }) : gonePage();
  return new Response(html, { status: ok ? 200 : 404, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, env, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('不支援', { status: 405 });
      if (url.pathname.startsWith('/s/')) return await share(env, url);
      if (url.pathname.startsWith('/p/')) {
        const b = await env.DB.prepare('SELECT body FROM photos WHERE id = ?').bind(url.pathname.slice(3)).first('body');
        return b ? jpeg(b, 'private, max-age=86400') : new Response('找不到', { status: 404 });
      }
      return env.ASSETS.fetch(req);
    } catch (e) {
      if (e instanceof Oops) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: '伺服器暫時出錯，請再試一次' }, 500);
    }
  },
};
