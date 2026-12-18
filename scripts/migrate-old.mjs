// 把舊版「揪行程」(chatgpt.site) 的旅程搬到 chiter。舊資料只讀取，不會修改。
// 用法：node scripts/migrate-old.mjs '<舊的完整共編連結>' [新站網址]
import { pathToFileURL } from 'node:url';
export function convert(old, uid = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16)) {
  const people = new Set(), ops = [], photos = [];
  for (const x of old.items) {
    for (const g of x.guests || []) people.add(g.name);
    for (const b of x.bills || []) people.add(b.payer);
    if (x.s === 14) continue; // 舊版把旅伴名單存成第 14 格
    const id = uid(), [day, slot] = x.s === 12 ? [-1, ''] : x.s === 13 ? [3, ''] : [Math.floor(x.s / 3), ['am', 'pm', 'eve'][x.s % 3]];
    ops.push({ t: 'put', id, create: true, set: { name: x.name, day, slot, time: x.time || '', place: x.place || '', url: x.url || '', guests: x.guests || [] } });
    for (const b of x.bills || []) { const bill = { id: uid(), payer: b.payer, amount: b.amount, cur: 'TWD', photo: '' }; if (b.photo) photos.push({ bill, file: b.photo }); ops.push({ t: 'bill', id, bill }); }
  }
  return { ops: [...[...people].filter(Boolean).map(name => ({ t: 'addP', name })), ...ops], photos };
}
async function main() {
  const src = new URL(process.argv[2]), to = (process.argv[3] || 'https://chiter.sodaysnei.com').replace(/\/$/, ''), oldKey = src.hash.slice(1);
  if (!/^[a-f0-9]{40}$/.test(oldKey)) throw new Error('請用引號包住完整連結，包含 # 後面的內容');
  const send = async (url, body, headers = {}) => { const r = await fetch(url, { method: 'POST', body, headers }); if (!r.ok) throw new Error(`${new URL(url).pathname} ${r.status} ${await r.text()}`); return r; };
  const json = { 'Content-Type': 'application/json' }, old = await (await send(src.origin + '/api/trip', JSON.stringify({ key: oldKey, v: -1 }), json)).json();
  const { ops, photos } = convert(old);
  const { key } = await (await send(to + '/api/trips', JSON.stringify({ title: old.title, start: '2026-12-25', days: 4, area: '台北', cur: 'TWD' }), json)).json();
  const auth = { 'x-trip-key': key };
  for (const p of photos) {
    const img = await (await send(src.origin + '/api/trip', JSON.stringify({ key: oldKey, photo: p.file }), json)).arrayBuffer();
    p.bill.photo = (await (await send(to + '/api/photos', img, auth)).json()).id;
  }
  for (let i = 0; i < ops.length; i += 100) await send(to + '/api/ops', JSON.stringify({ ops: ops.slice(i, i + 100) }), { ...json, ...auth });
  console.log(`已搬 ${ops.filter(o => o.t === 'put').length} 個行程、${photos.length} 張收據\n新的共編連結：${to}/#${key}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error('搬家失敗：' + e.message); process.exit(1); });
