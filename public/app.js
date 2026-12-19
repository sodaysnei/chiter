import * as L from './lib.js';
import { drawCard, drawLong } from './card.js';

const { esc } = L, $ = (s, r = document) => r.querySelector(s), app = $('#app'), sheetEl = $('#sheet'), toastEl = $('#toast');
const IN_LINE = /\bLine\//i.test(navigator.userAgent), MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const uid = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('chiter-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('chiter-' + k, JSON.stringify(v)); } catch { /* 無痕模式不能存，連結本身仍可用 */ } } };
const ICON = {
  plus: '<path d="M12 5v14M5 12h14"/>', pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>', share: '<path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/>',
  grip: '<path d="M5 9h14M5 15h14"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

let key = '', doc = null, v = 0, tab = 'plan', sheet = null, busy = false, dragging = false, timer = 0, delay = 4000, online = true, incoming = '';

// ---------- 連線 ----------
async function call(path, opt = {}) {
  let r;
  try { r = await fetch(path, { ...opt, headers: { ...(key && { 'x-trip-key': key }), ...opt.headers } }); } catch { throw new Error('目前沒有連線，請稍後再試'); }
  if (r.status === 204) return null;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || '連線失敗，請再試一次'), { status: r.status });
  return d;
}
const post = (path, data) => call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
function accept(d) { if (d && d.v >= v) { doc = d.doc; v = d.v; remember(); if (!dragging) render(); } }
async function save(ops) { const d = await post('/api/ops', { ops }); online = true; delay = 4000; accept(d); }
async function act(ops, msg, undo) { try { await save(ops); if (msg) toast(msg, undo); return true; } catch (e) { toast(e.message); return false; } }
async function poll() {
  clearTimeout(timer);
  const k = key;
  if (!k) return;
  if (!document.hidden && !dragging) {
    try {
      const d = await call('/api/trip?v=' + v);
      if (k !== key) return;
      const was = online; online = true;
      if (d) { delay = 4000; accept(d); } else { delay = Math.min(delay * 1.15, 20000); if (!was) render(); }
    } catch (e) {
      if (k !== key) return;
      if (e.status === 404 || e.status === 403) return fail(e.message);
      if (online) { online = false; if (doc) render(); }
      if (!doc) app.innerHTML = `<main><p class="empty">${esc(e.message)}</p></main>`;
    }
  }
  timer = setTimeout(poll, delay);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { delay = 4000; poll(); } });

function toast(msg, undo) {
  clearTimeout(toastEl.t);
  toastEl.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">復原</button>' : ''}`;
  toastEl.className = 'on';
  if (undo) $('button', toastEl).onclick = () => { toastEl.className = ''; act(undo, '已復原'); };
  toastEl.t = setTimeout(() => { toastEl.className = ''; }, undo ? 8000 : 3500);
}
function remember() {
  const list = store.get('trips', []).filter(t => t.key !== key);
  store.set('trips', [{ key, title: doc.meta.title, start: doc.meta.start, days: doc.meta.days }, ...list].slice(0, 30));
}
const range = m => { const a = L.dayInfo(m.start, 0), b = L.dayInfo(m.start, m.days - 1); return m.days === 1 ? `${a.md}（${a.wd}）` : `${a.md}（${a.wd}）至 ${b.md}（${b.wd}）`; };
const inviteUrl = () => `${location.origin}/#${key}`;

// ---------- 首頁 ----------
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const curOptions = sel => Object.keys(L.CURRENCIES).map(c => `<option ${c === sel ? 'selected' : ''}>${c}</option>`).join('');
const metaFields = m => `
<label>旅程名稱<input name="title" required maxlength="60" placeholder="例如：香港三天兩夜" value="${esc(m.title)}"></label>
<div class="two"><label>出發<input name="start" type="date" required value="${m.start}"></label><label>回程<input name="end" type="date" required value="${L.dayInfo(m.start, m.days - 1).iso}"></label></div>
<div class="two"><label>城市（選填）<input name="area" maxlength="40" placeholder="例如：香港" value="${esc(m.area)}"></label><label>結算幣別<select name="cur">${curOptions(m.cur)}</select></label></div>`;
function readMeta(f) {
  const x = Object.fromEntries(new FormData(f)), days = L.dayCount(x.start, x.end);
  if (!(days >= 1)) throw new Error('回程日期要在出發日期之後');
  return { title: x.title, start: x.start, days, area: x.area, cur: x.cur };
}
function home(msg = '') {
  key = ''; doc = null; v = 0; clearTimeout(timer); closeSheet();
  const trips = store.get('trips', []), zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  app.innerHTML = `<main class="home"><nav class="top"><a class="brand" href="/">chiter</a></nav>
<header><h1>一起排行程</h1><p>開好旅程，把連結傳給旅伴就能共同編輯，不用註冊。</p></header>
${msg ? `<p class="alert">${esc(msg)}</p>` : ''}
${trips.length ? `<section><h2>最近的旅程</h2><ul class="trips">${trips.map(t => `<li><a href="/#${esc(t.key)}"><b>${esc(t.title)}</b><span>${range(t)}</span></a></li>`).join('')}</ul></section>` : ''}
<form id="create" class="panel"><h2>開新旅程</h2>${metaFields({ title: '', start: today(), days: 3, area: '', cur: zone === 'Asia/Hong_Kong' ? 'HKD' : 'TWD' })}<button class="btn primary wide">建立旅程</button></form>
<footer><a href="https://sodaysnei.com/"><img src="/icons/sodaysnei.png" alt="" width="24" height="24">sodaysnei 製作</a></footer></main>`;
}
function fail(msg) { const bad = key; store.set('trips', store.get('trips', []).filter(t => t.key !== bad)); history.replaceState(null, '', '/'); home(msg); }

// ---------- 旅程 ----------
function card(it) {
  const n = L.headcount(it), bills = it.bills.length, all = doc.people.length > 1 && doc.people.every(p => it.guests.some(g => g.name === p));
  const who = n ? `<small class="who"><b>${n} 人</b>${all ? '全員出席' : esc(L.guestText(it))}</small>` : '<small class="who">還沒選誰會去</small>';
  return `<li class="card s-${it.slot || 'na'}" data-id="${it.id}"><button class="grip" data-grip aria-label="拖曳 ${esc(it.name)}">${icon('grip')}</button>
<button class="body" data-act="edit" data-id="${it.id}"><time>${esc(L.when(it))}${it.time && it.end ? `<small>至 ${esc(it.end)}</small>` : ''}</time><span><b>${esc(it.name)}</b>${it.place ? `<small>${esc(it.place)}</small>` : ''}${who}${it.note ? `<small class="note">${esc(it.note)}</small>` : ''}${bills ? `<small>${bills} 筆費用</small>` : ''}</span></button>
<a class="map" href="${esc(L.mapHref(it, doc.meta.area))}" target="_blank" rel="noopener" aria-label="在地圖看 ${esc(it.name)}">${icon('pin')}</a></li>`;
}
function groupBlock(g) {
  if (g.items.length < 2) return card(g.items[0]);
  const free = doc.people.filter(p => !g.items.some(i => i.guests.some(x => x.name === p)));
  return `<li class="split"><h3>${esc(L.groupTitle(g))}</h3>${g.clash.length ? `<p class="clash">${esc(g.clash.join('、'))} 同時排了兩個活動</p>` : ''}<ul>${g.items.map(card).join('')}</ul>${free.length ? `<p>還沒安排：${esc(free.join('、'))}</p>` : ''}</li>`;
}
function dayBlock(i) {
  const items = i < 0 ? doc.items.filter(x => x.day < 0) : L.dayItems(doc, i), d = i < 0 ? null : L.dayInfo(doc.meta.start, i);
  return `<section class="day" id="d${i}" data-day="${i}"><div class="dayhead"><h2>${d ? `${d.md}<small>週${d.wd}</small>` : '想去清單'}</h2>
${d && items.length ? `<button class="btn small" data-act="share" data-day="${i}">${icon('share')}分享這天</button>` : ''}</div>
<ul class="cards">${d ? L.groupItems(items).map(groupBlock).join('') : items.map(card).join('')}</ul><button class="add" data-act="add" data-day="${i}">${icon('plus')}${d ? `加到 ${d.md}` : '先放著，之後再排'}</button></section>`;
}
function plan() {
  const n = doc.meta.days, days = [...Array(n).keys(), -1];
  return `<div class="strip" role="navigation" aria-label="日期">${days.map(i => { const d = i < 0 ? null : L.dayInfo(doc.meta.start, i); return `<button data-act="jump" data-day="${i}">${d ? `<b>${d.md}</b>${d.wd}` : '<b>想去</b>清單'}</button>`; }).join('')}</div><div class="days">${days.map(dayBlock).join('')}</div>`;
}
function costs() {
  const groups = L.settle(doc), bills = doc.items.flatMap(i => i.bills.map(b => ({ i, b }))), cur = doc.meta.cur;
  if (!bills.length) return '<p class="empty">還沒有費用。打開任何一個行程，就能記下誰先付了多少。</p>';
  const foreign = [...new Set(bills.map(x => x.b.cur))].filter(c => c !== cur);
  return `${groups.map(g => `<section class="panel"><h2>${groups.length > 1 ? g.cur + ' ' : ''}總共 ${L.money(g.total, g.cur)}</h2>
${g.moves.length ? `<ul class="moves">${g.moves.map(m => `<li><span><b>${esc(m.from)}</b> 給 <b>${esc(m.to)}</b></span><strong>${L.money(m.amount, g.cur)}</strong></li>`).join('')}</ul>` : '<p>不用互相轉帳。</p>'}
${g.unsplit ? `<p class="alert">有 ${g.unsplit} 筆費用還沒選出席的人，沒有算進分帳。</p>` : ''}</section>`).join('')}
${foreign.length ? `<form id="rates" class="panel"><h2>匯率</h2><p>填了就會合併成 ${cur} 結算，留空則各幣別分開算。</p>${foreign.map(c => `<label class="rate">1 ${c} 等於<input name="${c}" type="number" inputmode="decimal" step="any" min="0" value="${doc.meta.rates[c] || ''}">${cur}</label>`).join('')}<button class="btn">儲存匯率</button></form>` : ''}
<section><h2>每筆費用</h2><ul class="bills">${bills.map(({ i, b }) => `<li><button data-act="edit" data-id="${i.id}"><span><b>${esc(i.name)}</b><small>${esc(b.payer)} 先付</small></span><strong>${L.money(L.minor(b.amount, b.cur), b.cur)}</strong></button></li>`).join('')}</ul></section>`;
}
function crew() {
  return `<section class="panel"><h2>邀請共同編輯</h2><p>有這個連結的人都能修改行程和費用，只傳給旅伴就好。</p><div class="sharebtns" data-kind="invite">${shareButtons()}</div></section>
<section class="panel"><h2>旅伴名單</h2><p>加了名字，就能在行程裡勾選誰會去、誰先付錢。</p>${doc.people.length ? `<ul class="people">${doc.people.map(p => `<li>${esc(p)}<button data-act="delp" data-name="${esc(p)}" aria-label="移除 ${esc(p)}">${icon('close')}</button></li>`).join('')}</ul>` : ''}
<form id="addp" class="inline"><input name="name" aria-label="旅伴暱稱" placeholder="旅伴暱稱" maxlength="30" required autocomplete="off"><button class="btn">加入</button></form></section>
${IN_LINE ? `<p><a class="text" href="/?openExternalBrowser=1#${key}">用手機瀏覽器開啟這趟旅程</a></p>` : ''}`;
}
function render() {
  if (!doc) return;
  const typed = document.activeElement?.closest?.('#addp,#rates') ? [document.activeElement.form.id, document.activeElement.name, document.activeElement.value] : null;
  const stripX = $('.strip')?.scrollLeft || 0;
  document.title = doc.meta.title + ' | chiter';
  app.innerHTML = `<main><nav class="top"><a class="brand" href="/" data-act="home">chiter</a>${online ? '' : '<span class="offline">連線中斷，重試中</span>'}<button class="btn small" data-act="tab" data-tab="crew">邀請旅伴</button></nav>
<header><button class="edit" data-act="meta" aria-label="修改旅程">${icon('edit')}</button><h1>${esc(doc.meta.title)}</h1><p>${range(doc.meta)}${doc.meta.area ? '，' + esc(doc.meta.area) : ''}</p></header>
<div class="tabs" role="tablist">${[['plan', '行程'], ['costs', '分帳'], ['crew', '旅伴']].map(([k, n]) => `<button role="tab" aria-selected="${tab === k}" data-act="tab" data-tab="${k}">${n}</button>`).join('')}</div>
${tab === 'plan' ? plan() : tab === 'costs' ? costs() : crew()}</main>${tab === 'plan' ? `<button class="fab" data-act="add">${icon('plus')}新增行程</button>` : ''}`;
  if ($('.strip')) { $('.strip').scrollLeft = stripX; spy(); }
  if (typed) { const el = document.forms[typed[0]]?.elements[typed[1]]; if (el) { el.value = typed[2]; el.focus(); } }
}
let current = 0;
function spy() {
  if (tab !== 'plan' || !doc) return;
  const all = [...document.querySelectorAll('.day')]; let at = all[0];
  for (const s of all) if (s.getBoundingClientRect().top < 170) at = s;
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4 && scrollY > 0 && innerWidth < 760) at = all.at(-1);
  current = +at.dataset.day;
  document.querySelectorAll('.strip button').forEach(b => b.classList.toggle('on', b.dataset.day === at.dataset.day));
}
addEventListener('scroll', spy, { passive: true });

// ---------- 彈出面板 ----------
let lastFocus = null;
function openSheet(s) { if (!sheet) lastFocus = document.activeElement; sheet = s; document.body.classList.add('locked'); app.inert = true; drawSheet(); sheetEl.firstElementChild.scrollTop = 0; }
function closeSheet() { if (!sheet) return; for (const u of sheet.urls || []) URL.revokeObjectURL(u); sheet = null; sheetEl.innerHTML = ''; document.body.classList.remove('locked'); app.inert = false; lastFocus?.isConnected && lastFocus.focus(); }
function tryClose() { if (sheet?.type === 'item' && changed() && !confirm('還沒儲存，確定關閉？')) return; closeSheet(); }
const frame = (title, body, foot = '') => `<div class="veil" data-act="veil"><div class="sheet" role="dialog" aria-modal="true" aria-label="${title}"><div class="sheethead"><h2>${title}</h2><button class="x" data-act="close" aria-label="關閉">${icon('close')}</button></div>${body}${foot ? `<div class="foot">${foot}</div>` : ''}</div></div>`;
function drawSheet() {
  const top = $('.sheetbody', sheetEl)?.scrollTop || 0;
  sheetEl.innerHTML = { item: itemSheet, bulk: bulkSheet, meta: metaSheet, share: shareSheet }[sheet.type]();
  const b = $('.sheetbody', sheetEl); if (b) b.scrollTop = top;
  grow();
}
function grow() { const t = $('#q'); if (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; } }

const chips = (name, list, sel) => `<div class="chips" role="group">${list.map(([val, label]) => `<button type="button" data-pick="${name}" data-val="${esc(val)}" aria-pressed="${String(val) === String(sel)}">${label}</button>`).join('')}</div>`;
const dayChoices = () => [...[...Array(doc.meta.days).keys()].map(i => { const d = L.dayInfo(doc.meta.start, i); return [i, `${d.md} ${d.wd}`]; }), [-1, '想去清單']];

function newItem(day) { return { id: uid(), day, slot: '', time: '', end: '', name: '', place: '', url: '', lat: null, lng: null, note: '', guests: [], bills: [] }; }
function openItem(it, isNew, guests) {
  const d = { end: '', ...structuredClone(it) };
  // 新行程預設全員出席，少點幾下
  if (isNew) d.guests = guests || doc.people.map(name => ({ name, count: 1 }));
  openSheet({ type: 'item', isNew, d, orig: structuredClone(d), more: !isNew && !!(it.note || it.bills.length), files: {}, urls: [] });
  if (isNew && !incoming) $('#q').focus();
}
const changed = () => JSON.stringify(sheet.d) !== JSON.stringify(sheet.orig);

function linkBox() {
  const { d, link } = sheet, area = doc.meta.area;
  if (link === 'busy') return '<p class="linked">正在讀取地圖資料</p>';
  if (d.url) return `<div class="linked"><span>${icon('pin')}${link === 'fail' ? '連結已存好，但讀不到店名，請自己填上' : link === 'noplace' ? '已連結地圖，但查不到地址，可以自己填' : '已連結地圖'}</span><a href="${esc(d.url)}" target="_blank" rel="noopener">打開看看</a><button type="button" data-act="unlink">移除</button></div>`;
  return `<div class="finder"><a class="btn" id="find" target="_blank" rel="noopener" href="${esc(d.name ? L.mapHref(d, area) : 'https://www.google.com/maps')}">到 Google 地圖找</a>${navigator.clipboard?.readText ? '<button type="button" class="btn" data-act="paste">貼上地圖連結</button>' : ''}</div>
<p class="hint">在 Google 地圖按「分享」、「複製連結」，回來貼在上面的欄位，店名和地址會自動填好。只打店名也可以。</p>`;
}
function itemSheet() {
  const { d, isNew, more, saving } = sheet, all = [...new Set([...doc.people, ...d.guests.map(g => g.name)])];
  return frame(isNew ? '新增行程' : '編輯行程', `<form id="item" class="sheetbody">
<label>要去哪裡？<textarea id="q" name="name" rows="1" maxlength="2000" placeholder="打店名，或貼上 Google 地圖連結" autocomplete="off" enterkeyhint="done">${esc(d.name)}</textarea></label>
<div id="link">${linkBox()}</div>
<fieldset><legend>哪一天</legend>${chips('day', dayChoices(), d.day)}</fieldset>
<fieldset><legend>什麼時候</legend><div class="when">${chips('slot', L.SLOTS, d.slot)}</div><div class="two times"><label>開始<input name="time" type="time" value="${d.time}"></label><label>結束（選填）<input name="end" type="time" value="${d.end}" ${d.time ? '' : 'disabled'}></label></div></fieldset>
<label>地址或集合地點<input name="place" maxlength="160" value="${esc(d.place)}"></label>
<fieldset><legend>誰會去${d.guests.length ? `（${L.headcount(d)} 人）` : ''}</legend>${all.length ? `<div class="chips">${all.map(n => { const g = d.guests.find(x => x.name === n); return `<button type="button" data-act="guest" data-name="${esc(n)}" aria-pressed="${!!g}">${esc(n)}</button>`; }).join('')}</div>
${d.guests.length ? `<details class="counts"><summary>有人帶家人或朋友</summary>${d.guests.map((g, i) => `<label class="rate">${esc(g.name)} 含本人<input type="number" min="1" max="99" inputmode="numeric" data-count="${i}" value="${g.count}">人</label>`).join('')}</details>` : ''}` : ''}
<div class="inline"><input id="newp" maxlength="30" placeholder="加入旅伴暱稱" aria-label="加入旅伴暱稱"><button type="button" class="btn" data-act="newp">加入</button></div></fieldset>
${!isNew && d.time && d.day >= 0 ? '<button type="button" class="btn wide branch" data-act="branch">有人要去別的地方？同時段再加一個</button>' : ''}
<button type="button" class="more" data-act="more" aria-expanded="${more}">${more ? '收起' : '備註和費用'}</button>
${more ? `<label>備註<textarea name="note" rows="2" maxlength="500" placeholder="訂位、票券、注意事項">${esc(d.note)}</textarea></label>
<fieldset><legend>誰會去</legend>${all.length ? `<div class="chips">${all.map(n => { const g = d.guests.find(x => x.name === n); return `<button type="button" data-act="guest" data-name="${esc(n)}" aria-pressed="${!!g}">${esc(n)}</button>`; }).join('')}</div>
${d.guests.length ? `<details class="counts"><summary>有人帶家人或朋友</summary>${d.guests.map((g, i) => `<label class="rate">${esc(g.name)} 含本人<input type="number" min="1" max="99" inputmode="numeric" data-count="${i}" value="${g.count}">人</label>`).join('')}</details>` : ''}` : ''}
<div class="inline"><input id="newp" maxlength="30" placeholder="加入旅伴暱稱" aria-label="加入旅伴暱稱"><button type="button" class="btn" data-act="newp">加入</button></div></fieldset>
<fieldset><legend>費用</legend>${d.bills.map((b, i) => billBox(b, i, all)).join('')}<button type="button" class="btn wide" data-act="bill">${icon('plus')}記一筆費用</button></fieldset>` : ''}
${isNew ? '' : '<button type="button" class="danger" data-act="del">刪除這個行程</button>'}</form>`,
  `${isNew ? `<button class="btn" data-act="saveagain" ${saving ? 'disabled' : ''}>存好再加一個</button>` : ''}<button class="btn primary" data-act="saveitem" ${saving ? 'disabled' : ''}>${saving ? '儲存中' : isNew ? '加入行程' : '儲存'}</button>`);
}
function billBox(b, i, all) {
  const n = sheet.d.guests.reduce((a, g) => a + g.count, 0), src = sheet.files[b.id]?.url || (b.photo ? '/p/' + b.photo : '');
  return `<div class="bill"><div class="two"><label>誰先付<select data-bill="${i}" data-f="payer"><option value="">選擇</option>${[...new Set([...all, b.payer].filter(Boolean))].map(p => `<option ${p === b.payer ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
<label>金額<span class="amount"><select data-bill="${i}" data-f="cur" aria-label="幣別">${curOptions(b.cur)}</select><input type="number" inputmode="decimal" step="any" min="0" data-bill="${i}" data-f="amount" value="${b.amount || ''}"></span></label></div>
<p class="hint" data-split="${i}">${splitText(b, n)}</p>
${src ? `<a href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="收據"></a>` : ''}
<div class="finder"><label class="btn file">${src ? '換一張收據' : '加收據照片'}<input type="file" accept="image/*" data-file="${i}"></label>${src ? `<button type="button" class="btn" data-act="nophoto" data-i="${i}">移除照片</button>` : ''}<button type="button" class="btn" data-act="unbill" data-i="${i}">刪除這筆</button></div></div>`;
}
const splitText = (b, n) => (!n ? '先選誰會去，才能分帳。' : b.amount > 0 ? '分成 ' + L.split(sheet.d.guests, L.minor(b.amount, b.cur)).map(s => `${esc(s.name)} ${L.money(s.amount, b.cur)}`).join('、') : `由 ${n} 人平分`);

// 貼上或輸入內容：自動辨認地圖分享文字
async function smart(text) {
  const found = L.parsePaste(text);
  if (found.length > 1) return openSheet({ type: 'bulk', list: found.map(f => ({ ...f, on: true })), day: sheet.d?.day ?? 0 });
  const f = found[0];
  if (!f) return;
  const s = sheet, d = s.d;
  if (f.url) {
    if (d.url && d.url !== f.url) d.place = ''; // 換成別的地點，舊地址不能留著
    d.url = f.url; d.name = f.name || (L.hasLink(d.name) ? '' : d.name.trim()); d.lat = f.lat; d.lng = f.lng;
    if (f.place) d.place = f.place;
    if (f.map) {
      s.link = 'busy'; drawSheet();
      const p = await lookup(f.url);
      if (sheet !== s || d.url !== f.url) return;
      if (p) fill(d, p);
    }
    s.link = !d.name ? 'fail' : f.map && !d.place ? 'noplace' : 'ok';
  } else d.name = f.name;
  drawSheet();
  if (!d.name) $('#q').focus();
}
// 只補空著的欄位，自己打的不覆蓋
function fill(d, p) { d.name ||= p.name; d.place ||= p.place; if (p.lat !== null) { d.lat = p.lat; d.lng = p.lng; } }
// 先前存進來、沒抓到店名或地址的連結，打開旅程時自動補上
const tried = new Set();
async function backfill() {
  const k = key;
  for (const it of [...doc.items]) {
    const bad = L.hasLink(it.name) && !/\s/.test(it.name.trim());
    if (tried.has(it.id) || !(bad || (it.url && it.lat === null && !it.place))) continue;
    tried.add(it.id);
    const url = it.url || L.parsePaste(it.name)[0]?.url, p = url && L.isMapHost(new URL(url).hostname) && await lookup(url);
    if (key !== k) return;
    const now = doc.items.find(i => i.id === it.id);
    if (!p || !now || now.url !== it.url || now.name !== it.name || sheet?.d?.id === it.id) continue;
    const set = { ...(!it.url && { url }), ...(bad && p.name && { name: p.name }), ...(!now.place && p.place && { place: p.place }), ...(p.lat !== null && { lat: p.lat, lng: p.lng }) };
    if (Object.keys(set).length) try { await save([{ t: 'put', id: it.id, set }]); } catch { /* 下次打開再補 */ }
  }
}
async function lookup(url) { try { return (await post('/api/resolve', { url })).place; } catch { return null; } }
function bulkSheet() {
  const n = sheet.list.filter(x => x.on).length;
  return frame(`找到 ${sheet.list.length} 個地點`, `<div class="sheetbody"><ul class="found">${sheet.list.map((f, i) => `<li><label><input type="checkbox" data-found="${i}" ${f.on ? 'checked' : ''}><span><b>${esc(f.name || '地圖連結')}</b>${f.place ? `<small>${esc(f.place)}</small>` : ''}</span></label></li>`).join('')}</ul>
<fieldset><legend>放到哪一天</legend>${chips('bulkday', dayChoices(), sheet.day)}</fieldset></div>`, `<button class="btn primary" data-act="savebulk" ${!n || sheet.saving ? 'disabled' : ''}>${sheet.saving ? '加入中' : `加入 ${n} 個地點`}</button>`);
}
async function saveBulk() {
  const s = sheet, guests = doc.people.map(name => ({ name, count: 1 }));
  s.saving = true; drawSheet();
  const list = s.list.filter(x => x.on);
  await Promise.all(list.filter(f => f.map && !(f.name && f.place)).map(async f => { const p = await lookup(f.url); if (p) fill(f, p); }));
  const ids = list.map(uid);
  const ok = await act(list.map((f, i) => ({ t: 'put', id: ids[i], create: true, set: { name: f.name || '地圖上的地點', place: f.place, url: f.url, lat: f.lat, lng: f.lng, day: s.day, guests } })), `已加入 ${list.length} 個地點`, ids.map(id => ({ t: 'del', id })));
  if (sheet !== s) return;
  if (ok) { closeSheet(); jump(s.day); } else { s.saving = false; drawSheet(); }
}

async function shrink(file) {
  const img = new Image(), u = URL.createObjectURL(file);
  try {
    img.src = u; await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.8, 0.6, 0.4]) { const b = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); if (b && b.size < 880000) return b; }
    throw new Error();
  } catch { throw new Error('這張照片無法讀取，請改用 JPEG 或 PNG'); } finally { URL.revokeObjectURL(u); }
}
async function saveItem(again) {
  const s = sheet, { d, orig, isNew } = s;
  if (s.saving) return;
  if (s.link === 'busy') return toast('正在讀取地圖資料，請稍等');
  if (L.hasLink(d.name)) { await smart(d.name); if (sheet !== s || !d.name) return; }
  if (!d.time) d.end = '';
  if (L.badEnd(d)) return toast('結束時間要比開始晚');
  d.name = d.name.trim().slice(0, 100);
  if (!d.name) { toast('請填要去哪裡'); return $('#q').focus(); }
  for (const b of d.bills) if (!b.payer || !(b.amount > 0)) { toast('費用要選付款人並填金額'); return; }
  if (d.bills.length && !d.guests.length) return toast('先選誰會去，才能分帳');
  s.saving = true; drawSheet();
  try {
    for (const b of d.bills) if (s.files[b.id]) { b.photo = (await call('/api/photos', { method: 'POST', body: s.files[b.id].blob })).id; URL.revokeObjectURL(s.files[b.id].url); delete s.files[b.id]; }
    const set = {}, ops = [];
    for (const k of ['name', 'place', 'note', 'url', 'time', 'end', 'slot', 'lat', 'lng', 'day', 'guests']) if (isNew || JSON.stringify(d[k]) !== JSON.stringify(orig[k])) set[k] = d[k];
    const put = { t: 'put', id: d.id, set, ...(isNew && { create: true }) };
    if (isNew || 'time' in set || 'day' in set || 'slot' in set) put.before = L.beforeId(doc.items, d);
    if (Object.keys(set).length) ops.push(put);
    for (const b of d.bills) if (JSON.stringify(b) !== JSON.stringify(orig.bills.find(x => x.id === b.id))) ops.push({ t: 'bill', id: d.id, bill: b });
    for (const b of orig.bills) if (!d.bills.some(x => x.id === b.id)) ops.push({ t: 'unbill', id: d.id, bill: b.id });
    if (ops.length) await save(ops);
    if (sheet !== s) return;
    closeSheet();
    if (isNew) { toast('已加入 ' + d.name); if (again) { const n = newItem(d.day); n.slot = d.slot; openItem(n, true); } else jump(d.day); } else toast('已儲存');
  } catch (e) { toast(e.message); if (sheet === s) { s.saving = false; drawSheet(); } }
}
const jump = day => { if (tab !== 'plan') { tab = 'plan'; render(); } $('#d' + day)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };

const metaSheet = () => frame('修改旅程', `<form id="metaform" class="sheetbody">${metaFields(doc.meta)}<p class="hint">縮短天數時，多出來的行程會移到想去清單。</p><button type="button" class="danger" data-act="deltrip">刪除整趟旅程</button></form>`, '<button class="btn primary" form="metaform">儲存</button>');

// ---------- 分享 ----------
const shareButtons = () => `<button type="button" class="btn line" data-act="to" data-to="line">傳到 LINE</button><button type="button" class="btn" data-act="to" data-to="wa">傳到 WhatsApp</button><button type="button" class="btn" data-act="to" data-to="copy">複製連結</button>`;
async function openShare(day) {
  const s = { type: 'share', day, notes: false, names: false, state: 'busy', urls: [] };
  openSheet(s); await makeShare(s);
}
async function makeShare(s) {
  s.state = 'busy'; drawSheet();
  try {
    const [card, long] = await Promise.all([drawCard(doc, s.day), drawLong(doc, s.day, +s.notes + 2 * s.names)]);
    const head = new Uint8Array(4); new DataView(head.buffer).setUint32(0, card.size);
    const r = await call(`/api/share?day=${s.day}&notes=${+s.notes + 2 * s.names}`, { method: 'POST', body: new Blob([head, card, long]) });
    Object.assign(s, { state: 'ok', token: r.token, ver: r.ver, long });
  } catch (e) { s.state = 'fail'; s.error = e.message; }
  if (sheet === s) drawSheet();
}
const shareTitle = day => { const d = L.dayInfo(doc.meta.start, day); return `${d.md}（${d.wd}）${doc.meta.title}`; };
function shareSheet() {
  const s = sheet, items = L.dayItems(doc, s.day), base = `/s/${s.token}`;
  if (s.state === 'busy') return frame('分享這天', '<div class="sheetbody"><p class="empty">正在製作預覽</p></div>');
  if (s.state === 'fail') return frame('分享這天', `<div class="sheetbody"><p class="alert">${esc(s.error)}</p></div>`, '<button class="btn primary" data-act="reshare">再試一次</button>');
  let file = null; try { file = new File([s.long], 'chiter.jpg', { type: 'image/jpeg' }); } catch { /* 舊瀏覽器沒有 File */ }
  return frame('分享這天', `<div class="sheetbody"><p>朋友收到的訊息會長這樣：</p>
<a class="preview" href="${base}" target="_blank" rel="noopener"><img src="${base}/card.jpg?v=${s.ver}" width="1200" height="630" alt="訊息預覽圖"><b>${esc(shareTitle(s.day))}</b><small>${esc(L.dayText(items).slice(0, 70))}</small></a>
<div class="sharebtns" data-kind="day">${shareButtons()}</div>
<label class="check"><input type="checkbox" id="withnotes" ${s.notes ? 'checked' : ''}>連備註一起分享</label>
<label class="check"><input type="checkbox" id="withnames" ${s.names ? 'checked' : ''}>顯示每個活動誰會去</label>
<p class="hint">對方只能看這一天，不能修改，也看不到費用。${s.names ? '' : '出席只顯示人數，不顯示名字。'}</p>
<details class="save"><summary>存成圖片</summary><p>${file && navigator.canShare?.({ files: [file] }) ? '<button type="button" class="btn" data-act="saveimg">儲存或轉傳圖片</button>' : '長按圖片就能儲存或轉傳。'}</p><img src="${base}/day.jpg?v=${s.ver}" alt="當日行程圖"></details>
<button type="button" class="danger" data-act="unshare">停止分享這天</button></div>`);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* LINE 內建瀏覽器可能不給用，改用舊方法 */ }
  const t = document.createElement('textarea'); t.value = text; t.readOnly = true; t.className = 'offscreen';
  (sheetEl.querySelector('.sheet') || document.body).append(t); t.select(); t.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* 交給下面的手動複製 */ }
  t.remove(); return ok;
}
async function sendTo(to, kind) {
  const day = kind === 'day', url = day ? `${location.origin}/s/${sheet.token}?v=${sheet.ver}` : inviteUrl();
  const text = `${day ? shareTitle(sheet.day) : `一起排「${doc.meta.title}」的行程`}\n${url}`;
  if (to === 'copy') { if (await copy(url)) toast('已複製連結'); else prompt('請長按複製連結', url); return; }
  const href = to === 'wa' ? 'https://wa.me/?text=' + encodeURIComponent(text) : MOBILE ? 'https://line.me/R/share?text=' + encodeURIComponent(text) : 'https://social-plugins.line.me/lineit/share?url=' + encodeURIComponent(url);
  if (MOBILE) location.href = href; else open(href, '_blank', 'noopener');
}

// ---------- 事件 ----------
const ACT = {
  home(e) { e.preventDefault(); history.pushState(null, '', '/'); home(); },
  tab(_, b) { tab = b.dataset.tab; render(); scrollTo(0, 0); },
  jump(_, b) { jump(+b.dataset.day); },
  meta() { openSheet({ type: 'meta' }); },
  add(_, b) { openItem(newItem(b.dataset.day === undefined ? current : +b.dataset.day), true); },
  edit(_, b) { const it = doc.items.find(i => i.id === b.dataset.id); if (it) { openItem(it, false); if (tab === 'costs') { sheet.more = true; drawSheet(); } } },
  share(_, b) { openShare(+b.dataset.day); },
  reshare() { makeShare(sheet); },
  close: tryClose,
  veil(e, b) { if (e.target === b) tryClose(); },
  branch() {
    if (changed()) return toast('先儲存這個行程，再加同時段的活動');
    const { d } = sheet, busyNames = doc.items.filter(i => i.day === d.day && i.time && L.groupItems([d, i]).length === 1).flatMap(i => i.guests.map(g => g.name));
    const rest = doc.people.filter(p => !busyNames.includes(p) && !d.guests.some(g => g.name === p)).map(name => ({ name, count: 1 }));
    openItem({ ...newItem(d.day), slot: d.slot, time: d.time, end: d.end }, true, rest);
  },
  more() { sheet.more = !sheet.more; drawSheet(); },
  unlink() { Object.assign(sheet.d, { url: '', lat: null, lng: null }); sheet.link = ''; drawSheet(); },
  async paste() {
    let t = ''; try { t = await navigator.clipboard.readText(); } catch { /* 使用者沒允許 */ }
    if (!t.trim()) { toast('請長按上面的欄位，選「貼上」'); return $('#q')?.focus(); }
    if (!L.hasLink(t)) return toast('剪貼簿裡沒有地圖連結');
    if (sheet?.type === 'item') smart(t);
  },
  guest(_, b) { const d = sheet.d, n = b.dataset.name; d.guests = d.guests.some(g => g.name === n) ? d.guests.filter(g => g.name !== n) : [...d.guests, { name: n, count: 1 }]; drawSheet(); },
  async newp() { const n = $('#newp').value.trim(); if (!n || !(await act([{ t: 'addP', name: n }])) || sheet?.type !== 'item') return; if (!sheet.d.guests.some(g => g.name === n)) sheet.d.guests.push({ name: n, count: 1 }); drawSheet(); $('#newp').focus(); },
  bill() { sheet.d.bills.push({ id: uid(), payer: '', amount: 0, cur: sheet.d.bills.at(-1)?.cur || doc.meta.cur, photo: '' }); drawSheet(); },
  unbill(_, b) { sheet.d.bills.splice(+b.dataset.i, 1); drawSheet(); },
  nophoto(_, b) { const x = sheet.d.bills[+b.dataset.i]; x.photo = ''; delete sheet.files[x.id]; drawSheet(); },
  saveitem() { saveItem(false); }, saveagain() { saveItem(true); }, savebulk: saveBulk,
  async del() {
    const it = doc.items.find(i => i.id === sheet.d.id); if (!it) return closeSheet();
    const next = doc.items[doc.items.indexOf(it) + 1]?.id ?? null, { id, ...set } = it;
    if (await act([{ t: 'del', id }], '已刪除 ' + it.name, [{ t: 'put', id, create: true, set, before: next }])) closeSheet();
  },
  async delp(_, b) { const name = b.dataset.name; await act([{ t: 'delP', name }], '已移除 ' + name, [{ t: 'addP', name }]); },
  async deltrip() {
    if (!confirm(`刪除「${doc.meta.title}」？所有旅伴都會看不到，而且無法復原。`)) return;
    try { await call('/api/trip', { method: 'DELETE' }); fail('旅程已刪除'); } catch (e) { toast(e.message); }
  },
  async unshare() { try { await call('/api/share?day=' + sheet.day, { method: 'DELETE' }); closeSheet(); toast('已停止分享，舊連結不能再看'); } catch (e) { toast(e.message); } },
  async saveimg() { try { await navigator.share({ files: [new File([sheet.long], 'chiter.jpg', { type: 'image/jpeg' })] }); } catch (e) { if (e.name !== 'AbortError') toast('請長按下面的圖片儲存'); } },
  to(_, b) { sendTo(b.dataset.to, b.parentElement.dataset.kind); },
};
document.addEventListener('click', e => {
  const p = e.target.closest('[data-pick]');
  if (p) {
    const n = p.dataset.pick, val = p.dataset.val;
    if (n === 'bulkday') sheet.day = +val; else if (n === 'day') sheet.d.day = +val; else { sheet.d.slot = val; if (sheet.d.time && L.slotOfTime(sheet.d.time) !== val) sheet.d.time = sheet.d.end = ''; }
    return drawSheet();
  }
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) ACT[b.dataset.act](e, b);
});
document.addEventListener('input', e => {
  const t = e.target, d = sheet?.d;
  if (t.dataset.found !== undefined) { sheet.list[+t.dataset.found].on = t.checked; return drawSheet(); }
  if (!d) return;
  if (t.id === 'q') {
    if (!e.isComposing && (L.hasLink(t.value) || /\n\s*\S/.test(t.value))) return smart(t.value);
    d.name = t.value.replace(/\n/g, ' '); grow();
    const f = $('#find'); if (f) f.href = d.name.trim() ? L.mapHref(d, doc.meta.area) : 'https://www.google.com/maps';
  } else if (t.name === 'place' || t.name === 'note') d[t.name] = t.value;
  else if (t.dataset.count !== undefined) { d.guests[+t.dataset.count].count = Math.min(99, Math.max(1, Math.floor(+t.value) || 1)); refreshSplits(); }
  else if (t.dataset.f) { const b = d.bills[+t.dataset.bill]; b[t.dataset.f] = t.dataset.f === 'amount' ? +t.value || 0 : t.value; refreshSplits(); }
});
function refreshSplits() { const n = sheet.d.guests.reduce((a, g) => a + g.count, 0); document.querySelectorAll('[data-split]').forEach(p => { p.innerHTML = splitText(sheet.d.bills[+p.dataset.split], n); }); }
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.name === 'time' && sheet?.d) { sheet.d.time = t.value; if (t.value) sheet.d.slot = L.slotOfTime(t.value); else sheet.d.end = ''; drawSheet(); }
  else if (t.name === 'end' && sheet?.d) sheet.d.end = t.value;
  else if (t.id === 'withnames') { sheet.names = t.checked; makeShare(sheet); }
  else if (t.id === 'withnotes') { sheet.notes = t.checked; makeShare(sheet); }
  else if (t.dataset.file !== undefined && t.files[0]) {
    const s = sheet, b = s.d.bills[+t.dataset.file];
    try { const blob = await shrink(t.files[0]), url = URL.createObjectURL(blob); s.urls.push(url); s.files[b.id] = { blob, url }; if (sheet === s) drawSheet(); } catch (err) { toast(err.message); }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && sheet) tryClose();
  if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { if (e.target.id === 'q') { e.preventDefault(); saveItem(false); } else if (e.target.id === 'newp') { e.preventDefault(); ACT.newp(); } }
  if (e.key === 'Tab' && sheet) { // 焦點留在面板內
    const f = [...sheetEl.querySelectorAll('a[href],button:not(:disabled),input,select,textarea,summary')], a = f[0], z = f.at(-1);
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  }
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  if (busy) return; busy = true;
  try {
    if (f.id === 'create') { const r = await post('/api/trips', readMeta(f)); location.hash = r.key; }
    else if (f.id === 'metaform') { await save([{ t: 'meta', set: readMeta(f) }]); closeSheet(); toast('已儲存'); }
    else if (f.id === 'addp') { const n = f.elements.name.value.trim(); if (doc.people.includes(n)) throw new Error('已經有這個名字了'); f.elements.name.value = ''; await save([{ t: 'addP', name: n }]); document.forms.addp?.elements.name.focus(); }
    else if (f.id === 'rates') { const rates = { ...doc.meta.rates }; for (const [k, x] of new FormData(f)) { if (+x > 0) rates[k] = +x; else delete rates[k]; } document.activeElement.blur(); await save([{ t: 'meta', set: { rates } }]); toast('已儲存匯率'); }
    else if (f.id === 'item') busy = false, await saveItem(false);
  } catch (err) { toast(err.message); } finally { busy = false; }
});

// 拖曳排序：滑鼠與觸控共用
document.addEventListener('pointerdown', e => {
  const g = e.target.closest('[data-grip]'); if (!g || e.button || dragging) return;
  e.preventDefault();
  const li = g.closest('.card'), id = li.dataset.id, ghost = li.cloneNode(true), box = li.getBoundingClientRect(), dy = e.clientY - box.top;
  let x = e.clientX, y = e.clientY, list = null, mark = null;
  dragging = true; li.classList.add('lifted'); ghost.classList.add('ghost'); ghost.style.width = box.width + 'px'; ghost.style.left = box.left + 'px'; document.body.append(ghost);
  try { g.setPointerCapture(e.pointerId); } catch { /* 沒有也能拖 */ }
  const paint = () => {
    ghost.style.top = y - dy + 'px'; document.querySelectorAll('.over,.drop').forEach(n => n.classList.remove('over', 'drop'));
    list = document.elementFromPoint(x, y)?.closest('.day') || list; if (!list) return;
    list.classList.add('over'); mark = [...list.querySelectorAll('.card')].find(c => c !== li && c.getBoundingClientRect().top + c.offsetHeight / 2 > y) || null; mark?.classList.add('drop');
  };
  const roll = setInterval(() => { const s = y < 110 ? -12 : y > innerHeight - 90 ? 12 : 0; if (s) { scrollBy(0, s); paint(); } }, 20);
  const move = ev => { x = ev.clientX; y = ev.clientY; paint(); };
  const end = ev => {
    clearInterval(roll); dragging = false; ghost.remove(); for (const n of ['pointermove', 'pointerup', 'pointercancel']) g.removeEventListener(n, n === 'pointermove' ? move : end);
    const it = doc.items.find(i => i.id === id);
    if (ev.type === 'pointerup' && list && it) {
      const day = +list.dataset.day, others = [...list.querySelectorAll('.card')].filter(c => c !== li).map(c => doc.items.find(i => i.id === c.dataset.id)).filter(Boolean);
      const at = mark ? others.findIndex(o => o.id === mark.dataset.id) : others.length, next = others[at], prev = others[at - 1];
      // 有填時間的保留自己的時段；沒填的跟著落點的鄰居走
      const order = L.SLOTS.map(s => s[0]), lo = prev ? order.indexOf(prev.slot) : 0, hi = next ? order.indexOf(next.slot) : 3, own = order.indexOf(it.slot);
      const slot = day < 0 || it.time || (own >= lo && own <= hi) ? it.slot : (prev || next).slot;
      const before = next && next.slot === slot ? next.id : null;
      const old = doc.items[doc.items.indexOf(it) + 1]?.id ?? null;
      if (day !== it.day || slot !== it.slot || before !== old) act([{ t: 'put', id, set: { day, slot }, before }], '已移動 ' + it.name, [{ t: 'put', id, set: { day: it.day, slot: it.slot }, before: old }]);
    }
    render();
  };
  g.addEventListener('pointermove', move); g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end); paint();
});

// ---------- 啟動 ----------
async function route() {
  const k = location.hash.slice(1);
  closeSheet(); clearTimeout(timer); doc = null; v = 0; tab = 'plan'; current = 0; online = true;
  if (!k) return home();
  if (!/^[a-f0-9]{40}$/.test(k)) return home('連結不完整，請向旅伴要一次完整連結。');
  key = k; delay = 4000; app.innerHTML = '<main><p class="empty">讀取中</p></main>';
  await poll();
  if (doc) backfill();
  if (doc && incoming) { const t = incoming; openItem(newItem(current), true); incoming = ''; smart(t); }
}
addEventListener('hashchange', route); addEventListener('popstate', () => { if (!location.hash && key) home(); });
{ // Android 從 Google 地圖按「分享」直接送進來
  const q = new URLSearchParams(location.search); incoming = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n');
  const recent = store.get('trips', [])[0];
  if (incoming) { history.replaceState(null, '', '/' + (recent ? '#' + recent.key : '')); if (!recent) incoming = ''; } else if (q.has('openExternalBrowser')) history.replaceState(null, '', '/' + location.hash);
}
route();
