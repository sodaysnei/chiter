// 前端與後端共用：資料規則、地圖解析、分帳。不碰 DOM，也不碰資料庫。
export const SLOTS = [['am', '早'], ['pm', '午'], ['eve', '晚'], ['', '未定']];
export const CURRENCIES = { TWD: ['NT$', 0], HKD: ['HK$', 2], JPY: ['¥', 0], KRW: ['₩', 0], CNY: ['CN¥', 2], MOP: ['MOP$', 2], THB: ['฿', 2], SGD: ['S$', 2], USD: ['US$', 2], EUR: ['€', 2] };
export const MAX_DAYS = 30;
const WEEK = '日一二三四五六';
const ID = /^[a-z0-9]{8,40}$/;

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim().slice(0, n);
export const httpsUrl = v => { try { const u = new URL(String(v)); return u.protocol === 'https:' && u.href.length <= 2000 ? u.href : ''; } catch { return ''; } };

export function dayInfo(start, i) {
  const d = new Date(start + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + i);
  return { iso: d.toISOString().slice(0, 10), md: `${d.getUTCMonth() + 1}/${d.getUTCDate()}`, wd: WEEK[d.getUTCDay()] };
}
export function dayCount(start, end) { return Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1; }
export function slotOfTime(t) { const h = +t.slice(0, 2); return h < 5 || h >= 18 ? 'eve' : h < 12 ? 'am' : 'pm'; }
const clock = t => { const h = +t.slice(0, 2); return (h < 5 ? h + 24 : h) * 60 + +t.slice(3); }; // 凌晨算前一晚
export const dayItems = (doc, day) => SLOTS.flatMap(([s]) => doc.items.filter(i => i.day === day && i.slot === s));
// 有填時間的行程，插在同時段第一個比它晚的行程前面
export function beforeId(items, it) {
  if (!it.time) return null;
  return items.find(x => x.id !== it.id && x.day === it.day && x.slot === it.slot && x.time && clock(x.time) > clock(it.time))?.id ?? null;
}

// 活動的起訖分鐘；沒填結束就當成一個時間點
function span(it) {
  const s = clock(it.time); let e = it.end ? clock(it.end) : s;
  if (e < s && s >= 1440) e += 1440;
  return [s, Math.max(s, e)];
}
export const badEnd = it => !!(it.time && it.end) && span(it)[1] <= span(it)[0];
const overlaps = (a, b) => { const [s, e] = span(a), [x, y] = span(b); return s === x || (s < y && x < e); };
export const headcount = it => it.guests.reduce((a, g) => a + g.count, 0);
export const guestText = it => it.guests.map(g => g.name + (g.count > 1 ? `（${g.count} 人）` : '')).join('、');
// 時間有重疊的活動併成一組顯示。clash 是同一時間被排了兩個活動的人
export function groupItems(items) {
  const out = [];
  for (const it of items) {
    const hits = it.time ? out.filter(g => g.items.some(x => x.time && overlaps(x, it))) : [];
    if (!hits.length) { out.push({ items: [it] }); continue; }
    for (const g of hits.slice(1)) { hits[0].items.push(...g.items); out.splice(out.indexOf(g), 1); }
    hits[0].items.push(it);
  }
  for (const g of out) {
    g.clash = [];
    if (g.items.length < 2) continue;
    g.items.sort((a, b) => span(a)[0] - span(b)[0]);
    const last = g.items.reduce((a, b) => (span(b)[1] > span(a)[1] ? b : a));
    g.label = g.items[0].time + (last.end ? `–${last.end}` : '');
    g.items.forEach((a, i) => g.items.slice(i + 1).forEach(b => { if (overlaps(a, b)) for (const p of a.guests) if (b.guests.some(q => q.name === p.name) && !g.clash.includes(p.name)) g.clash.push(p.name); }));
  }
  return out;
}
export const groupTitle = g => `${g.label} ${g.clash.length ? '時間重疊' : '分頭行動'}`;

// ---- 資料清理 ----
export function cleanMeta(m, old = {}) {
  const x = { ...old, ...m };
  const title = str(x.title, 60);
  if (!title) throw new Error('請填旅程名稱');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.start) || Number.isNaN(Date.parse(x.start))) throw new Error('出發日期不正確');
  const days = Number(x.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Error(`旅程需為 1 到 ${MAX_DAYS} 天`);
  const cur = Object.hasOwn(CURRENCIES, x.cur) ? x.cur : 'TWD';
  const rates = {};
  for (const [k, v] of Object.entries(x.rates || {})) if (Object.hasOwn(CURRENCIES, k) && k !== cur && +v > 0 && +v < 1e6) rates[k] = +v;
  // 換了結算幣別，舊匯率就不能再用
  return { title, start: x.start, days, area: str(x.area, 40), cur, rates: old.cur && old.cur !== cur && !m.rates ? {} : rates };
}
function cleanGuests(g) {
  const seen = new Map();
  for (const x of Array.isArray(g) ? g.slice(0, 60) : []) {
    const name = str(x?.name, 30), count = Math.floor(+x?.count);
    if (name && count >= 1 && count <= 99) seen.set(name, { name, count });
  }
  return [...seen.values()];
}
export function cleanBill(b) {
  const cur = Object.hasOwn(CURRENCIES, b?.cur) ? b.cur : 'TWD', p = 10 ** CURRENCIES[cur][1];
  const amount = Math.round(+b?.amount * p) / p, payer = str(b?.payer, 30);
  if (!ID.test(b?.id) || !payer || !(amount > 0) || amount > 99999999) throw new Error('費用資料不完整');
  return { id: b.id, payer, amount, cur, photo: /^[a-f0-9]{32}$/.test(b.photo) ? b.photo : '' };
}
const cleanTime = v => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '');
const FIELDS = {
  name: v => str(v, 100), place: v => str(v, 160), note: v => str(v, 500), url: v => (v ? httpsUrl(v) : ''),
  time: cleanTime, end: cleanTime, slot: v => (SLOTS.some(s => s[0] === v) ? v : ''),
  lat: v => (v !== null && v !== '' && Math.abs(+v) <= 90 ? +v : null), lng: v => (v !== null && v !== '' && Math.abs(+v) <= 180 ? +v : null),
  guests: cleanGuests,
};

// ---- 操作：每次只送改到的欄位，旅伴同時編輯不會互相蓋掉 ----
export function applyOps(source, ops) {
  const doc = structuredClone(source);
  if (!Array.isArray(ops) || !ops.length || ops.length > 100) throw new Error('操作格式不正確');
  const find = id => { const it = doc.items.find(i => i.id === id); if (!it) throw new Error('旅伴已經刪除這個行程'); return it; };
  for (const op of ops) {
    if (op.t === 'meta') {
      doc.meta = cleanMeta(op.set || {}, doc.meta);
      for (const i of doc.items) if (i.day >= doc.meta.days) i.day = -1; // 縮短天數時移到想去清單，不刪
    } else if (op.t === 'put') {
      let it = doc.items.find(i => i.id === op.id);
      if (!it) {
        if (!op.create) throw new Error('旅伴已經刪除這個行程');
        if (!ID.test(op.id)) throw new Error('行程編號不正確');
        if (doc.items.length >= 300) throw new Error('行程最多 300 個');
        it = { id: op.id, day: -1, slot: '', time: '', end: '', name: '', place: '', url: '', lat: null, lng: null, note: '', guests: [], bills: [] };
        if (Array.isArray(op.set?.bills)) it.bills = op.set.bills.slice(0, 30).map(cleanBill);
        doc.items.push(it);
      }
      for (const [k, v] of Object.entries(op.set || {})) {
        if (k === 'day') it.day = Number.isInteger(v) && v >= -1 && v < doc.meta.days ? v : -1;
        else if (Object.hasOwn(FIELDS, k)) it[k] = FIELDS[k](v);
      }
      if (!it.name) throw new Error('請填行程名稱');
      if (op.before !== undefined) {
        doc.items.splice(doc.items.indexOf(it), 1);
        const at = doc.items.findIndex(i => i.id === op.before);
        doc.items.splice(at < 0 ? doc.items.length : at, 0, it);
      }
    } else if (op.t === 'del') doc.items = doc.items.filter(i => i.id !== op.id);
    else if (op.t === 'bill') {
      const it = find(op.id), b = cleanBill(op.bill), at = it.bills.findIndex(x => x.id === b.id);
      if (at < 0 && it.bills.length >= 30) throw new Error('每個行程最多 30 筆費用');
      at < 0 ? it.bills.push(b) : (it.bills[at] = b);
    } else if (op.t === 'unbill') { const it = find(op.id); it.bills = it.bills.filter(b => b.id !== op.bill); }
    else if (op.t === 'addP') { const n = str(op.name, 30); if (n && !doc.people.includes(n)) { if (doc.people.length >= 60) throw new Error('旅伴最多 60 位'); doc.people.push(n); } }
    else if (op.t === 'delP') {
      if (doc.items.some(i => i.guests.some(g => g.name === op.name) || i.bills.some(b => b.payer === op.name))) throw new Error('這位旅伴已登記出席或付款，請先到行程裡移除');
      doc.people = doc.people.filter(p => p !== op.name);
    } else throw new Error('不支援的操作');
  }
  return doc;
}

// ---- 分帳：一律用最小幣值的整數計算 ----
export const minor = (n, cur) => Math.round(n * 10 ** CURRENCIES[cur][1]);
export const money = (m, cur) => CURRENCIES[cur][0] + (m / 10 ** CURRENCIES[cur][1]).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: CURRENCIES[cur][1] });
export function split(guests, total) {
  const n = guests.reduce((a, g) => a + g.count, 0);
  if (!n) return [];
  let rest = total % n;
  return guests.map(g => { const extra = Math.min(rest, g.count); rest -= extra; return { name: g.name, amount: Math.floor(total / n) * g.count + extra }; });
}
// 有匯率的幣別併入結算幣別，沒有匯率的各自結算
export function settle(doc) {
  const { cur, rates } = doc.meta, groups = {};
  for (const it of doc.items) for (const b of it.bills) {
    const to = b.cur === cur || rates[b.cur] ? cur : b.cur;
    const total = to === b.cur ? minor(b.amount, to) : minor(b.amount * rates[b.cur], to);
    const g = (groups[to] ??= { cur: to, total: 0, unsplit: 0, bal: new Map(), moves: [] });
    g.total += total;
    if (!it.guests.length) { g.unsplit++; continue; }
    const add = (n, v) => g.bal.set(n, (g.bal.get(n) || 0) + v);
    add(b.payer, total);
    for (const s of split(it.guests, total)) add(s.name, -s.amount);
  }
  for (const g of Object.values(groups)) {
    const owe = [...g.bal].filter(x => x[1] < 0).map(x => [x[0], -x[1]]).sort((a, b) => b[1] - a[1]);
    const get = [...g.bal].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => [...x]);
    for (const o of owe) for (const r of get) { const v = Math.min(o[1], r[1]); if (v > 0) { g.moves.push({ from: o[0], to: r[0], amount: v }); o[1] -= v; r[1] -= v; } }
  }
  return Object.values(groups).sort((a, b) => (b.cur === cur) - (a.cur === cur));
}

// ---- 地圖 ----
export function isMapHost(h) {
  return /^(maps\.app\.goo\.gl|goo\.gl|g\.co|share\.google|maps\.apple\.com|maps\.apple)$/.test(h) || isGoogle(h);
}
export const isGoogle = h => /^((www|maps|consent)\.)?google\.(com|co|[a-z]{2})(\.[a-z]{2})?$/.test(h);
export const isShort = h => /^(maps\.app\.goo\.gl|goo\.gl|g\.co|share\.google)$/.test(h);
const COORD = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*\+?(-?\d{1,3}(?:\.\d+)?)\s*$/;

// Google 分享常把地址和店名黏在一起，能分就分
export function splitPlace(q) {
  q = q.replace(/\s+/g, ' ').trim();
  const cjk = q.match(/^((?:\d{3,6})?\s*\S{2,}?(?:市|縣|區|香港|九龍|新界|澳門|路|街|道).*?\d+(?:-\d+)?(?:之\d+)?號(?:\d+樓(?:之\d+)?|\d+[Ff]|地下|地舖|地鋪)?)\s*(.{2,})$/);
  if (cjk) {
    // iPhone 會把樓層排在店名後面：「…6號招治飯店1樓」
    const floor = cjk[2].match(/^(.{2,}?)\s*((?:地下)?[\dB]+(?:樓(?:之\d+)?|[Ff]))$/);
    return floor ? { name: floor[1], place: cjk[1].trim() + floor[2] } : { name: cjk[2].trim(), place: cjk[1].trim() };
  }
  const at = q.search(/[,，]/);
  if (at > 1) return { name: q.slice(0, at).trim(), place: q.slice(at + 1).trim() };
  return { name: q, place: '' };
}
export function parseMapUrl(href) {
  let u; try { u = new URL(href); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!isMapHost(u.hostname)) return null;
  const out = { name: '', place: '', lat: null, lng: null };
  const set = (a, b) => { if (Math.abs(+a) <= 90 && Math.abs(+b) <= 180) { out.lat = +a; out.lng = +b; } };
  const dec = s => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
  const path = u.pathname.match(/\/(?:place|search)\/([^/@][^/]*)/);
  const pin = [...u.href.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)].pop(), view = u.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (pin) set(pin[1], pin[2]); else if (view && path) set(view[1], view[2]);
  const ll = u.searchParams.get('ll')?.match(COORD) || u.searchParams.get('coordinate')?.match(COORD);
  if (ll) set(ll[1], ll[2]);
  const q = path ? dec(path[1]) : u.searchParams.get('name') || u.searchParams.get('q') || u.searchParams.get('query') || u.searchParams.get('destination') || u.searchParams.get('daddr') || '';
  const c = q.match(COORD);
  if (c) set(c[1], c[2]);
  else if (q && !/^place_id:/.test(q) && !/^\d+°/.test(q)) Object.assign(out, splitPlace(q));
  if (u.searchParams.get('address')) out.place = u.searchParams.get('address');
  return out;
}
// 地圖網址裡的店家編號，可用來查完整地址
export function placeId(href) {
  const m = href.match(/0x[0-9a-f]+(?::|%3A)(0x[0-9a-f]{1,16})(?![0-9a-f])/i);
  if (m) return BigInt(m[1]).toString();
  return href.match(/[?&]cid=(\d{1,20})(?:&|$)/)?.[1] || '';
}
// 複製時少了開頭（ttps://…）或沒有 https:// 的地圖連結，先補回來
export const fixLinks = t => t.replace(/(?<![a-z])(?:h?t?t?ps?:\/\/)(?=[^\s/])/gi, m => (/^https?:/i.test(m) ? m : 'https://'))
  .replace(/(?<![\w/.:-])(?=(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]{2,6}\/maps)\/[\w-]{4,})/gi, 'https://');
export const hasLink = t => /https?:\/\/\S{6,}/.test(fixLinks(t));
// 貼上的文字 → 一或多個地點。支援「店名＋地址＋連結」、純連結、一行一個店名
export function parsePaste(raw) {
  const text = fixLinks(raw);
  const out = []; let last = 0;
  const lines = s => s.split(/\n+/).map(x => x.replace(/^[\s•・\-–—*]+|[\s:：]+$/g, '').trim()).filter(Boolean);
  for (const m of text.matchAll(/https?:\/\/[^\s<>"'，。）】]+/g)) {
    const before = lines(text.slice(last, m.index)); last = m.index + m[0].length;
    let u; try { u = new URL(m[0]); } catch { continue; }
    u.protocol = 'https:';
    const map = isMapHost(u.hostname), p = (map && !isShort(u.hostname) && parseMapUrl(u.href)) || {};
    const own = before.length ? { name: before[0], place: before.slice(1).join(' ') } : {};
    out.push({ name: own.name || p.name || '', place: own.place || p.place || '', lat: p.lat ?? null, lng: p.lng ?? null, url: u.href, map, short: isShort(u.hostname) });
  }
  if (!out.length) return lines(text).slice(0, 40).map(name => ({ name: name.slice(0, 100), place: '', lat: null, lng: null, url: '', map: false, short: false }));
  return out.slice(0, 40);
}
const query = (it, area) => [it.name, it.place || area].filter(Boolean).join(' ');
export const mapHref = (it, area = '') => it.url || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query(it, area));
const point = (it, area) => encodeURIComponent(it.lat !== null && it.lng !== null ? `${it.lat},${it.lng}` : query(it, area));
export const navHref = (it, area = '') => 'https://www.google.com/maps/dir/?api=1&destination=' + point(it, area);
// Google 路線網址最多 9 個中途點
export function routeHref(items, area = '') {
  const list = items.slice(0, 11);
  if (list.length < 2) return '';
  const mid = list.slice(1, -1).map(i => point(i, area)).join('%7C');
  return `https://www.google.com/maps/dir/?api=1&origin=${point(list[0], area)}&destination=${point(list.at(-1), area)}${mid ? '&waypoints=' + mid : ''}`;
}
export const when = it => it.time || SLOTS.find(s => s[0] === it.slot)[1];
// 對外分享時，沒排時間的就不標
export const whenPublic = it => (it.time || it.slot ? when(it) : '');
export const dayText = items => items.map(i => `${whenPublic(i)} ${i.name}`.trim()).join('、');
// 分享內容的指紋：行程改過就不再顯示舊圖
// show：1 附備註、2 附出席名單，可相加
export const daySignature = (doc, day, show) => JSON.stringify([doc.meta.title, doc.meta.start, doc.meta.area, show, dayItems(doc, day).map(i => [i.slot, i.time, i.end || '', i.name, i.place, show & 1 ? i.note : '', show & 2 ? guestText(i) : headcount(i)])]);
