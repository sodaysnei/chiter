// 整合測試：先 npm run dev，再 node test/api.mjs（BASE 可指定其他網址）
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
const B = process.env.BASE || 'http://localhost:8799', J = { 'Content-Type': 'application/json' };
const mk = async () => (await (await fetch(B + '/api/trips', { method: 'POST', headers: J, body: JSON.stringify({ title: '測試<script>', start: '2026-12-25', days: 2, cur: 'HKD' }) })).json()).key;
const key = await mk(), H = { ...J, 'x-trip-key': key }, call = (m, p, b, h = H) => fetch(B + p, { method: m, headers: h, body: b });
const ops = o => call('POST', '/api/ops', JSON.stringify({ ops: o })), get = async () => (await call('GET', '/api/trip')).json();
assert.equal((await ops([{ t: 'put', id: 'item0000', create: true, set: { name: '<img src=x onerror=alert(1)>', day: 0, note: '秘密訂位' } }])).status, 200);
const rs = await Promise.all(['place', 'note', 'time', 'slot'].map((k, i) => ops([{ t: 'put', id: 'item0000', set: { [k]: ['地點', '秘密訂位', '09:30', 'am'][i] } }])));
assert.ok(rs.every(r => r.status === 200)); const it = (await get()).doc.items[0]; assert.deepEqual([it.place, it.note, it.time, it.slot], ['地點', '秘密訂位', '09:30', 'am']);
assert.equal((await call('GET', '/api/trip', undefined, { 'x-trip-key': 'a'.repeat(40) })).status, 404); assert.equal((await call('GET', '/api/trip', undefined, {})).status, 403);
assert.equal((await call('GET', '/api/trip?v=' + (await get()).v)).status, 204);
const jpg = Buffer.from([255, 216, 255, 224, 0, 0, 0, 0]), n = Buffer.alloc(4); n.writeUInt32BE(8);
const sh = await (await call('POST', '/api/share?day=0&notes=0', Buffer.concat([n, jpg, jpg]))).json();
let page = await (await fetch(`${B}/s/${sh.token}`)).text(); assert.ok(page.includes('card.jpg') && !page.includes('秘密訂位') && !page.includes('<img src=x') && !page.includes('測試<script>') && !page.includes(key));
await ops([{ t: 'put', id: 'item0000', set: { name: '改名' } }]); page = await (await fetch(`${B}/s/${sh.token}`)).text(); assert.ok(page.includes('改名') && !page.includes('day.jpg') && page.includes('og.png'));
assert.equal((await fetch(`${B}/s/${sh.token}/card.jpg`)).headers.get('content-type'), 'image/jpeg');
const photo = await (await call('POST', '/api/photos', jpg)).json(); assert.equal((await fetch(`${B}/p/${photo.id}`)).status, 200); assert.equal((await call('POST', '/api/photos', 'not a jpeg')).status, 400);
await call('DELETE', '/api/share?day=0'); assert.equal((await fetch(`${B}/s/${sh.token}`)).status, 404);
await call('DELETE', '/api/trip'); assert.equal((await call('GET', '/api/trip')).status, 404); assert.equal((await fetch(`${B}/p/${photo.id}`)).status, 404);
// 搬家腳本：用假的舊站回放舊版資料格式
const srv = http.createServer(async (q, s) => { let b = ''; for await (const c of q) b += c; b = JSON.parse(b); if (b.photo) return s.end(jpg); s.end(JSON.stringify({ title: '舊旅程', dates: '', v: 3, items: [{ s: 14, id: 'p', name: '旅伴', guests: [{ name: 'A', count: 1 }, { name: 'B', count: 1 }] }, { s: 4, id: 'x', name: '午餐', url: '', time: '12:00', guests: [{ name: 'A', count: 2 }], bills: [{ payer: 'B', amount: 500, photo: 'f1' }] }, { s: 13, id: 'y', name: '未定項', url: '', time: '' }, { s: 12, id: 'z', name: '想去', url: '', time: '' }] })); }).listen(0);
await new Promise(r => srv.once('listening', r));
const out = await new Promise((ok, no) => execFile('node', ['scripts/migrate-old.mjs', `http://localhost:${srv.address().port}/#${'b'.repeat(40)}`, B], (e, o, x) => (e ? no(new Error(x)) : ok(o)))); srv.close();
const moved = await (await fetch(B + '/api/trip', { headers: { 'x-trip-key': out.match(/#([a-f0-9]{40})/)[1] } })).json();
assert.deepEqual(moved.doc.items.map(i => [i.name, i.day, i.slot, i.bills.length]), [['午餐', 1, 'pm', 1], ['未定項', 3, '', 0], ['想去', -1, '', 0]]); assert.deepEqual(moved.doc.people, ['A', 'B']); assert.ok(moved.doc.items[0].bills[0].photo);
await fetch(B + '/api/trip', { method: 'DELETE', headers: { 'x-trip-key': out.match(/#([a-f0-9]{40})/)[1] } });
console.log('API 測試全部通過');
